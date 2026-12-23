use std::collections::HashSet;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::jobs::{CancelToken, Jobs, Throttle, PROGRESS_EVERY};
use crate::manifest::{hash_file, hash_file_with, target_key, target_stem, Book, ManifestEntry, VideoEntry};
use crate::names::sanitize_name;
use crate::rename_new::{is_empty_file, rename_new};
use crate::roots::Roots;

/// One accepted photo to copy, sent from the frontend.
#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CopyJob {
    pub base_name: String,
    pub jpg_path: Option<String>,
    pub arw_path: Option<String>,
    /// Identity hash from the scan: SHA-256 of the JPG, or of the ARW when the
    /// photo has no JPG. The manifest key.
    pub hash: String,
    /// Copy the companion ARW too (ignored for ARW-only photos, which always copy).
    pub include_arw: bool,
    /// New base name, or empty/None to keep the original.
    pub new_name: Option<String>,
}

/// Result of the whole copy batch.
#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct CopyReport {
    /// Photos copied successfully.
    pub copied: usize,
    /// Individual files written (JPG + ARW).
    pub files_copied: usize,
    /// Per-photo error messages (batch continues past failures).
    pub errors: Vec<String>,
    /// Identity hashes copied in this batch.
    pub copied_hashes: Vec<String>,
    /// Identity hashes skipped because the manifest already had them.
    pub already_copied: Vec<String>,
    /// Items that failed, so the app can keep their decisions for a retry.
    pub failed: Vec<CopyFailure>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CopyFailure {
    pub hash: String,
    pub name: String,
    pub error: String,
}

/// What happened to one item of a batch.
#[derive(Debug, PartialEq)]
enum Outcome {
    /// Copied; the number of files written.
    Copied(usize),
    /// Already in the manifest (copied earlier, or twice in this batch).
    AlreadyCopied,
}

impl CopyReport {
    fn record(&mut self, hash: &str, name: &str, result: Result<Outcome, String>) {
        match result {
            Ok(Outcome::Copied(files)) => {
                self.copied += 1;
                self.files_copied += files;
                self.copied_hashes.push(hash.to_string());
            }
            Ok(Outcome::AlreadyCopied) => self.already_copied.push(hash.to_string()),
            Err(e) => {
                self.errors.push(format!("{name}: {e}"));
                self.failed.push(CopyFailure {
                    hash: hash.to_string(),
                    name: name.to_string(),
                    error: e,
                });
            }
        }
    }
}

/// Photos and videos of one copy run.
#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct MediaCopyReport {
    pub photos: CopyReport,
    pub videos: CopyReport,
    /// Stopped by the user; the item in progress was rolled back.
    pub cancelled: bool,
}

/// Copy progress (event `copy://progress`). Bytes give the ETA.
#[derive(Serialize, Clone, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CopyProgress {
    pub job_id: String,
    pub done: usize,
    pub total: usize,
    pub bytes_done: u64,
    pub bytes_total: u64,
    /// Name of the item being copied.
    pub current: String,
}

/// Called with each chunk's size; an error (cancel) stops the copy.
pub(crate) type OnChunk<'a> = &'a mut dyn FnMut(u64) -> Result<(), String>;

fn extension_of(path: &str) -> String {
    Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_string()
}

/// A candidate file name: `base` + optional `_n` suffix + `.ext`.
pub(crate) fn candidate_name(base: &str, n: usize, ext: &str) -> String {
    if n == 0 {
        format!("{base}.{ext}")
    } else {
        format!("{base}_{n}.{ext}")
    }
}

/// Lowercased names of the files in `dir` (none if it doesn't exist yet).
/// A folder that can't be listed is an error: its files would look like free
/// names.
fn dir_names(dir: &Path) -> Result<HashSet<String>, String> {
    let entries = match std::fs::read_dir(dir) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(HashSet::new()),
        other => other,
    };
    entries
        .and_then(|list| list.map(|e| Ok(e?.file_name().to_string_lossy().to_lowercase())).collect())
        .map_err(|e| format!("Cannot list {}: {e}", dir.display()))
}

/// A target name is free when no file, no copy in flight (from any computer)
/// and no manifest entry (a copy whose file hasn't synced here yet) uses it.
/// Case-insensitive: Windows and macOS would clash anyway.
fn is_free(names: &HashSet<String>, book: &Book, rel: &str, name: &str) -> bool {
    let lc = name.to_lowercase();
    let in_flight = format!("{lc}.");
    !names.contains(&lc)
        && !names.iter().any(|n| n.starts_with(&in_flight) && n.ends_with(PART_SUFFIX))
        && !book.is_taken(rel)
}

/// Suffix of an in-flight copy. A file only gets its real name once its bytes
/// are on disk and verified, so an interrupted copy never looks finished.
pub(crate) const PART_SUFFIX: &str = ".fotocull-part";

/// `<dst>.<machine>.fotocull-part`: the computer in the name lets each one
/// clean up only its own leftovers in a shared folder.
pub(crate) fn part_path(dst: &Path, machine: &str) -> PathBuf {
    let mut name = dst.file_name().unwrap_or_default().to_os_string();
    name.push(format!(".{machine}{PART_SUFFIX}"));
    dst.with_file_name(name)
}

/// Give a verified part file its real name; a file already there stays.
fn finish(tmp: &Path, dst: &Path) -> Result<(), String> {
    rename_new(tmp, dst).map_err(|e| match e.kind() {
        std::io::ErrorKind::AlreadyExists => format!("{} already exists", dst.display()),
        _ => format!("cannot finish {}: {e}", dst.display()),
    })
}

/// A verified copy still under its temporary name. Dropping it removes that
/// file, if it hasn't been renamed into place.
struct Part {
    path: PathBuf,
    hash: String,
}

impl Drop for Part {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

/// Copy `src` into the `.fotocull-part` file of `dst`: stream while hashing the
/// source bytes, flush to disk, re-read the copy and compare hashes.
/// With `scanned`, the hash from the scan, a source with other content is an
/// error: the card was changed or swapped, and it would be recorded as the
/// wrong photo.
/// On any failure (or cancel, via `on_chunk`) the partial file is removed.
/// Never touches `src`.
fn copy_part(src: &Path, dst: &Path, machine: &str, scanned: Option<&str>, on_chunk: OnChunk) -> Result<Part, String> {
    use sha2::{Digest, Sha256};

    let mut part = Part { path: part_path(dst, machine), hash: String::new() };
    let tmp = &part.path;
    let mut input =
        std::fs::File::open(src).map_err(|e| format!("cannot open {}: {e}", src.display()))?;
    let mut output = std::fs::File::create(tmp)
        .map_err(|e| format!("cannot create {}: {e}", tmp.display()))?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1024 * 1024];
    loop {
        let n = input
            .read(&mut buf)
            .map_err(|e| format!("read error in {}: {e}", src.display()))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        output
            .write_all(&buf[..n])
            .map_err(|e| format!("write error in {}: {e}", tmp.display()))?;
        on_chunk(n as u64)?;
    }
    let source_hash = format!("{:x}", hasher.finalize());
    if scanned.is_some_and(|want| want != source_hash) {
        return Err("changed on the card since the scan; scan again".to_string());
    }
    output
        .sync_all()
        .map_err(|e| format!("cannot flush {}: {e}", tmp.display()))?;
    drop(output);

