use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use walkdir::{DirEntry, WalkDir};

use crate::jobs::{CancelToken, Jobs};
use crate::roots::Roots;

/// One "photo" = a pair of files sharing a base name (stem).
/// The JPG is the preview, the ARW its companion; either one may be missing.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Photo {
    /// Base name without extension, e.g. "DSC01234".
    pub base_name: String,
    /// Path to the JPG file (if present).
    pub jpg_path: Option<String>,
    /// Path to the ARW file (if present).
    pub arw_path: Option<String>,
    /// Source directory of the pair (JPG directory preferred).
    pub source_dir: String,
}

/// One video clip (standalone `.mp4` — no pairing, no ARW companion).
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Video {
    /// Base name without extension, e.g. "MAH00001".
    pub base_name: String,
    /// Full path to the MP4 file.
    pub path: String,
    /// Directory the clip lives in.
    pub source_dir: String,
}

/// A folder or file the walk could not read or left out, and why.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Unreadable {
    pub path: String,
    pub error: String,
}

/// Result of a single source walk: photo pairs and video clips.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub photos: Vec<Photo>,
    pub videos: Vec<Video>,
    /// What could not be read, so photos there may be missing above.
    pub unreadable: Vec<Unreadable>,
}

/// Scan progress sent to the frontend via the `scan://progress` event.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ScanProgress {
    files_scanned: usize,
    images_found: usize,
}

/// A JPG or ARW found during the walk, before pairing.
struct FoundFile {
    dir: String,
    stem: String,
    full: String,
    is_raw: bool,
}

/// Accumulator for one pair while grouping.
#[derive(Default)]
struct Entry {
    stem: String,
    jpg_path: Option<String>,
    arw_path: Option<String>,
    jpg_dir: Option<String>,
    arw_dir: Option<String>,
}

impl Entry {
    fn into_photo(self) -> Photo {
        Photo {
            base_name: self.stem,
            jpg_path: self.jpg_path,
            arw_path: self.arw_path,
            source_dir: self.jpg_dir.or(self.arw_dir).unwrap_or_default(),
        }
    }
}

fn parent_dir(p: &Path) -> String {
    p.parent()
        .map(|d| d.to_string_lossy().to_string())
        .unwrap_or_default()
}

/// Group JPG and ARW files into photos.
///
/// A pair is a JPG and an ARW with the same stem in the **same folder**. Cards
/// reuse file numbers across folders (`100MSDCF/DSC00001` and
/// `101MSDCF/DSC00001` after a counter reset, or two cameras dumped into one
/// folder), so pairing by stem alone would silently drop a photo or marry one
/// shot's JPG to another shot's RAW. As a fallback, a lone JPG and a lone ARW
/// in different folders are paired only when the stem is unambiguous: exactly
/// one unpaired file of each kind carries it.
fn pair_files(files: Vec<FoundFile>) -> Vec<Photo> {
    let mut entries: HashMap<(String, String), Entry> = HashMap::new();
    let mut extra: Vec<Entry> = Vec::new();

    for f in files {
        let key = (f.dir.clone(), f.stem.to_lowercase());
        let e = entries.entry(key).or_default();
        let slot_taken = if f.is_raw { e.arw_path.is_some() } else { e.jpg_path.is_some() };
        if slot_taken {
            // Same stem twice in one folder (e.g. `.jpg` next to `.jpeg`): keep
            // both as separate photos instead of overwriting.
            let mut alone = Entry { stem: f.stem, ..Default::default() };
            if f.is_raw {
                alone.arw_path = Some(f.full);
                alone.arw_dir = Some(f.dir);
            } else {
                alone.jpg_path = Some(f.full);
                alone.jpg_dir = Some(f.dir);
            }
            extra.push(alone);
            continue;
        }
        if e.stem.is_empty() {
            e.stem = f.stem;
        }
        if f.is_raw {
            e.arw_path = Some(f.full);
            e.arw_dir = Some(f.dir);
        } else {
            e.jpg_path = Some(f.full);
            e.jpg_dir = Some(f.dir);
        }
    }

    let mut done: Vec<Entry> = Vec::new();
    // Unpaired entries by lowercase stem, split by which half they hold.
    let mut lone_jpg: HashMap<String, Vec<Entry>> = HashMap::new();
    let mut lone_arw: HashMap<String, Vec<Entry>> = HashMap::new();
    for e in entries.into_values().chain(extra) {
        match (&e.jpg_path, &e.arw_path) {
            (Some(_), Some(_)) => done.push(e),
            (Some(_), None) => lone_jpg.entry(e.stem.to_lowercase()).or_default().push(e),
            _ => lone_arw.entry(e.stem.to_lowercase()).or_default().push(e),
        }
    }

    for (stem, mut jpgs) in lone_jpg {
        match lone_arw.remove(&stem) {
            Some(mut arws) if jpgs.len() == 1 && arws.len() == 1 => {
                let mut jpg = jpgs.pop().unwrap();
                let arw = arws.pop().unwrap();
                jpg.arw_path = arw.arw_path;
                jpg.arw_dir = arw.arw_dir;
                done.push(jpg);
            }
            Some(arws) => {
                done.extend(jpgs);
                done.extend(arws);
            }
            None => done.extend(jpgs),
        }
    }
    done.extend(lone_arw.into_values().flatten());

    let mut photos: Vec<Photo> = done.into_iter().map(Entry::into_photo).collect();
    // Camera order: by name, then folder so same-named shots stay predictable.
    photos.sort_by(|a, b| {
        a.base_name
            .cmp(&b.base_name)
            .then_with(|| a.source_dir.cmp(&b.source_dir))
    });
    photos
}

