//! Retouched versions: JPGs saved (from Affinity, say) into `retouched/` in
//! the destination, sub-folders allowed. Each is matched to an archived photo
//! by name: the archive name itself (`DSC01234.jpg` for `jpg/DSC01234.JPG`,
//! which an editor offers when saving) or that name with something added
//! after `-`, `_` or a space (`DSC01234-final.jpg`). The longest archive name
//! that fits wins, so `Ania_1-final` goes to `Ania_1`, not to `Ania`. With
//! several for one photo, the newest file is used. The export uses a
//! retouched version in place of the original, for `web/` and `full/`.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;

use crate::jobs::CancelToken;
use crate::manifest::hash_file;

pub const RETOUCHED_DIR: &str = "retouched";

/// A retouched version and its content hash.
#[derive(Clone, Debug, PartialEq)]
pub struct Retouch {
    pub path: PathBuf,
    pub sha: String,
}

#[derive(Default, Debug)]
pub struct Found {
    /// By photo hash.
    pub by_photo: HashMap<String, Retouch>,
    /// Files no photo was found for (or more than one), relative to `retouched/`.
    pub unmatched: Vec<String>,
    /// Older versions of a photo that has a newer one, relative to `retouched/`.
    pub older: Vec<String>,
}

/// A file's size, time and content hash.
type Hashed = (u64, SystemTime, String);

/// Content hashes by path: a file is read once until it changes, which
/// matters when `retouched/` is on a cloud drive.
static HASHES: Mutex<Option<HashMap<PathBuf, Hashed>>> = Mutex::new(None);

fn hash_cached(path: &Path, size: u64, modified: SystemTime) -> Result<String, String> {
    let cached = |p: &Path| {
        let guard = HASHES.lock().unwrap_or_else(|e| e.into_inner());
        guard.as_ref()?.get(p).filter(|(s, m, _)| *s == size && *m == modified).map(|(_, _, h)| h.clone())
    };
    if let Some(sha) = cached(path) {
        return Ok(sha);
    }
    let sha = hash_file(&path.to_string_lossy())?;
    let mut guard = HASHES.lock().unwrap_or_else(|e| e.into_inner());
    guard.get_or_insert_with(HashMap::new).insert(path.to_path_buf(), (size, modified, sha.clone()));
    Ok(sha)
}

/// The archive name a retouched file's name (without extension) belongs to:
/// the longest one that is the whole name or its start, followed by `-`, `_`
/// or a space. Lowercase on both sides.
fn archive_name<'a, T>(stem: &'a str, names: &HashMap<String, T>) -> Option<&'a str> {
    if names.contains_key(stem) {
        return Some(stem);
    }
    stem.char_indices()
        .rev()
        .filter(|(_, c)| matches!(c, '-' | '_' | ' '))
        .map(|(i, _)| &stem[..i])
        .find(|prefix| names.contains_key(*prefix))
}

fn is_jpeg(path: &Path) -> bool {
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("jpg") || e.eq_ignore_ascii_case("jpeg"))
}

