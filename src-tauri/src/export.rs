//! Category folders: `export/<category>/full/` holds a copy of every archived
//! JPG with that label (a photo with two labels is in both). The archive
//! (`jpg/`, `unique/jpg/`) is the source, so this works without the card and
//! takes in photos other computers copied.
//!
//! What each computer wrote is in its own `.fotocull/export-<machine>.json`
//! (path, photo, content hash), read together with the others'. A run makes
//! the folders match the labels: it copies what's missing (temp file + hash
//! check, like the archive copy) and deletes only its own files that are
//! unchanged since it wrote them. Other files in those folders are left alone.

use std::collections::{HashMap, HashSet};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::copy::{candidate_name, copy_verified, OnChunk, PART_SUFFIX};
use crate::exif::{parse_meta, MediaMeta};
use crate::jobs::{CancelToken, Jobs, Throttle, PROGRESS_EVERY};
use crate::manifest::{hash_file, load_manifest, shard_files, target_stem, target_tail, write_atomic};
use crate::names::sanitize_name;
use crate::roots::Roots;
use crate::shard::{load_own, own_path, read_json};

const EXPORT_DIR: &str = "export";
const FULL_DIR: &str = "full";
const REGISTRY_VERSION: u32 = 1;
/// Enough of a JPG to hold its EXIF.
const META_HEAD: usize = 256 * 1024;
/// The registry is saved after this many copies (and at the end), so a crash
/// loses little; files it missed are taken back in by content next time.
const SAVE_EVERY: usize = 25;

/// An archived photo, as the category folders see it.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ArchivePhoto {
    pub hash: String,
    /// The JPG in the archive, relative to the destination (none: ARW only).
    pub jpg: Option<String>,
    /// The JPG is on this disk (a copy from another computer may not have
    /// synced yet).
    pub present: bool,
    /// EXIF of the JPG, unless the caller already knew this photo.
    pub meta: Option<MediaMeta>,
}

/// One file this computer put in a category folder.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Written {
    /// Identity hash of the photo.
    photo: String,
    /// SHA-256 of the file as written.
    sha: String,
}

#[derive(Serialize, Deserialize, Default, Debug)]
struct Registry {
    #[serde(default)]
    version: u32,
    /// Path relative to the destination (`export/Jan Kowalski/full/DSC1.JPG`).
    #[serde(default)]
    files: HashMap<String, Written>,
    #[serde(flatten)]
    other: serde_json::Map<String, serde_json::Value>,
}

