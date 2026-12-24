use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// Manifest entry: what was copied and where. The map key is the SHA-256 of the
/// photo's identity file: its JPG, or its ARW when there is no JPG (identity by
/// content, not by name).
#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ManifestEntry {
    pub original_name: String,
    pub target_name: String,
    /// Absent for ARW-only photos.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub target_jpg_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub target_arw_path: Option<String>,
    /// SHA-256 of the copied ARW, so the photo is recognised by either file.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub arw_hash: Option<String>,
    pub renamed: bool,
    pub date: String,
}

/// Manifest entry for a video clip. Keyed by the SHA-256 of the MP4 file.
#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct VideoEntry {
    pub original_name: String,
    pub target_name: String,
    pub target_path: String,
    pub renamed: bool,
    pub date: String,
}

/// Contents of one manifest file. Each computer writes its own
/// `.fotocull/manifest-<machine>.json`; readers merge them all (plus the
/// single `manifest.json` of versions before 1.4).
#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    /// 2: target paths relative to the destination, with `/`. 1: absolute.
    #[serde(default)]
    pub version: u32,
    /// Identity hash (JPG, else ARW) → entry.
    #[serde(default)]
    pub entries: HashMap<String, ManifestEntry>,
    /// MP4 hash → entry. Videos are deduped independently of photos.
    #[serde(default)]
    pub videos: HashMap<String, VideoEntry>,
}

const VERSION: u32 = 2;

/// The app's own records in a destination.
pub const META_DIR: &str = ".fotocull";

/// Where copies go in a destination (`unique/` has its own `jpg`, `raw` and
/// `video`).
pub const COPY_DIRS: [&str; 4] = ["jpg", "raw", "video", "unique"];

fn meta_dir(dest_dir: &str) -> PathBuf {
    Path::new(dest_dir).join(META_DIR)
}

fn own_path(dest_dir: &str, machine: &str) -> PathBuf {
    meta_dir(dest_dir).join(format!("manifest-{machine}.json"))
}

/// Files in `.fotocull/` named `<prefix>*.json`, sorted. Picks up every
/// computer's file and the conflict copies a sync client may leave
/// (`manifest-x (1).json`).
pub fn shard_files(dest_dir: &str, prefix: &str) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(meta_dir(dest_dir)) else {
        return Vec::new();
    };
    let mut files: Vec<PathBuf> = entries
        .flatten()
        .filter(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            name.starts_with(prefix) && name.ends_with(".json")
        })
        .map(|e| e.path())
        .collect();
    files.sort();
    files
}

fn read_manifest(path: &Path) -> Result<Manifest, String> {
    let data = std::fs::read_to_string(path)
        .map_err(|e| format!("Cannot read {}: {e}", path.display()))?;
    serde_json::from_str(&data).map_err(|e| format!("Corrupted manifest {}: {e}", path.display()))
}

/// Every computer's manifest of the destination, merged. A missing folder
/// means an empty manifest (nothing is created until the first copy). When two
/// computers copied the same photo, the earlier copy is the one listed.
pub fn load_manifest(dest_dir: &str) -> Result<Manifest, String> {
    Ok(load_with_targets(dest_dir)?.0)
}

/// The merged manifest, and every target path any file names (both copies of
/// a photo two computers copied at once are on disk).
fn load_with_targets(dest_dir: &str) -> Result<(Manifest, HashSet<String>), String> {
    let mut all = Manifest::default();
    let mut taken = HashSet::new();
    for path in shard_files(dest_dir, "manifest") {
        let shard = read_manifest(&path)?;
        let photos = shard.entries.values();
        let targets = photos
            .flat_map(|e| [e.target_jpg_path.as_deref(), e.target_arw_path.as_deref()])
            .flatten()
            .chain(shard.videos.values().map(|v| v.target_path.as_str()));
        taken.extend(targets.map(target_key));
        for (hash, entry) in shard.entries {
            match all.entries.get(&hash) {
                Some(have) if !better(&entry, have) => {}
                _ => {
                    all.entries.insert(hash, entry);
                }
            }
        }
        for (hash, entry) in shard.videos {
            match all.videos.get(&hash) {
                Some(have) if have.date <= entry.date => {}
                _ => {
                    all.videos.insert(hash, entry);
                }
            }
        }
    }
    Ok((all, taken))
}

/// Which record of a photo listed in two files counts: one with its ARW added
/// later beats one without, otherwise the earlier copy.
fn better(new: &ManifestEntry, have: &ManifestEntry) -> bool {
    match (new.target_arw_path.is_some(), have.target_arw_path.is_some()) {
        (true, false) => true,
        (false, true) => false,
        _ => new.date < have.date,
    }
}

/// The file name of a stored target path without its extension, as written
/// (`unique/jpg/Ania_1.JPG` → `Ania_1`).
pub fn target_stem(stored: &str) -> &str {
    let file = stored.rsplit(['/', '\\']).next().unwrap_or(stored);
    file.rsplit_once('.').map_or(file, |(stem, _)| stem)
}

