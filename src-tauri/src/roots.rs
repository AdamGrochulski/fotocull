//! What the webview may touch. The scan records every file it found, and the
//! commands that read source files (index, previews, copy) refuse any other
//! path. A bug or an injected script in the webview then can't use the backend
//! to read arbitrary files. The destination is remembered the same way, so
//! "Open folder" opens only that folder. The source is kept too: nothing may be
//! written into it, so every command that writes to the destination checks
//! first that the two folders can be used together (`overlap`).

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use crate::export::EXPORT_DIR;
use crate::manifest::{COPY_DIRS, META_DIR};
use crate::retouch::RETOUCHED_DIR;

/// `path` with links resolved, as far as it exists: the missing end of a path
/// (a folder not made yet, a drive pulled out) is kept as written.
pub fn resolve(path: &Path) -> PathBuf {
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

/// How many names in front name the drive or network share; none on Unix, where
/// everything is below `/`.
fn drive_len(path: &str, windows: bool) -> usize {
    let path = path.replace('/', "\\").to_lowercase();
    let share = path.starts_with(r"\\?\unc\") || (path.starts_with(r"\\") && !path.starts_with(r"\\?\"));
    match (windows, share) {
        (false, _) => 0,
        (true, false) => 1,
        (true, true) => 2,
    }
}

/// What the card rule asks the disk about the folder that the first `n` names
/// of a path are.
struct Probe<'a> {
    /// Another volume is mounted there.
    mounted: &'a dyn Fn(usize) -> bool,
    /// Its volume holds the system or the user's home.
    system: &'a dyn Fn(usize) -> bool,
    /// `DCIM` or `PRIVATE/M4ROOT` lies directly in it.
    camera: &'a dyn Fn(usize) -> bool,
}

/// How many names in front name the volume holding the whole path.
fn volume_len(parts: &[String], drive: usize, mounted: &dyn Fn(usize) -> bool) -> usize {
    (drive + 1..=parts.len()).rev().find(|&n| mounted(n)).unwrap_or(drive)
}

/// What counts as the card for a source: how many of its leading names, and
/// whether that is a whole volume.
///
/// A volume with camera folders at its root is a card as a whole, whatever
/// folder of it is the source. An internal data drive with `D:\DCIM` looks the
/// same and is refused as a whole too; accepted for now. The system volume
/// never is a card.
///
/// Anywhere else `DCIM` is a copy: the card is the outermost `DCIM` or `M4ROOT`
/// in the path, or the source itself, and the folders next to it are free.
fn card_len(parts: &[String], drive: usize, probe: &Probe) -> (usize, bool) {
    let volume = volume_len(parts, drive, probe.mounted);
    if !(probe.system)(volume) && (probe.camera)(volume) {
        return (volume, true);
    }
    let camera = |p: &String| ["DCIM", "M4ROOT"].iter().any(|name| p.eq_ignore_ascii_case(name));
    (parts.iter().position(camera).map_or(parts.len(), |i| i + 1), false)
}

/// Folders the app writes to in a destination.
fn app_folders() -> impl Iterator<Item = &'static str> {
    COPY_DIRS.into_iter().chain([EXPORT_DIR, RETOUCHED_DIR, META_DIR])
}

/// Which file on disk a path is. Catches what names don't: a drive that
/// ignores case, a folder mounted in two places.
#[cfg(unix)]
fn file_id(path: &Path) -> Option<(u64, u64)> {
    use std::os::unix::fs::MetadataExt;
    // Some network file systems have no file numbers.
    path.metadata().ok().map(|m| (m.dev(), m.ino())).filter(|(_, ino)| *ino != 0)
}

/// On Windows resolved paths compared without case already say it all.
#[cfg(not(unix))]
fn file_id(_: &Path) -> Option<(u64, u64)> {
    None
}

fn names(path: &Path) -> Vec<String> {
    parts(&path.to_string_lossy(), cfg!(windows))
}