/// A photo and the categories (names) it is labelled with.
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ExportItem {
    pub hash: String,
    pub folders: Vec<String>,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExportReport {
    /// Files copied (or, in a dry run, to copy).
    pub added: usize,
    /// Own files deleted because their label is gone.
    pub removed: usize,
    /// Files already in place.
    pub kept: usize,
    /// Own files whose label is gone but that were changed since: left there.
    pub changed: usize,
    /// Photos not in the archive or whose JPG isn't on this disk.
    pub missing: usize,
    /// Files no longer wanted that another computer put there: that computer
    /// deletes them when it lays out next.
    pub foreign: usize,
    pub errors: Vec<String>,
    pub cancelled: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ExportProgress {
    pub job_id: String,
    pub done: usize,
    pub total: usize,
    pub bytes_done: u64,
    pub bytes_total: u64,
    pub current: String,
}

/// EXIF read from the archive, by photo hash: the archive doesn't change
/// under a hash, so it's read once per run of the app.
static META: Mutex<Option<HashMap<String, Option<MediaMeta>>>> = Mutex::new(None);

/// A path stored in the manifest, as a file under the destination. `None` for
/// one that would leave it.
fn archive_file(dest: &Path, stored: &str) -> Option<PathBuf> {
    let tail = target_tail(stored);
    let rel = Path::new(&tail);
    let plain = rel.components().all(|c| matches!(c, Component::Normal(_)));
    (plain && !tail.is_empty()).then(|| dest.join(rel))
}

fn read_meta(path: &Path) -> Option<MediaMeta> {
    use std::io::Read;
    let file = std::fs::File::open(path).ok()?;
    let mut head = Vec::with_capacity(META_HEAD);
    file.take(META_HEAD as u64).read_to_end(&mut head).ok()?;
    parse_meta(&head)
}

fn archive_photos(dest_dir: &str, known: &HashSet<String>) -> Result<Vec<ArchivePhoto>, String> {
    let dest = Path::new(dest_dir);
    let manifest = load_manifest(dest_dir)?;
    let mut list: Vec<(String, Option<String>, Option<PathBuf>)> = manifest
        .entries
        .iter()
        .map(|(hash, e)| {
            let file = e.target_jpg_path.as_deref().and_then(|p| archive_file(dest, p));
            let rel = file.as_ref().map(|_| target_tail(e.target_jpg_path.as_deref().unwrap_or("")));
            (hash.clone(), rel, file)
        })
        .collect();
    list.sort_by(|a, b| a.0.cmp(&b.0));
    let cached = |h: &str| META.lock().unwrap_or_else(|e| e.into_inner()).as_ref()?.get(h).cloned();
    let out: Vec<ArchivePhoto> = list
        .into_par_iter()
        .map(|(hash, jpg, file)| {
            let present = file.as_ref().is_some_and(|f| f.is_file());
            let meta = if !present || known.contains(&hash) {
                None
            } else {
                cached(&hash).unwrap_or_else(|| file.as_deref().and_then(read_meta))
            };
            ArchivePhoto { hash, jpg, present, meta }
        })
        .collect();
    let mut guard = META.lock().unwrap_or_else(|e| e.into_inner());
    let cache = guard.get_or_insert_with(HashMap::new);
    for p in out.iter().filter(|p| p.meta.is_some()) {
        cache.insert(p.hash.clone(), p.meta.clone());
    }
    Ok(out)
}

/// Every photo in the destination's archive, with the EXIF of those `known`
/// doesn't list (the scan has theirs). Reads only the destination.
#[tauri::command]
pub async fn archive_meta(app: AppHandle, dest_dir: String, known: Vec<String>) -> Result<Vec<ArchivePhoto>, String> {
    app.state::<Roots>().set_dest(&dest_dir);
    tauri::async_runtime::spawn_blocking(move || archive_photos(&dest_dir, &known.into_iter().collect()))
        .await
        .map_err(|e| format!("Archive read aborted: {e}"))?
}

/// Make `export/<category>/full/` match the labels. A dry run only counts.
/// `cancel_job(job_id)` stops it; what was done so far is recorded.
#[tauri::command]
pub async fn export_categories(
    app: AppHandle,
    dest_dir: String,
    job_id: String,
    items: Vec<ExportItem>,
    dry_run: bool,
) -> Result<ExportReport, String> {
    app.state::<Roots>().set_dest(&dest_dir);
    let token = app.state::<Jobs>().start(&job_id);
    let handle = app.clone();
    let id = job_id.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let mut throttle = Throttle::new(PROGRESS_EVERY);
        run(&dest_dir, crate::machine::id(), &items, dry_run, &token, |p| {
            if p.done == p.total || throttle.ready() {
                let _ = handle.emit("export://progress", ExportProgress { job_id: id.clone(), ..p });
            }
        })
    })
    .await
    .map_err(|e| format!("Export task aborted: {e}"));
    app.state::<Jobs>().finish(&job_id);
    result?
}

/// A path relative to the destination, `/`-separated (the registry's key).
fn rel_of(dest: &Path, file: &Path) -> String {
    let rel = file.strip_prefix(dest).unwrap_or(file);
    rel.components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/")
}

/// The folder of a category, relative to the destination.
fn folder_rel(name: &str) -> String {
    format!("{EXPORT_DIR}/{name}/{FULL_DIR}")
}

/// A registry path that stays inside `export/`.
fn safe_rel(rel: &str) -> bool {
    let mut parts = Path::new(rel).components();
    parts.next() == Some(Component::Normal(EXPORT_DIR.as_ref()))
        && parts.all(|c| matches!(c, Component::Normal(_)))
}

fn parent_rel(rel: &str) -> &str {
    rel.rsplit_once('/').map_or("", |(dir, _)| dir)
}

struct Copy {
    photo: String,
    src: PathBuf,
    rel: String,
    size: u64,
}