/// The clip a Sony (XAVC S) sidecar belongs to, by name: the clip's own name,
/// then `T01` for a thumbnail (`C0001T01.JPG`) or `S01` for a low-res proxy
/// (`C0001S01.MP4`) of `C0001.MP4`.
fn sidecar_base(stem: &str, letter: u8) -> Option<&str> {
    let (base, tail) = stem.split_at_checked(stem.len().checked_sub(3)?)?;
    match tail.as_bytes() {
        [l, a, b] if *l == letter && a.is_ascii_digit() && b.is_ascii_digit() && !base.is_empty() => Some(base),
        _ => None,
    }
}

fn is_named(dir: &Path, name: &str) -> bool {
    dir.file_name().is_some_and(|n| n.eq_ignore_ascii_case(name))
}

/// Where the clips are, to tell their sidecars from real photos. A sidecar is
/// next to its clip, or on the card in a folder next to the clip's:
/// `M4ROOT/THMBNL` (thumbnails) and `M4ROOT/SUB` (proxies) beside
/// `M4ROOT/CLIP`. Anything else is shown, even with a matching name: a clip in
/// another folder says nothing about it. Nor does a JPG named just like a
/// clip: phones save a real `IMG_0001.JPG` next to `IMG_0001.MP4`.
#[derive(Default)]
struct Clips {
    /// (folder, name) of every clip.
    all: HashSet<(PathBuf, String)>,
    /// The same for clips in a `CLIP` folder, with the folder above it.
    on_card: HashSet<(PathBuf, String)>,
}

impl Clips {
    fn new(videos: &[Video]) -> Self {
        let mut clips = Clips::default();
        for v in videos {
            let dir = Path::new(&v.source_dir);
            clips.all.insert((dir.to_path_buf(), v.base_name.clone()));
            if let Some(up) = dir.parent().filter(|_| is_named(dir, "CLIP")) {
                clips.on_card.insert((up.to_path_buf(), v.base_name.clone()));
            }
        }
        clips
    }

    fn has_sidecar(&self, dir: &str, stem: &str, letter: u8, card_folder: &str) -> bool {
        let Some(base) = sidecar_base(stem, letter) else { return false };
        let dir = Path::new(dir);
        let has = |set: &HashSet<(PathBuf, String)>, d: &Path| set.contains(&(d.to_path_buf(), base.to_string()));
        has(&self.all, dir)
            || (is_named(dir, card_folder) && dir.parent().is_some_and(|up| has(&self.on_card, up)))
    }