/// Whether `path` is `folder` or lies in it (both resolved).
fn inside(path: &Path, folder: &Path) -> bool {
    names(path).starts_with(&names(folder))
        || file_id(folder).is_some_and(|id| path.ancestors().any(|p| file_id(p) == Some(id)))
}

/// The device a folder is on.
#[cfg(unix)]
fn device(path: &Path) -> Option<u64> {
    use std::os::unix::fs::MetadataExt;
    path.metadata().ok().map(|m| m.dev())
}

/// Whether another volume is mounted at a resolved folder: the device changes.
/// A bind mount or a btrfs subvolume can look like a volume of its own.
#[cfg(unix)]
fn is_mount(path: &Path) -> bool {
    let above = path.parent().and_then(device);
    above.is_some() && device(path).is_some_and(|d| above != Some(d))
}

/// Resolving follows links and junctions, so the only one left in a resolved
/// path is a folder with a volume (without a drive letter) mounted in it.
#[cfg(not(unix))]
fn is_mount(path: &Path) -> bool {
    path.is_symlink()
}

/// The folder that the first `n` of a path's `len` names are.
fn leading(path: &Path, len: usize, n: usize) -> &Path {
    path.ancestors().nth(len.saturating_sub(n)).unwrap_or(path)
}

/// The root of the volume holding a resolved path.
#[cfg(any(test, not(unix)))]
fn volume(path: &Path) -> &Path {
    let parts = names(path);
    let drive = drive_len(&path.to_string_lossy(), cfg!(windows));
    leading(path, parts.len(), volume_len(&parts, drive, &|n| is_mount(leading(path, parts.len(), n))))
}

/// Whether the volume with this root holds the system or the user's home.
#[cfg(unix)]
fn is_system(root: &Path) -> bool {
    // By device: on macOS parts of one volume show up in several places.
    let dev = device(root);
    let same = |p: &Path| dev.is_some() && device(p) == dev;
    root.parent().is_none() || same(Path::new("/")) || std::env::home_dir().is_some_and(|home| same(&home))
}

#[cfg(not(unix))]
fn is_system(root: &Path) -> bool {
    std::env::home_dir().is_some_and(|home| names(volume(&resolve(&home))) == names(root))
}

/// Whether camera folders lie directly in `root`. Read from the disk, as a card
/// can spell them in any case.
fn has_camera_folders(root: &Path) -> bool {
    let holds = |dir: &Path, name: &str| -> Option<PathBuf> {
        let entries = std::fs::read_dir(dir).ok()?;
        entries.flatten().find(|e| e.file_name().eq_ignore_ascii_case(name)).map(|e| e.path()).filter(|p| p.is_dir())
    };
    holds(root, "DCIM").is_some() || holds(root, "PRIVATE").is_some_and(|p| holds(&p, "M4ROOT").is_some())
}

/// The source of a scan and what can't be written to because of it.
#[derive(Clone, Debug)]
struct Source {
    folder: PathBuf,
    /// The card, or the folder that counts as one (see `card_len`).
    card: PathBuf,
    /// The card is a whole volume.
    whole: bool,
}

impl Source {
    fn new(path: &Path) -> Self {
        let folder = resolve(path);
        let parts = names(&folder);
        let at = |n: usize| leading(&folder, parts.len(), n);
        let probe = Probe {
            mounted: &|n| is_mount(at(n)),
            system: &|n| is_system(at(n)),
            camera: &|n| has_camera_folders(at(n)),
        };
        let (len, whole) = card_len(&parts, drive_len(&folder.to_string_lossy(), cfg!(windows)), &probe);
        Source { card: at(len).to_path_buf(), whole, folder }
    }

    /// Whether a resolved path is on the card.
    fn holds(&self, path: &Path) -> bool {
        inside(path, &self.card) || (self.whole && self.same_device(path))
    }

    /// Whether a path, made yet or not, is on the card's device: a folder of
    /// the card can be mounted somewhere else too.
    #[cfg(unix)]
    fn same_device(&self, path: &Path) -> bool {
        device(&self.card).is_some_and(|d| path.ancestors().find_map(device) == Some(d))
    }

