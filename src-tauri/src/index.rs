use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager};

use crate::exif::{parse_meta, parse_meta_file, MediaMeta};
use crate::jobs::{CancelToken, Jobs, Throttle, PROGRESS_EVERY};
use crate::manifest::load_manifest;
use crate::roots::Roots;

/// Hashes and EXIF of files seen before, so a rescan of the same card reads
/// only new files instead of every byte again. Lives in the app cache dir.
const CACHE_FILE: &str = "index-cache.json";
const CACHE_VERSION: u32 = 1;
/// What reading the EXIF gives: 2 added the camera's serial number. Files
/// cached by an older version get their EXIF read again, from the head of the
/// file only, never hashed again.
const META_VERSION: u32 = 2;
/// Enough of a JPG to hold its EXIF (an APP1 segment is at most 64 KiB).
const META_HEAD: usize = 256 * 1024;
/// Entries not seen for this long are dropped on save.
const CACHE_MAX_AGE_SECS: i64 = 365 * 24 * 3600;

#[derive(Serialize, Deserialize, Default)]
struct IndexCache {
    #[serde(default)]
    version: u32,
    /// `path \x1f size \x1f mtime_ns` → what we learned about that file.
    #[serde(default)]
    entries: HashMap<String, CachedFile>,
}

#[derive(Serialize, Deserialize, Clone)]
struct CachedFile {
    hash: String,
    #[serde(default)]
    meta: Option<MediaMeta>,
    /// Unix seconds of the last scan that saw the file.
    seen: i64,
    /// `META_VERSION` of the EXIF read (0 before there was one).
    #[serde(default)]
    meta_v: u32,
}

static CACHE: Mutex<Option<IndexCache>> = Mutex::new(None);

/// One indexed file: its content hash (identity), whether the destination's
/// manifest already has it, and its EXIF. A file that can't be read gets an
/// `error` instead of failing the whole scan.
/// How a file was copied earlier: whether its ARW went with it, so the app can
/// offer to add a RAW left behind.
#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Copied {
    pub has_arw: bool,
    pub renamed: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct IndexResult {
    pub path: String,
    pub hash: Option<String>,
    /// Set when the destination already has this file (from any computer).
    pub copied: Option<Copied>,
    pub meta: Option<MediaMeta>,
    pub error: Option<String>,
}

/// Progress of `index_media` (event `index://progress`). Bytes count only
/// files that need reading (not the ones known from the cache), for an ETA.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct IndexProgress {
    pub job_id: String,
    pub done: usize,
    pub total: usize,
    pub kind: String,
    pub bytes_done: u64,
    pub bytes_total: u64,
}

fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn cache_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_cache_dir().ok().map(|d| d.join(CACHE_FILE))
}

fn load_cache(path: &Path) -> IndexCache {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<IndexCache>(&s).ok())
        .filter(|c| c.version == CACHE_VERSION)
        .unwrap_or(IndexCache {
            version: CACHE_VERSION,
            entries: HashMap::new(),
        })
}

/// Write the cache via temp + rename. Losing it only costs a slower next scan,
/// so failures are ignored.
fn save_cache(path: &Path, cache: &IndexCache) {
    let Some(dir) = path.parent() else { return };
    if std::fs::create_dir_all(dir).is_err() {
        return;
    }
    let Ok(json) = serde_json::to_string(cache) else { return };
    let tmp = path.with_extension("json.tmp");
    if std::fs::write(&tmp, json).is_ok() {
        let _ = std::fs::rename(&tmp, path);
    }
}

/// Cache key: a file is "the same" while its path, size and mtime are.
/// Returns the key and the file's size.
fn file_key(path: &str) -> Result<(String, u64), String> {
    let md = std::fs::metadata(path).map_err(|e| format!("cannot stat: {e}"))?;
    let mtime = md
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    Ok((format!("{path}\u{1f}{}\u{1f}{mtime}", md.len()), md.len()))
}