    fn has_thumbnail(&self, dir: &str, stem: &str) -> bool {
        self.has_sidecar(dir, stem, b'T', "THMBNL")
    }

    fn has_proxy(&self, dir: &str, stem: &str) -> bool {
        self.has_sidecar(dir, stem, b'S', "SUB")
    }
}

/// Folders the system keeps on a drive, normally closed to users: not being
/// able to read them says nothing about the photos.
const SYSTEM_FOLDERS: [&str; 9] = [
    "System Volume Information",
    "$RECYCLE.BIN",
    "RECYCLER",
    ".Trashes",
    ".Spotlight-V100",
    ".fseventsd",
    ".DocumentRevisions-V100",
    ".TemporaryItems",
    "lost+found",
];

/// Whether `path` is one of those folders below `root`, or inside one.
fn in_system_folder(root: &Path, path: &Path) -> bool {
    path.strip_prefix(root).unwrap_or(path).components().any(|c| {
        SYSTEM_FOLDERS.iter().any(|name| c.as_os_str().eq_ignore_ascii_case(name))
    })
}

/// Recursively scan the source directory. Collects .jpg/.jpeg/.arw photo pairs
/// and standalone .mp4 clips (case-insensitive). Read-only — changes nothing.
/// Reports progress via `scan://progress` events; `cancel_job(job_id)` stops it.
/// The files found become the only ones the other commands accept, and the
/// webview may load them (deep zoom, video) through the asset protocol.
#[tauri::command]
pub async fn scan_source(
    app: AppHandle,
    path: String,
    job_id: String,
) -> Result<ScanResult, String> {
    let roots = app.state::<Roots>();
    roots.set_files(Vec::<String>::new());
    roots.set_source(&path);
    let token = app.state::<Jobs>().start(&job_id);
    let handle = app.clone();
    let root = path.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        scan_dir(&root, &token, |files_scanned, images_found| {
            let _ = handle.emit("scan://progress", ScanProgress { files_scanned, images_found });
        })
    })
    .await
    .map_err(|e| format!("Scan task aborted: {e}"));
    app.state::<Jobs>().finish(&job_id);
    let result = result??;

    roots.set_files(result.files());
    // Without it only deep zoom and video break; previews still work.
    if let Err(e) = app.asset_protocol_scope().allow_directory(&path, true) {
        eprintln!("fotocull: cannot grant media access: {e}");
    }
    Ok(result)
}

impl ScanResult {
    /// Every file path in the result.
    fn files(&self) -> Vec<String> {
        let photos = self
            .photos
            .iter()
            .flat_map(|p| [p.jpg_path.clone(), p.arw_path.clone()])
            .flatten();
        let videos = self.videos.iter().map(|v| v.path.clone());
        photos.chain(videos).collect()
    }
}

/// Why a file or link was left out. The frontend has a text for each.
const LINK: &str = "link";
const ODD_NAME: &str = "odd name";

fn is_media(path: &Path) -> bool {
    ["jpg", "jpeg", "arw", "mp4"].iter().any(|ext| path.extension().is_some_and(|e| e.eq_ignore_ascii_case(ext)))
}

/// Why the walk leaves out an entry that may hold photos or clips: links are
/// not followed (Windows junctions count as links), and a path that isn't
/// valid Unicode can't be passed to the frontend and back.
fn skipped(dent: &DirEntry) -> Option<&'static str> {
    let path = dent.path();
    if dent.path_is_symlink() {
        // The source itself may be a link.
        return (dent.depth() > 0 && (is_media(path) || path.is_dir())).then_some(LINK);
    }
    (dent.file_type().is_file() && is_media(path) && path.to_str().is_none()).then_some(ODD_NAME)
}