/// Write `bytes` to `path` atomically: a temp file next to it, flushed, then
/// renamed over. A crash, power cut or yanked drive can't leave half a file.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or_else(|| "Invalid path".to_string())?;
    std::fs::create_dir_all(dir)
        .map_err(|e| format!("Cannot create {}: {e}", dir.display()))?;
    let mut tmp_name = path.file_name().unwrap_or_default().to_os_string();
    tmp_name.push(".tmp");
    let tmp = dir.join(tmp_name);
    let mut file =
        std::fs::File::create(&tmp).map_err(|e| format!("Cannot write {}: {e}", tmp.display()))?;
    std::io::Write::write_all(&mut file, bytes)
        .map_err(|e| format!("Cannot write {}: {e}", tmp.display()))?;
    file.sync_all()
        .map_err(|e| format!("Cannot flush {}: {e}", tmp.display()))?;
    drop(file);
    std::fs::rename(&tmp, path).map_err(|e| format!("Cannot save {}: {e}", path.display()))
}

/// A target path as the manifest compares it: relative to the destination,
/// `/`-separated, lowercase. Absolute paths of older versions keep their last
/// folders (`unique/jpg/Ania.JPG`), which is all that matters.
pub fn target_key(stored: &str) -> String {
    target_tail(stored).to_lowercase()
}

/// A stored target path relative to the destination, as written: the file and
/// its `[unique/]jpg|raw|video` folders (`E:\\Photos\\jpg\\A.JPG` → `jpg/A.JPG`).
/// Nothing else of the stored path is kept, so it can't point out of the
/// destination (a file name `..` aside, which callers refuse).
pub fn target_tail(stored: &str) -> String {
    let parts: Vec<&str> = stored.split(['/', '\\']).filter(|p| !p.is_empty()).collect();
    let mut tail: Vec<&str> = Vec::new();
    if let Some((file, rest)) = parts.split_last() {
        tail.push(file);
        if let Some((kind, rest)) = rest.split_last() {
            if matches!(kind.to_lowercase().as_str(), "jpg" | "raw" | "video") {
                tail.push(kind);
                if rest.last().is_some_and(|u| u.eq_ignore_ascii_case("unique")) {
                    tail.push("unique");
                }
            }
        }
    }
    tail.reverse();
    tail.join("/")
}

/// The destination's manifests as one copy run uses them: every computer's
/// entries to skip what was copied anywhere and to avoid target names in use,
/// and this computer's own file, the only one it writes.
pub struct Book {
    dest_dir: String,
    machine: String,
    all: Manifest,
    own: Manifest,
    taken: HashSet<String>,
}

impl Book {
    pub fn open(dest_dir: &str, machine: &str) -> Result<Self, String> {
        let (all, taken) = load_with_targets(dest_dir)?;
        let own_file = own_path(dest_dir, machine);
        let own = if own_file.exists() { read_manifest(&own_file)? } else { Manifest::default() };
        Ok(Book { dest_dir: dest_dir.to_string(), machine: machine.to_string(), all, own, taken })
    }

    pub fn machine(&self) -> &str {
        &self.machine
    }

    pub fn photo(&self, hash: &str) -> Option<&ManifestEntry> {
        self.all.entries.get(hash)
    }

    pub fn has_video(&self, hash: &str) -> bool {
        self.all.videos.contains_key(hash)
    }

    /// Another copy (from any computer) already uses this target path.
    pub fn is_taken(&self, rel: &str) -> bool {
        self.taken.contains(&target_key(rel))
    }

    /// The path stored for a file written under the destination.
    pub fn rel(&self, file: &Path) -> String {
        let rel = file.strip_prefix(&self.dest_dir).unwrap_or(file);
        rel.components()
            .map(|c| c.as_os_str().to_string_lossy())
            .collect::<Vec<_>>()
            .join("/")
    }

    pub fn add_photo(&mut self, hash: String, entry: ManifestEntry) -> Result<(), String> {
        for t in [&entry.target_jpg_path, &entry.target_arw_path].into_iter().flatten() {
            self.taken.insert(target_key(t));
        }
        self.own.entries.insert(hash.clone(), entry.clone());
        self.all.entries.insert(hash, entry);
        self.save()
    }

    pub fn add_video(&mut self, hash: String, entry: VideoEntry) -> Result<(), String> {
        self.taken.insert(target_key(&entry.target_path));
        self.own.videos.insert(hash.clone(), entry.clone());
        self.all.videos.insert(hash, entry);
        self.save()
    }

    fn save(&mut self) -> Result<(), String> {
        self.own.version = VERSION;
        let json = serde_json::to_string_pretty(&self.own)
            .map_err(|e| format!("Cannot serialize manifest: {e}"))?;
        write_atomic(&own_path(&self.dest_dir, &self.machine), json.as_bytes())
    }
}