fn run(
    dest_dir: &str,
    machine: &str,
    items: &[ExportItem],
    dry_run: bool,
    token: &CancelToken,
    mut on_progress: impl FnMut(ExportProgress),
) -> Result<ExportReport, String> {
    let dest = Path::new(dest_dir);
    let manifest = load_manifest(dest_dir)?;
    let own_file = own_path(dest_dir, "export", machine);
    let mut own: Registry = load_own(&own_file).unwrap_or_default();
    // Every other computer's files.
    let mut foreign: HashMap<String, Written> = HashMap::new();
    for path in shard_files(dest_dir, "export-") {
        if path == own_file {
            continue;
        }
        if let Ok(reg) = read_json::<Registry>(&path) {
            foreign.extend(reg.files.into_iter().filter(|(rel, _)| safe_rel(rel)));
        }
    }
    let mut report = ExportReport::default();

    // Own files gone from the disk (deleted by hand) are forgotten, and made
    // again below if they're still wanted.
    own.files.retain(|rel, _| safe_rel(rel) && dest.join(rel).is_file());

    // What should be there: (folder, photo), in the order given.
    let mut wanted: Vec<(String, &ExportItem)> = Vec::new();
    let mut wanted_set: HashSet<(String, &str)> = HashSet::new();
    for item in items {
        let mut seen = HashSet::new();
        for name in &item.folders {
            let Some(name) = sanitize_name(name) else { continue };
            let folder = folder_rel(&name);
            if seen.insert(folder.to_lowercase()) {
                wanted_set.insert((folder.to_lowercase(), item.hash.as_str()));
                wanted.push((folder, item));
            }
        }
    }

    // What is there, by any computer: (folder, photo).
    let placed = |files: &HashMap<String, Written>| -> HashSet<(String, String)> {
        files.iter().map(|(rel, w)| (parent_rel(rel).to_lowercase(), w.photo.clone())).collect()
    };
    let mut have = placed(&own.files);
    have.extend(placed(&foreign));

    // Own files no longer wanted.
    let mut removals: Vec<String> = own
        .files
        .iter()
        .filter(|(rel, w)| !wanted_set.contains(&(parent_rel(rel).to_lowercase(), w.photo.as_str())))
        .map(|(rel, _)| rel.clone())
        .collect();
    removals.sort();
    report.foreign = foreign
        .iter()
        .filter(|(rel, w)| !wanted_set.contains(&(parent_rel(rel).to_lowercase(), w.photo.as_str())))
        .filter(|(rel, _)| dest.join(rel).is_file())
        .count();

    // Names in use per folder: on disk, in any registry, or planned now.
    let mut used: HashMap<String, HashSet<String>> = HashMap::new();
    let names_in = |folder: &str, used: &mut HashMap<String, HashSet<String>>| {
        let key = folder.to_lowercase();
        if !used.contains_key(&key) {
            let mut names: HashSet<String> = std::fs::read_dir(dest.join(folder))
                .map(|d| d.flatten().map(|e| e.file_name().to_string_lossy().to_lowercase()).collect())
                .unwrap_or_default();
            for rel in own.files.keys().chain(foreign.keys()) {
                if parent_rel(rel).eq_ignore_ascii_case(folder) {
                    names.insert(rel.rsplit('/').next().unwrap_or(rel).to_lowercase());
                }
            }
            used.insert(key.clone(), names);
        }
        key
    };

    let mut missing: HashSet<&str> = HashSet::new();
    let mut copies: Vec<Copy> = Vec::new();
    let mut adopted: Vec<(String, Written)> = Vec::new();
    for (folder, item) in &wanted {
        token.check()?;
        if have.contains(&(folder.to_lowercase(), item.hash.clone())) {
            report.kept += 1;
            continue;
        }
        let entry = manifest.entries.get(&item.hash);
        let stored = entry.and_then(|e| e.target_jpg_path.as_deref());
        let Some(src) = stored.and_then(|p| archive_file(dest, p)).filter(|f| f.is_file()) else {
            missing.insert(&item.hash);
            continue;
        };
        let stem = target_stem(stored.unwrap_or_default()).to_string();
        let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("JPG").to_string();
        let key = names_in(folder, &mut used);
        let mut n = 0;
        let name = loop {
            let name = candidate_name(&stem, n, &ext);
            let lc = name.to_lowercase();
            let taken = used[&key].contains(&lc)
                || used[&key].iter().any(|u| u.starts_with(&format!("{lc}.")) && u.ends_with(PART_SUFFIX));
            if !taken {
                break name;
            }
            // A file of ours a crash kept out of the registry, or one put
            // there by hand: the same photo is taken in as it is.
            let rel = format!("{folder}/{name}");
            let registered = own.files.contains_key(&rel) || foreign.contains_key(&rel);
            let file = dest.join(&rel);
            if !registered && file.is_file() && hash_file(&file.to_string_lossy()).ok().as_deref() == Some(&item.hash) {
                break name;
            }
            n += 1;
        };
        let rel = format!("{folder}/{name}");
        used.get_mut(&key).map(|s| s.insert(name.to_lowercase()));
        have.insert((folder.to_lowercase(), item.hash.clone()));
        if dest.join(&rel).is_file() {
            adopted.push((rel, Written { photo: item.hash.clone(), sha: item.hash.clone() }));
            report.kept += 1;
        } else {
            let size = std::fs::metadata(&src).map(|m| m.len()).unwrap_or(0);
            copies.push(Copy { photo: item.hash.clone(), src, rel, size });
        }
    }

    report.missing = missing.len();
    if dry_run {
        report.added = copies.len();
        report.removed = removals.len();
        return Ok(report);
    }

    let save = |own: &mut Registry| -> Result<(), String> {
        own.version = REGISTRY_VERSION;
        let json = serde_json::to_string_pretty(own).map_err(|e| format!("Cannot serialize export registry: {e}"))?;
        write_atomic(&own_file, json.as_bytes())
    };
    own.files.extend(adopted);

    // Deletions first: a renamed category frees its old folder.
    let mut touched: HashSet<PathBuf> = HashSet::new();
    for rel in removals {
        if token.is_cancelled() {
            break;
        }
        let file = dest.join(&rel);
        let Some(w) = own.files.get(&rel) else { continue };
        match hash_file(&file.to_string_lossy()) {
            Ok(sha) if sha == w.sha => match std::fs::remove_file(&file) {
                Ok(()) => {
                    report.removed += 1;
                    own.files.remove(&rel);
                    if let Some(dir) = file.parent() {
                        touched.insert(dir.to_path_buf());
                    }
                }
                Err(e) => report.errors.push(format!("cannot delete {rel}: {e}")),
            },
            // Edited since: no longer ours to delete.
            Ok(_) => {
                report.changed += 1;
                own.files.remove(&rel);
            }
            Err(e) => report.errors.push(e),
        }
    }
    // Folders left empty (`full/`, then the category's).
    for dir in touched {
        if std::fs::remove_dir(&dir).is_ok() {
            if let Some(up) = dir.parent() {
                let _ = std::fs::remove_dir(up);
            }
        }
    }

    let total = copies.len();
    let bytes_total: u64 = copies.iter().map(|c| c.size).sum();
    let mut bytes_done = 0u64;
    let progress = |done: usize, bytes_done: u64, current: &str| ExportProgress {
        job_id: String::new(),
        done,
        total,
        bytes_done,
        bytes_total,
        current: current.to_string(),
    };
    on_progress(progress(0, 0, ""));
    let mut since_save = 0;
    for (i, c) in copies.iter().enumerate() {
        if token.is_cancelled() {
            report.cancelled = true;
            break;
        }
        let dst = dest.join(&c.rel);
        if let Some(dir) = dst.parent() {
            if let Err(e) = std::fs::create_dir_all(dir) {
                report.errors.push(format!("cannot create {}: {e}", rel_of(dest, dir)));
                continue;
            }
        }
        let mut on_chunk = |n: u64| {
            token.check()?;
            bytes_done += n;
            on_progress(progress(i, bytes_done, &c.rel));
            Ok(())
        };
        let chunk: OnChunk = &mut on_chunk;
        match copy_verified(&c.src, &dst, machine, chunk) {
            Ok(sha) => {
                report.added += 1;
                own.files.insert(c.rel.clone(), Written { photo: c.photo.clone(), sha });
                since_save += 1;
                if since_save >= SAVE_EVERY {
                    save(&mut own)?;
                    since_save = 0;
                }
            }
            Err(_) if token.is_cancelled() => {
                report.cancelled = true;
                break;
            }
            Err(e) => report.errors.push(e),
        }
        on_progress(progress(i + 1, bytes_done, &c.rel));
    }
    save(&mut own)?;
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Dest {
        dir: PathBuf,
    }

    impl Dest {
        fn new(tag: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("fotocull-export-{tag}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(dir.join(".fotocull")).unwrap();
            Dest { dir }
        }

        fn s(&self) -> String {
            self.dir.to_string_lossy().to_string()
        }

        /// Archive photos as `(stored target path, contents)`; returns their hashes.
        fn archive(&self, photos: &[(&str, &str)]) -> Vec<String> {
            let mut entries = Vec::new();
            let mut hashes = Vec::new();
            for (target, body) in photos {
                let file = self.dir.join(target);
                std::fs::create_dir_all(file.parent().unwrap()).unwrap();
                std::fs::write(&file, body).unwrap();
                let hash = hash_file(&file.to_string_lossy()).unwrap();
                entries.push(format!(
                    r#""{hash}":{{"originalName":"x","targetName":"x","targetJpgPath":"{target}","renamed":false,"date":"d"}}"#
                ));
                hashes.push(hash);
            }
            let json = format!(r#"{{"version":2,"entries":{{{}}}}}"#, entries.join(","));
            std::fs::write(self.dir.join(".fotocull/manifest-a.json"), json).unwrap();
            hashes
        }

        fn run(&self, machine: &str, items: &[(&str, &[&str])], dry: bool) -> ExportReport {
            let items: Vec<ExportItem> = items
                .iter()
                .map(|(h, f)| ExportItem { hash: h.to_string(), folders: f.iter().map(|s| s.to_string()).collect() })
                .collect();
            run(&self.s(), machine, &items, dry, &CancelToken::default(), |_| {}).unwrap()
        }

        fn has(&self, rel: &str) -> bool {
            self.dir.join(rel).is_file()
        }
    }

    impl Drop for Dest {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    #[test]
    fn photo_with_two_labels_goes_to_both_and_a_rerun_does_nothing() {
        let d = Dest::new("both");
        let h = d.archive(&[("jpg/DSC1.JPG", "one"), ("unique/jpg/Ania.JPG", "two")]);
        let r = d.run("m", &[(&h[0], &["Jan Kowalski", "Partnerzy"]), (&h[1], &["Partnerzy"])], false);
        assert_eq!((r.added, r.kept, r.removed, r.missing), (3, 0, 0, 0));
        assert!(d.has("export/Jan Kowalski/full/DSC1.JPG"));
        assert!(d.has("export/Partnerzy/full/DSC1.JPG"));
        assert!(d.has("export/Partnerzy/full/Ania.JPG"));
        let again = d.run("m", &[(&h[0], &["Jan Kowalski", "Partnerzy"]), (&h[1], &["Partnerzy"])], false);
        assert_eq!((again.added, again.kept, again.removed), (0, 3, 0));
    }

    #[test]
    fn dry_run_writes_nothing() {
        let d = Dest::new("dry");
        let h = d.archive(&[("jpg/DSC1.JPG", "one")]);
        let r = d.run("m", &[(&h[0], &["Grupowe"])], true);
        assert_eq!(r.added, 1);
        assert!(!d.dir.join("export").exists());
        assert!(!d.dir.join(".fotocull/export-m.json").exists());
    }

    #[test]
    fn removed_label_deletes_own_file_only() {
        let d = Dest::new("remove");
        let h = d.archive(&[("jpg/DSC1.JPG", "one"), ("jpg/DSC2.JPG", "two")]);
        d.run("m", &[(&h[0], &["Grupowe"]), (&h[1], &["Grupowe"])], false);
        // Someone's own file in the folder, and one of ours edited since.
        std::fs::write(d.dir.join("export/Grupowe/full/notes.txt"), "mine").unwrap();
        std::fs::write(d.dir.join("export/Grupowe/full/DSC2.JPG"), "retouched").unwrap();
        let r = d.run("m", &[], false);
        assert_eq!((r.removed, r.changed), (1, 1));
        assert!(!d.has("export/Grupowe/full/DSC1.JPG"));
        assert!(d.has("export/Grupowe/full/DSC2.JPG"));
        assert!(d.has("export/Grupowe/full/notes.txt"));
    }

    #[test]
    fn renamed_category_moves_files_and_drops_the_empty_folder() {
        let d = Dest::new("rename");
        let h = d.archive(&[("jpg/DSC1.JPG", "one")]);
        d.run("m", &[(&h[0], &["Kowalski"])], false);
        let r = d.run("m", &[(&h[0], &["Jan Kowalski"])], false);
        assert_eq!((r.added, r.removed), (1, 1));
        assert!(d.has("export/Jan Kowalski/full/DSC1.JPG"));
        assert!(!d.dir.join("export/Kowalski").exists());
    }

    #[test]
    fn other_computers_files_are_neither_copied_again_nor_deleted() {
        let d = Dest::new("foreign");
        let h = d.archive(&[("jpg/DSC1.JPG", "one"), ("jpg/DSC2.JPG", "two")]);
        d.run("a", &[(&h[0], &["Grupowe"]), (&h[1], &["Grupowe"])], false);
        let r = d.run("b", &[(&h[0], &["Grupowe"])], false);
        assert_eq!((r.added, r.kept, r.removed, r.foreign), (0, 1, 0, 1));
        assert!(d.has("export/Grupowe/full/DSC2.JPG"), "a's file stays for a to remove");
    }

    #[test]
    fn name_clash_gets_a_suffix_and_an_identical_file_is_taken_in() {
        let d = Dest::new("clash");
        let h = d.archive(&[("jpg/DSC1.JPG", "card one"), ("unique/jpg/DSC1.JPG", "card two")]);
        // A copy made by hand before: same content, not in any registry.
        std::fs::create_dir_all(d.dir.join("export/Grupowe/full")).unwrap();
        std::fs::write(d.dir.join("export/Grupowe/full/DSC1.JPG"), "card one").unwrap();
        let r = d.run("m", &[(&h[0], &["Grupowe"]), (&h[1], &["Grupowe"])], false);
        assert_eq!((r.added, r.kept), (1, 1));
        assert_eq!(std::fs::read_to_string(d.dir.join("export/Grupowe/full/DSC1_1.JPG")).unwrap(), "card two");
        let again = d.run("m", &[(&h[0], &["Grupowe"]), (&h[1], &["Grupowe"])], false);
        assert_eq!((again.added, again.kept), (0, 2));
    }

    #[test]
    fn photos_missing_from_the_archive_are_counted() {
        let d = Dest::new("missing");
        let h = d.archive(&[("jpg/DSC1.JPG", "one")]);
        std::fs::remove_file(d.dir.join("jpg/DSC1.JPG")).unwrap();
        let r = d.run("m", &[(&h[0], &["Grupowe"]), ("not-copied", &["Grupowe"])], false);
        assert_eq!((r.added, r.missing), (0, 2));
    }

    #[test]
    fn cancel_leaves_no_part_files_and_keeps_what_was_done() {
        let d = Dest::new("cancel");
        let h = d.archive(&[("jpg/A.JPG", "a"), ("jpg/B.JPG", "b"), ("jpg/C.JPG", "c")]);
        let items: Vec<ExportItem> =
            h.iter().map(|h| ExportItem { hash: h.clone(), folders: vec!["Grupowe".into()] }).collect();
        let token = CancelToken::default();
        let r = run(&d.s(), "m", &items, false, &token, |p| {
            if p.done == 1 {
                token.cancel();
            }
        })
        .unwrap();
        assert!(r.cancelled);
        assert_eq!(r.added, 1);
        let names: Vec<String> = std::fs::read_dir(d.dir.join("export/Grupowe/full"))
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(names.len(), 1, "{names:?}");
        let reg: Registry = read_json(&d.dir.join(".fotocull/export-m.json")).unwrap();
        assert_eq!(reg.files.len(), 1);
    }

    #[test]
    fn registry_paths_outside_export_are_ignored() {
        assert!(safe_rel("export/Grupowe/full/DSC1.JPG"));
        assert!(!safe_rel("export/../jpg/DSC1.JPG"));
        assert!(!safe_rel("jpg/DSC1.JPG"));
        assert!(!safe_rel("/etc/passwd"));
    }

    #[test]
    fn manifest_paths_cannot_leave_the_destination() {
        let d = Dest::new("escape");
        assert_eq!(archive_file(&d.dir, "../../etc/jpg/passwd"), Some(d.dir.join("jpg/passwd")));
        assert_eq!(archive_file(&d.dir, "jpg/.."), None);
        assert_eq!(archive_file(&d.dir, ""), None);
        let h = d.archive(&[("jpg/DSC1.JPG", "one")]);
        let list = archive_photos(&d.s(), &HashSet::new()).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!((list[0].hash.as_str(), list[0].jpg.as_deref(), list[0].present), (h[0].as_str(), Some("jpg/DSC1.JPG"), true));
    }
}
