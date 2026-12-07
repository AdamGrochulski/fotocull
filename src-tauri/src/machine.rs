//! A stable id for this computer. Each computer writes only its own files in a
//! shared destination (`manifest-<id>.json`, `sessions-<id>.json`), so a folder
//! synced by Google Drive or OneDrive never has two writers on one file.

use std::path::Path;
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};

use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};

static ID: OnceLock<String> = OnceLock::new();

/// Load or create the id. `FOTOCULL_MACHINE_ID` overrides it (tests, two
/// instances on one computer).
pub fn init(app: &AppHandle) {
    let id = std::env::var("FOTOCULL_MACHINE_ID")
        .ok()
        .map(|v| clean(&v))
        .filter(|v| !v.is_empty())
        .or_else(|| {
            let file = app.path().app_data_dir().ok()?.join("machine-id");
            Some(load_or_create(&file))
        })
        .unwrap_or_else(|| new_id(&hostname()));
    let _ = ID.set(id);
}

/// This computer's id ("local" before `init`, which only tests hit).
pub fn id() -> &'static str {
    ID.get().map(String::as_str).unwrap_or("local")
}

fn load_or_create(file: &Path) -> String {
    if let Ok(saved) = std::fs::read_to_string(file) {
        let saved = clean(&saved);
        if !saved.is_empty() {
            return saved;
        }
    }
    let id = new_id(&hostname());
    if let Some(dir) = file.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let _ = std::fs::write(file, &id);
    id
}

/// Host name plus 6 random hex characters: readable in the folder, and unique
/// even when two club laptops share a name.
fn new_id(host: &str) -> String {
    let mut hasher = Sha256::new();
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    hasher.update(nanos.to_le_bytes());
    hasher.update(std::process::id().to_le_bytes());
    hasher.update(host.as_bytes());
    let suffix: String = format!("{:x}", hasher.finalize()).chars().take(6).collect();
    let host = clean(host);
    let host: String = host.chars().take(24).collect();
    if host.is_empty() {
        suffix
    } else {
        format!("{host}-{suffix}")
    }
}

fn hostname() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .ok()
        .or_else(|| std::fs::read_to_string("/etc/hostname").ok())
        .unwrap_or_default()
}

/// Lowercase letters, digits and dashes only: safe in a file name everywhere.
fn clean(s: &str) -> String {
    let mapped: String = s
        .trim()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '-' })
        .collect();
    mapped.trim_matches('-').to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn id_is_file_name_safe() {
        let id = new_id("Adam's Laptop (2)");
        assert!(id.starts_with("adam-s-laptop--2-"), "{id}");
        assert!(id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'));
        assert_eq!(new_id("").len(), 6);
    }

    #[test]
    fn id_survives_restart() {
        let dir = std::env::temp_dir().join(format!("fotocull-mid-{}", std::process::id()));
        let file = dir.join("machine-id");
        let first = load_or_create(&file);
        assert_eq!(load_or_create(&file), first);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