/// SHA-256 of a file's contents (hex). Reads in a stream, so large files are fine.
pub fn hash_file(path: &str) -> Result<String, String> {
    hash_file_with(path, &mut |_| Ok(()))
}

/// `hash_file` that reports each chunk's size; an error (cancel) stops it.
pub fn hash_file_with(path: &str, on_chunk: &mut dyn FnMut(u64) -> Result<(), String>) -> Result<String, String> {
    let mut file =
        std::fs::File::open(path).map_err(|e| format!("Cannot open {path}: {e}"))?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1024 * 1024];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("Read error {path}: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        on_chunk(n as u64)?;
    }
    Ok(format!("{:x}", hasher.finalize()))
}

/// Command: distinct target names previously assigned to renamed photos in this
/// destination's manifest. Feeds the rename autocomplete so recurring names
/// (people, sessions) come back as suggestions. Sorted, deduplicated.
#[tauri::command]
pub fn renamed_targets(dest_dir: String) -> Result<Vec<String>, String> {
    let manifest = load_manifest(&dest_dir)?;
    let mut set: std::collections::BTreeSet<String> = std::collections::BTreeSet::new();
    for entry in manifest.entries.values() {
        if entry.renamed && !entry.target_name.is_empty() {
            set.insert(entry.target_name.clone());
        }
    }
    // Video rename history feeds the same autocomplete pool.
    for entry in manifest.videos.values() {
        if entry.renamed && !entry.target_name.is_empty() {
            set.insert(entry.target_name.clone());
        }
    }
    Ok(set.into_iter().collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn target_key_normalises_old_and_new_paths() {
        assert_eq!(target_key("unique/jpg/Ania.JPG"), "unique/jpg/ania.jpg");
        assert_eq!(target_key(r"E:\Photos\unique\raw\Ania_1.ARW"), "unique/raw/ania_1.arw");
        assert_eq!(target_key("/mnt/d/Photos/jpg/DSC1.JPG"), "jpg/dsc1.jpg");
        assert_eq!(target_key("/srv/video/C0001.MP4"), "video/c0001.mp4");
        assert_eq!(target_tail(r"E:\Photos\unique\jpg\Ania_1.JPG"), "unique/jpg/Ania_1.JPG");
        assert_eq!(target_tail("../../etc/jpg/x.JPG"), "jpg/x.JPG");
    }

    #[test]
    fn earlier_copy_wins_when_two_machines_copied_one_photo() {
        let dir = std::env::temp_dir().join(format!("fotocull-shards-{}", std::process::id()));
        let meta = dir.join(".fotocull");
        std::fs::create_dir_all(&meta).unwrap();
        let entry = |name: &str, date: &str| {
            format!(
                r#"{{"version":2,"entries":{{"h":{{"originalName":"DSC1","targetName":"{name}",
                "targetJpgPath":"jpg/{name}.JPG","renamed":false,"date":"{date}"}}}}}}"#
            )
        };
        std::fs::write(meta.join("manifest-a.json"), entry("late", "2026-12-02T10:00:00Z")).unwrap();
        std::fs::write(meta.join("manifest-b.json"), entry("early", "2026-12-01T10:00:00Z")).unwrap();
        // A sync conflict copy is read too, a temp file is not.
        std::fs::write(meta.join("manifest-b (1).json"), entry("x", "2026-12-03T10:00:00Z")).unwrap();
        std::fs::write(meta.join("manifest-c.json.tmp"), "{ broken").unwrap();
        let all = load_manifest(&dir.to_string_lossy()).unwrap();
        assert_eq!(all.entries["h"].target_name, "early");
        let book = Book::open(&dir.to_string_lossy(), "c").unwrap();
        assert!(book.is_taken("jpg/late.JPG") && book.is_taken("jpg/x.JPG"));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn record_with_added_arw_wins() {
        let dir = std::env::temp_dir().join(format!("fotocull-arw-wins-{}", std::process::id()));
        let meta = dir.join(".fotocull");
        std::fs::create_dir_all(&meta).unwrap();
        let jpg = r#""originalName":"DSC1","targetName":"DSC1","targetJpgPath":"jpg/DSC1.JPG","renamed":false,"date":"2026-12-01T10:00:00Z""#;
        std::fs::write(meta.join("manifest-a.json"), format!(r#"{{"entries":{{"h":{{{jpg}}}}}}}"#)).unwrap();
        std::fs::write(
            meta.join("manifest-b.json"),
            format!(r#"{{"entries":{{"h":{{{jpg},"targetArwPath":"raw/DSC1.ARW"}}}}}}"#),
        )
        .unwrap();
        let all = load_manifest(&dir.to_string_lossy()).unwrap();
        assert_eq!(all.entries["h"].target_arw_path.as_deref(), Some("raw/DSC1.ARW"));
        assert_eq!(target_stem("unique/jpg/Ania_1.JPG"), "Ania_1");
        assert_eq!(target_stem(r"E:\Photos\jpg\DSC1.JPG"), "DSC1");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
