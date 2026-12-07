//! What the webview may touch. The scan records every file it found, and the
//! commands that read source files (index, previews, copy) refuse any other
//! path. A bug or an injected script in the webview then can't use the backend
//! to read arbitrary files. The destination is remembered the same way, so
//! "Open folder" opens only that folder.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

#[derive(Default)]
struct State {
    files: HashSet<PathBuf>,
    dest: Option<PathBuf>,
}

/// Tauri managed state.
#[derive(Default)]
pub struct Roots(Mutex<State>);

impl Roots {
    /// Replace the scanned file set (an empty set before a scan starts, so a
    /// cancelled scan leaves nothing readable).
    pub fn set_files<I, P>(&self, files: I)
    where
        I: IntoIterator<Item = P>,
        P: Into<PathBuf>,
    {
        self.lock().files = files.into_iter().map(Into::into).collect();
    }

    /// `Ok` if the last scan found exactly this file.
    pub fn check(&self, path: &str) -> Result<(), String> {
        if self.lock().files.contains(Path::new(path)) {
            Ok(())
        } else {
            Err(format!("Not a file from the scanned source: {path}"))
        }
    }

    pub fn check_all<'a>(&self, paths: impl IntoIterator<Item = &'a str>) -> Result<(), String> {
        let state = self.lock();
        for path in paths {
            if !state.files.contains(Path::new(path)) {
                return Err(format!("Not a file from the scanned source: {path}"));
            }
        }
        Ok(())
    }

    pub fn set_dest(&self, dest: &str) {
        self.lock().dest = Some(PathBuf::from(dest));
    }

    pub fn dest(&self) -> Option<PathBuf> {
        self.lock().dest.clone()
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn roots() -> Roots {
        let roots = Roots::default();
        roots.set_files(["/card/DCIM/100MSDCF/DSC01.JPG", "/card/DCIM/100MSDCF/DSC01.ARW"]);
        roots
    }

    #[test]
    fn scanned_files_allowed() {
        let roots = roots();
        assert!(roots.check("/card/DCIM/100MSDCF/DSC01.JPG").is_ok());
        assert!(roots
            .check_all(["/card/DCIM/100MSDCF/DSC01.JPG", "/card/DCIM/100MSDCF/DSC01.ARW"])
            .is_ok());
    }

    #[test]
    fn outside_source_rejected() {
        let roots = roots();
        assert!(roots.check("/home/user/.ssh/id_ed25519").is_err());
        assert!(roots.check("/card/DCIM/100MSDCF/OTHER.JPG").is_err());
        assert!(roots
            .check_all(["/card/DCIM/100MSDCF/DSC01.JPG", "/etc/passwd"])
            .is_err());
    }

    #[test]
    fn dotdot_rejected() {
        let roots = roots();
        assert!(roots.check("/card/DCIM/100MSDCF/../100MSDCF/DSC01.JPG").is_err());
        assert!(roots.check("/card/DCIM/100MSDCF/DSC01.JPG/../../../../etc/passwd").is_err());
    }

    #[test]
    fn new_scan_replaces_old_files() {
        let roots = roots();
        roots.set_files(Vec::<PathBuf>::new());
        assert!(roots.check("/card/DCIM/100MSDCF/DSC01.JPG").is_err());
    }
}