/// Keep `open_dirs` as the folders from the source down to `dent`. The source
/// always counts: a link to a folder is walked like one.
fn enter(open_dirs: &mut Vec<PathBuf>, dent: &DirEntry) {
    if dent.depth() == 0 || dent.file_type().is_dir() {
        open_dirs.truncate(dent.depth());
        open_dirs.push(dent.path().to_path_buf());
    }
}

/// The walk itself, without the app handle so tests can drive it.
fn scan_dir(
    root: &str,
    token: &CancelToken,
    mut on_progress: impl FnMut(usize, usize),
) -> Result<ScanResult, String> {
    let root_path = Path::new(root);
    if !root_path.is_dir() {
        return Err(format!("Source folder does not exist: {root}"));
    }

    let mut found: Vec<FoundFile> = Vec::new();
    let mut videos: Vec<Video> = Vec::new();
    let mut unreadable: Vec<Unreadable> = Vec::new();
    let mut files_scanned: usize = 0;
    // The folders from the root down to the one being listed: an error while
    // listing one carries only its depth.
    let mut open_dirs: Vec<PathBuf> = Vec::new();

    for dent in WalkDir::new(root_path).follow_links(false) {
        token.check()?;
        let dent = match dent {
            Ok(d) => d,
            Err(e) => {
                let error = e.io_error().map_or_else(|| e.to_string(), |io| io.to_string());
                if e.depth() == 0 {
                    return Err(format!("Cannot read source folder {root}: {error}"));
                }
                let listing = open_dirs.get(e.depth() - 1).map_or(root_path, PathBuf::as_path);
                let path = e.path().unwrap_or(listing);
                if !in_system_folder(root_path, path) {
                    unreadable.push(Unreadable { path: path.to_string_lossy().to_string(), error });
                }
                continue;
            }
        };
        enter(&mut open_dirs, &dent);
        if let Some(reason) = skipped(&dent) {
            if !in_system_folder(root_path, dent.path()) {
                unreadable.push(Unreadable { path: dent.path().to_string_lossy().to_string(), error: reason.to_string() });
            }
            continue;
        }
        if !dent.file_type().is_file() {
            continue;
        }
        files_scanned += 1;

        let path = dent.path();
        let ext = match path.extension().and_then(|e| e.to_str()) {
            Some(e) => e.to_ascii_lowercase(),
            None => continue,
        };

        let stem = match path.file_stem().and_then(|s| s.to_str()) {
            Some(s) => s.to_string(),
            None => continue,
        };
        let full = path.to_string_lossy().to_string();
        let dir = parent_dir(path);

        match ext.as_str() {
            "jpg" | "jpeg" | "arw" => found.push(FoundFile {
                dir,
                stem,
                full,
                is_raw: ext == "arw",
            }),
            "mp4" => {
                videos.push(Video {
                    base_name: stem,
                    path: full,
                    source_dir: dir,
                });
            }
            _ => {}
        }

        // Report progress every 200 scanned files.
        if files_scanned.is_multiple_of(200) {
            on_progress(files_scanned, found.len());
        }
    }

    // Final progress event (100%).
    on_progress(files_scanned, found.len());

    // Proxy clips are the same content in low resolution, and thumbnails of
    // clips aren't photos: neither is shown.
    let clips = Clips::new(&videos);
    videos.retain(|v| !clips.has_proxy(&v.source_dir, &v.base_name));
    found.retain(|f| f.is_raw || !clips.has_thumbnail(&f.dir, &f.stem));
    let photos = pair_files(found);
    videos.sort_by(|a, b| a.base_name.cmp(&b.base_name));

    Ok(ScanResult { photos, videos, unreadable })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn f(dir: &str, name: &str) -> FoundFile {
        let (stem, ext) = name.rsplit_once('.').unwrap();
        FoundFile {
            dir: dir.to_string(),
            stem: stem.to_string(),
            full: format!("{dir}/{name}"),
            is_raw: ext.eq_ignore_ascii_case("arw"),
        }
    }

    fn summary(photos: &[Photo]) -> Vec<(String, Option<String>, Option<String>)> {
        photos
            .iter()
            .map(|p| (p.base_name.clone(), p.jpg_path.clone(), p.arw_path.clone()))
            .collect()
    }

    #[test]
    fn pairs_within_one_folder() {
        let photos = pair_files(vec![f("100", "DSC1.JPG"), f("100", "DSC1.ARW")]);
        assert_eq!(
            summary(&photos),
            vec![("DSC1".into(), Some("100/DSC1.JPG".into()), Some("100/DSC1.ARW".into()))]
        );
    }

    #[test]
    fn same_stem_in_two_folders_stays_two_photos() {
        let photos = pair_files(vec![
            f("100", "DSC1.JPG"),
            f("100", "DSC1.ARW"),
            f("101", "DSC1.JPG"),
            f("101", "DSC1.ARW"),
        ]);
        assert_eq!(photos.len(), 2);
        for p in &photos {
            let jpg_dir = p.jpg_path.as_deref().unwrap().split('/').next();
            let arw_dir = p.arw_path.as_deref().unwrap().split('/').next();
            assert_eq!(jpg_dir, arw_dir, "JPG and ARW must come from the same folder");
        }
    }

    #[test]
    fn lone_jpg_never_borrows_another_folders_raw() {
        // 100 has a full pair, 101 only a JPG: the 101 JPG must stay JPG-only.
        let photos = pair_files(vec![
            f("100", "DSC1.JPG"),
            f("100", "DSC1.ARW"),
            f("101", "DSC1.JPG"),
        ]);
        assert_eq!(photos.len(), 2);
        let lone = photos.iter().find(|p| p.arw_path.is_none()).unwrap();
        assert_eq!(lone.jpg_path.as_deref(), Some("101/DSC1.JPG"));
    }

    #[test]
    fn unambiguous_split_pair_is_joined_across_folders() {
        let photos = pair_files(vec![f("jpg", "DSC7.JPG"), f("raw", "DSC7.ARW")]);
        assert_eq!(
            summary(&photos),
            vec![("DSC7".into(), Some("jpg/DSC7.JPG".into()), Some("raw/DSC7.ARW".into()))]
        );
    }

    #[test]
    fn ambiguous_split_pairs_stay_apart() {
        let photos = pair_files(vec![
            f("a", "DSC7.JPG"),
            f("b", "DSC7.JPG"),
            f("c", "DSC7.ARW"),
        ]);
        assert_eq!(photos.len(), 3);
        assert!(photos.iter().all(|p| p.jpg_path.is_none() || p.arw_path.is_none()));
    }

    #[test]
    fn jpg_and_jpeg_with_one_stem_are_both_kept() {
        let photos = pair_files(vec![f("100", "IMG1.jpg"), f("100", "IMG1.jpeg")]);
        assert_eq!(photos.len(), 2);
    }

    #[test]
    fn stem_case_does_not_break_a_pair() {
        let photos = pair_files(vec![f("100", "dsc1.jpg"), f("100", "DSC1.ARW")]);
        assert_eq!(photos.len(), 1);
        assert!(photos[0].jpg_path.is_some() && photos[0].arw_path.is_some());
    }

    #[test]
    fn scan_cancel_stops_walk() {
        let dir = std::env::temp_dir().join(format!("fotocull-scan-cancel-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("DSC1.JPG"), b"x").unwrap();
        let root = dir.to_string_lossy().to_string();

        let token = CancelToken::default();
        let found = scan_dir(&root, &token, |_, _| {}).unwrap();
        assert_eq!(found.photos.len(), 1);

        token.cancel();
        let err = scan_dir(&root, &token, |_, _| {}).err();
        assert_eq!(err.as_deref(), Some(crate::jobs::CANCELLED));
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// A folder tree with these files, removed at the end of the test.
    struct Tree(PathBuf);

    impl Tree {
        fn new(name: &str, files: &[&str]) -> Self {
            let root = std::env::temp_dir().join(format!("fotocull-scan-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            std::fs::create_dir_all(&root).unwrap();
            for f in files {
                let path = root.join(f);
                std::fs::create_dir_all(path.parent().unwrap()).unwrap();
                std::fs::write(path, f).unwrap();
            }
            Tree(root)
        }

        fn scan(&self) -> Result<ScanResult, String> {
            scan_dir(&self.0.to_string_lossy(), &CancelToken::default(), |_, _| {})
        }

        /// Names of the photos and of the clips found.
        fn names(&self) -> (Vec<String>, Vec<String>) {
            let r = self.scan().unwrap();
            (
                r.photos.into_iter().map(|p| p.base_name).collect(),
                r.videos.into_iter().map(|v| v.base_name).collect(),
            )
        }
    }

    impl Drop for Tree {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn photo_named_like_a_clip_is_kept() {
        let t = Tree::new("same-stem", &["a/IMG_0001.JPG", "b/IMG_0001.MP4", "c/IMG_0002.JPG", "c/IMG_0002.MP4"]);
        assert_eq!(t.names().0, ["IMG_0001", "IMG_0002"]);
    }

    #[test]
    fn sony_sidecars_are_dropped_next_to_the_clip_and_on_the_card() {
        let t = Tree::new("sidecars", &[
            "flat/C0001.MP4",
            "flat/C0001T01.JPG",
            "flat/C0001S01.MP4",
            "PRIVATE/M4ROOT/CLIP/C0002.MP4",
            "PRIVATE/M4ROOT/THMBNL/C0002T01.JPG",
            "PRIVATE/M4ROOT/SUB/C0002S01.MP4",
            "XDROOT/Clip/C0003.MP4",
            "XDROOT/Thmbnl/C0003T01.JPG",
        ]);
        assert_eq!(t.names(), (vec![], vec!["C0001".into(), "C0002".into(), "C0003".into()]));
    }

    #[test]
    fn sidecar_names_elsewhere_are_kept() {
        let t = Tree::new("not-sidecars", &[
            // Another folder, and another card's thumbnail folder.
            "a/C0001.MP4",
            "b/C0001T01.JPG",
            "b/C0001S01.MP4",
            "card1/M4ROOT/CLIP/C0002.MP4",
            "card2/M4ROOT/THMBNL/C0002T01.JPG",
            // Next to a clip, but not a sidecar's name.
            "a/C0001X1.JPG",
            "a/C0001T1.JPG",
            "a/C0001A01.JPG",
        ]);
        let (photos, videos) = t.names();
        assert_eq!(photos, ["C0001A01", "C0001T01", "C0001T1", "C0001X1", "C0002T01"]);
        assert_eq!(videos, ["C0001", "C0001S01", "C0002"]);
    }

    #[test]
    fn sidecar_base_edges() {
        assert_eq!(sidecar_base("C0001T01", b'T'), Some("C0001"));
        assert_eq!(sidecar_base("C0001S01", b'T'), None);
        for stem in ["", "T0", "T01", "C0001T0x", "\u{17c}\u{17c}", "a\u{17c}01"] {
            assert_eq!(sidecar_base(stem, b'T'), None, "{stem}");
        }
    }

    #[test]
    fn system_folders_by_name_below_the_root_only() {
        let root = Path::new("/mnt/lost+found");
        for p in ["lost+found", ".Trashes/501", "$Recycle.Bin", "x/System Volume Information"] {
            assert!(in_system_folder(root, &root.join(p)), "{p}");
        }
        assert!(!in_system_folder(root, &root.join("DCIM/100MSDCF")));
        assert!(!in_system_folder(root, root));
    }

    #[cfg(unix)]
    #[test]
    fn links_to_media_are_listed_and_not_followed() {
        use std::os::unix::fs::symlink;
        let t = Tree::new("links", &["src/DSC1.JPG", "out/DSC2.JPG", "out/DSC3.ARW", "out/notes.txt"]);
        let (src, out) = (t.0.join("src"), t.0.join("out"));
        symlink(out.join("DSC2.JPG"), src.join("DSC2.JPG")).unwrap();
        symlink(out.join("gone.MP4"), src.join("C0001.mp4")).unwrap();
        symlink(&out, src.join("folder")).unwrap();
        symlink(out.join("notes.txt"), src.join("notes.txt")).unwrap();
        std::fs::create_dir(src.join(".Trashes")).unwrap();
        symlink(&out, src.join(".Trashes/old")).unwrap();
        let r = scan_dir(&src.to_string_lossy(), &CancelToken::default(), |_, _| {}).unwrap();
        assert_eq!(r.photos.len(), 1);
        assert!(r.videos.is_empty());
        let mut left: Vec<_> = r.unreadable.iter().map(|u| (PathBuf::from(&u.path), u.error.as_str())).collect();
        left.sort();
        let link = |name: &str| (src.join(name), LINK);
        assert_eq!(left, [link("C0001.mp4"), link("DSC2.JPG"), link("folder")]);
    }

    // macOS refuses such names.
    #[cfg(all(unix, not(target_os = "macos")))]
    #[test]
    fn media_with_names_not_in_unicode_is_listed() {
        use std::ffi::OsStr;
        use std::os::unix::ffi::OsStrExt;
        let t = Tree::new("odd-names", &["DSC1.JPG"]);
        let odd = |bytes: &[u8]| t.0.join(OsStr::from_bytes(bytes));
        std::fs::write(odd(b"za\xbf.JPG"), "x").unwrap();
        std::fs::write(odd(b"za\xbf.txt"), "x").unwrap();
        std::fs::create_dir(odd(b"dzie\xf1")).unwrap();
        std::fs::write(odd(b"dzie\xf1/DSC2.ARW"), "x").unwrap();
        let r = t.scan().unwrap();
        assert_eq!(r.photos.len(), 1);
        assert_eq!(r.unreadable.len(), 2, "{:?}", r.unreadable);
        assert!(r.unreadable.iter().all(|u| u.error == ODD_NAME));
    }

    #[cfg(unix)]
    #[test]
    fn a_linked_source_counts_among_the_open_folders() {
        let t = Tree::new("linked-root", &["card/DCIM/100/DSC1.JPG"]);
        let link = t.0.join("link");
        std::os::unix::fs::symlink(t.0.join("card"), &link).unwrap();
        let mut open = Vec::new();
        for dent in WalkDir::new(&link) {
            enter(&mut open, &dent.unwrap());
        }
        assert_eq!(open, [link.clone(), link.join("DCIM"), link.join("DCIM/100")]);
        let r = scan_dir(&link.to_string_lossy(), &CancelToken::default(), |_, _| {}).unwrap();
        assert_eq!(r.photos.len(), 1);
        assert!(r.unreadable.is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn unreadable_folders_are_reported_except_the_systems() {
        use std::os::unix::fs::PermissionsExt;
        let t = Tree::new("unreadable", &["DCIM/100/DSC1.JPG", "DCIM/101/DSC2.JPG", "lost+found/x", ".Trashes/501/x"]);
        let chmod = |dir: &Path, mode| std::fs::set_permissions(dir, std::fs::Permissions::from_mode(mode)).unwrap();
        let closed = ["DCIM/101", "lost+found", ".Trashes/501"].map(|d| t.0.join(d));
        closed.iter().for_each(|d| chmod(d, 0));
        // Root reads everything: nothing to test then.
        let as_root = std::fs::read_dir(&closed[0]).is_ok();
        let partial = t.scan();
        chmod(&t.0, 0);
        let whole = t.scan();
        chmod(&t.0, 0o755);
        closed.iter().for_each(|d| chmod(d, 0o755));
        if as_root {
            return;
        }
        let partial = partial.unwrap();
        assert_eq!(partial.photos.len(), 1);
        let paths: Vec<_> = partial.unreadable.iter().map(|u| PathBuf::from(&u.path)).collect();
        assert_eq!(paths, [closed[0].clone()]);
        assert!(!partial.unreadable[0].error.is_empty());
        assert!(whole.is_err_and(|e| e.starts_with("Cannot read source folder")));
    }
}
