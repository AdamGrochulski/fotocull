//! Category folders. `export/<category>/full/` holds every labelled photo as
//! it is (the archive JPG, or its retouched version: `retouch.rs`) and
//! `export/<category>/web/` a smaller version to send (`web.rs`), both under
//! the name the caller gives
//! (`Kowalski_001.jpg`). A photo with two labels is in both categories. The
//! archive (`jpg/`, `unique/jpg/`) is the source, so this works without the
//! card and takes in photos other computers copied.
//!
//! What each computer wrote is in its own `.fotocull/export-<machine>.json`
//! (path, photo, content hash, what it was made from), read together with
//! the others'. A run makes the folders match: it renames its files whose
//! number changed, writes what's missing (temp file + hash check, like the
//! archive copy) and deletes only its own files that are unchanged since it
//! wrote them. Other files in those folders are left alone.

use std::collections::{HashMap, HashSet};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager};

use crate::adjust::Adjust;
use crate::copy::{candidate_name, copy_verified, part_path, write_verified, OnChunk, PART_SUFFIX};
use crate::exif::{parse_meta, MediaMeta};
use crate::jobs::{CancelToken, Jobs, Throttle, PROGRESS_EVERY};
use crate::manifest::{hash_file, load_manifest, shard_files, target_stem, target_tail, write_atomic};
use crate::names::sanitize_name;
use crate::rename_new::rename_new;
use crate::retouch;
use crate::roots::Roots;
use crate::shard::{load_own, own_path, read_json};
use crate::web;

pub const EXPORT_DIR: &str = "export";
/// Every exported file is a JPEG under this extension.
const EXT: &str = "jpg";
const REGISTRY_VERSION: u32 = 2;
/// Enough of a JPG to hold its EXIF.
const META_HEAD: usize = 256 * 1024;
/// The registry is saved after this many files (and at the end), so a crash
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
    /// SHA-256 of what it was made from, when that isn't the archive JPG.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    src: Option<String>,
    /// How it was made (`Variant::recipe`); empty for a plain copy.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    recipe: String,
}

impl Written {
    fn source(&self) -> &str {
        self.src.as_deref().unwrap_or(&self.photo)
    }
}

#[derive(Serialize, Deserialize, Default, Debug)]
struct Registry {
    #[serde(default)]
    version: u32,
    /// Path relative to the destination (`export/Jan Kowalski/web/Kowalski_001.jpg`).
    #[serde(default)]
    files: HashMap<String, Written>,
    #[serde(flatten)]
    other: serde_json::Map<String, serde_json::Value>,
}

/// A version of a photo in a category: its own sub-folder.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Variant {
    Full,
    Web,
}

impl Variant {
    fn dir(self) -> &'static str {
        match self {
            Variant::Full => "full",
            Variant::Web => "web",
        }
    }

    /// How a file of this variant is made: a change makes every such file
    /// again. A plain copy has none; a correction adds its values.
    fn recipe(self, adjust: Option<&Adjust>) -> String {
        match (self, adjust) {
            (Variant::Full, None) => String::new(),
            (Variant::Full, Some(a)) => format!("{}:{}", web::FULL_RECIPE, a.key()),
            (Variant::Web, None) => web::RECIPE.to_string(),
            (Variant::Web, Some(a)) => format!("{}:{}", web::RECIPE, a.key()),
        }
    }
}

/// Which versions to make.
#[derive(Deserialize, Clone, Copy, Debug)]
pub struct Variants {
    pub full: bool,
    pub web: bool,
}

impl Variants {
    fn list(self) -> Vec<Variant> {
        [(self.full, Variant::Full), (self.web, Variant::Web)]
            .into_iter()
            .filter_map(|(on, v)| on.then_some(v))
            .collect()
    }
}

/// A category folder (its name) and the photo's file name there, without
/// the extension.
#[derive(Deserialize, Clone, Debug)]
pub struct Place {
    pub folder: String,
    pub name: String,
    /// The category's (or the photo's own) JPG correction.
    #[serde(default)]
    pub adjust: Option<Adjust>,
}

