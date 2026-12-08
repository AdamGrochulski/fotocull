//! Helpers for the per-computer files in `.fotocull/`: each computer writes its
//! own `<kind>-<machine>.json` and reads everyone's.

use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::de::DeserializeOwned;

/// This computer's file of one kind in a destination.
pub fn own_path(dest_dir: &str, kind: &str, machine: &str) -> PathBuf {
    Path::new(dest_dir).join(".fotocull").join(format!("{kind}-{machine}.json"))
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

/// Milliseconds since 1970.
pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}
