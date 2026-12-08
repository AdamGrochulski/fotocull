use std::path::Path;
use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::roots::Roots;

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
    /// Only probed for the destination; the source is never written to.
    pub writable: bool,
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
/// With `probe_write` (destination only) a momentary test file is created and
/// removed; without it nothing is written, so the source card stays untouched.
#[tauri::command]
pub fn check_dir(path: String, probe_write: bool) -> DirStatus {
    // Runs right after a folder is picked. Some native pickers change the process
    // working directory to the chosen folder; re-anchor to a neutral temp dir so
    // we never lock a user folder against rename (see run() in lib.rs).
    let _ = std::env::set_current_dir(std::env::temp_dir());

    let p = Path::new(&path);

    let exists = p.exists();
    let is_dir = p.is_dir();
    // Readability: try to list the contents.
    let readable = is_dir && std::fs::read_dir(p).is_ok();
    // Only probe writability for real directories, and never for the source.
    let writable = is_dir && probe_write && probe_writable(p);

    DirStatus {
        exists,
        is_dir,
        readable,
        writable,
    }
}

/// Put text the app made (the event report) on the clipboard. Done here: the
/// webview's own clipboard needs a user gesture some webviews don't pass on.
#[tauri::command]
pub fn copy_text(app: AppHandle, text: String) -> Result<(), String> {
    app.clipboard().write_text(text).map_err(|e| format!("Cannot copy: {e}"))
}

/// Save a CSV the app made (the event report) where the person picks in a
/// save dialog, opened here so the webview never names a path. Returns where
/// it went, or nothing when the dialog was cancelled.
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
        Some("export") => Some(dest.join("export")).filter(|d| d.is_dir()).unwrap_or(dest),
        Some(crate::retouch::RETOUCHED_DIR) => {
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
