use std::path::Path;
use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::export::EXPORT_DIR;
use crate::roots::{overlap, Roots};

/// Directory status returned to the frontend after validating a selection.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirStatus {
    /// The path exists on disk.
    pub exists: bool,
    /// The path is a directory (not a file).
    pub is_dir: bool,
    /// The directory can be read (listing its contents).
    pub readable: bool,
    /// The directory can be written to (tested by creating and deleting a file).
    /// `None` when not tested: for the source, which is never written to, and
    /// for a destination while there is no source to keep it apart from.
    pub writable: Option<bool>,
    /// The destination can't be used with the source (see `roots::overlap`).
    pub overlaps: bool,
}

/// Check whether the directory is writable — with a real test: create a temp
/// file and delete it. More reliable cross-platform than reading permission bits.
fn probe_writable(dir: &Path) -> bool {
    let probe = dir.join(".fotocull_write_test");
    match std::fs::File::create(&probe) {
        Ok(_) => {
            let _ = std::fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

/// Validate a directory chosen by the user (source or destination).
/// `source` comes with a destination: once the two can be used together, a
/// momentary test file is created in the destination and removed. In all other
/// cases nothing is written, so the source card stays untouched.
/// Off the main thread: a sleeping network drive answers after seconds.
#[tauri::command]
pub async fn check_dir(path: String, source: Option<String>) -> Result<DirStatus, String> {
    tauri::async_runtime::spawn_blocking(move || dir_status(&path, source.as_deref()))
        .await
        .map_err(|e| format!("Folder check aborted: {e}"))
}

fn dir_status(path: &str, source: Option<&str>) -> DirStatus {
    // Runs right after a folder is picked. Some native pickers change the process
    // working directory to the chosen folder; re-anchor to a neutral temp dir so
    // we never lock a user folder against rename (see run() in lib.rs).
    let _ = std::env::set_current_dir(std::env::temp_dir());

    let p = Path::new(path);

    let exists = p.exists();
    let is_dir = p.is_dir();
    // Readability: try to list the contents.
    let readable = is_dir && std::fs::read_dir(p).is_ok();
    let overlaps = source.is_some_and(|s| overlap(Path::new(s), p));
    let writable = source.filter(|_| !overlaps).map(|_| is_dir && probe_writable(p));

    DirStatus {
        exists,
        is_dir,
        readable,
        writable,
        overlaps,
    }
}

/// Put text the app made (the event report) on the clipboard. Done here: the
/// webview's own clipboard needs a user gesture some webviews don't pass on.
#[tauri::command]
pub fn copy_text(app: AppHandle, text: String) -> Result<(), String> {
    app.clipboard().write_text(text).map_err(|e| format!("Cannot copy: {e}"))
}

/// The error for a file that would land on the source card. The frontend has
/// a text for it.
const ON_SOURCE: &str = "on source";

/// Save a CSV the app made (the event report) where the person picks in a
/// save dialog, opened here so the webview never names a path. Returns where
/// it went, or nothing when the dialog was cancelled; `ON_SOURCE` when that is
/// on the source card.
#[tauri::command]
pub async fn save_csv(app: AppHandle, file_name: String, contents: String) -> Result<Option<String>, String> {
    let dest = app.state::<Roots>().dest();
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = handle.dialog().file().add_filter("CSV", &["csv"]).set_file_name(&file_name);
        if let Some(dir) = dest.filter(|d| d.is_dir()) {
            dialog = dialog.set_directory(dir);
        }
        let Some(picked) = dialog.blocking_save_file() else {
            return Ok(None);
        };
        let mut path = picked.into_path().map_err(|e| format!("Cannot save there: {e}"))?;
        if !path.extension().is_some_and(|e| e.eq_ignore_ascii_case("csv")) {
            path.set_extension("csv");
        }
        if handle.state::<Roots>().on_source(&path) {
            return Err(ON_SOURCE.to_string());
        }
        std::fs::write(&path, contents).map_err(|e| format!("Cannot write {}: {e}", path.display()))?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|e| format!("Save aborted: {e}"))?
}

/// Open the destination folder (the one the last index or copy used) in the OS
/// file manager, or one of its own folders: `export` (the destination itself
/// until there is one) or `retouched` (made if missing, it's where retouched
/// photos go). Takes no path: opening arbitrary paths would let the webview
/// launch programs.
#[tauri::command]
pub fn open_dest_folder(app: AppHandle, roots: State<'_, Roots>, sub: Option<String>) -> Result<(), String> {
    let dest = roots.dest().ok_or("No destination folder yet")?;
    if !dest.is_dir() {
        return Err(format!("Not a folder: {}", dest.display()));
    }
    let folder = match sub.as_deref() {
        None => dest,
        Some(EXPORT_DIR) => Some(dest.join(EXPORT_DIR)).filter(|d| d.is_dir()).unwrap_or(dest),
        Some(crate::retouch::RETOUCHED_DIR) => {
            roots.check_dest(&dest.to_string_lossy())?;
            let dir = dest.join(crate::retouch::RETOUCHED_DIR);
            std::fs::create_dir_all(&dir).map_err(|e| format!("Cannot create {}: {e}", dir.display()))?;
            dir
        }
        Some(other) => return Err(format!("Not a folder of the destination: {other}")),
    };
    app.opener()
        .open_path(folder.to_string_lossy(), None::<&str>)
        .map_err(|e| format!("Cannot open folder: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn write_probe_only_when_apart_from_the_source() {
        let dir = std::env::temp_dir().join(format!("fotocull-checkdir-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let (card, dest) = (dir.join("card"), dir.join("photos"));
        std::fs::create_dir_all(card.join("DCIM")).unwrap();
        std::fs::create_dir_all(&dest).unwrap();
        let check = |p: &Path, source: Option<&Path>| {
            dir_status(&p.to_string_lossy(), source.map(|s| s.to_string_lossy()).as_deref())
        };

        let old = std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1_000_000);
        let folder = |p: &Path| std::fs::File::open(p).and_then(|f| f.set_modified(old));
        // A file made and removed would change the folder's time.
        let stamped = folder(&card).is_ok();

        let s = check(&card, None);
        assert!(s.exists && s.is_dir && s.readable && !s.overlaps && s.writable.is_none());
        for p in [&card, &card.join("DCIM")] {
            let s = check(p, Some(&card));
            assert!(s.overlaps && s.writable.is_none(), "{}", p.display());
        }
        if stamped {
            assert_eq!(card.metadata().unwrap().modified().unwrap(), old);
        }

        let s = check(&dest, Some(&card));
        assert!(!s.overlaps && s.writable == Some(true));
        assert_eq!(std::fs::read_dir(&dest).unwrap().count(), 0);
        assert_eq!(check(&dir.join("gone"), Some(&card)).writable, Some(false));
        std::fs::remove_dir_all(dir).unwrap();
    }
}
