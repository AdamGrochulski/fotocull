//! Helpers for the per-computer files in `.fotocull/`: each computer writes its
//! own `<kind>-<machine>.json` and reads everyone's.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::de::DeserializeOwned;

use crate::roots::resolve;

/// This computer's file of one kind in a destination.
pub fn own_path(dest_dir: &str, kind: &str, machine: &str) -> PathBuf {
    Path::new(dest_dir).join(crate::manifest::META_DIR).join(format!("{kind}-{machine}.json"))
}

pub fn read_json<T: DeserializeOwned>(path: &Path) -> Result<T, String> {
    let data = std::fs::read_to_string(path)
        .map_err(|e| format!("Cannot read {}: {e}", path.display()))?;
    serde_json::from_str(&data).map_err(|e| format!("Corrupted {}: {e}", path.display()))
}

/// This computer's own file, if there is one. A corrupted one is set aside
/// (`.bad`) rather than blocking the destination; the other computers' files
/// still count.
pub fn load_own<T: DeserializeOwned>(path: &Path) -> Option<T> {
    if !path.exists() {
        return None;
    }
    match read_json(path) {
        Ok(v) => Some(v),
        Err(e) => {
            eprintln!("fotocull: {e}");
            let _ = std::fs::rename(path, path.with_extension("json.bad"));
            None
        }
    }
}

/// The open files of one kind, per destination, each behind its own lock: a
/// save stuck on one destination (a sleeping network drive) doesn't hold up
/// another, and saves to the same one still go in order. Destinations are told
/// apart by their resolved path: a link to a folder is the same folder.
pub struct PerDest<T>(Mutex<HashMap<PathBuf, Arc<Mutex<Option<T>>>>>);

impl<T> Default for PerDest<T> {
    fn default() -> Self {
        PerDest(Mutex::default())
    }
}

impl<T> PerDest<T> {
    /// The place for a destination's file; lock it with `locked`.
    pub fn slot(&self, dest_dir: &str) -> Arc<Mutex<Option<T>>> {
        // Asks the disk, so before the lock.
        let dest = resolve(Path::new(dest_dir));
        locked(&self.0).entry(dest).or_default().clone()
    }
}

/// A lock that outlives a panic elsewhere.
pub fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

/// Milliseconds since 1970.
pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_stuck_destination_holds_up_only_itself() {
        let open = PerDest::<u32>::default();
        let (a, b) = (open.slot("/a"), open.slot("/b"));
        let stuck = locked(&a);
        *b.try_lock().unwrap() = Some(1);
        assert!(open.slot("/a").try_lock().is_err());
        drop(stuck);
        assert_eq!(*locked(&open.slot("/b")), Some(1));
    }

    #[test]
    fn two_spellings_of_a_destination_share_a_lock() {
        let dir = std::env::temp_dir().join(format!("fotocull-shard-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        let open = PerDest::<u32>::default();
        let slot = |p: PathBuf| open.slot(&p.to_string_lossy());
        let first = slot(dir.clone());
        assert!(Arc::ptr_eq(&first, &slot(dir.join(""))));
        assert!(Arc::ptr_eq(&first, &slot(dir.join("sub/.."))));
        assert!(!Arc::ptr_eq(&first, &slot(dir.join("sub"))));
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&dir, dir.join("link")).unwrap();
            assert!(Arc::ptr_eq(&first, &slot(dir.join("link"))));
        }
        std::fs::remove_dir_all(dir).unwrap();
    }
}