    /// On Windows resolved paths already say it all.
    #[cfg(not(unix))]
    fn same_device(&self, _: &Path) -> bool {
        false
    }

    /// See `overlap`.
    fn overlaps(&self, dest: &Path) -> bool {
        let dest = resolve(dest);
        self.holds(&dest)
            || app_folders().any(|name| {
                // One of them can be a link, even one into the card.
                let folder = resolve(&dest.join(name));
                inside(&self.folder, &folder) || self.holds(&folder)
            })
    }
}

/// Whether a source and a destination can't be used together. Refused are:
/// - a destination on the card: the source itself or a folder in it, the `DCIM`
///   it lies in, or anywhere on a camera's card (see `card_len`);
/// - a source that is or lies in a folder the app writes to in the destination
///   (`jpg/`, `export/`...): the copies would land among the originals.
///
/// Any other folder around the source is fine: `Photos/Import` can be sorted
/// into `Photos`.
pub fn overlap(source: &Path, dest: &Path) -> bool {
    Source::new(source).overlaps(dest)
}

#[derive(Default)]
struct State {
    files: HashSet<PathBuf>,
    /// The last scan's, as its card was when the scan started.
    source: Option<Source>,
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
        // The disk is asked before the lock: it can take its time.
        let source = Source::new(Path::new(source));
        self.lock().source = Some(source);
    }

    /// Whether `path` is on the scanned card.
    pub fn on_source(&self, path: &Path) -> bool {
        let source = self.lock().source.clone();
        source.is_some_and(|s| s.holds(&resolve(path)))
    }

    /// `Ok` if the destination is there and can be used with the scanned
    /// source. For every command that writes to it, before anything else. A
    /// missing one (drive pulled out) is refused too: its files would read as
    /// empty, and the next save would replace them.
    pub fn check_dest(&self, dest: &str) -> Result<(), String> {
        let path = Path::new(dest);
        if !path.is_dir() {
            return Err(format!("Destination folder does not exist: {dest}"));
        }
        let source = self.lock().source.clone();
        if source.is_some_and(|s| s.overlaps(path)) {
            return Err(format!("Destination folder overlaps the source: {dest}"));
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

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("fotocull-roots-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        for sub in ["card/DCIM/100MSDCF", "card2", "photos/import"] {
            std::fs::create_dir_all(dir.join(sub)).unwrap();
        }
        dir
    }

    /// A computer for the card rule, with `/` between names on every system.
    struct Disk {
        windows: bool,
        /// Roots of mounted volumes (drives and shares are roots anyway).
        mounts: &'static [&'static str],
        system: &'static [&'static str],
        /// Volume roots with camera folders directly in them.
        camera: &'static [&'static str],
    }

    impl Disk {
        /// The card's names for a source, joined with `/`, and if it is a whole volume.
        fn card(&self, source: &str) -> (String, bool) {
            let parts = parts(source, self.windows);
            let is = |list: &'static [&'static str]| {
                let parts = &parts;
                move |n: usize| list.contains(&parts[..n].join("/").as_str())
            };
            let probe = Probe { mounted: &is(self.mounts), system: &is(self.system), camera: &is(self.camera) };
            let (len, whole) = card_len(&parts, drive_len(source, self.windows), &probe);
            (parts[..len].join("/"), whole)
        }
    }

    #[test]
    fn a_volume_with_camera_folders_is_a_card_as_a_whole() {
        let linux = Disk {
            windows: false,
            mounts: &["media/a/SONY", "media/a/USB", "home"],
            system: &["", "home"],
            // `/DCIM` and `/home/DCIM` don't make the system a card.
            camera: &["", "home", "media/a/SONY"],
        };
        let mac = Disk {
            windows: false,
            mounts: &["Users", "Volumes/SONY"],
            system: &["", "Users"],
            camera: &["Users", "Volumes/SONY"],
        };
        let windows = Disk {
            windows: true,
            // A card without a letter, mounted in a folder of C.
            mounts: &["c:/cards/sony"],
            system: &["c:"],
            camera: &["c:", "c:/cards/sony", "d:", "e:", "laptop/sony"],
        };
        for (disk, source, card) in [
            (&linux, "/media/a/SONY", "media/a/SONY"),
            (&linux, "/media/a/SONY/DCIM/100MSDCF", "media/a/SONY"),
            (&linux, "/media/a/SONY/PRIVATE", "media/a/SONY"),
            (&linux, "/media/a/SONY/PRIVATE/M4ROOT/CLIP", "media/a/SONY"),
            (&linux, "/media/a/SONY/MISC", "media/a/SONY"),
            (&mac, "/Volumes/SONY/PRIVATE", "Volumes/SONY"),
            (&windows, r"\\?\E:\", "e:"),
            (&windows, r"\\?\E:\PRIVATE", "e:"),
            (&windows, r"E:\DCIM\100MSDCF", "e:"),
            (&windows, r"\\?\C:\Cards\SONY\MISC", "c:/cards/sony"),
            (&windows, r"\\?\UNC\laptop\SONY\MISC", "laptop/sony"),
            // A data drive looks the same.
            (&windows, r"D:\Import", "d:"),
        ] {
            assert_eq!(disk.card(source), (card.to_string(), true), "{source}");
        }
        for (disk, source, card) in [
            (&linux, "/media/a/USB", "media/a/USB"),
            (&linux, "/media/a/USB/photos", "media/a/USB/photos"),
            (&linux, "/media/a/USB/old/DCIM/100MSDCF", "media/a/USB/old/DCIM"),
            (&linux, "/home/a/DCIM", "home/a/DCIM"),
            (&linux, "/home/a/Pictures/DCIM/100MSDCF", "home/a/Pictures/DCIM"),
            (&linux, "/home/DCIM/100MSDCF", "home/DCIM"),
            (&linux, "/DCIM/100MSDCF", "DCIM"),
            (&linux, "/", ""),
            (&mac, "/Users/a/Pictures/dcim/100MSDCF", "Users/a/Pictures/dcim"),
            (&windows, r"\\?\C:\Users\a\DCIM\100MSDCF", "c:/users/a/dcim"),
            (&windows, r"C:\DCIM\100MSDCF", "c:/dcim"),
            (&windows, r"C:\Cards\old", "c:/cards/old"),
            (&windows, r"\\nas\foto\DCIM\100MSDCF", "nas/foto/dcim"),
            (&windows, r"\\nas\foto\2026", "nas/foto/2026"),
        ] {
            assert_eq!(disk.card(source), (card.to_string(), false), "{source}");
        }
    }

    #[test]
    fn a_copied_card_is_its_outermost_camera_folder() {
        let disk = Disk { windows: false, mounts: &[], system: &[""], camera: &[] };
        for (source, card) in [
            ("/x/PRIVATE/M4ROOT/CLIP", "x/PRIVATE/M4ROOT"),
            ("/x/private/m4root", "x/private/m4root"),
            ("/x/DCIM/copy/DCIM/100", "x/DCIM"),
            ("/x/PRIVATE/M4ROOT/DCIM", "x/PRIVATE/M4ROOT"),
            // Whole names only.
            ("/x/PRIVATE", "x/PRIVATE"),
            ("/x/DCIM-old/1", "x/DCIM-old/1"),
        ] {
            assert_eq!(disk.card(source), (card.to_string(), false), "{source}");
        }
    }

    #[test]
    fn camera_folders_found_in_any_case_and_only_directly() {
        let dir = scratch("camera");
        assert!(has_camera_folders(&dir.join("card")));
        assert!(!has_camera_folders(&dir));
        assert!(!has_camera_folders(&dir.join("gone")));
        let video = dir.join("card2");
        std::fs::create_dir_all(video.join("Private/other")).unwrap();
        assert!(!has_camera_folders(&video));
        std::fs::create_dir_all(video.join("Private/m4root")).unwrap();
        assert!(has_camera_folders(&video));
        std::fs::write(dir.join("photos/dcim"), "a file").unwrap();
        assert!(!has_camera_folders(&dir.join("photos")));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_volume_with_the_home_is_the_system() {
        let home = resolve(&std::env::home_dir().unwrap());
        let root = volume(&home);
        assert!(home.starts_with(root));
        assert!(is_system(root), "{}", root.display());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_mount_is_a_volume_of_its_own() {
        assert_eq!(volume(Path::new("/proc/bus")), Path::new("/proc"));
        assert!(!is_system(Path::new("/proc")));
        assert!(is_system(Path::new("/")));
    }

    #[test]
    fn windows_paths_compare_without_prefix_and_case() {
        let inside = |a: &str, b: &str| parts(a, true).starts_with(&parts(b, true));
        assert!(inside(r"e:\Photos", r"\\?\E:\"));
        assert!(inside(r"\\?\e:\dcim\100MSDCF", r"E:\DCIM"));
        assert!(inside(r"\\NAS\foto\2026", r"\\?\UNC\nas\Foto"));
        assert!(inside("E:/DCIM", r"E:\DCIM\"));
        assert!(!inside(r"E:\DCIM2", r"E:\DCIM"));
        assert!(!inside(r"D:\", r"E:\"));
        assert!(!inside(r"\\nas\foto", r"\\nas\video"));
    }

    #[test]
    fn unix_paths_compare_whole_names_with_case() {
        let inside = |a: &str, b: &str| parts(a, false).starts_with(&parts(b, false));
        assert!(inside("/home", "/"));
        assert!(inside("/card/out", "/card/"));
        assert!(!inside("/", "/home"));
        assert!(!inside("/card2", "/card"));
        assert!(!inside("/Card", "/card"));
    }

    #[test]
    fn destination_on_the_card_is_refused() {
        let dir = scratch("card");
        let card = dir.join("card");
        for (folder, dest) in [
            ("", ""),
            ("", "DCIM"),
            ("", "new/deeper"),
            ("DCIM", "DCIM"),
            ("DCIM", "DCIM/new"),
            ("DCIM/100MSDCF", "DCIM"),
            ("DCIM/100MSDCF", "DCIM/new"),
            ("DCIM/100MSDCF", "DCIM/../DCIM"),
        ] {
            assert!(overlap(&card.join(folder), &card.join(dest)), "{folder} -> {dest}");
        }
        for dest in ["", "card", "card/out", "card2", "photos", "card/../card2"] {
            assert!(!overlap(&card.join("DCIM/100MSDCF"), &dir.join(dest)), "{dest}");
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// As if `card` in the scratch folder were a volume.
    fn on_volume(card: &Path, source: &str) -> Source {
        Source { folder: resolve(&card.join(source)), card: resolve(card), whole: true }
    }

    #[test]
    fn nothing_goes_on_a_whole_card() {
        let dir = scratch("whole");
        let card = dir.join("card");
        for source in ["", "DCIM", "DCIM/100MSDCF", "PRIVATE", "MISC"] {
            for dest in ["", "DCIM", "out", "new/deeper", "DCIM/../new"] {
                assert!(on_volume(&card, source).overlaps(&card.join(dest)), "{source} -> {dest}");
            }
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn source_in_the_destination_but_not_where_the_app_writes() {
        let dir = scratch("import");
        let photos = dir.join("photos");
        assert!(!overlap(&photos.join("import"), &photos));
        assert!(!overlap(&photos.join("import/jpg"), &photos));
        for name in ["jpg", "raw", "video", "unique", "unique/jpg", "export", "export/Group/web", "retouched", ".fotocull"] {
            assert!(overlap(&photos.join(name), &photos), "{name}");
        }
        // The other way round everything lands in the source.
        assert!(overlap(&photos, &photos.join("import")));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn overlap_sees_through_links() {
        use std::os::unix::fs::symlink;
        let dir = scratch("links");
        let (card, link, photos) = (dir.join("card"), dir.join("link"), dir.join("photos"));
        symlink(&card, &link).unwrap();
        assert!(overlap(&card, &link));
        assert!(overlap(&card, &link.join("new")));
        assert!(overlap(&link, &card.join("DCIM")));
        assert!(overlap(&link.join("DCIM"), &card.join("DCIM/new")));
        assert!(!overlap(&link, &dir.join("card2")));
        // The destination's own folder can be a link too.
        symlink(photos.join("import"), photos.join("jpg")).unwrap();
        assert!(overlap(&photos.join("import"), &photos));
        assert!(!overlap(&card, &photos));
        symlink(card.join("DCIM"), photos.join("raw")).unwrap();
        assert!(overlap(&card, &photos), "copies would go to the card");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn dest_checked_against_the_scanned_source() {
        let dir = scratch("check");
        let s = |sub: &str| dir.join(sub).to_string_lossy().to_string();
        let roots = Roots::default();
        assert!(roots.check_dest(&s("card")).is_ok(), "nothing scanned yet");
        assert!(!roots.on_source(&dir.join("card/report.csv")));
        roots.set_source(&s("card/DCIM"));
        assert!(roots.check_dest(&s("card")).is_ok(), "a copy, not a card");
        assert!(roots.check_dest(&s("card/DCIM")).is_err());
        assert!(roots.check_dest(&s("photos")).is_ok());
        assert!(roots.check_dest(&s("gone")).is_err());
        assert!(roots.on_source(&dir.join("card/DCIM/report.csv")));
        assert!(!roots.on_source(&dir.join("card/report.csv")));
        assert!(!roots.on_source(&dir.join("photos/report.csv")));
        assert!(!roots.on_source(&dir.join("report.csv")), "next to the card");
        roots.lock().source = Some(on_volume(&dir.join("card"), "DCIM"));
        assert!(roots.check_dest(&s("card")).is_err());
        assert!(roots.on_source(&dir.join("card/report.csv")));
        // Another scan, another source.
        roots.set_source(&s("photos/import"));
        assert!(roots.check_dest(&s("card")).is_ok());
        assert!(roots.check_dest(&s("photos")).is_ok());
        assert!(roots.check_dest(&s("photos/import")).is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// The crate's source files without their tests.
    fn sources() -> Vec<(String, String)> {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        walkdir::WalkDir::new(&dir)
            .into_iter()
            .map(|e| e.unwrap())
            .filter(|e| e.file_type().is_file())
            .map(|e| {
                let name = e.path().strip_prefix(&dir).unwrap().to_string_lossy().into_owned();
                let code = std::fs::read_to_string(e.path()).unwrap();
                let code = code.split("#[cfg(test)]\nmod tests").next().unwrap().to_string();
                (name, code)
            })
            .collect()
    }

    #[test]
    fn every_command_given_the_destination_checks_it() {
        // These only read it.
        const READERS: [&str; 2] = ["renamed_targets", "open_in_editor"];
        let mut checked = Vec::new();
        for (file, code) in sources() {
            for command in code.split("\n#[tauri::command]\n").skip(1) {
                let body = command.split("\n}\n").next().unwrap();
                let name = body.split("fn ").nth(1).and_then(|s| s.split('(').next()).unwrap().to_string();
                if !body.contains("dest_dir") && !body.contains(".dest()") || READERS.contains(&name.as_str()) {
                    continue;
                }
                // A save dialog can go anywhere, so it checks what was picked.
                let guard = if name == "save_csv" { ".on_source(" } else { "check_dest(" };
                assert!(body.contains(guard), "{file}: {name} writes to the destination unchecked");
                checked.push(name);
            }
        }
        for name in ["copy_media", "session_put", "event_put", "export_categories", "open_dest_folder", "save_csv"] {
            assert!(checked.iter().any(|c| c == name), "{name} not found");
        }
    }

    #[test]
    fn copies_go_to_the_known_folders_only() {
        let (_, code) = sources().into_iter().find(|(f, _)| f == "copy.rs").unwrap();
        let joined: Vec<&str> = code.split(".join(\"").skip(1).filter_map(|s| s.split('"').next()).collect();
        assert!(!joined.is_empty());
        for name in joined {
            assert!(COPY_DIRS.contains(&name), "{name}");
        }
    }
}