    if hash_file(&tmp.to_string_lossy())? != source_hash {
        return Err(format!("copy of {} is corrupted (hash mismatch)", src.display()));
    }
    part.hash = source_hash;
    Ok(part)
}

/// Copy `src` to `dst` safely: into a verified part file, and only then rename
/// it into place. An existing `dst` is an error, never replaced. Returns the
/// SHA-256 of the content.
pub(crate) fn copy_verified(src: &Path, dst: &Path, machine: &str, on_chunk: OnChunk) -> Result<String, String> {
    let part = copy_part(src, dst, machine, None, on_chunk)?;
    finish(&part.path, dst)?;
    Ok(part.hash.clone())
}

/// Names `place` tries before it gives up.
const MAX_CLASHES: usize = 1000;

/// Give the part files of one item, each with its folder and extension, their
/// real names: `base` with one suffix for all, `n` or the next one that is
/// `free` and turns out not to exist. Files can still exist under a free name:
/// one that appeared during the copy, or one whose name only the filesystem
/// takes for the same (another Unicode form or case).
fn place(
    parts: &[(Part, PathBuf, String)],
    base: &str,
    mut n: usize,
    free: impl Fn(usize) -> bool,
) -> Result<Vec<PathBuf>, String> {
    for _ in 0..MAX_CLASHES {
        while !free(n) {
            n += 1;
        }
        let targets: Vec<PathBuf> =
            parts.iter().map(|(_, dir, ext)| dir.join(candidate_name(base, n, ext))).collect();
        let failed = parts
            .iter()
            .zip(&targets)
            .enumerate()
            .find_map(|(i, ((part, ..), dst))| rename_new(&part.path, dst).err().map(|e| (i, e)));
        let Some((placed, e)) = failed else {
            return Ok(targets);
        };
        // The pair moves on together: what got its name goes back.
        for ((part, ..), dst) in parts.iter().zip(&targets).take(placed) {
            rename_new(dst, &part.path).map_err(|e| {
                let _ = std::fs::remove_file(dst);
                format!("cannot rename {}: {e}", dst.display())
            })?;
        }
        if e.kind() != std::io::ErrorKind::AlreadyExists {
            return Err(format!("cannot finish {}: {e}", targets[placed].display()));
        }
        n += 1;
    }
    Err(format!("no free name for {base}"))
}