/// Fill `buf` as far as the file allows (a single `read` may return less).
fn read_full(file: &mut std::fs::File, buf: &mut [u8]) -> std::io::Result<usize> {
    let mut filled = 0;
    while filled < buf.len() {
        let n = file.read(&mut buf[filled..])?;
        if n == 0 {
            break;
        }
        filled += n;
    }
    Ok(filled)
}

/// SHA-256 of the whole file, plus EXIF parsed from the first chunk of the
/// same read, so the card is read exactly once per new file. `on_chunk` gets
/// each chunk's size and stops the read by returning an error (cancel).
fn hash_and_meta(
    path: &str,
    want_meta: bool,
    on_chunk: &dyn Fn(u64) -> Result<(), String>,
) -> Result<(String, Option<MediaMeta>), String> {
    let mut file = std::fs::File::open(path).map_err(|e| format!("cannot open: {e}"))?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1024 * 1024];

    let n = read_full(&mut file, &mut buf).map_err(|e| format!("read error: {e}"))?;
    hasher.update(&buf[..n]);
    on_chunk(n as u64)?;
    let mut meta = if want_meta { parse_meta(&buf[..n]) } else { None };

    loop {
        let n = file.read(&mut buf).map_err(|e| format!("read error: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        on_chunk(n as u64)?;
    }
    if want_meta && meta.is_none() {
        // RAW containers can keep EXIF IFDs past the first chunk.
        meta = parse_meta_file(path);
    }
    Ok((format!("{:x}", hasher.finalize()), meta))
}

/// EXIF only, from the head of the file (the whole file for RAW containers
/// that keep it further in).
fn read_meta(path: &str) -> Option<MediaMeta> {
    let mut file = std::fs::File::open(path).ok()?;
    let mut buf = vec![0u8; META_HEAD];
    let n = read_full(&mut file, &mut buf).ok()?;
    parse_meta(&buf[..n]).or_else(|| parse_meta_file(path))
}

/// Hash the given files (photo identity files or MP4 clips), read their EXIF,
/// and mark which ones the destination's manifest already holds.
///
/// `kind` is `"photo"` or `"video"`. Results already known from an earlier scan
/// come from the cache without touching the file's contents. Read-only.
/// `cancel_job(job_id)` stops it; what was hashed so far stays cached.
#[tauri::command]
pub async fn index_media(
    app: AppHandle,
    dest_dir: String,
    paths: Vec<String>,
    kind: String,
    job_id: String,
) -> Result<Vec<IndexResult>, String> {
    let roots = app.state::<Roots>();
    roots.check_dest(&dest_dir)?;
    roots.check_all(paths.iter().map(String::as_str))?;
    roots.set_dest(&dest_dir);
    let token = app.state::<Jobs>().start(&job_id);
    let cache_file = cache_path(&app);
    let handle = app.clone();
    let id = job_id.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let throttle = Mutex::new(Throttle::new(PROGRESS_EVERY));
        index_files(cache_file.as_deref(), &dest_dir, paths, &kind, &id, &token, |p| {
            let last = p.done == p.total;
            if last || throttle.lock().unwrap_or_else(|e| e.into_inner()).ready() {
                let _ = handle.emit("index://progress", p);
            }
        })
    })
    .await
    .map_err(|e| format!("Indexing task aborted: {e}"));
    app.state::<Jobs>().finish(&job_id);
    result?
}

/// A newly read file: its position in the request and what was learned.
type Hashed = (usize, Result<(String, CachedFile), String>);

/// A file the cache doesn't know: it has to be read.
struct Miss {
    pos: usize,
    key: String,
    size: u64,
}

