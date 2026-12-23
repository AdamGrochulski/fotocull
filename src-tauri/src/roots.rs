//! What the webview may touch. The scan records every file it found, and the
//! commands that read source files (index, previews, copy) refuse any other
//! path. A bug or an injected script in the webview then can't use the backend
//! to read arbitrary files. The destination is remembered the same way, so
//! "Open folder" opens only that folder. The source is kept too: nothing may be
//! written into it, so every command that writes to the destination checks
//! first that the two folders are apart.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

/// `path` with links resolved, as far as it exists: the missing end of a path
/// (a folder not made yet, a drive pulled out) is kept as written.
fn resolve(path: &Path) -> PathBuf {
    if let Ok(real) = path.canonicalize() {
        return real;
    }
    match (path.parent(), path.file_name()) {
        (Some(parent), Some(name)) => resolve(parent).join(name),
        _ => path.to_path_buf(),
    }
}

/// A path's parts for comparing. Windows paths lose the `\\?\` prefix that
/// resolving adds, and their case.
fn parts(path: &str, windows: bool) -> Vec<String> {
    if !windows {
        return path.split('/').filter(|p| !p.is_empty()).map(str::to_string).collect();
    }
    let path = path.replace('/', "\\").to_lowercase();
    let path = path.strip_prefix(r"\\?\unc\").or_else(|| path.strip_prefix(r"\\?\")).unwrap_or(&path);
    path.split('\\').filter(|p| !p.is_empty()).map(str::to_string).collect()
}

/// The same path, or one inside the other.
fn nested(a: &[String], b: &[String]) -> bool {
    a.iter().zip(b).all(|(x, y)| x == y)
}

/// Whether two paths are one folder on disk. Catches what names don't: a
/// drive that ignores case, a folder mounted in two places.
#[cfg(unix)]
fn same_folder(a: &Path, b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    match (a.metadata(), b.metadata()) {
        // Some network file systems have no file numbers.
        (Ok(a), Ok(b)) => a.ino() != 0 && (a.dev(), a.ino()) == (b.dev(), b.ino()),
        _ => false,
    }
}

/// On Windows resolved paths compared without case already say it all.
#[cfg(not(unix))]
fn same_folder(_: &Path, _: &Path) -> bool {
    false
}

/// Whether the source and the destination are the same folder or one is
/// inside the other. A destination around the source is refused as well: its
/// `jpg/` or `export/` can be the source itself, and around `DCIM` it is the
/// card.
pub fn overlap(source: &Path, dest: &Path) -> bool {
    let (source, dest) = (resolve(source), resolve(dest));
    let names = |p: &Path| parts(&p.to_string_lossy(), cfg!(windows));
    nested(&names(&source), &names(&dest))
        || dest.ancestors().any(|d| same_folder(&source, d))
        || source.ancestors().any(|s| same_folder(s, &dest))
}

#[derive(Default)]
struct State {
    files: HashSet<PathBuf>,
    /// The folder of the last scan, resolved.
    source: Option<PathBuf>,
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

    /// Remember the folder being scanned (never written to).
    pub fn set_source(&self, source: &str) {
        self.lock().source = Some(resolve(Path::new(source)));
    }

    /// `Err` if writing `path` would write into the scanned source.
    pub fn check_outside(&self, path: &Path) -> Result<(), String> {
        let source = self.lock().source.clone();
        match source {
            Some(s) if overlap(&s, path) => {
                Err(format!("Source and destination must be separate folders: {}", path.display()))
            }
            _ => Ok(()),
        }
    }

    /// `Ok` if the destination is there and apart from the scanned source. For
    /// every command that writes to it, before anything else. A missing one
    /// (drive pulled out) is refused too: its files would read as empty, and
    /// the next save would replace them.
    pub fn check_dest(&self, dest: &str) -> Result<(), String> {
        if !Path::new(dest).is_dir() {
            return Err(format!("Destination folder does not exist: {dest}"));
        }
        self.check_outside(Path::new(dest))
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

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("fotocull-roots-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        for sub in ["card/DCIM", "card2", "photos/import"] {
            std::fs::create_dir_all(dir.join(sub)).unwrap();
        }
        dir
    }

    #[test]
    fn windows_paths_compare_without_prefix_and_case() {
        let hit = |a: &str, b: &str| nested(&parts(a, true), &parts(b, true));
        assert!(hit(r"\\?\E:\", r"e:\Photos"));
        assert!(hit(r"E:\DCIM", r"\\?\e:\dcim\100MSDCF"));
        assert!(hit(r"\\?\UNC\nas\Foto", r"\\NAS\foto\2026"));
        assert!(hit("E:/DCIM", r"E:\DCIM\"));
        assert!(!hit(r"E:\DCIM", r"E:\DCIM2"));
        assert!(!hit(r"E:\", r"D:\"));
        assert!(!hit(r"\\nas\foto", r"\\nas\video"));
    }

    #[test]
    fn unix_paths_compare_whole_names_with_case() {
        let hit = |a: &str, b: &str| nested(&parts(a, false), &parts(b, false));
        assert!(hit("/", "/home"));
        assert!(hit("/card/", "/card/out"));
        assert!(!hit("/card", "/card2"));
        assert!(!hit("/card", "/Card"));
    }

    #[test]
    fn overlap_both_ways_and_for_folders_not_made_yet() {
        let dir = scratch("overlap");
        let card = dir.join("card");
        assert!(overlap(&card, &card));
        assert!(overlap(&card, &card.join("DCIM")));
        assert!(overlap(&card, &card.join("new/deeper")));
        assert!(overlap(&card, &card.join("DCIM/../new")));
        assert!(overlap(&dir.join("photos/import"), &dir.join("photos")));
        assert!(!overlap(&card, &dir.join("card2")));
        assert!(!overlap(&card, &dir.join("photos")));
        assert!(!overlap(&card, &card.join("../card2")));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn overlap_sees_through_links() {
        let dir = scratch("links");
        let link = dir.join("link");
        std::os::unix::fs::symlink(dir.join("card"), &link).unwrap();
        assert!(overlap(&dir.join("card"), &link));
        assert!(overlap(&dir.join("card"), &link.join("new")));
        assert!(overlap(&link, &dir.join("card/DCIM")));
        assert!(!overlap(&link, &dir.join("card2")));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn dest_checked_against_the_scanned_source() {
        let dir = scratch("check");
        let s = |sub: &str| dir.join(sub).to_string_lossy().to_string();
        let roots = Roots::default();
        assert!(roots.check_dest(&s("card")).is_ok(), "nothing scanned yet");
        roots.set_source(&s("card"));
        assert!(roots.check_dest(&s("card")).is_err());
        assert!(roots.check_dest(&s("card/DCIM")).is_err());
        assert!(roots.check_dest(&s("photos")).is_ok());
        assert!(roots.check_dest(&s("gone")).is_err());
        assert!(roots.check_outside(&dir.join("card/report.csv")).is_err());
        assert!(roots.check_outside(&dir.join("photos/report.csv")).is_ok());
        // Another scan, another source.
        roots.set_source(&s("photos"));
        assert!(roots.check_dest(&s("card")).is_ok());
        assert!(roots.check_dest(&s("photos/import")).is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