/// Find the retouched versions for `archive`: (photo hash, its name in the
/// archive without extension).
pub fn find(dest: &Path, archive: &[(String, String)], token: &CancelToken) -> Result<Found, String> {
    let root = dest.join(RETOUCHED_DIR);
    let mut found = Found::default();
    if !root.is_dir() {
        return Ok(found);
    }
    let mut names: HashMap<String, Vec<&str>> = HashMap::new();
    for (hash, name) in archive {
        names.entry(name.to_lowercase()).or_default().push(hash);
    }
    let rel = |p: &Path| {
        let r = p.strip_prefix(&root).unwrap_or(p);
        r.components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/")
    };

    // Newest first per photo: (modified, path, sha).
    let mut versions: HashMap<&str, Vec<(SystemTime, PathBuf, String)>> = HashMap::new();
    let mut files: Vec<walkdir::DirEntry> = walkdir::WalkDir::new(&root)
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !e.file_name().to_string_lossy().starts_with('.'))
        .flatten()
        .filter(|e| e.file_type().is_file())
        .collect();
    files.sort_by(|a, b| a.path().cmp(b.path()));
    for entry in files {
        token.check()?;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy();
        if name.ends_with(crate::copy::PART_SUFFIX) {
            continue;
        }
        let stem = path.file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default();
        let photo = match archive_name(&stem, &names).map(|n| names[n].as_slice()) {
            Some([one]) if is_jpeg(path) => *one,
            _ => {
                found.unmatched.push(rel(path));
                continue;
            }
        };
        let meta = entry.metadata().map_err(|e| format!("cannot read {}: {e}", path.display()))?;
        let modified = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
        let sha = hash_cached(path, meta.len(), modified)?;
        versions.entry(photo).or_default().push((modified, path.to_path_buf(), sha));
    }
    for (photo, mut list) in versions {
        list.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
        found.older.extend(list[1..].iter().map(|(_, p, _)| rel(p)));
        let (_, path, sha) = list.swap_remove(0);
        found.by_photo.insert(photo.to_string(), Retouch { path, sha });
    }
    found.older.sort();
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn the_longest_archive_name_that_fits_wins() {
        let names: HashMap<String, ()> =
            ["dsc01234", "ania", "ania_1", "dsc01234_1"].into_iter().map(|n| (n.to_string(), ())).collect();
        assert_eq!(archive_name("dsc01234", &names), Some("dsc01234"));
        assert_eq!(archive_name("dsc01234-final", &names), Some("dsc01234"));
        assert_eq!(archive_name("dsc01234 kopia", &names), Some("dsc01234"));
        assert_eq!(archive_name("dsc01234_1", &names), Some("dsc01234_1"), "a photo of its own");
        assert_eq!(archive_name("ania_1-final", &names), Some("ania_1"));
        assert_eq!(archive_name("ania_2", &names), Some("ania"));
        assert_eq!(archive_name("dsc012345", &names), None, "no separator");
        assert_eq!(archive_name("kowalski_001", &names), None);
    }

    #[test]
    fn finds_versions_newest_first_and_lists_the_rest() {
        let dest = std::env::temp_dir().join(format!("fotocull-retouch-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dest);
        let root = dest.join(RETOUCHED_DIR);
        std::fs::create_dir_all(root.join("day 1")).unwrap();
        let put = |rel: &str, body: &str, age: u64| {
            let f = root.join(rel);
            std::fs::write(&f, body).unwrap();
            let when = SystemTime::now() - Duration::from_secs(age);
            std::fs::File::options().write(true).open(&f).unwrap().set_modified(when).unwrap();
        };
        put("DSC1.jpg", "first", 300);
        put("day 1/DSC1-final.JPG", "final", 10);
        put("Ania_1 kopia.jpeg", "ania", 10);
        put("DSC2.tif", "not a jpeg", 10);
        put("Kowalski_001.jpg", "export name", 10);
        put(".hidden.jpg", "skipped", 10);
        let archive = [
            ("h1".to_string(), "DSC1".to_string()),
            ("h2".to_string(), "DSC2".to_string()),
            ("h3".to_string(), "Ania_1".to_string()),
        ];
        let found = find(&dest, &archive, &CancelToken::default()).unwrap();
        assert_eq!(found.by_photo["h1"].path, root.join("day 1/DSC1-final.JPG"));
        assert_eq!(found.by_photo["h1"].sha, hash_file(&root.join("day 1/DSC1-final.JPG").to_string_lossy()).unwrap());
        assert_eq!(found.by_photo["h3"].path, root.join("Ania_1 kopia.jpeg"));
        assert!(!found.by_photo.contains_key("h2"));
        assert_eq!(found.older, ["DSC1.jpg"]);
        assert_eq!(found.unmatched, ["DSC2.tif", "Kowalski_001.jpg"]);
        std::fs::remove_dir_all(dest).unwrap();
    }

    #[test]
    fn two_photos_under_one_name_match_neither() {
        let dest = std::env::temp_dir().join(format!("fotocull-retouch-twin-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dest);
        std::fs::create_dir_all(dest.join(RETOUCHED_DIR)).unwrap();
        std::fs::write(dest.join(RETOUCHED_DIR).join("DSC1.jpg"), "x").unwrap();
        let archive = [("a".to_string(), "DSC1".to_string()), ("b".to_string(), "dsc1".to_string())];
        let found = find(&dest, &archive, &CancelToken::default()).unwrap();
        assert!(found.by_photo.is_empty());
        assert_eq!(found.unmatched, ["DSC1.jpg"]);
        std::fs::remove_dir_all(dest).unwrap();
    }
}
