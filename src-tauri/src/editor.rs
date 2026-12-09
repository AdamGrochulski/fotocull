//! Opening photos in an external editor (Affinity Photo, say): their files in
//! the destination's archive, the ARW when it was copied, otherwise the JPG.
//! The program is chosen in a native dialog and kept in `editor.json` in the
//! app's config folder, written only here: the webview never names a program
//! or a file to run. Without one, each file opens in the system's default
//! program for it.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::export::archive_file;
use crate::manifest::{load_manifest, write_atomic, ManifestEntry};
use crate::roots::Roots;

const CONFIG_FILE: &str = "editor.json";
/// Files per launch, so a long selection stays within command-line limits.
const PER_LAUNCH: usize = 30;

#[derive(Serialize, Deserialize, Default)]
struct EditorConfig {
    #[serde(default)]
    program: Option<PathBuf>,
}

fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| format!("No config folder: {e}"))?;
    Ok(dir.join(CONFIG_FILE))
}

fn load(app: &AppHandle) -> EditorConfig {
    config_path(app)
        .ok()
        .and_then(|p| std::fs::read(p).ok())
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn save(app: &AppHandle, config: &EditorConfig) -> Result<(), String> {
    let path = config_path(app)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("Cannot create {}: {e}", dir.display()))?;
    }
    let json = serde_json::to_vec_pretty(config).map_err(|e| format!("Cannot serialize: {e}"))?;
    write_atomic(&path, &json)
}

/// The chosen program, if any (none: the system's default).
#[tauri::command]
pub fn editor_program(app: AppHandle) -> Option<String> {
    load(&app).program.map(|p| p.to_string_lossy().into_owned())
}

/// Choose the program in a native dialog. Returns it, or nothing when the
/// dialog was cancelled (the old choice stays).
#[tauri::command]
pub async fn editor_pick(app: AppHandle) -> Result<Option<String>, String> {
    let handle = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let dialog = handle.dialog().file();
        let dialog = if cfg!(windows) {
            dialog.add_filter("Programs", &["exe"])
        } else if cfg!(target_os = "macos") {
            dialog.add_filter("Applications", &["app"])
        } else {
            dialog
        };
        dialog.blocking_pick_file()
    })
    .await
    .map_err(|e| format!("Dialog aborted: {e}"))?;
    let Some(picked) = picked else { return Ok(None) };
    let program = picked.into_path().map_err(|e| format!("Not a program: {e}"))?;
    save(&app, &EditorConfig { program: Some(program.clone()) })?;
    Ok(Some(program.to_string_lossy().into_owned()))
}

/// Back to the system's default program.
#[tauri::command]
pub fn editor_reset(app: AppHandle) -> Result<(), String> {
    save(&app, &EditorConfig::default())
}

/// The file of a photo to edit: its ARW in the archive when there is one on
/// this disk, otherwise its JPG.
fn file_to_edit(dest: &Path, entry: &ManifestEntry) -> Option<PathBuf> {
    [entry.target_arw_path.as_deref(), entry.target_jpg_path.as_deref()]
        .into_iter()
        .flatten()
        .filter_map(|stored| archive_file(dest, stored))
        .find(|f| f.is_file())
}

/// The program to start and its arguments: the program with the files, or on
/// macOS `open -a <app> <files>` (an `.app` is a folder, not something to run).
fn launch(macos: bool, program: &Path, files: &[PathBuf]) -> (OsString, Vec<OsString>) {
    let files = files.iter().map(|f| f.as_os_str().to_os_string());
    if macos {
        let mut args = vec![OsString::from("-a"), program.as_os_str().to_os_string()];
        args.extend(files);
        (OsString::from("open"), args)
    } else {
        (program.as_os_str().to_os_string(), files.collect())
    }
}

#[derive(Serialize, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EditorReport {
    pub opened: usize,
    /// Photos not in the archive (not copied yet) or whose files aren't on
    /// this disk: left out.
    pub not_copied: usize,
}