/// A photo and where it goes.
#[derive(Deserialize, Clone, Debug)]
pub struct ExportItem {
    pub hash: String,
    pub places: Vec<Place>,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExportReport {
    /// Files written (or, in a dry run, to write).
    pub added: usize,
    /// Own files renamed because the numbering moved.
    pub renamed: usize,
    /// Own files deleted: label gone, or replaced by a newer version.
    pub removed: usize,
    /// Files already in place.
    pub kept: usize,
    /// Own files that should go but were changed since: left there.
    pub changed: usize,
    /// Photos not in the archive or whose JPG isn't on this disk.
    pub missing: usize,
    /// Files another computer put there that no longer match (label gone,
    /// other number, older version): that computer updates them when it
    /// exports next.
    pub foreign: usize,
    /// Photos exported from their retouched version.
    pub retouched: usize,
    /// Files in `retouched/` no photo was found for.
    pub unmatched: Vec<String>,
    /// Files in `retouched/` left out for a newer version of the same photo.
    pub older: Vec<String>,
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
pub(crate) fn archive_file(dest: &Path, stored: &str) -> Option<PathBuf> {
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
    let roots = app.state::<Roots>();
    roots.check_dest(&dest_dir)?;
    roots.set_dest(&dest_dir);
    tauri::async_runtime::spawn_blocking(move || archive_photos(&dest_dir, &known.into_iter().collect()))
        .await
        .map_err(|e| format!("Archive read aborted: {e}"))?
}

/// Make the category folders match `items`. A dry run only counts.
/// `cancel_job(job_id)` stops it; what was done so far is recorded.
#[tauri::command]
pub async fn export_categories(
    app: AppHandle,
    dest_dir: String,
    job_id: String,
    items: Vec<ExportItem>,
    variants: Variants,
    dry_run: bool,
) -> Result<ExportReport, String> {
    let roots = app.state::<Roots>();
    roots.check_dest(&dest_dir)?;
    roots.set_dest(&dest_dir);
    let token = app.state::<Jobs>().start(&job_id);
    let handle = app.clone();
    let id = job_id.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let mut throttle = Throttle::new(PROGRESS_EVERY);
        let opts = Opts { variants, dry_run, threads: workers() };
        run(&dest_dir, crate::machine::id(), &items, &opts, &token, |p| {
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

/// Threads for making web versions: all cores but one, so the app stays smooth.
fn workers() -> usize {
    std::thread::available_parallelism().map_or(1, |n| n.get().saturating_sub(1)).max(1)
}

/// A path relative to the destination, `/`-separated (the registry's key).
fn rel_of(dest: &Path, file: &Path) -> String {
    let rel = file.strip_prefix(dest).unwrap_or(file);
    rel.components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/")
}

/// A version's folder in a category, relative to the destination.
fn folder_rel(name: &str, variant: Variant) -> String {
    format!("{EXPORT_DIR}/{name}/{}", variant.dir())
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

fn file_name(rel: &str) -> &str {
    rel.rsplit_once('/').map_or(rel, |(_, name)| name)
}

fn sha_of(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

/// A name is taken by a file, a registry entry (a file that hasn't synced
/// here yet) or another computer's copy in flight. Case-insensitive.
fn taken(names: &HashSet<String>, lc: &str) -> bool {
    let in_flight = format!("{lc}.");
    names.contains(lc) || names.iter().any(|n| n.starts_with(&in_flight) && n.ends_with(PART_SUFFIX))
}

/// One file that should be there.
struct Slot {
    folder: String,
    photo: String,
    /// The file name the caller asked for, without extension.
    stem: String,
    variant: Variant,
    src: PathBuf,
    src_sha: String,
    size: u64,
    /// None for a retouched version: it is used as it is.
    adjust: Option<Adjust>,
}

impl Slot {
    fn recipe(&self) -> String {
        self.variant.recipe(self.adjust.as_ref())
    }

    /// A copy of the source file, not a picture made from it.
    fn copies(&self) -> bool {
        self.variant == Variant::Full && self.adjust.is_none()
    }

    /// The file's bytes when it is made rather than copied.
    fn render(&self) -> Result<Vec<u8>, String> {
        let src = std::fs::read(&self.src).map_err(|e| format!("cannot read {}: {e}", self.src.display()))?;
        let made = match (self.variant, &self.adjust) {
            (Variant::Full, Some(a)) => web::render_full(&src, a),
            (_, a) => web::render(&src, a.as_ref()),
        };
        made.map_err(|e| format!("{}: {e}", self.src.display()))
    }

    /// `w` was made the way this slot's file is made now.
    fn made_by(&self, w: &Written) -> bool {
        w.source() == self.src_sha && w.recipe == self.recipe()
    }

    fn written(&self, sha: String) -> Written {
        Written {
            photo: self.photo.clone(),
            sha,
            src: (self.src_sha != self.photo).then(|| self.src_sha.clone()),
            recipe: self.recipe(),
        }
    }

    /// The content hash of `file` if it holds just what this slot needs.
    fn held_by(&self, file: &Path) -> Option<String> {
        if !file.is_file() {
            return None;
        }
        let sha = hash_file(&file.to_string_lossy()).ok()?;
        let want = if self.copies() { self.src_sha.clone() } else { sha_of(&self.render().ok()?) };
        (sha == want).then_some(sha)
    }
}

pub(crate) struct Opts {
    pub variants: Variants,
    pub dry_run: bool,
    pub threads: usize,
}

/// What a run changes, worked out before anything is touched.
#[derive(Default)]
struct Plan {
    slots: Vec<Slot>,
    /// Own files to delete (checked unchanged).
    removals: Vec<String>,
    /// Own files that should go but were edited: forgotten, left there.
    edited: Vec<String>,
    /// Own files to give another name: (from, to).
    renames: Vec<(String, String)>,
    /// Files to write: (slot, path).
    writes: Vec<(usize, String)>,
    /// Unregistered files that already hold what a slot needs.
    adopted: Vec<(String, Written)>,
}

/// What is there already.
struct Known {
    manifest: crate::manifest::Manifest,
    own: Registry,
    /// Every other computer's files.
    foreign: HashMap<String, Written>,
}

fn plan(
    dest: &Path,
    items: &[ExportItem],
    variants: Variants,
    known: &Known,
    own_part: &str,
    token: &CancelToken,
) -> Result<(Plan, ExportReport), String> {
    let Known { manifest, own, foreign } = known;
    let mut plan = Plan::default();
    let mut report = ExportReport::default();

    let archive: Vec<(String, String)> = manifest
        .entries
        .iter()
        .filter_map(|(hash, e)| Some((hash.clone(), target_stem(e.target_jpg_path.as_deref()?).to_string())))
        .collect();
    let retouched = retouch::find(dest, &archive, token)?;
    report.unmatched = retouched.unmatched;
    report.older = retouched.older;

    // What should be there, in the order given.
    let mut slot_of: HashMap<(String, String), usize> = HashMap::new();
    let mut missing: HashSet<&str> = HashSet::new();
    for item in items {
        token.check()?;
        let places: Vec<(String, String, Option<Adjust>)> = item
            .places
            .iter()
            .filter_map(|p| {
                let adjust = p.adjust.map(Adjust::clamped).filter(|a| !a.is_none());
                Some((sanitize_name(&p.folder)?, sanitize_name(&p.name)?, adjust))
            })
            .collect();
        if places.is_empty() {
            continue;
        }
        let stored = manifest.entries.get(&item.hash).and_then(|e| e.target_jpg_path.as_deref());
        let original = stored.and_then(|p| archive_file(dest, p)).filter(|f| f.is_file());
        let (src, src_sha, retouch) = match (retouched.by_photo.get(&item.hash), original) {
            (Some(r), _) => {
                report.retouched += 1;
                (r.path.clone(), r.sha.clone(), true)
            }
            (None, Some(file)) => (file, item.hash.clone(), false),
            (None, None) => {
                missing.insert(&item.hash);
                continue;
            }
        };
        let size = std::fs::metadata(&src).map(|m| m.len()).unwrap_or(0);
        for (category, stem, adjust) in places {
            for variant in variants.list() {
                let folder = folder_rel(&category, variant);
                let key = (folder.to_lowercase(), item.hash.clone());
                if slot_of.contains_key(&key) {
                    continue;
                }
                slot_of.insert(key, plan.slots.len());
                plan.slots.push(Slot {
                    folder,
                    photo: item.hash.clone(),
                    stem: stem.clone(),
                    variant,
                    src: src.clone(),
                    src_sha: src_sha.clone(),
                    size,
                    adjust: if retouch { None } else { adjust },
                });
            }
        }
    }
    report.missing = missing.len();
    let slots = &plan.slots;

    // Own files: each fills its slot if made the way it's made now, otherwise
    // it goes (unless edited since).
    let mut claim: Vec<Option<String>> = vec![None; slots.len()];
    let mut rels: Vec<&String> = own.files.keys().collect();
    rels.sort();
    for rel in rels {
        let w = &own.files[rel];
        match slot_of.get(&(parent_rel(rel).to_lowercase(), w.photo.clone())) {
            Some(&i) if claim[i].is_none() && slots[i].made_by(w) => claim[i] = Some(rel.clone()),
            _ => {
                token.check()?;
                match hash_file(&dest.join(rel).to_string_lossy()) {
                    Ok(sha) if sha == w.sha => plan.removals.push(rel.clone()),
                    Ok(_) => plan.edited.push(rel.clone()),
                    Err(e) => report.errors.push(e),
                }
            }
        }
    }
    report.changed = plan.edited.len();

    // Another computer's file fills a slot as it is; one that no longer
    // matches is counted, for that computer to update.
    let mut by_foreign = vec![false; slots.len()];
    for (rel, w) in foreign {
        let current = match slot_of.get(&(parent_rel(rel).to_lowercase(), w.photo.clone())) {
            Some(&i) if claim[i].is_none() => {
                by_foreign[i] = true;
                slots[i].made_by(w) && file_name(rel).eq_ignore_ascii_case(&candidate_name(&slots[i].stem, 0, EXT))
            }
            // A duplicate of an own file: that computer keeps its own too.
            Some(_) => true,
            None => false,
        };
        if !current && dest.join(rel).is_file() {
            report.foreign += 1;
        }
    }

    // Names in use per folder. Own files that go or get a name below free
    // theirs; this computer's leftover temp files don't count.
    let registered: HashSet<String> = own.files.keys().chain(foreign.keys()).map(|r| r.to_lowercase()).collect();
    let mut used: HashMap<String, HashSet<String>> = HashMap::new();
    for slot in slots {
        used.entry(slot.folder.to_lowercase()).or_insert_with(|| {
            std::fs::read_dir(dest.join(&slot.folder))
                .map(|d| {
                    d.flatten()
                        .map(|e| e.file_name().to_string_lossy().to_lowercase())
                        .filter(|n| !n.ends_with(own_part))
                        .collect()
                })
                .unwrap_or_default()
        });
    }
    for rel in &registered {
        if let Some(names) = used.get_mut(parent_rel(rel)) {
            names.insert(file_name(rel).to_string());
        }
    }
    for rel in plan.removals.iter().chain(claim.iter().flatten()) {
        if let Some(names) = used.get_mut(&parent_rel(rel).to_lowercase()) {
            names.remove(&file_name(rel).to_lowercase());
        }
    }

    // A name for every slot, in order: the one asked for, or `_1`, `_2`, ...
    // when another file has it.
    for (i, slot) in slots.iter().enumerate() {
        if by_foreign[i] {
            report.kept += 1;
            continue;
        }
        let names = used.entry(slot.folder.to_lowercase()).or_default();
        let mut n = 0;
        let (rel, adopt) = loop {
            let name = candidate_name(&slot.stem, n, EXT);
            let rel = format!("{}/{name}", slot.folder);
            if !taken(names, &name.to_lowercase()) {
                break (rel, None);
            }
            // A file nobody registered that holds just this: one a crash
            // kept out of the registry, or a copy made by hand.
            if claim[i].is_none() && !registered.contains(&rel.to_lowercase()) {
                if let Some(sha) = slot.held_by(&dest.join(&rel)) {
                    break (rel, Some(sha));
                }
            }
            n += 1;
        };
        names.insert(file_name(&rel).to_lowercase());
        match (&claim[i], adopt) {
            (Some(from), _) if *from == rel => report.kept += 1,
            (Some(from), _) => plan.renames.push((from.clone(), rel)),
            (None, Some(sha)) => {
                report.kept += 1;
                plan.adopted.push((rel, slot.written(sha)));
            }
            (None, None) => plan.writes.push((i, rel)),
        }
    }
    Ok((plan, report))
}

/// Rename own files, `(from, to)`. A target may be the current name of
/// another file in the list (the numbers moved), even in a cycle (two photos
/// swapped): those wait, and a cycle goes through a temporary name.
fn rename_all(
    dest: &Path,
    machine: &str,
    mut pending: Vec<(String, String)>,
    own: &mut Registry,
    errors: &mut Vec<String>,
) -> usize {
    let mut done = 0;
    let mut descending = true;
    while !pending.is_empty() {
        // Shifted up, the last file moves first; shifted down, the first.
        pending.sort_by(|a, b| if descending { b.1.cmp(&a.1) } else { a.1.cmp(&b.1) });
        descending = !descending;
        let before = pending.len();
        pending.retain(|(from, to)| {
            let dst = dest.join(to);
            match rename_new(&dest.join(from), &dst) {
                Ok(()) => {
                    if let Some(w) = own.files.remove(from) {
                        own.files.insert(to.clone(), w);
                    }
                    done += 1;
                }
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => return true,
                Err(e) => errors.push(format!("cannot rename {from}: {e}")),
            }
            false
        });
        if pending.len() < before {
            continue;
        }
        // Stuck. A target held by a file that isn't moving stays held.
        let moving: HashSet<String> = pending.iter().map(|(from, _)| from.to_lowercase()).collect();
        pending.retain(|(from, to)| {
            let waits = moving.contains(&to.to_lowercase());
            if !waits {
                errors.push(format!("cannot rename {from}: {to} exists"));
            }
            waits
        });
        // The rest is a cycle: one file steps aside.
        if let Some((from, to)) = pending.first_mut() {
            let aside = part_path(&dest.join(&*to), machine);
            match std::fs::rename(dest.join(&*from), &aside) {
                Ok(()) => {
                    let aside = rel_of(dest, &aside);
                    if let Some(w) = own.files.remove(&*from) {
                        own.files.insert(aside.clone(), w);
                    }
                    *from = aside;
                }
                Err(e) => {
                    errors.push(format!("cannot rename {from}: {e}"));
                    pending.remove(0);
                }
            }
        }
    }
    done
}

/// Delete this computer's temp files left in the category folders by an
/// interrupted run. What they were is made again.
fn remove_own_parts(dest: &Path, own_part: &str) {
    for category in std::fs::read_dir(dest.join(EXPORT_DIR)).into_iter().flatten().flatten() {
        for variant in [Variant::Full, Variant::Web] {
            for entry in std::fs::read_dir(category.path().join(variant.dir())).into_iter().flatten().flatten() {
                if entry.file_name().to_string_lossy().to_lowercase().ends_with(own_part) {
                    let _ = std::fs::remove_file(entry.path());
                }
            }
        }
    }
}

/// Shared by the threads writing files.
struct Writing<F> {
    own: Registry,
    report: ExportReport,
    done: usize,
    bytes_done: u64,
    since_save: usize,
    on_progress: F,
}

fn run(
    dest_dir: &str,
    machine: &str,
    items: &[ExportItem],
    opts: &Opts,
    token: &CancelToken,
    on_progress: impl FnMut(ExportProgress) + Send,
) -> Result<ExportReport, String> {
    let dest = Path::new(dest_dir);
    let own_part = format!(".{machine}{PART_SUFFIX}").to_lowercase();
    if !opts.dry_run {
        remove_own_parts(dest, &own_part);
    }
    let manifest = load_manifest(dest_dir)?;
    let own_file = own_path(dest_dir, "export", machine);
    let mut own: Registry = load_own(&own_file).unwrap_or_default();
    let mut foreign: HashMap<String, Written> = HashMap::new();
    for path in shard_files(dest_dir, "export-") {
        if path == own_file {
            continue;
        }
        if let Ok(reg) = read_json::<Registry>(&path) {
            foreign.extend(reg.files.into_iter().filter(|(rel, _)| safe_rel(rel)));
        }
    }
    // Own files gone from the disk (deleted by hand) are forgotten, and made
    // again if they're still wanted.
    own.files.retain(|rel, _| safe_rel(rel) && dest.join(rel).is_file());

    let known = Known { manifest, own, foreign };
    let (plan, mut report) = plan(dest, items, opts.variants, &known, &own_part, token)?;
    let mut own = known.own;
    if opts.dry_run {
        report.added = plan.writes.len();
        report.renamed = plan.renames.len();
        report.removed = plan.removals.len();
        return Ok(report);
    }

    let save = |own: &mut Registry| -> Result<(), String> {
        own.version = REGISTRY_VERSION;
        let json = serde_json::to_string_pretty(own).map_err(|e| format!("Cannot serialize export registry: {e}"))?;
        write_atomic(&own_file, json.as_bytes())
    };
    for rel in &plan.edited {
        own.files.remove(rel);
    }
    own.files.extend(plan.adopted);

    // Deletions and renames first: they free the names new files take.
    let mut emptied: HashSet<PathBuf> = HashSet::new();
    for rel in &plan.removals {
        if token.is_cancelled() {
            break;
        }
        let file = dest.join(rel);
        match std::fs::remove_file(&file) {
            Ok(()) => {
                report.removed += 1;
                own.files.remove(rel);
                emptied.extend(file.parent().map(Path::to_path_buf));
            }
            Err(e) => report.errors.push(format!("cannot delete {rel}: {e}")),
        }
    }
    // Folders left empty (`web/`, then the category's).
    for dir in emptied {
        if std::fs::remove_dir(&dir).is_ok() {
            if let Some(up) = dir.parent() {
                let _ = std::fs::remove_dir(up);
            }
        }
    }
    if token.is_cancelled() {
        report.cancelled = true;
        save(&mut own)?;
        return Ok(report);
    }
    report.renamed = rename_all(dest, machine, plan.renames, &mut own, &mut report.errors);
    save(&mut own)?;

    // Writes, a photo at a time (its web version is made once for all its
    // categories), on several threads.
    let slots = &plan.slots;
    let mut groups: Vec<Vec<(usize, String)>> = Vec::new();
    let mut group_of: HashMap<&str, usize> = HashMap::new();
    for (i, rel) in plan.writes {
        let g = *group_of.entry(slots[i].photo.as_str()).or_insert_with(|| {
            groups.push(Vec::new());
            groups.len() - 1
        });
        groups[g].push((i, rel));
    }
    let total: usize = groups.iter().map(Vec::len).sum();
    let bytes_total: u64 = groups.iter().flatten().map(|(i, _)| slots[*i].size).sum();
    let progress = |done: usize, bytes_done: u64, current: &str| ExportProgress {
        job_id: String::new(),
        done,
        total,
        bytes_done,
        bytes_total,
        current: current.to_string(),
    };
    let state = Mutex::new(Writing { own, report, done: 0, bytes_done: 0, since_save: 0, on_progress });
    let lock = || state.lock().unwrap_or_else(|e| e.into_inner());
    {
        let mut s = lock();
        (s.on_progress)(progress(0, 0, ""));
    }
    let moved = |n: u64, rel: &str| {
        let mut s = lock();
        s.bytes_done += n;
        let p = progress(s.done, s.bytes_done, rel);
        (s.on_progress)(p);
    };
    let write_photo = |group: &Vec<(usize, String)>| {
        // Made once per recipe: categories with the same correction share it.
        let mut rendered: HashMap<String, Result<Vec<u8>, String>> = HashMap::new();
        for (i, rel) in group {
            if token.is_cancelled() {
                return;
            }
            let slot = &slots[*i];
            let dst = dest.join(rel);
            let result = (|| -> Result<String, String> {
                if let Some(dir) = dst.parent() {
                    std::fs::create_dir_all(dir).map_err(|e| format!("cannot create {}: {e}", rel_of(dest, dir)))?;
                }
                if dst.exists() {
                    return Err(format!("{rel} already exists"));
                }
                if slot.copies() {
                    let mut on_chunk = |n: u64| {
                        token.check()?;
                        moved(n, rel);
                        Ok(())
                    };
                    let chunk: OnChunk = &mut on_chunk;
                    copy_verified(&slot.src, &dst, machine, chunk)
                } else {
                    let bytes = rendered
                        .entry(slot.recipe())
                        .or_insert_with(|| slot.render())
                        .as_ref()
                        .map_err(Clone::clone)?;
                    token.check()?;
                    let sha = write_verified(bytes, &dst, machine)?;
                    moved(slot.size, rel);
                    Ok(sha)
                }
            })();
            let mut s = lock();
            match result {
                Ok(sha) => {
                    s.report.added += 1;
                    s.own.files.insert(rel.clone(), slot.written(sha));
                    s.since_save += 1;
                    if s.since_save >= SAVE_EVERY {
                        s.since_save = 0;
                        if let Err(e) = save(&mut s.own) {
                            s.report.errors.push(e);
                        }
                    }
                }
                Err(_) if token.is_cancelled() => return,
                Err(e) => s.report.errors.push(e),
            }
            s.done += 1;
            let p = progress(s.done, s.bytes_done, rel);
            (s.on_progress)(p);
        }
    };
    rayon::ThreadPoolBuilder::new()
        .num_threads(opts.threads.max(1))
        .build()
        .map_err(|e| format!("cannot start export threads: {e}"))?
        .install(|| groups.par_iter().for_each(write_photo));

    let Writing { mut own, mut report, .. } = state.into_inner().unwrap_or_else(|e| e.into_inner());
    report.cancelled = token.is_cancelled();
    save(&mut own)?;
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    const FULL: Variants = Variants { full: true, web: false };
    const BOTH: Variants = Variants { full: true, web: true };

    /// A small JPEG, different for every `seed`.
    fn jpeg(seed: u8) -> Vec<u8> {
        let img = image::RgbImage::from_pixel(64, 48, image::Rgb([seed, 255 - seed, seed / 2]));
        crate::imaging::encode(&img, 90, &[]).unwrap()
    }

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
        fn archive(&self, photos: &[(&str, &[u8])]) -> Vec<String> {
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

        fn go(&self, machine: &str, items: &[(&str, &[(&str, &str)])], variants: Variants, dry_run: bool) -> ExportReport {
            let items: Vec<ExportItem> = items
                .iter()
                .map(|(h, places)| ExportItem {
                    hash: h.to_string(),
                    places: places.iter().map(|(f, n)| Place { folder: f.to_string(), name: n.to_string(), adjust: None }).collect(),
                })
                .collect();
            self.go_items(machine, &items, variants, dry_run)
        }

        fn go_items(&self, machine: &str, items: &[ExportItem], variants: Variants, dry_run: bool) -> ExportReport {
            let opts = Opts { variants, dry_run, threads: 2 };
            run(&self.s(), machine, items, &opts, &CancelToken::default(), |_| {}).unwrap()
        }

        fn has(&self, rel: &str) -> bool {
            self.dir.join(rel).is_file()
        }

        fn read(&self, rel: &str) -> Vec<u8> {
            std::fs::read(self.dir.join(rel)).unwrap()
        }

        fn names(&self, folder: &str) -> Vec<String> {
            let mut names: Vec<String> = std::fs::read_dir(self.dir.join(folder))
                .unwrap()
                .flatten()
                .map(|e| e.file_name().to_string_lossy().to_string())
                .collect();
            names.sort();
            names
        }
    }

    impl Drop for Dest {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    #[test]
    fn both_versions_under_the_given_names_and_a_rerun_does_nothing() {
        let d = Dest::new("both");
        let (one, two) = (jpeg(10), jpeg(200));
        let h = d.archive(&[("jpg/DSC1.JPG", &one), ("unique/jpg/Ania.JPG", &two)]);
        let items: &[(&str, &[(&str, &str)])] = &[
            (&h[0], &[("Jan Kowalski", "Kowalski_001"), ("Partnerzy", "Partnerzy_001")]),
            (&h[1], &[("Partnerzy", "Partnerzy_002")]),
        ];
        let r = d.go("m", items, BOTH, false);
        assert_eq!((r.added, r.kept, r.removed, r.missing, r.errors.len()), (6, 0, 0, 0, 0), "{r:?}");
        assert_eq!(d.read("export/Jan Kowalski/full/Kowalski_001.jpg"), one);
        assert_eq!(d.read("export/Partnerzy/full/Partnerzy_002.jpg"), two);
        let web = image::load_from_memory(&d.read("export/Partnerzy/web/Partnerzy_001.jpg")).unwrap();
        assert_eq!((web.width(), web.height()), (64, 48));
        let again = d.go("m", items, BOTH, false);
        assert_eq!((again.added, again.renamed, again.kept, again.removed), (0, 0, 6, 0));
    }

    #[test]
    fn dry_run_writes_nothing() {
        let d = Dest::new("dry");
        let h = d.archive(&[("jpg/DSC1.JPG", b"one")]);
        let r = d.go("m", &[(&h[0], &[("Grupowe", "Grupowe_001")])], FULL, true);
        assert_eq!(r.added, 1);
        assert!(!d.dir.join("export").exists());
        assert!(!d.dir.join(".fotocull/export-m.json").exists());
    }

    #[test]
    fn new_numbers_only_rename_files() {
        let d = Dest::new("shift");
        let photos: Vec<Vec<u8>> = (0..4).map(|i| jpeg(i * 50)).collect();
        let h = d.archive(&[("jpg/A.JPG", &photos[0]), ("jpg/B.JPG", &photos[1]), ("jpg/C.JPG", &photos[2]), ("jpg/D.JPG", &photos[3])]);
        d.go("m", &[(&h[0], &[("G", "G_001")]), (&h[1], &[("G", "G_002")]), (&h[2], &[("G", "G_003")])], BOTH, false);
        let web_c = d.read("export/G/web/G_003.jpg");
        // D was taken earlier than the rest: everything moves up one.
        let r = d.go(
            "m",
            &[(&h[3], &[("G", "G_001")]), (&h[0], &[("G", "G_002")]), (&h[1], &[("G", "G_003")]), (&h[2], &[("G", "G_004")])],
            BOTH,
            false,
        );
        assert_eq!((r.added, r.renamed, r.removed, r.errors.len()), (2, 6, 0, 0), "{r:?}");
        assert_eq!(d.read("export/G/full/G_001.jpg"), photos[3]);
        assert_eq!(d.read("export/G/full/G_004.jpg"), photos[2]);
        assert_eq!(d.read("export/G/web/G_004.jpg"), web_c, "moved, not made again");
        assert_eq!(d.names("export/G/web"), ["G_001.jpg", "G_002.jpg", "G_003.jpg", "G_004.jpg"]);
    }

    #[cfg(unix)]
    #[test]
    fn rename_replaces_nothing_the_exists_check_misses() {
        let d = Dest::new("rename-new");
        std::fs::write(d.dir.join("a.jpg"), b"ours").unwrap();
        // A broken link: `exists()` says no, a plain rename replaces it.
        std::os::unix::fs::symlink("gone", d.dir.join("b.jpg")).unwrap();
        let mut errors = Vec::new();
        let renames = vec![("a.jpg".to_string(), "b.jpg".to_string())];
        assert_eq!(rename_all(&d.dir, "test", renames, &mut Registry::default(), &mut errors), 0);
        assert_eq!(errors, ["cannot rename a.jpg: b.jpg exists"]);
        assert_eq!(std::fs::read(d.dir.join("a.jpg")).unwrap(), b"ours");
        assert!(d.dir.join("b.jpg").symlink_metadata().unwrap().is_symlink());
    }

    #[test]
    fn swapped_numbers_go_through_a_temporary_name() {
        let d = Dest::new("swap");
        let h = d.archive(&[("jpg/A.JPG", b"a"), ("jpg/B.JPG", b"b"), ("jpg/C.JPG", b"c")]);
        d.go("m", &[(&h[0], &[("G", "G_1")]), (&h[1], &[("G", "G_2")]), (&h[2], &[("G", "G_3")])], FULL, false);
        let r = d.go("m", &[(&h[0], &[("G", "G_3")]), (&h[1], &[("G", "G_1")]), (&h[2], &[("G", "G_2")])], FULL, false);
        assert_eq!((r.added, r.renamed, r.errors.len()), (0, 3, 0), "{r:?}");
        assert_eq!(d.read("export/G/full/G_1.jpg"), b"b");
        assert_eq!(d.read("export/G/full/G_2.jpg"), b"c");
        assert_eq!(d.read("export/G/full/G_3.jpg"), b"a");
        assert_eq!(d.names("export/G/full").len(), 3);
        let again = d.go("m", &[(&h[0], &[("G", "G_3")]), (&h[1], &[("G", "G_1")]), (&h[2], &[("G", "G_2")])], FULL, false);
        assert_eq!((again.renamed, again.kept), (0, 3));
    }

    #[test]
    fn files_from_the_first_version_get_the_new_names() {
        let d = Dest::new("legacy");
        let h = d.archive(&[("jpg/DSC1.JPG", b"one")]);
        std::fs::create_dir_all(d.dir.join("export/G/full")).unwrap();
        std::fs::write(d.dir.join("export/G/full/DSC1.JPG"), "one").unwrap();
        let reg = format!(r#"{{"version":1,"files":{{"export/G/full/DSC1.JPG":{{"photo":"{0}","sha":"{0}"}}}}}}"#, h[0]);
        std::fs::write(d.dir.join(".fotocull/export-m.json"), reg).unwrap();
        let r = d.go("m", &[(&h[0], &[("G", "G_001")])], FULL, false);
        assert_eq!((r.added, r.renamed), (0, 1));
        assert_eq!(d.names("export/G/full"), ["G_001.jpg"]);
    }

    #[test]
    fn turning_web_off_removes_web_files_and_their_folder() {
        let d = Dest::new("weboff");
        let h = d.archive(&[("jpg/DSC1.JPG", &jpeg(1))]);
        d.go("m", &[(&h[0], &[("G", "G_001")])], BOTH, false);
        let r = d.go("m", &[(&h[0], &[("G", "G_001")])], FULL, false);
        assert_eq!((r.removed, r.kept), (1, 1));
        assert!(!d.dir.join("export/G/web").exists());
        assert!(d.has("export/G/full/G_001.jpg"));
    }

    #[test]
    fn a_new_recipe_makes_the_web_version_again() {
        let d = Dest::new("recipe");
        let h = d.archive(&[("jpg/DSC1.JPG", &jpeg(1))]);
        d.go("m", &[(&h[0], &[("G", "G_001")])], BOTH, false);
        let path = d.dir.join(".fotocull/export-m.json");
        let reg = std::fs::read_to_string(&path).unwrap().replace(web::RECIPE, "web-old");
        std::fs::write(&path, reg).unwrap();
        let r = d.go("m", &[(&h[0], &[("G", "G_001")])], BOTH, false);
        assert_eq!((r.removed, r.added, r.kept), (1, 1, 1), "{r:?}");
        assert_eq!(d.names("export/G/web"), ["G_001.jpg"]);
    }

    #[test]
    fn a_correction_makes_both_versions_and_a_change_makes_them_again() {
        let d = Dest::new("adjust");
        let h = d.archive(&[("jpg/DSC1.JPG", &jpeg(1))]);
        let item = |folder: &str, adjust: Option<Adjust>| ExportItem {
            hash: h[0].clone(),
            places: vec![Place { folder: folder.into(), name: format!("{folder}_001"), adjust }],
        };
        let warm = Adjust { ev: 0.3, temp: 20.0, angle: 2.0, ..Default::default() };
        let r = d.go_items("m", &[item("A", Some(warm)), item("B", None)], BOTH, false);
        assert_eq!(r.added, 4, "{r:?}");
        let original = std::fs::read(d.dir.join("jpg/DSC1.JPG")).unwrap();
        let full_a = std::fs::read(d.dir.join("export/A/full/A_001.jpg")).unwrap();
        let full_b = std::fs::read(d.dir.join("export/B/full/B_001.jpg")).unwrap();
        // B is a copy; A is made again, a little smaller from straightening.
        assert_eq!(full_b, original);
        assert_ne!(full_a, original);
        let (w, _) = crate::imaging::size(&full_a).unwrap();
        assert!(w < crate::imaging::size(&original).unwrap().0);

        // Unchanged: nothing to do. A new correction for A: only A's files.
        let r = d.go_items("m", &[item("A", Some(warm)), item("B", None)], BOTH, true);
        assert_eq!((r.added, r.removed, r.kept), (0, 0, 4), "{r:?}");
        let cooler = Adjust { temp: -10.0, ..warm };
        let r = d.go_items("m", &[item("A", Some(cooler)), item("B", None)], BOTH, false);
        assert_eq!((r.added, r.removed, r.kept), (2, 2, 2), "{r:?}");
        // A correction of nothing at all is no correction: A becomes a copy again.
        let r = d.go_items("m", &[item("A", Some(Adjust::default())), item("B", None)], FULL, false);
        assert_eq!(std::fs::read(d.dir.join("export/A/full/A_001.jpg")).unwrap(), original, "{r:?}");
    }

    #[test]
    fn a_retouched_version_is_used_as_it_is() {
        let d = Dest::new("adjust-retouch");
        let h = d.archive(&[("jpg/DSC1.JPG", &jpeg(1))]);
        std::fs::create_dir_all(d.dir.join("retouched")).unwrap();
        std::fs::write(d.dir.join("retouched/DSC1.jpg"), jpeg(2)).unwrap();
        let item = ExportItem {
            hash: h[0].clone(),
            places: vec![Place { folder: "A".into(), name: "A_001".into(), adjust: Some(Adjust { ev: 1.0, ..Default::default() }) }],
        };
        let r = d.go_items("m", &[item], FULL, false);
        assert_eq!(r.retouched, 1);
        assert_eq!(std::fs::read(d.dir.join("export/A/full/A_001.jpg")).unwrap(), jpeg(2));
    }

    #[test]
    fn removed_label_deletes_own_file_only() {
        let d = Dest::new("remove");
        let h = d.archive(&[("jpg/DSC1.JPG", b"one"), ("jpg/DSC2.JPG", b"two")]);
        d.go("m", &[(&h[0], &[("Grupowe", "G_1")]), (&h[1], &[("Grupowe", "G_2")])], FULL, false);
        // Someone's own file in the folder, and one of ours edited since.
        std::fs::write(d.dir.join("export/Grupowe/full/notes.txt"), "mine").unwrap();
        std::fs::write(d.dir.join("export/Grupowe/full/G_2.jpg"), "retouched").unwrap();
        let r = d.go("m", &[], FULL, false);
        assert_eq!((r.removed, r.changed), (1, 1));
        assert!(!d.has("export/Grupowe/full/G_1.jpg"));
        assert!(d.has("export/Grupowe/full/G_2.jpg"));
        assert!(d.has("export/Grupowe/full/notes.txt"));
    }

    #[test]
    fn renamed_category_moves_files_and_drops_the_empty_folder() {
        let d = Dest::new("rename");
        let h = d.archive(&[("jpg/DSC1.JPG", b"one")]);
        d.go("m", &[(&h[0], &[("Kowalski", "Kowalski_001")])], FULL, false);
        let r = d.go("m", &[(&h[0], &[("Jan Kowalski", "Kowalski_001")])], FULL, false);
        assert_eq!((r.added, r.removed), (1, 1));
        assert!(d.has("export/Jan Kowalski/full/Kowalski_001.jpg"));
        assert!(!d.dir.join("export/Kowalski").exists());
    }

    #[test]
    fn other_computers_files_are_neither_made_again_nor_deleted() {
        let d = Dest::new("foreign");
        let h = d.archive(&[("jpg/DSC1.JPG", b"one"), ("jpg/DSC2.JPG", b"two")]);
        d.go("a", &[(&h[0], &[("G", "G_1")]), (&h[1], &[("G", "G_2")])], FULL, false);
        let r = d.go("b", &[(&h[0], &[("G", "G_1")])], FULL, false);
        assert_eq!((r.added, r.kept, r.removed, r.foreign), (0, 1, 0, 1));
        assert!(d.has("export/G/full/G_2.jpg"), "a's file stays for a to remove");
        // b numbers differently: a's file stays, counted as out of date.
        let r = d.go("b", &[(&h[0], &[("G", "G_9")])], FULL, false);
        assert_eq!((r.added, r.kept, r.foreign), (0, 1, 2));
    }

    #[test]
    fn name_clash_gets_a_suffix_and_an_identical_file_is_taken_in() {
        let d = Dest::new("clash");
        let web_one = jpeg(7);
        let h = d.archive(&[("jpg/DSC1.JPG", b"card one"), ("unique/jpg/DSC1.JPG", b"card two"), ("jpg/W.JPG", &web_one)]);
        // Copies made before, in no registry: one the same, one not.
        std::fs::create_dir_all(d.dir.join("export/G/full")).unwrap();
        std::fs::write(d.dir.join("export/G/full/G_1.jpg"), "card one").unwrap();
        std::fs::write(d.dir.join("export/G/full/G_2.jpg"), "something else").unwrap();
        std::fs::create_dir_all(d.dir.join("export/W/web")).unwrap();
        std::fs::write(d.dir.join("export/W/web/W_1.jpg"), web::render(&web_one, None).unwrap()).unwrap();
        let items: &[(&str, &[(&str, &str)])] = &[(&h[0], &[("G", "G_1")]), (&h[1], &[("G", "G_2")]), (&h[2], &[("W", "W_1")])];
        let r = d.go("m", items, Variants { full: true, web: false }, false);
        assert_eq!((r.added, r.kept), (2, 1), "{r:?}");
        assert_eq!(d.read("export/G/full/G_2_1.jpg"), b"card two");
        let r = d.go("m", &[(&h[2], &[("W", "W_1")])], Variants { full: false, web: true }, false);
        assert_eq!((r.added, r.kept), (0, 1), "same web version taken in");
    }

    #[test]
    fn photos_missing_from_the_archive_are_counted() {
        let d = Dest::new("missing");
        let h = d.archive(&[("jpg/DSC1.JPG", b"one")]);
        std::fs::remove_file(d.dir.join("jpg/DSC1.JPG")).unwrap();
        let r = d.go("m", &[(&h[0], &[("G", "G_1")]), ("not-copied", &[("G", "G_2")])], FULL, false);
        assert_eq!((r.added, r.missing), (0, 2));
    }

    #[test]
    fn cancel_leaves_no_part_files_and_keeps_what_was_done() {
        let d = Dest::new("cancel");
        let h = d.archive(&[("jpg/A.JPG", b"a"), ("jpg/B.JPG", b"b"), ("jpg/C.JPG", b"c")]);
        let items: Vec<ExportItem> = h
            .iter()
            .enumerate()
            .map(|(i, h)| ExportItem { hash: h.clone(), places: vec![Place { folder: "G".into(), name: format!("G_{i}"), adjust: None }] })
            .collect();
        let token = CancelToken::default();
        let opts = Opts { variants: FULL, dry_run: false, threads: 1 };
        let r = run(&d.s(), "m", &items, &opts, &token, |p| {
            if p.done == 1 {
                token.cancel();
            }
        })
        .unwrap();
        assert!(r.cancelled);
        assert_eq!(r.added, 1);
        assert_eq!(d.names("export/G/full").len(), 1);
        let reg: Registry = read_json(&d.dir.join(".fotocull/export-m.json")).unwrap();
        assert_eq!(reg.files.len(), 1);
    }

    #[test]
    fn leftover_temp_files_are_cleared_and_do_not_take_names() {
        let d = Dest::new("parts");
        let h = d.archive(&[("jpg/A.JPG", b"a")]);
        std::fs::create_dir_all(d.dir.join("export/G/full")).unwrap();
        std::fs::write(d.dir.join("export/G/full/G_1.jpg.m.fotocull-part"), "half").unwrap();
        std::fs::write(d.dir.join("export/G/full/G_9.jpg.other.fotocull-part"), "theirs").unwrap();
        let r = d.go("m", &[(&h[0], &[("G", "G_1")])], FULL, false);
        assert_eq!(r.added, 1);
        assert_eq!(d.names("export/G/full"), ["G_1.jpg", "G_9.jpg.other.fotocull-part"]);
    }

    #[test]
    fn a_retouched_version_replaces_the_original_until_it_goes() {
        let d = Dest::new("retouch");
        let (original, retouched, again) = (jpeg(10), jpeg(90), jpeg(170));
        let h = d.archive(&[("jpg/DSC1.JPG", &original)]);
        let items: &[(&str, &[(&str, &str)])] = &[(&h[0], &[("G", "G_001")])];
        d.go("m", items, BOTH, false);
        std::fs::create_dir_all(d.dir.join("retouched")).unwrap();
        std::fs::write(d.dir.join("retouched/DSC1-final.jpg"), &retouched).unwrap();
        std::fs::write(d.dir.join("retouched/Kowalski_001.jpg"), &retouched).unwrap();
        let r = d.go("m", items, BOTH, false);
        assert_eq!((r.retouched, r.removed, r.added), (1, 2, 2), "{r:?}");
        assert_eq!(r.unmatched, ["Kowalski_001.jpg"]);
        assert_eq!(d.read("export/G/full/G_001.jpg"), retouched);
        let web = image::load_from_memory(&d.read("export/G/web/G_001.jpg")).unwrap().to_rgb8();
        assert!(web.get_pixel(5, 5)[0] > 60, "made from the retouched version");
        // Saved again from the editor: replaced once more.
        std::fs::write(d.dir.join("retouched/DSC1-final.jpg"), &again).unwrap();
        let r = d.go("m", items, FULL, false);
        assert_eq!((r.removed, r.added), (2, 1), "{r:?}");
        assert_eq!(d.read("export/G/full/G_001.jpg"), again);
        // Gone from retouched/: back to the original.
        std::fs::remove_dir_all(d.dir.join("retouched")).unwrap();
        let r = d.go("m", items, FULL, false);
        assert_eq!((r.retouched, r.removed, r.added), (0, 1, 1));
        assert_eq!(d.read("export/G/full/G_001.jpg"), original);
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
        let h = d.archive(&[("jpg/DSC1.JPG", b"one")]);
        let list = archive_photos(&d.s(), &HashSet::new()).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!((list[0].hash.as_str(), list[0].jpg.as_deref(), list[0].present), (h[0].as_str(), Some("jpg/DSC1.JPG"), true));
    }
}