#[allow(clippy::too_many_arguments)]
fn index_files(
    cache_file: Option<&Path>,
    dest_dir: &str,
    paths: Vec<String>,
    kind: &str,
    job_id: &str,
    token: &CancelToken,
    on_progress: impl Fn(IndexProgress) + Sync,
) -> Result<Vec<IndexResult>, String> {
    let manifest = load_manifest(dest_dir)?;
    let photos = kind == "photo";
    // Photo entries are keyed by the identity hash; a pair copied with its ARW
    // also records the ARW's hash, so a later ARW-only view of it is known too.
    let known: HashMap<&str, Copied> = if photos {
        manifest
            .entries
            .iter()
            .flat_map(|(k, e)| {
                let c = Copied { has_arw: e.target_arw_path.is_some(), renamed: e.renamed };
                std::iter::once((k.as_str(), c)).chain(e.arw_hash.as_deref().map(|h| (h, c)))
            })
            .collect()
    } else {
        let c = |e: &crate::manifest::VideoEntry| Copied { has_arw: false, renamed: e.renamed };
        manifest.videos.iter().map(|(k, e)| (k.as_str(), c(e))).collect()
    };

    if let Some(cf) = cache_file {
        let mut guard = CACHE.lock().unwrap_or_else(|e| e.into_inner());
        if guard.is_none() {
            *guard = Some(load_cache(cf));
        }
    }
    let cached = |key: &str| -> Option<CachedFile> {
        let guard = CACHE.lock().unwrap_or_else(|e| e.into_inner());
        guard.as_ref()?.entries.get(key).cloned()
    };
    let result_for = |path: &str, outcome: Result<&CachedFile, String>| match outcome {
        Ok(file) => IndexResult {
            path: path.to_string(),
            copied: known.get(file.hash.as_str()).copied(),
            hash: Some(file.hash.clone()),
            meta: file.meta.clone(),
            error: None,
        },
        Err(e) => IndexResult {
            path: path.to_string(),
            hash: None,
            copied: None,
            meta: None,
            error: Some(e),
        },
    };

    // Pass 1: stat every file (cheap) and answer what the cache knows. Only
    // the rest is read, and their sizes give an honest ETA.
    let total = paths.len();
    let mut results: Vec<Option<IndexResult>> = vec![None; total];
    let mut learned: Vec<(String, CachedFile)> = Vec::new();
    let mut misses: Vec<Miss> = Vec::new();
    // Known, but with EXIF read by an older version.
    let mut stale: Vec<(usize, String, CachedFile)> = Vec::new();
    for (pos, path) in paths.iter().enumerate() {
        token.check()?;
        match file_key(path) {
            Ok((key, size)) => match cached(&key) {
                Some(hit) if photos && hit.meta_v < META_VERSION => stale.push((pos, key, hit)),
                Some(hit) => {
                    results[pos] = Some(result_for(path, Ok(&hit)));
                    learned.push((key, hit));
                }
                None => misses.push(Miss { pos, key, size }),
            },
            Err(e) => results[pos] = Some(result_for(path, Err(e))),
        }
    }

    let bytes_total: u64 = misses.iter().map(|m| m.size).sum();
    let done = AtomicUsize::new(total - misses.len() - stale.len());
    let bytes_done = AtomicU64::new(0);
    let progress = || IndexProgress {
        job_id: job_id.to_string(),
        done: done.load(Ordering::Relaxed),
        total,
        kind: kind.to_string(),
        bytes_done: bytes_done.load(Ordering::Relaxed),
        bytes_total,
    };
    on_progress(progress());

    // EXIF read again for files cached by an older version: a small read each.
    let refreshed: Vec<(usize, String, CachedFile)> = stale
        .into_par_iter()
        .map(|(pos, key, mut file)| {
            if token.check().is_ok() {
                if let Some(meta) = read_meta(&paths[pos]) {
                    file.meta = Some(meta);
                }
                file.meta_v = META_VERSION;
            }
            done.fetch_add(1, Ordering::Relaxed);
            on_progress(progress());
            (pos, key, file)
        })
        .collect();
    for (pos, key, file) in refreshed {
        results[pos] = Some(result_for(&paths[pos], Ok(&file)));
        learned.push((key, file));
    }

    // Pass 2: card reads dominate; rayon overlaps them with hashing across cores.
    let on_chunk = |n: u64| {
        token.check()?;
        bytes_done.fetch_add(n, Ordering::Relaxed);
        on_progress(progress());
        Ok(())
    };
    let hashed: Vec<Hashed> = misses
        .par_iter()
        .map(|m| {
            let path = &paths[m.pos];
            let outcome = token.check().and_then(|_| {
                hash_and_meta(path, photos, &on_chunk)
                    .map(|(hash, meta)| {
                        (m.key.clone(), CachedFile { hash, meta, seen: 0, meta_v: META_VERSION })
                    })
            });
            done.fetch_add(1, Ordering::Relaxed);
            on_progress(progress());
            (m.pos, outcome)
        })
        .collect();

    for (pos, outcome) in hashed {
        let path = &paths[pos];
        match outcome {
            Ok((key, file)) => {
                results[pos] = Some(result_for(path, Ok(&file)));
                learned.push((key, file));
            }
            Err(e) => results[pos] = Some(result_for(path, Err(e))),
        }
    }

    // Record what we learned (and refresh `seen` on hits), then persist. Done
    // even when cancelled, so the next scan doesn't read those files again.
    if let Some(cf) = cache_file {
        let now = now_secs();
        let mut guard = CACHE.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(cache) = guard.as_mut() {
            for (key, mut file) in learned {
                file.seen = now;
                cache.entries.insert(key, file);
            }
            cache.entries.retain(|_, f| now - f.seen < CACHE_MAX_AGE_SECS);
            save_cache(cf, cache);
        }
    }

    token.check()?;
    Ok(results.into_iter().flatten().collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::jobs::CANCELLED;

    #[test]
    fn hash_matches_manifest_hash_and_reads_no_meta_from_plain_bytes() {
        let dir = std::env::temp_dir().join(format!("fotocull-index-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join("x.bin");
        std::fs::write(&p, vec![42u8; 2 * 1024 * 1024 + 5]).unwrap();
        let path = p.to_string_lossy().to_string();
        let (hash, meta) = hash_and_meta(&path, true, &|_| Ok(())).unwrap();
        assert_eq!(hash, crate::manifest::hash_file(&path).unwrap());
        assert!(meta.is_none());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn key_changes_when_the_file_changes() {
        let dir = std::env::temp_dir().join(format!("fotocull-key-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join("k.bin");
        std::fs::write(&p, b"one").unwrap();
        let (a, size) = file_key(&p.to_string_lossy()).unwrap();
        assert_eq!(size, 3);
        std::fs::write(&p, b"three").unwrap();
        let (b, _) = file_key(&p.to_string_lossy()).unwrap();
        assert_ne!(a, b);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn index_reports_bytes_and_stops_when_cancelled() {
        let dir = std::env::temp_dir().join(format!("fotocull-index-cancel-{}", std::process::id()));
        let dest = dir.join("dest");
        std::fs::create_dir_all(&dest).unwrap();
        let mut paths = Vec::new();
        for i in 0..3 {
            let p = dir.join(format!("f{i}.bin"));
            std::fs::write(&p, vec![i as u8; 1000 + i]).unwrap();
            paths.push(p.to_string_lossy().to_string());
        }
        let dest_dir = dest.to_string_lossy().to_string();

        let last = Mutex::new(None);
        let token = CancelToken::default();
        let results = index_files(None, &dest_dir, paths.clone(), "video", "j1", &token, |p| {
            *last.lock().unwrap() = Some(p);
        })
        .unwrap();
        assert_eq!(results.len(), 3);
        assert!(results.iter().all(|r| r.hash.is_some()));
        let last = last.into_inner().unwrap().unwrap();
        assert_eq!((last.done, last.total), (3, 3));
        assert_eq!((last.bytes_done, last.bytes_total), (3003, 3003));

        token.cancel();
        let err = index_files(None, &dest_dir, paths, "video", "j2", &token, |_| {}).err();
        assert_eq!(err.as_deref(), Some(CANCELLED));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn index_reports_copied_without_arw() {
        let dir = std::env::temp_dir().join(format!("fotocull-index-copied-{}", std::process::id()));
        let meta = dir.join("dest/.fotocull");
        std::fs::create_dir_all(&meta).unwrap();
        let file = |name: &str, bytes: &[u8]| {
            let p = dir.join(name);
            std::fs::write(&p, bytes).unwrap();
            let path = p.to_string_lossy().to_string();
            (crate::manifest::hash_file(&path).unwrap(), path)
        };
        let (jpg_only, a) = file("A.JPG", b"copied without its raw");
        let (pair_arw, b) = file("B.ARW", b"raw copied with its jpg");
        let (_, c) = file("C.JPG", b"never copied");
        let manifest = format!(
            r#"{{"version":2,"entries":{{
            "{jpg_only}":{{"originalName":"A","targetName":"A","targetJpgPath":"jpg/A.JPG","renamed":false,"date":"d"}},
            "bbbb":{{"originalName":"B","targetName":"Bea","targetJpgPath":"unique/jpg/Bea.JPG",
              "targetArwPath":"unique/raw/Bea.ARW","arwHash":"{pair_arw}","renamed":true,"date":"d"}}}}}}"#
        );
        std::fs::write(meta.join("manifest-x.json"), manifest).unwrap();
        let dest_dir = dir.join("dest").to_string_lossy().to_string();
        let token = CancelToken::default();
        let results = index_files(None, &dest_dir, vec![a, b, c], "photo", "j", &token, |_| {}).unwrap();
        assert_eq!(results[0].copied, Some(Copied { has_arw: false, renamed: false }));
        assert_eq!(results[1].copied, Some(Copied { has_arw: true, renamed: true }));
        assert_eq!(results[2].copied, None);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn old_cache_entry_reads_exif_again_without_hashing() {
        let dir = std::env::temp_dir().join(format!("fotocull-index-stale-{}", std::process::id()));
        let dest = dir.join("dest");
        std::fs::create_dir_all(&dest).unwrap();
        let p = dir.join("DSC1.JPG");
        std::fs::write(&p, b"no exif in here").unwrap();
        let path = p.to_string_lossy().to_string();
        let (key, _) = file_key(&path).unwrap();
        // Cached by an older version: a hash it would never compute again.
        let cache_file = dir.join("index-cache.json");
        let old = CachedFile { hash: "cafe".into(), meta: None, seen: 1, meta_v: 0 };
        let entries = HashMap::from([(key.clone(), old)]);
        save_cache(&cache_file, &IndexCache { version: CACHE_VERSION, entries });
        *CACHE.lock().unwrap() = None;
        let token = CancelToken::default();
        let dest_dir = dest.to_string_lossy().to_string();
        let results =
            index_files(Some(&cache_file), &dest_dir, vec![path], "photo", "j", &token, |_| {}).unwrap();
        assert_eq!(results[0].hash.as_deref(), Some("cafe"), "not hashed again");
        let entry = CACHE.lock().unwrap().as_ref().unwrap().entries[&key].clone();
        assert_eq!(entry.meta_v, META_VERSION);
        *CACHE.lock().unwrap() = None;
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn hash_stops_mid_file_on_cancel() {
        let dir = std::env::temp_dir().join(format!("fotocull-hash-cancel-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join("big.bin");
        std::fs::write(&p, vec![1u8; 3 * 1024 * 1024]).unwrap();
        let seen = AtomicU64::new(0);
        let err = hash_and_meta(&p.to_string_lossy(), false, &|n| {
            if seen.fetch_add(n, Ordering::Relaxed) > 0 {
                Err(CANCELLED.to_string())
            } else {
                Ok(())
            }
        })
        .err();
        assert_eq!(err.as_deref(), Some(CANCELLED));
        assert_eq!(seen.load(Ordering::Relaxed), 2 * 1024 * 1024, "stopped after the second chunk");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