/// Write `bytes` to `dst` the way `copy_verified` copies: into a
/// `.fotocull-part` file, flushed, re-read and compared by hash, then renamed,
/// never over an existing file.
/// Returns the SHA-256 of the content.
pub(crate) fn write_verified(bytes: &[u8], dst: &Path, machine: &str) -> Result<String, String> {
    use sha2::{Digest, Sha256};

    let tmp = part_path(dst, machine);
    let result = (|| {
        let mut output = std::fs::File::create(&tmp)
            .map_err(|e| format!("cannot create {}: {e}", tmp.display()))?;
        output
            .write_all(bytes)
            .map_err(|e| format!("write error in {}: {e}", tmp.display()))?;
        output
            .sync_all()
            .map_err(|e| format!("cannot flush {}: {e}", tmp.display()))?;
        drop(output);
        let want = format!("{:x}", Sha256::digest(bytes));
        if hash_file(&tmp.to_string_lossy())? != want {
            return Err(format!("{} is corrupted (hash mismatch)", dst.display()));
        }
        finish(&tmp, dst)?;
        Ok(want)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result
}

/// Remove this computer's `.fotocull-part` leftovers of an interrupted earlier
/// run, and untagged ones from versions before 1.4. Other computers' parts may
/// be copies still running there.
/// An empty file under the name an own part was meant for goes too: the part
/// was only started because nothing had that name, and a crash in `rename_new`
/// leaves just this pair.
fn remove_stale_parts(dest: &Path, machine: &str) {
    let own = format!(".{machine}{PART_SUFFIX}");
    let untagged = |name: &str| {
        name.strip_suffix(PART_SUFFIX).is_some_and(|stem| {
            [".jpg", ".jpeg", ".arw", ".mp4"].iter().any(|ext| stem.ends_with(ext))
        })
    };
    for sub in ["jpg", "raw", "video", "unique/jpg", "unique/raw", "unique/video"] {
        let Ok(entries) = std::fs::read_dir(dest.join(sub)) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if let Some(target) = name.strip_suffix(&own) {
                let target = entry.path().with_file_name(target);
                // An empty part was never finished, so nothing took the name.
                if is_empty_file(&target) && !is_empty_file(&entry.path()) {
                    let _ = std::fs::remove_file(target);
                }
            }
            let name = name.to_lowercase();
            if name.ends_with(&own) || untagged(&name) {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
}

/// Copy accepted photos and video clips into the destination folder following
/// the rules in CLAUDE.md. Never modifies the source: copy only. Updates the
/// manifest atomically after each item (crash-safe idempotency).
/// `cancel_job(job_id)` stops it after rolling back the item in progress.
#[tauri::command]
pub async fn copy_media(
    app: AppHandle,
    dest_dir: String,
    job_id: String,
    photos: Vec<CopyJob>,
    videos: Vec<VideoJob>,
) -> Result<MediaCopyReport, String> {
    let roots = app.state::<Roots>();
    roots.check_dest(&dest_dir)?;
    let sources = photos
        .iter()
        .flat_map(|p| [p.jpg_path.as_deref(), p.arw_path.as_deref()])
        .flatten()
        .chain(videos.iter().map(|v| v.path.as_str()));
    roots.check_all(sources)?;
    roots.set_dest(&dest_dir);
    let token = app.state::<Jobs>().start(&job_id);
    let handle = app.clone();
    let id = job_id.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let mut throttle = Throttle::new(PROGRESS_EVERY);
        run_batch(&dest_dir, crate::machine::id(), photos, videos, &token, |p| {
            if p.done == p.total || throttle.ready() {
                let _ = handle.emit("copy://progress", CopyProgress { job_id: id.clone(), ..p.clone() });
            }
        })
    })
    .await
    .map_err(|e| format!("Copy task aborted: {e}"));
    app.state::<Jobs>().finish(&job_id);
    result?
}

fn file_size(path: &str) -> u64 {
    std::fs::metadata(path).map(|m| m.len()).unwrap_or(0)
}

/// Bytes a photo job will write.
fn photo_bytes(job: &CopyJob) -> u64 {
    let jpg = job.jpg_path.as_deref().map(file_size).unwrap_or(0);
    let copy_arw = job.include_arw || job.jpg_path.is_none();
    let arw = match &job.arw_path {
        Some(p) if copy_arw => file_size(p),
        _ => 0,
    };
    jpg + arw
}

/// The copy loop, without the app handle so tests can drive it.
fn run_batch(
    dest_dir: &str,
    machine: &str,
    photos: Vec<CopyJob>,
    videos: Vec<VideoJob>,
    token: &CancelToken,
    mut on_progress: impl FnMut(&CopyProgress),
) -> Result<MediaCopyReport, String> {
    let dest = Path::new(dest_dir);
    if !dest.is_dir() {
        return Err(format!("Destination folder does not exist: {dest_dir}"));
    }

    remove_stale_parts(dest, machine);
    let mut book = Book::open(dest_dir, machine)?;
    let mut report = MediaCopyReport::default();
    let sizes: Vec<u64> = photos
        .iter()
        .map(photo_bytes)
        .chain(videos.iter().map(|v| file_size(&v.path)))
        .collect();
    let mut progress = CopyProgress {
        total: sizes.len(),
        bytes_total: sizes.iter().sum(),
        ..Default::default()
    };
    on_progress(&progress);

    enum Item {
        Photo(CopyJob),
        Video(VideoJob),
    }
    let items = photos.into_iter().map(Item::Photo).chain(videos.into_iter().map(Item::Video));
    for (item, size) in items.zip(sizes) {
        if token.is_cancelled() {
            report.cancelled = true;
            break;
        }
        let start = progress.bytes_done;
        let (hash, name) = match &item {
            Item::Photo(j) => (j.hash.clone(), j.base_name.clone()),
            Item::Video(j) => (j.hash.clone(), j.base_name.clone()),
        };
        progress.current = name.clone();
        let result = {
            let mut on_chunk = |n: u64| {
                token.check()?;
                progress.bytes_done += n;
                on_progress(&progress);
                Ok(())
            };
            match &item {
                Item::Photo(j) => copy_one(dest, j, &mut book, &mut on_chunk),
                Item::Video(j) => copy_one_video(dest, j, &mut book, &mut on_chunk),
            }
        };
        if result.is_err() && token.is_cancelled() {
            // Rolled back by copy_one; not a failure, just stopped.
            report.cancelled = true;
            break;
        }
        match item {
            Item::Photo(_) => report.photos.record(&hash, &name, result),
            Item::Video(_) => report.videos.record(&hash, &name, result),
        }
        // Skipped or failed items count as done, so the ETA stays honest.
        progress.bytes_done = start + size;
        progress.done += 1;
        on_progress(&progress);
    }
    Ok(report)
}

/// Copy a single photo, unless the manifest already has it.
fn copy_one(dest: &Path, job: &CopyJob, book: &mut Book, on_chunk: OnChunk) -> Result<Outcome, String> {
    if let Some(entry) = book.photo(&job.hash) {
        // Copied before without its ARW, and the ARW is wanted now.
        let wants_raw = job.include_arw && job.jpg_path.is_some() && job.arw_path.is_some();
        if wants_raw && entry.target_arw_path.is_none() && entry.target_jpg_path.is_some() {
            let entry = entry.clone();
            return add_arw(dest, job, book, entry, on_chunk);
        }
        return Ok(Outcome::AlreadyCopied);
    }

    // Renamed when a usable new name was given → goes to `unique/`. The name is
    // sanitized here too, so nothing typed can leave the destination folder.
    let new_name = job.new_name.as_deref().and_then(sanitize_name);
    let renamed = new_name.is_some();
    let target_base = new_name.as_deref().unwrap_or(&job.base_name);

    let root = if renamed { dest.join("unique") } else { dest.to_path_buf() };
    let jpg_dir = root.join("jpg");
    let raw_dir = root.join("raw");

    let has_jpg = job.jpg_path.is_some();
    // JPG present: copy the ARW only if toggled. ARW-only: always copy the ARW.
    let copy_arw = job.arw_path.is_some() && (job.include_arw || !has_jpg);

    let jpg_ext = job.jpg_path.as_deref().map(extension_of);
    let arw_ext = job.arw_path.as_deref().map(extension_of);

    // Resolve a suffix that is free for every file we're about to write, so the
    // JPG and ARW of a pair keep a common base name.
    let sub = if renamed { "unique/" } else { "" };
    let jpg_names = if has_jpg { dir_names(&jpg_dir)? } else { HashSet::new() };
    let raw_names = if copy_arw { dir_names(&raw_dir)? } else { HashSet::new() };
    let free = |n: usize| {
        let jpg_free = jpg_ext.as_ref().is_none_or(|ext| {
            let name = candidate_name(target_base, n, ext);
            is_free(&jpg_names, book, &format!("{sub}jpg/{name}"), &name)
        });
        let arw_free = !copy_arw
            || arw_ext.as_ref().is_none_or(|ext| {
                let name = candidate_name(target_base, n, ext);
                is_free(&raw_names, book, &format!("{sub}raw/{name}"), &name)
            });
        jpg_free && arw_free
    };
    let mut n = 0usize;
    while !free(n) {
        n += 1;
    }

    let machine = book.machine().to_string();
    // The files get their names once all are copied, so a failed ARW never
    // leaves a lone JPG that would be copied again as `_1` next time. What
    // identifies the photo (the JPG, or an ARW without one) must be what the
    // scan saw.
    let mut parts: Vec<(Part, PathBuf, String)> = Vec::new();
    let mut copy = |kind: &str, src: &str, dir: PathBuf, ext: &str, scanned: Option<&str>| {
        std::fs::create_dir_all(&dir).map_err(|e| format!("Cannot create {}: {e}", dir.display()))?;
        let dst = dir.join(candidate_name(target_base, n, ext));
        let part = copy_part(Path::new(src), &dst, &machine, scanned, on_chunk)
            .map_err(|e| format!("{kind}: {e}"))?;
        parts.push((part, dir, ext.to_string()));
        Ok::<(), String>(())
    };
    if let (Some(src), Some(ext)) = (&job.jpg_path, &jpg_ext) {
        copy("JPG", src, jpg_dir, ext, Some(&job.hash))?;
    }
    if let (true, Some(src), Some(ext)) = (copy_arw, &job.arw_path, &arw_ext) {
        copy("ARW", src, raw_dir, ext, (!has_jpg).then_some(job.hash.as_str()))?;
    }
    let mut targets = place(&parts, target_base, n, free)?.into_iter();
    let jpg_dst = if has_jpg { targets.next() } else { None };
    let arw_dst = targets.next();
    let arw_hash = if copy_arw { parts.last().map(|(part, ..)| part.hash.clone()) } else { None };

    // Record in the manifest (keyed by the identity hash) and persist
    // atomically, so the photo is skipped on every later scan.
    let entry = ManifestEntry {
        original_name: job.base_name.clone(),
        target_name: target_base.to_string(),
        target_jpg_path: jpg_dst.as_deref().map(|p| book.rel(p)),
        target_arw_path: arw_dst.as_deref().map(|p| book.rel(p)),
        arw_hash,
        renamed,
        date: chrono::Utc::now().to_rfc3339(),
    };
    book.add_photo(job.hash.clone(), entry)?;

    Ok(Outcome::Copied(parts.len()))
}

/// Copy the ARW of a photo copied earlier without it, under its JPG's name:
/// `[unique/]raw/<stem of the JPG>.ARW`. A file already there with the same
/// content is taken as is; a different one is never overwritten, and the ARW
/// is never renamed around it (the pair would lose its common name).
/// The JPG on the card is hashed again first: only it says whose ARW this is.
fn add_arw(
    dest: &Path,
    job: &CopyJob,
    book: &mut Book,
    mut entry: ManifestEntry,
    on_chunk: OnChunk,
) -> Result<Outcome, String> {
    let (Some(card_jpg), Some(src), Some(jpg)) =
        (job.jpg_path.as_deref(), job.arw_path.as_deref(), entry.target_jpg_path.clone())
    else {
        return Err("Nothing to add".to_string());
    };
    if hash_file_with(card_jpg, on_chunk)? != job.hash {
        return Err("JPG changed on the card since the scan; scan again".to_string());
    }
    let rel_dir = if target_key(&jpg).starts_with("unique/") { "unique/raw" } else { "raw" };
    let name = format!("{}.{}", target_stem(&jpg), extension_of(src));
    let rel = format!("{rel_dir}/{name}");
    let raw_dir = rel_dir.split('/').fold(dest.to_path_buf(), |p, c| p.join(c));
    let dst = raw_dir.join(&name);

    let (hash, files) = if dst.exists() {
        let have = hash_file_with(&dst.to_string_lossy(), &mut |_| on_chunk(0))?;
        if have != hash_file_with(src, on_chunk)? {
            return Err(format!("{rel} already exists with different content; left as it is"));
        }
        (have, 0)
    } else {
        if book.is_taken(&rel) || !is_free(&dir_names(&raw_dir)?, book, &rel, &name) {
            return Err(format!("{rel} is taken by another photo"));
        }
        std::fs::create_dir_all(&raw_dir)
            .map_err(|e| format!("Cannot create {}: {e}", raw_dir.display()))?;
        let machine = book.machine().to_string();
        let hash = copy_verified(Path::new(src), &dst, &machine, on_chunk)
            .map_err(|e| format!("ARW: {e}"))?;
        (hash, 1)
    };
    entry.target_arw_path = Some(rel);
    entry.arw_hash = Some(hash);
    book.add_photo(job.hash.clone(), entry)?;
    Ok(Outcome::Copied(files))
}

/// One accepted video clip to copy, sent from the frontend.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoJob {
    pub base_name: String,
    pub path: String,
    /// SHA-256 of the MP4 (for manifest dedup).
    pub hash: String,
    /// New base name, or empty/None to keep the original.
    pub new_name: Option<String>,
}

/// Copy one clip: default-named clips go to `video/`, renamed ones to
/// `unique/video/`.
fn copy_one_video(
    dest: &Path,
    job: &VideoJob,
    book: &mut Book,
    on_chunk: OnChunk,
) -> Result<Outcome, String> {
    if book.has_video(&job.hash) {
        return Ok(Outcome::AlreadyCopied);
    }

    let new_name = job.new_name.as_deref().and_then(sanitize_name);
    let renamed = new_name.is_some();
    let target_base = new_name.as_deref().unwrap_or(&job.base_name);

    let dir = if renamed {
        dest.join("unique").join("video")
    } else {
        dest.join("video")
    };
    let ext = extension_of(&job.path);

    // Find a free suffix so a name clash doesn't overwrite an earlier clip.
    let sub = if renamed { "unique/" } else { "" };
    let names = dir_names(&dir)?;
    let free = |n: usize| {
        let name = candidate_name(target_base, n, &ext);
        is_free(&names, book, &format!("{sub}video/{name}"), &name)
    };
    let mut n = 0usize;
    while !free(n) {
        n += 1;
    }

    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Cannot create {}: {e}", dir.display()))?;
    let dst = dir.join(candidate_name(target_base, n, &ext));
    let machine = book.machine().to_string();
    let part = copy_part(Path::new(&job.path), &dst, &machine, Some(&job.hash), on_chunk)
        .map_err(|e| format!("MP4: {e}"))?;
    let parts = [(part, dir, ext.clone())];
    let dst = place(&parts, target_base, n, free)?.remove(0);

    let entry = VideoEntry {
        original_name: job.base_name.clone(),
        target_name: target_base.to_string(),
        target_path: book.rel(&dst),
        renamed,
        date: chrono::Utc::now().to_rfc3339(),
    };
    book.add_video(job.hash.clone(), entry)?;

    Ok(Outcome::Copied(1))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::jobs::CANCELLED;
    use crate::manifest::load_manifest;

    fn book(dest: &Path) -> Book {
        Book::open(&dest.to_string_lossy(), "test").unwrap()
    }

    /// No-op chunk callback for single-file helpers.
    fn go() -> impl FnMut(u64) -> Result<(), String> {
        |_| Ok(())
    }

    /// Photos only, never cancelled.
    fn photos_batch(dest: &str, jobs: Vec<CopyJob>) -> CopyReport {
        run_batch(dest, "test", jobs, vec![], &CancelToken::default(), |_| {}).unwrap().photos
    }

    /// Fresh scratch folder under the system temp dir, unique per test.
    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "fotocull-test-{name}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn job(src: &Path, base: &str, arw: bool, new_name: Option<&str>) -> CopyJob {
        let jpg = src.join(format!("{base}.JPG"));
        std::fs::write(&jpg, format!("jpg bytes of {base}")).unwrap();
        CopyJob {
            base_name: base.to_string(),
            jpg_path: Some(jpg.to_string_lossy().to_string()),
            arw_path: arw.then(|| src.join(format!("{base}.ARW")).to_string_lossy().to_string()),
            hash: hash_file(&jpg.to_string_lossy()).unwrap(),
            include_arw: arw,
            new_name: new_name.map(str::to_string),
        }
    }

    /// A card folder and an empty destination under a fresh scratch root.
    fn card_and_dest(name: &str) -> (PathBuf, PathBuf, PathBuf) {
        let root = scratch(name);
        let (src, dest) = (root.join("card"), root.join("dest"));
        std::fs::create_dir_all(&src).unwrap();
        std::fs::create_dir_all(&dest).unwrap();
        (root, src, dest)
    }

    #[test]
    fn verified_copy_leaves_no_part_file() {
        let dir = scratch("verify");
        let src = dir.join("a.bin");
        std::fs::write(&src, vec![7u8; 3 * 1024 * 1024 + 11]).unwrap();
        let dst = dir.join("b.bin");
        let hash = copy_verified(&src, &dst, "test", &mut go()).unwrap();
        assert_eq!(hash, hash_file(&src.to_string_lossy()).unwrap());
        assert_eq!(std::fs::read(&dst).unwrap(), std::fs::read(&src).unwrap());
        assert!(!part_path(&dst, "test").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn failed_arw_rolls_back_the_jpg() {
        let root = scratch("rollback");
        let (src, dest) = (root.join("card"), root.join("dest"));
        std::fs::create_dir_all(&src).unwrap();
        std::fs::create_dir_all(&dest).unwrap();
        // The ARW is announced but missing on the card, so its copy fails.
        let j = job(&src, "DSC1", true, None);
        let mut book = book(&dest);
        let err = copy_one(&dest, &j, &mut book, &mut go());
        assert!(err.is_err());
        assert!(!dest.join("jpg/DSC1.JPG").exists(), "JPG must be rolled back");
        assert!(book.photo(&j.hash).is_none());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn name_clash_suffixes_both_files_of_a_pair() {
        let root = scratch("clash");
        let (src, dest) = (root.join("card"), root.join("dest"));
        std::fs::create_dir_all(&src).unwrap();
        std::fs::create_dir_all(dest.join("jpg")).unwrap();
        std::fs::write(dest.join("jpg/DSC1.JPG"), b"older").unwrap();
        let j = job(&src, "DSC1", true, None);
        std::fs::write(src.join("DSC1.ARW"), b"raw bytes").unwrap();
        let mut book = book(&dest);
        let outcome = copy_one(&dest, &j, &mut book, &mut go()).unwrap();
        assert_eq!(outcome, Outcome::Copied(2));
        assert!(dest.join("jpg/DSC1_1.JPG").exists());
        assert!(dest.join("raw/DSC1_1.ARW").exists());
        assert_eq!(std::fs::read(dest.join("jpg/DSC1.JPG")).unwrap(), b"older");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn arw_only_photo_is_recorded_under_its_arw_hash() {
        let root = scratch("arwonly");
        let (src, dest) = (root.join("card"), root.join("dest"));
        std::fs::create_dir_all(&src).unwrap();
        std::fs::create_dir_all(&dest).unwrap();
        let arw = src.join("DSC9.ARW");
        std::fs::write(&arw, b"only raw").unwrap();
        let hash = hash_file(&arw.to_string_lossy()).unwrap();
        let j = CopyJob {
            base_name: "DSC9".into(),
            jpg_path: None,
            arw_path: Some(arw.to_string_lossy().to_string()),
            hash: hash.clone(),
            include_arw: false,
            new_name: None,
        };
        let mut book = book(&dest);
        assert_eq!(
            copy_one(&dest, &j, &mut book, &mut go()).unwrap(),
            Outcome::Copied(1)
        );
        let entry = book.photo(&hash).expect("entry keyed by ARW hash");
        assert!(entry.target_jpg_path.is_none());
        assert_eq!(entry.arw_hash.as_deref(), Some(hash.as_str()));
        assert!(dest.join("raw/DSC9.ARW").exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn hostile_rename_stays_inside_unique() {
        let root = scratch("rename");
        let (src, dest) = (root.join("card"), root.join("dest"));
        std::fs::create_dir_all(&src).unwrap();
        std::fs::create_dir_all(&dest).unwrap();
        let j = job(&src, "DSC1", false, Some("../../escape 14/10"));
        let mut book = book(&dest);
        copy_one(&dest, &j, &mut book, &mut go()).unwrap();
        assert!(dest.join("unique/jpg/-..-escape 14-10.JPG").exists());
        assert!(!root.join("escape 14").exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn same_hash_twice_in_batch_copies_once() {
        let (root, src, dest) = card_and_dest("twice");
        let first = job(&src, "DSC1", false, None);
        // The same file again, as if it sat in a second card folder.
        let second = CopyJob {
            base_name: first.base_name.clone(),
            jpg_path: first.jpg_path.clone(),
            arw_path: None,
            hash: first.hash.clone(),
            include_arw: false,
            new_name: None,
        };
        let hash = first.hash.clone();
        let report = photos_batch(&dest.to_string_lossy(), vec![first, second]);
        assert_eq!(report.copied_hashes, vec![hash.clone()]);
        assert_eq!(report.already_copied, vec![hash.clone()]);
        assert!(dest.join("jpg/DSC1.JPG").exists());
        assert!(!dest.join("jpg/DSC1_1.JPG").exists(), "no duplicate copy");
        let manifest = load_manifest(&dest.to_string_lossy()).unwrap();
        let entry = manifest.entries.get(&hash).unwrap();
        assert!(entry.target_jpg_path.as_deref().unwrap().ends_with("DSC1.JPG"));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn report_lists_only_successful_hashes() {
        let (root, src, dest) = card_and_dest("report");
        let good = job(&src, "DSC1", false, None);
        // ARW announced but missing on the card: this pair fails.
        let bad = job(&src, "DSC2", true, None);
        let (good_hash, bad_hash) = (good.hash.clone(), bad.hash.clone());
        let mut calls = Vec::new();
        let token = CancelToken::default();
        let report = run_batch(&dest.to_string_lossy(), "test", vec![good, bad], vec![], &token, |p| {
            calls.push((p.done, p.total))
        })
        .unwrap()
        .photos;
        assert_eq!(report.copied, 1);
        assert_eq!(report.copied_hashes, vec![good_hash]);
        assert_eq!(report.failed.len(), 1);
        assert_eq!(report.failed[0].hash, bad_hash);
        assert_eq!(report.errors.len(), 1);
        assert_eq!(calls.first(), Some(&(0, 2)));
        assert_eq!(calls.last(), Some(&(2, 2)));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn video_already_in_manifest_skipped() {
        let (root, src, dest) = card_and_dest("video");
        let clip = src.join("C0001.MP4");
        std::fs::write(&clip, b"video bytes").unwrap();
        let hash = hash_file(&clip.to_string_lossy()).unwrap();
        let make = || VideoJob {
            base_name: "C0001".into(),
            path: clip.to_string_lossy().to_string(),
            hash: hash.clone(),
            new_name: None,
        };
        let dest_dir = dest.to_string_lossy().to_string();
        let token = CancelToken::default();
        let first = run_batch(&dest_dir, "test", vec![], vec![make()], &token, |_| {}).unwrap().videos;
        assert_eq!(first.copied_hashes, vec![hash.clone()]);
        let again = run_batch(&dest_dir, "test", vec![], vec![make()], &token, |_| {}).unwrap().videos;
        assert_eq!(again.copied, 0);
        assert_eq!(again.already_copied, vec![hash]);
        assert!(!dest.join("video/C0001_1.MP4").exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn cancel_mid_file_removes_part_and_rolls_back_jpg() {
        let (root, src, dest) = card_and_dest("cancel-mid");
        let j = job(&src, "DSC1", true, None);
        std::fs::write(src.join("DSC1.ARW"), vec![9u8; 3 * 1024 * 1024]).unwrap();
        let mut book = book(&dest);
        // Let the JPG through, then cancel during the ARW's second chunk.
        let jpg_len = std::fs::metadata(j.jpg_path.as_ref().unwrap()).unwrap().len();
        let mut seen = 0u64;
        let mut on_chunk = |n: u64| {
            seen += n;
            if seen > jpg_len + 1024 * 1024 {
                Err(CANCELLED.to_string())
            } else {
                Ok(())
            }
        };
        let err = copy_one(&dest, &j, &mut book, &mut on_chunk);
        assert!(err.unwrap_err().contains(CANCELLED));
        assert!(!dest.join("jpg/DSC1.JPG").exists(), "JPG rolled back");
        assert!(!dest.join("raw/DSC1.ARW").exists());
        assert!(!part_path(&dest.join("raw/DSC1.ARW"), "test").exists(), "no part file left");
        assert!(book.photo(&j.hash).is_none());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn cancel_before_start_copies_nothing() {
        let (root, src, dest) = card_and_dest("cancel-start");
        let token = CancelToken::default();
        token.cancel();
        let report = run_batch(&dest.to_string_lossy(), "test", vec![job(&src, "DSC1", false, None)], vec![], &token, |_| {})
            .unwrap();
        assert!(report.cancelled);
        assert_eq!(report.photos.copied, 0);
        assert!(report.photos.failed.is_empty(), "a cancel is not a failure");
        assert!(!dest.join("jpg").exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn bytes_total_matches_job_sizes() {
        let (root, src, dest) = card_and_dest("bytes");
        let a = job(&src, "DSC1", true, None);
        std::fs::write(src.join("DSC1.ARW"), vec![1u8; 5000]).unwrap();
        let b = job(&src, "DSC2", false, None);
        let expected = photo_bytes(&a) + photo_bytes(&b);
        assert!(expected > 5000);
        let mut last = CopyProgress::default();
        run_batch(&dest.to_string_lossy(), "test", vec![a, b], vec![], &CancelToken::default(), |p| {
            last = p.clone()
        })
        .unwrap();
        assert_eq!((last.done, last.total), (2, 2));
        assert_eq!((last.bytes_done, last.bytes_total), (expected, expected));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn two_machines_one_dest_lose_nothing() {
        let (root, src, dest) = card_and_dest("two-machines");
        let dest_dir = dest.to_string_lossy().to_string();
        let token = CancelToken::default();
        let one = job(&src, "DSC1", false, None);
        let two = job(&src, "DSC2", false, None);
        let (h1, h2) = (one.hash.clone(), two.hash.clone());
        run_batch(&dest_dir, "laptop-a", vec![one], vec![], &token, |_| {}).unwrap();
        run_batch(&dest_dir, "laptop-b", vec![two], vec![], &token, |_| {}).unwrap();
        assert!(dest.join(".fotocull/manifest-laptop-a.json").exists());
        assert!(dest.join(".fotocull/manifest-laptop-b.json").exists());
        let all = load_manifest(&dest_dir).unwrap();
        assert!(all.entries.contains_key(&h1) && all.entries.contains_key(&h2));
        // B sees what A copied.
        let again = job(&src, "DSC1", false, None);
        let report = run_batch(&dest_dir, "laptop-b", vec![again], vec![], &token, |_| {}).unwrap();
        assert_eq!(report.photos.already_copied, vec![h1]);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn manifest_stores_paths_relative_to_dest() {
        let (root, src, dest) = card_and_dest("relative");
        let j = job(&src, "DSC1", true, Some("Ania"));
        std::fs::write(src.join("DSC1.ARW"), b"raw").unwrap();
        let hash = j.hash.clone();
        photos_batch(&dest.to_string_lossy(), vec![j]);
        let all = load_manifest(&dest.to_string_lossy()).unwrap();
        let entry = &all.entries[&hash];
        assert_eq!(entry.target_jpg_path.as_deref(), Some("unique/jpg/Ania.JPG"));
        assert_eq!(entry.target_arw_path.as_deref(), Some("unique/raw/Ania.ARW"));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn name_used_by_another_machine_gets_a_suffix() {
        let (root, src, dest) = card_and_dest("taken");
        // Laptop A copied a DSC1.JPG; the manifest synced, the file not yet.
        std::fs::create_dir_all(dest.join(".fotocull")).unwrap();
        std::fs::write(
            dest.join(".fotocull/manifest-laptop-a.json"),
            r#"{"version":2,"entries":{"aa":{"originalName":"DSC1","targetName":"DSC1",
            "targetJpgPath":"jpg/DSC1.JPG","renamed":false,"date":"2026-12-01T10:00:00Z"}}}"#,
        )
        .unwrap();
        // And is copying a DSC2.JPG right now.
        std::fs::create_dir_all(dest.join("jpg")).unwrap();
        let theirs = dest.join("jpg/DSC2.JPG.laptop-a.fotocull-part");
        std::fs::write(&theirs, b"half").unwrap();

        let dest_dir = dest.to_string_lossy().to_string();
        let jobs = vec![job(&src, "DSC1", false, None), job(&src, "DSC2", false, None)];
        run_batch(&dest_dir, "laptop-b", jobs, vec![], &CancelToken::default(), |_| {}).unwrap();
        assert!(dest.join("jpg/DSC1_1.JPG").exists());
        assert!(!dest.join("jpg/DSC1.JPG").exists());
        assert!(dest.join("jpg/DSC2_1.JPG").exists());
        assert!(theirs.exists(), "another computer's copy in flight is left alone");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn own_stale_parts_are_removed() {
        let (root, _src, dest) = card_and_dest("stale");
        std::fs::create_dir_all(dest.join("raw")).unwrap();
        let mine = dest.join("raw/DSC1.ARW.laptop-b.fotocull-part");
        let old_version = dest.join("raw/DSC2.ARW.fotocull-part");
        let theirs = dest.join("raw/DSC3.ARW.laptop-a.fotocull-part");
        for f in [&mine, &old_version, &theirs] {
            std::fs::write(f, b"old").unwrap();
        }
        let dest_dir = dest.to_string_lossy().to_string();
        run_batch(&dest_dir, "laptop-b", vec![], vec![], &CancelToken::default(), |_| {}).unwrap();
        assert!(!mine.exists() && !old_version.exists());
        assert!(theirs.exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn old_manifest_with_absolute_paths_still_counts() {
        let (root, src, dest) = card_and_dest("v1");
        let j = job(&src, "DSC1", false, None);
        std::fs::create_dir_all(dest.join(".fotocull")).unwrap();
        let v1 = format!(
            r#"{{"version":1,"entries":{{"{}":{{"originalName":"DSC1","targetName":"DSC1",
            "targetJpgPath":"E:\\Photos\\jpg\\DSC1.JPG","renamed":false,
            "date":"2026-10-01T10:00:00Z"}}}}}}"#,
            j.hash
        );
        std::fs::write(dest.join(".fotocull/manifest.json"), v1).unwrap();
        let book = book(&dest);
        assert!(book.photo(&j.hash).is_some());
        assert!(book.is_taken("jpg/dsc1.jpg"));
        std::fs::remove_dir_all(root).unwrap();
    }

    /// Copy a photo without its ARW, then ask for the ARW.
    fn copy_then_add_raw(dest: &Path, j: CopyJob) -> (CopyReport, CopyReport) {
        let dest_dir = dest.to_string_lossy().to_string();
        let first = photos_batch(&dest_dir, vec![CopyJob { include_arw: false, ..j.clone() }]);
        let second = photos_batch(&dest_dir, vec![CopyJob { include_arw: true, ..j }]);
        (first, second)
    }

    #[test]
    fn add_arw_uses_suffixed_stem() {
        let (root, src, dest) = card_and_dest("add-suffix");
        std::fs::create_dir_all(dest.join("jpg")).unwrap();
        std::fs::write(dest.join("jpg/DSC1.JPG"), b"someone else's").unwrap();
        let j = job(&src, "DSC1", true, None);
        std::fs::write(src.join("DSC1.ARW"), b"raw").unwrap();
        let hash = j.hash.clone();
        let (first, second) = copy_then_add_raw(&dest, j);
        assert_eq!(first.files_copied, 1);
        assert_eq!(second.copied_hashes, vec![hash.clone()]);
        assert!(dest.join("raw/DSC1_1.ARW").exists());
        assert!(!dest.join("raw/DSC1.ARW").exists());
        let entry = &load_manifest(&dest.to_string_lossy()).unwrap().entries[&hash];
        assert_eq!(entry.target_arw_path.as_deref(), Some("raw/DSC1_1.ARW"));
        assert!(entry.arw_hash.is_some());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn add_arw_renamed_goes_to_unique_raw() {
        let (root, src, dest) = card_and_dest("add-unique");
        let j = job(&src, "DSC1", true, Some("Ania"));
        std::fs::write(src.join("DSC1.ARW"), b"raw").unwrap();
        copy_then_add_raw(&dest, j);
        assert!(dest.join("unique/raw/Ania.ARW").exists());
        assert!(!dest.join("raw").exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn add_arw_adopts_identical() {
        let (root, src, dest) = card_and_dest("add-same");
        let j = job(&src, "DSC1", true, None);
        std::fs::write(src.join("DSC1.ARW"), b"raw").unwrap();
        let dest_dir = dest.to_string_lossy().to_string();
        photos_batch(&dest_dir, vec![CopyJob { include_arw: false, ..j.clone() }]);
        // Copied by hand in the meantime.
        std::fs::create_dir_all(dest.join("raw")).unwrap();
        std::fs::write(dest.join("raw/DSC1.ARW"), b"raw").unwrap();
        let report = photos_batch(&dest_dir, vec![j.clone()]);
        assert_eq!(report.copied_hashes, vec![j.hash.clone()]);
        assert_eq!(report.files_copied, 0);
        assert!(!dest.join("raw/DSC1_1.ARW").exists());
        let entry = &load_manifest(&dest_dir).unwrap().entries[&j.hash];
        assert_eq!(entry.target_arw_path.as_deref(), Some("raw/DSC1.ARW"));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn add_arw_refuses_different() {
        let (root, src, dest) = card_and_dest("add-diff");
        let j = job(&src, "DSC1", true, None);
        std::fs::write(src.join("DSC1.ARW"), b"raw").unwrap();
        let dest_dir = dest.to_string_lossy().to_string();
        photos_batch(&dest_dir, vec![CopyJob { include_arw: false, ..j.clone() }]);
        std::fs::create_dir_all(dest.join("raw")).unwrap();
        std::fs::write(dest.join("raw/DSC1.ARW"), b"another photo's raw").unwrap();
        let report = photos_batch(&dest_dir, vec![j.clone()]);
        assert_eq!(report.failed.len(), 1);
        assert_eq!(std::fs::read(dest.join("raw/DSC1.ARW")).unwrap(), b"another photo's raw");
        assert!(!dest.join("raw/DSC1_1.ARW").exists(), "never renamed around");
        let entry = &load_manifest(&dest_dir).unwrap().entries[&j.hash];
        assert!(entry.target_arw_path.is_none());
        std::fs::remove_dir_all(root).unwrap();
    }

    fn clip_job(clip: &Path, hash: &str) -> VideoJob {
        VideoJob {
            base_name: "C0001".into(),
            path: clip.to_string_lossy().to_string(),
            hash: hash.to_string(),
            new_name: None,
        }
    }

    #[test]
    fn video_swapped_since_the_scan_is_not_recorded() {
        let (root, src, dest) = card_and_dest("video-swap");
        let clip = src.join("C0001.MP4");
        std::fs::write(&clip, b"clip A").unwrap();
        let hash_a = hash_file(&clip.to_string_lossy()).unwrap();
        // Another card in the reader: same path, another clip.
        std::fs::write(&clip, b"clip B").unwrap();
        let dest_dir = dest.to_string_lossy().to_string();
        let run = |hash: &str| {
            run_batch(&dest_dir, "test", vec![], vec![clip_job(&clip, hash)], &CancelToken::default(), |_| {})
                .unwrap()
                .videos
        };
        let report = run(&hash_a);
        assert_eq!((report.copied, report.failed.len()), (0, 1));
        assert!(report.failed[0].error.contains("changed on the card"), "{}", report.failed[0].error);
        assert_eq!(std::fs::read_dir(dest.join("video")).unwrap().count(), 0, "no file left");
        assert!(load_manifest(&dest_dir).unwrap().videos.is_empty());
        // The right card again: clip A copies under its own name.
        std::fs::write(&clip, b"clip A").unwrap();
        assert_eq!(run(&hash_a).copied_hashes, vec![hash_a.clone()]);
        assert_eq!(std::fs::read(dest.join("video/C0001.MP4")).unwrap(), b"clip A");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn add_arw_refuses_another_photos_raw() {
        let (root, src, dest) = card_and_dest("add-swap");
        let j = job(&src, "DSC1", true, None);
        let dest_dir = dest.to_string_lossy().to_string();
        photos_batch(&dest_dir, vec![CopyJob { include_arw: false, ..j.clone() }]);
        // Another card in the reader: same names, another photo.
        std::fs::write(src.join("DSC1.JPG"), b"another photo").unwrap();
        std::fs::write(src.join("DSC1.ARW"), b"another raw").unwrap();
        let refused = |why: &str| {
            let report = photos_batch(&dest_dir, vec![j.clone()]);
            assert_eq!((report.copied, report.failed.len()), (0, 1), "{why}");
            let entry = &load_manifest(&dest_dir).unwrap().entries[&j.hash];
            assert!(entry.target_arw_path.is_none() && entry.arw_hash.is_none(), "{why}");
            report.failed[0].error.clone()
        };
        assert!(refused("swapped card").contains("changed on the card"));
        assert!(!dest.join("raw").exists());
        // Nor is a matching file already in `raw/` taken for this photo's.
        std::fs::create_dir_all(dest.join("raw")).unwrap();
        std::fs::write(dest.join("raw/DSC1.ARW"), b"another raw").unwrap();
        refused("same raw in the destination");
        assert_eq!(std::fs::read(dest.join("raw/DSC1.ARW")).unwrap(), b"another raw");
        // The JPG is gone, so nothing says whose ARW this is.
        std::fs::remove_file(src.join("DSC1.JPG")).unwrap();
        refused("no JPG on the card");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn only_a_missing_folder_has_no_names() {
        let dir = scratch("names");
        assert!(dir_names(&dir.join("missing")).unwrap().is_empty());
        assert!(dir_names(&dir).unwrap().is_empty());
        std::fs::write(dir.join("DSC1.JPG"), b"x").unwrap();
        assert_eq!(dir_names(&dir).unwrap(), HashSet::from(["dsc1.jpg".to_string()]));
        // Not a folder: read_dir fails on every system, whoever runs the test.
        assert!(dir_names(&dir.join("DSC1.JPG")).is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn unlistable_folders_fail_the_item_and_overwrite_nothing() {
        use std::os::unix::fs::PermissionsExt;
        let (root, src, dest) = card_and_dest("unlistable");
        let subs = ["jpg", "raw", "video"].map(|s| dest.join(s));
        let chmod = |mode: u32| {
            for d in &subs {
                std::fs::set_permissions(d, std::fs::Permissions::from_mode(mode)).unwrap();
            }
        };
        let old = ["jpg/DSC1.JPG", "raw/DSC2.ARW", "video/C0001.MP4"].map(|f| dest.join(f));
        for (d, f) in subs.iter().zip(&old) {
            std::fs::create_dir_all(d).unwrap();
            std::fs::write(f, b"older").unwrap();
        }
        let clip = src.join("C0001.MP4");
        std::fs::write(&clip, b"clip").unwrap();
        let hash = hash_file(&clip.to_string_lossy()).unwrap();
        let arw = src.join("DSC2.ARW");
        std::fs::write(&arw, b"only raw").unwrap();
        let arw_only = CopyJob {
            base_name: "DSC2".into(),
            jpg_path: None,
            arw_path: Some(arw.to_string_lossy().to_string()),
            hash: hash_file(&arw.to_string_lossy()).unwrap(),
            include_arw: false,
            new_name: None,
        };
        // Files can be made and opened in them, but not listed.
        chmod(0o300);
        if std::fs::read_dir(&subs[0]).is_ok() {
            chmod(0o755);
            std::fs::remove_dir_all(root).unwrap();
            return; // root lists everything
        }
        let photos = vec![job(&src, "DSC1", false, None), arw_only];
        let report = run_batch(&dest.to_string_lossy(), "test", photos, vec![clip_job(&clip, &hash)], &CancelToken::default(), |_| {});
        chmod(0o755);
        let report = report.unwrap();
        for f in &old {
            assert_eq!(std::fs::read(f).unwrap(), b"older", "{}", f.display());
        }
        assert_eq!((report.photos.failed.len(), report.videos.failed.len()), (2, 1));
        for f in report.photos.failed.iter().chain(&report.videos.failed) {
            assert!(f.error.starts_with("Cannot list "), "{}", f.error);
        }
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_file_that_appears_during_the_copy_is_kept() {
        let dir = scratch("appears");
        let (src, dst) = (dir.join("a.bin"), dir.join("b.bin"));
        std::fs::write(&src, b"ours").unwrap();
        // A sync client or another program takes the name mid-copy.
        let mut on_chunk = |_| {
            std::fs::write(&dst, b"theirs").unwrap();
            Ok(())
        };
        let err = copy_verified(&src, &dst, "test", &mut on_chunk).unwrap_err();
        assert!(err.contains("already exists"), "{err}");
        assert!(write_verified(b"ours", &dst, "test").unwrap_err().contains("already exists"));
        assert_eq!(std::fs::read(&dst).unwrap(), b"theirs");
        assert!(!part_path(&dst, "test").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_name_taken_during_the_copy_moves_the_pair_to_the_next_suffix() {
        let (root, src, dest) = card_and_dest("late-clash");
        let j = job(&src, "DSC1", true, None);
        std::fs::write(src.join("DSC1.ARW"), b"our raw").unwrap();
        // `raw/` clashes at first and `jpg/` at `_1`, so the JPG has to step
        // back from a name it already got.
        let theirs = ["raw/DSC1.ARW", "jpg/DSC1_1.JPG", "video/C0001.MP4"].map(|f| dest.join(f));
        let mut chunks = 0;
        let mut on_chunk = |_| {
            chunks += 1;
            for f in &theirs {
                std::fs::create_dir_all(f.parent().unwrap()).unwrap();
                std::fs::write(f, b"theirs").unwrap();
            }
            Ok(())
        };
        let mut book = book(&dest);
        assert_eq!(copy_one(&dest, &j, &mut book, &mut on_chunk).unwrap(), Outcome::Copied(2));
        let clip = src.join("C0001.MP4");
        std::fs::write(&clip, b"our clip").unwrap();
        let clip = clip_job(&clip, &hash_file(&clip.to_string_lossy()).unwrap());
        std::fs::remove_file(&theirs[2]).unwrap();
        copy_one_video(&dest, &clip, &mut book, &mut on_chunk).unwrap();
        assert_eq!(chunks, 3, "each file is copied once");
        for f in &theirs {
            assert_eq!(std::fs::read(f).unwrap(), b"theirs", "{}", f.display());
        }
        assert_eq!(std::fs::read(dest.join("jpg/DSC1_2.JPG")).unwrap(), b"jpg bytes of DSC1");
        assert_eq!(std::fs::read(dest.join("raw/DSC1_2.ARW")).unwrap(), b"our raw");
        assert_eq!(std::fs::read(dest.join("video/C0001_1.MP4")).unwrap(), b"our clip");
        for sub in ["jpg", "raw", "video"] {
            assert_eq!(std::fs::read_dir(dest.join(sub)).unwrap().count(), 2, "nothing else in {sub}");
        }
        let entry = book.photo(&j.hash).unwrap();
        assert_eq!(entry.target_jpg_path.as_deref(), Some("jpg/DSC1_2.JPG"));
        assert_eq!(entry.target_arw_path.as_deref(), Some("raw/DSC1_2.ARW"));
        assert_eq!(entry.arw_hash, hash_file(&src.join("DSC1.ARW").to_string_lossy()).ok());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn endless_name_clashes_end_in_an_error() {
        let dir = scratch("clashes");
        for n in 0..MAX_CLASHES {
            std::fs::write(dir.join(candidate_name("a", n, "JPG")), b"").unwrap();
        }
        let src = dir.join("a.bin");
        std::fs::write(&src, b"ours").unwrap();
        let part = copy_part(&src, &dir.join("a.JPG"), "test", None, &mut go()).unwrap();
        let parts = [(part, dir.clone(), "JPG".to_string())];
        assert!(place(&parts, "a", 0, |_| true).unwrap_err().contains("no free name"));
        drop(parts);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), MAX_CLASHES + 1, "no part file left");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_swapped_photo_never_gets_a_real_name() {
        let dir = scratch("scanned");
        let (src, dst) = (dir.join("a.bin"), dir.join("b.bin"));
        std::fs::write(&src, b"another photo").unwrap();
        // Taken, so a rename before the check would say "already exists".
        std::fs::write(&dst, b"theirs").unwrap();
        let err = copy_part(&src, &dst, "test", Some("aa"), &mut go()).err().unwrap();
        assert!(err.contains("changed on the card"), "{err}");
        assert!(!part_path(&dst, "test").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn only_own_empty_leftovers_are_removed() {
        let (root, _src, dest) = card_and_dest("claims");
        let raw = dest.join("raw");
        std::fs::create_dir_all(&raw).unwrap();
        let own = "laptop-b.fotocull-part";
        for (name, bytes) in [
            ("DSC1.ARW", ""), // ours: a finished part next to it
            (&format!("DSC1.ARW.{own}"), "raw"),
            ("DSC2.ARW", "full"),
            (&format!("DSC2.ARW.{own}"), "raw"),
            ("DSC3.ARW", ""), // no part
            ("DSC4.ARW", ""),
            ("DSC4.ARW.laptop-a.fotocull-part", "raw"),
            ("DSC5.ARW", ""), // our part never got that far
            (&format!("DSC5.ARW.{own}"), ""),
        ] {
            std::fs::write(raw.join(name), bytes).unwrap();
        }
        remove_stale_parts(&dest, "laptop-b");
        let mut left: Vec<_> =
            std::fs::read_dir(&raw).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        left.sort();
        assert_eq!(left, ["DSC2.ARW", "DSC3.ARW", "DSC4.ARW", "DSC4.ARW.laptop-a.fotocull-part", "DSC5.ARW"]);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn add_arw_reports_and_cancels_the_jpg_read() {
        let (root, src, dest) = card_and_dest("add-progress");
        let j = job(&src, "DSC1", true, None);
        std::fs::write(src.join("DSC1.ARW"), b"raw").unwrap();
        photos_batch(&dest.to_string_lossy(), vec![CopyJob { include_arw: false, ..j.clone() }]);
        let mut book = book(&dest);
        let err = copy_one(&dest, &j, &mut book, &mut |_| Err(CANCELLED.to_string())).unwrap_err();
        assert_eq!(err, CANCELLED, "stopped before the ARW");
        let mut seen = 0;
        let mut on_chunk = |n| {
            seen += n;
            Ok(())
        };
        copy_one(&dest, &j, &mut book, &mut on_chunk).unwrap();
        assert_eq!(seen, photo_bytes(&j));
        std::fs::remove_dir_all(root).unwrap();
    }
}