/// The files of these photos (by hash) in the destination's archive.
fn files_of(dest: &Path, hashes: &[String]) -> Result<(Vec<PathBuf>, usize), String> {
    let manifest = load_manifest(&dest.to_string_lossy())?;
    let mut files = Vec::new();
    let mut not_copied = 0;
    for hash in hashes {
        match manifest.entries.get(hash).and_then(|e| file_to_edit(dest, e)) {
            Some(file) => files.push(file),
            None => not_copied += 1,
        }
    }
    Ok((files, not_copied))
}

/// Open photos (by hash) of the current destination in the editor.
#[tauri::command]
pub fn open_in_editor(app: AppHandle, hashes: Vec<String>) -> Result<EditorReport, String> {
    let dest = app.state::<Roots>().dest().ok_or("No destination folder yet")?;
    let (files, not_copied) = files_of(&dest, &hashes)?;
    match load(&app).program.filter(|p| p.exists()) {
        Some(program) => {
            for chunk in files.chunks(PER_LAUNCH) {
                let (cmd, args) = launch(cfg!(target_os = "macos"), &program, chunk);
                let mut child = Command::new(cmd)
                    .args(args)
                    .spawn()
                    .map_err(|e| format!("Cannot start {}: {e}", program.display()))?;
                // Reaped when it exits, so no zombie is left behind.
                std::thread::spawn(move || child.wait());
            }
        }
        None => {
            for file in &files {
                app.opener()
                    .open_path(file.to_string_lossy(), None::<&str>)
                    .map_err(|e| format!("Cannot open {}: {e}", file.display()))?;
            }
        }
    }
    Ok(EditorReport { opened: files.len(), not_copied })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_arw_when_copied_otherwise_the_jpg_and_nothing_outside_the_archive() {
        let dest = std::env::temp_dir().join(format!("fotocull-editor-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dest);
        for f in ["jpg/A.JPG", "raw/A.ARW", "jpg/B.JPG", "unique/raw/C.ARW"] {
            std::fs::create_dir_all(dest.join(f).parent().unwrap()).unwrap();
            std::fs::write(dest.join(f), "x").unwrap();
        }
        std::fs::create_dir_all(dest.join(".fotocull")).unwrap();
        let entry = |jpg: &str, arw: &str| {
            let opt = |s: &str| if s.is_empty() { "null".to_string() } else { format!("\"{s}\"") };
            format!(r#"{{"originalName":"x","targetName":"x","targetJpgPath":{},"targetArwPath":{},"renamed":false,"date":"d"}}"#, opt(jpg), opt(arw))
        };
        let manifest = format!(
            r#"{{"version":2,"entries":{{"a":{},"b":{},"c":{},"gone":{},"escape":{}}}}}"#,
            entry("/card/jpg/A.JPG", "/card/raw/A.ARW"),
            entry("jpg/B.JPG", "raw/B.ARW"),
            entry("", "unique/raw/C.ARW"),
            entry("jpg/Gone.JPG", ""),
            entry("../../etc/passwd", ""),
        );
        std::fs::write(dest.join(".fotocull/manifest-m.json"), manifest).unwrap();
        let hashes: Vec<String> = ["a", "b", "c", "gone", "escape", "never-copied"].map(String::from).to_vec();
        let (files, not_copied) = files_of(&dest, &hashes).unwrap();
        assert_eq!(files, [dest.join("raw/A.ARW"), dest.join("jpg/B.JPG"), dest.join("unique/raw/C.ARW")]);
        assert_eq!(not_copied, 3);
        std::fs::remove_dir_all(dest).unwrap();
    }

    #[test]
    fn launches_the_program_or_open_on_macos() {
        let files = [PathBuf::from("/d/raw/A.ARW"), PathBuf::from("/d/jpg/B.JPG")];
        let (cmd, args) = launch(false, Path::new("C:/Affinity/Photo.exe"), &files);
        assert_eq!(cmd, OsString::from("C:/Affinity/Photo.exe"));
        assert_eq!(args, [OsString::from("/d/raw/A.ARW"), OsString::from("/d/jpg/B.JPG")]);
        let (cmd, args) = launch(true, Path::new("/Applications/Affinity Photo 2.app"), &files[..1]);
        assert_eq!(cmd, OsString::from("open"));
        assert_eq!(args, ["-a", "/Applications/Affinity Photo 2.app", "/d/raw/A.ARW"].map(OsString::from));
    }
}
