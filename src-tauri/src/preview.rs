use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use image::RgbImage;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::imaging::{self, FilterType};
use crate::roots::Roots;

/// Longest side of the review preview. Sharp on a 1440p screen at Fit, and a
/// decoded copy is ~17 MB instead of ~96 MB for a 24 MP original, so a dozen
/// neighbours can sit decoded in memory for instant flipping.
const PREVIEW_SIDE: u32 = 2560;
/// Longest side of filmstrip / grid thumbnails (crisp at 2x on ~180 px cells).
const THUMB_SIDE: u32 = 360;
const PREVIEW_QUALITY: u8 = 82;
const THUMB_QUALITY: u8 = 78;
/// Background warming uses its own small pool so on-demand requests for the
/// photo on screen never queue behind it.
const WARM_THREADS: usize = 2;
/// Keep the preview cache under this size; photos used longest ago go first.
const CACHE_MAX_BYTES: u64 = 4 * 1024 * 1024 * 1024;
/// Pixels at or above / below these luma values count as clipped.
const CLIP_HIGH: u8 = 250;
const CLIP_LOW: u8 = 5;

/// Everything the review needs about one photo's pictures: where its cached
/// thumbnail and preview live, the original's upright size, and clipping stats.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PreviewInfo {
    pub hash: String,
    pub thumb: String,
    pub preview: String,
    /// Original size after applying EXIF orientation.
    pub width: u32,
    pub height: u32,
    /// Share of pixels clipped to white / black, in percent.
    pub over_pct: f64,
    pub under_pct: f64,
}

#[derive(Deserialize, Clone)]
pub struct PreviewRequest {
    pub hash: String,
    pub path: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PreviewResult {
    pub hash: String,
    pub info: Option<PreviewInfo>,
    pub error: Option<String>,
}

static CACHE_DIR: OnceLock<PathBuf> = OnceLock::new();
/// Bumped by every `warm_previews` call; older warm runs stop when they see it.
static WARM_GEN: AtomicU64 = AtomicU64::new(0);
/// Photos shown or prepared since the app started: never evicted while it runs.
static IN_USE: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();

fn in_use() -> MutexGuard<'static, HashSet<String>> {
    IN_USE.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner())
}

/// Resolve the cache dir, allow the asset protocol to serve it, and trim it in
/// the background. Called once at startup.
pub fn init(app: &AppHandle) {
    let Ok(base) = app.path().app_cache_dir() else { return };
    let dir = base.join("previews");
    let _ = std::fs::create_dir_all(&dir);
    if let Err(e) = app.asset_protocol_scope().allow_directory(&dir, true) {
        eprintln!("fotocull: cannot expose preview cache: {e}");
    }
    let _ = CACHE_DIR.set(dir.clone());
    std::thread::spawn(move || prune(&dir, CACHE_MAX_BYTES, &HashSet::new()));
}

pub(crate) fn cache_dir() -> Result<&'static Path, String> {
    CACHE_DIR
        .get()
        .map(PathBuf::as_path)
        .ok_or_else(|| "preview cache unavailable".to_string())
}

/// A SHA-256 in hex: the only thing a cache file name may be built from, so a
/// crafted "hash" like `../../x` can't write outside the cache.
fn is_hash(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Files of one photo, sharded by the first two hex digits of its hash.
fn paths_for(dir: &Path, hash: &str) -> (PathBuf, PathBuf, PathBuf) {
    let shard = dir.join(hash.get(..2).unwrap_or("00"));
    (
        shard.join(format!("{hash}.p.jpg")),
        shard.join(format!("{hash}.t.jpg")),
        shard.join(format!("{hash}.json")),
    )
}

/// Return the cached previews of a photo, generating them first if needed.
/// Reads the source JPG only; writes only into the app's cache dir.
pub fn ensure(dir: &Path, hash: &str, source: &str) -> Result<PreviewInfo, String> {
    if !is_hash(hash) {
        return Err(format!("not a content hash: {hash}"));
    }
    in_use().insert(hash.to_string());
    let (preview_path, thumb_path, info_path) = paths_for(dir, hash);
    if let Ok(text) = std::fs::read_to_string(&info_path) {
        if let Ok(info) = serde_json::from_str::<PreviewInfo>(&text) {
            if preview_path.exists() && thumb_path.exists() {
                // Last use, for trimming the cache.
                let _ = std::fs::File::options()
                    .write(true)
                    .open(&info_path)
                    .and_then(|f| f.set_modified(SystemTime::now()));
                return Ok(info);
            }
        }
    }

    let bytes = std::fs::read(source).map_err(|e| format!("cannot read {source}: {e}"))?;
    let decoded = imaging::decode(&bytes, Some(PREVIEW_SIDE))?;
    let (width, height) = decoded.size;
    let orientation = imaging::orientation(&bytes);

    let preview = imaging::upright(imaging::fit(&decoded.image, PREVIEW_SIDE, FilterType::Bilinear)?, orientation);
    let thumb = imaging::fit(&preview, THUMB_SIDE, FilterType::Bilinear)?;
    let (over_pct, under_pct) = clipping(&preview);

    let rotated = imaging::turns_sideways(orientation);
    let info = PreviewInfo {
        hash: hash.to_string(),
        thumb: thumb_path.to_string_lossy().to_string(),
        preview: preview_path.to_string_lossy().to_string(),
        width: if rotated { height } else { width },
        height: if rotated { width } else { height },
        over_pct,
        under_pct,
    };

    if let Some(shard) = preview_path.parent() {
        std::fs::create_dir_all(shard).map_err(|e| format!("cannot create cache: {e}"))?;
    }
    write_atomic(&preview_path, &imaging::encode(&preview, PREVIEW_QUALITY, &[])?)?;
    write_atomic(&thumb_path, &imaging::encode(&thumb, THUMB_QUALITY, &[])?)?;
    let json = serde_json::to_vec(&info).map_err(|e| e.to_string())?;
    write_atomic(&info_path, &json)?;
    Ok(info)
}

/// Clipped highlight / shadow share from luma, the same signal the exposure
/// readout always used, now computed once on the preview.
fn clipping(img: &RgbImage) -> (f64, f64) {
    let total = (img.width() as u64 * img.height() as u64).max(1) as f64;
    let (mut over, mut under) = (0u64, 0u64);
    for p in img.pixels() {
        let y = ((77 * p[0] as u32 + 150 * p[1] as u32 + 29 * p[2] as u32) >> 8) as u8;
        if y >= CLIP_HIGH {
            over += 1;
        } else if y <= CLIP_LOW {
            under += 1;
        }
    }
    (over as f64 / total * 100.0, under as f64 / total * 100.0)
}

/// Two threads may make the same photo's preview at once (the warm-up and the
/// face count): each writes its own temp file, and either rename is whole.
fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let n = NEXT.fetch_add(1, Ordering::Relaxed);
    let tmp = path.with_extension(format!("tmp{}-{n}", std::process::id()));
    std::fs::write(&tmp, bytes).map_err(|e| format!("cannot write cache: {e}"))?;
    std::fs::rename(&tmp, path).map_err(|e| format!("cannot write cache: {e}"))
}

/// Trim the cache to `max_bytes`, dropping the photos used longest ago first,
/// all files of a photo together. Photos in `keep` stay.
fn prune(dir: &Path, max_bytes: u64, keep: &HashSet<String>) {
    let mut groups: HashMap<String, (SystemTime, u64, Vec<PathBuf>)> = HashMap::new();
    for e in walkdir::WalkDir::new(dir).into_iter().filter_map(|e| e.ok()) {
        if !e.file_type().is_file() {
            continue;
        }
        let Ok(md) = e.metadata() else { continue };
        let name = e.file_name().to_string_lossy().to_string();
        let hash = name.split('.').next().unwrap_or_default().to_string();
        let group = groups.entry(hash).or_insert((UNIX_EPOCH, 0, Vec::new()));
        group.0 = group.0.max(md.modified().unwrap_or(UNIX_EPOCH));
        group.1 += md.len();
        group.2.push(e.into_path());
    }
    let mut total: u64 = groups.values().map(|g| g.1).sum();
    if total <= max_bytes {
        return;
    }
    let mut oldest: Vec<_> = groups.into_iter().filter(|(h, _)| !keep.contains(h)).collect();
    oldest.sort_by_key(|(_, g)| g.0);
    for (_, (_, len, files)) in oldest {
        if total <= max_bytes {
            break;
        }
        for f in files {
            let _ = std::fs::remove_file(f);
        }
        total = total.saturating_sub(len);
    }
}

fn dir_size(dir: &Path) -> u64 {
    walkdir::WalkDir::new(dir)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_file())
        .filter_map(|e| e.metadata().ok())
        .map(|m| m.len())
        .sum()
}

/// Bytes the preview cache takes on disk.
#[tauri::command]
pub async fn cache_size() -> Result<u64, String> {
    let dir = cache_dir()?;
    tauri::async_runtime::spawn_blocking(move || dir_size(dir))
        .await
        .map_err(|e| format!("Cache task aborted: {e}"))
}

/// Empty the preview cache (the app offers it only when no photos are on
/// screen). Previews are made again when needed.
#[tauri::command]
pub async fn clear_cache() -> Result<(), String> {
    let dir = cache_dir()?;
    WARM_GEN.fetch_add(1, Ordering::SeqCst);
    in_use().clear();
    tauri::async_runtime::spawn_blocking(move || {
        let entries = std::fs::read_dir(dir).map_err(|e| format!("Cannot read cache: {e}"))?;
        for entry in entries.flatten() {
            let path = entry.path();
            let _ = if path.is_dir() { std::fs::remove_dir_all(&path) } else { std::fs::remove_file(&path) };
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Cache task aborted: {e}"))?
}

/// Each request with `Err` if its file isn't one the scan found.
fn vet(app: &AppHandle, items: Vec<PreviewRequest>) -> Vec<(PreviewRequest, Result<(), String>)> {
    let roots = app.state::<Roots>();
    items
        .into_iter()
        .map(|req| {
            let allowed = roots.check(&req.path);
            (req, allowed)
        })
        .collect()
}

fn run(dir: &Path, (req, allowed): &(PreviewRequest, Result<(), String>)) -> PreviewResult {
    match allowed.clone().and_then(|()| ensure(dir, &req.hash, &req.path)) {
        Ok(info) => PreviewResult { hash: req.hash.clone(), info: Some(info), error: None },
        Err(e) => PreviewResult { hash: req.hash.clone(), info: None, error: Some(e) },
    }
}

/// Previews for the photos needed right now (the one on screen and its
/// neighbours). Generated in parallel on demand; cached ones return at once.
#[tauri::command]
pub async fn get_previews(
    app: AppHandle,
    items: Vec<PreviewRequest>,
) -> Result<Vec<PreviewResult>, String> {
    let dir = cache_dir()?;
    let items = vet(&app, items);
    tauri::async_runtime::spawn_blocking(move || items.par_iter().map(|r| run(dir, r)).collect())
        .await
        .map_err(|e| format!("Preview task aborted: {e}"))
}

/// Generate previews for a whole scan in the background, in the given order,
/// emitting `preview://ready` per photo. A newer call cancels an older run.
#[tauri::command]
pub fn warm_previews(app: AppHandle, items: Vec<PreviewRequest>) -> Result<(), String> {
    let dir = cache_dir()?;
    let items = vet(&app, items);
    let generation = WARM_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    std::thread::spawn(move || {
        let Ok(pool) = rayon::ThreadPoolBuilder::new().num_threads(WARM_THREADS).build() else {
            return;
        };
        pool.install(|| {
            items.par_iter().for_each(|req| {
                if WARM_GEN.load(Ordering::SeqCst) != generation {
                    return;
                }
                let _ = app.emit("preview://ready", run(dir, req));
            });
        });
        if WARM_GEN.load(Ordering::SeqCst) == generation {
            let keep = in_use().clone();
            prune(dir, CACHE_MAX_BYTES, &keep);
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clipping_counts_extremes() {
        let mut img = RgbImage::new(10, 1);
        for x in 0..3 {
            img.put_pixel(x, 0, image::Rgb([255, 255, 255]));
        }
        img.put_pixel(9, 0, image::Rgb([0, 0, 0]));
        for x in 3..9 {
            img.put_pixel(x, 0, image::Rgb([128, 128, 128]));
        }
        let (over, under) = clipping(&img);
        assert!((over - 30.0).abs() < 1e-9 && (under - 10.0).abs() < 1e-9);
    }

    #[test]
    fn preview_rejects_non_hex_hash() {
        let dir = std::env::temp_dir().join(format!("fotocull-prev-bad-{}", std::process::id()));
        for bad in ["../../etc/x", "abc", &"z".repeat(64), &format!("{}/", "a".repeat(63))] {
            assert!(ensure(&dir, bad, "/nonexistent.jpg").unwrap_err().starts_with("not a content hash"));
        }
        assert!(is_hash(&"aB3f".repeat(16)));
        assert!(!dir.exists(), "nothing written");
    }

    /// `FOTOCULL_SAMPLE=/path/DSC1.JPG cargo test preview -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn builds_previews_for_a_sample() {
        let path = std::env::var("FOTOCULL_SAMPLE").expect("set FOTOCULL_SAMPLE");
        let dir = std::env::temp_dir().join(format!("fotocull-prev-{}", std::process::id()));
        let t = std::time::Instant::now();
        let info = ensure(&dir, &"ab".repeat(32), &path).unwrap();
        println!("{:?} in {:?}", info, t.elapsed());
        let p = image::open(&info.preview).unwrap();
        println!("preview {}x{}", p.width(), p.height());
        assert_eq!(p.width() >= p.height(), info.width >= info.height);
        let t = std::time::Instant::now();
        ensure(&dir, &"ab".repeat(32), &path).unwrap();
        println!("cached in {:?}", t.elapsed());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn prune_drops_least_recent_photos_whole_and_keeps_those_in_use() {
        let dir = std::env::temp_dir().join(format!("fotocull-prune-{}", std::process::id()));
        let shard = dir.join("ab");
        std::fs::create_dir_all(&shard).unwrap();
        let old = SystemTime::now() - std::time::Duration::from_secs(3600);
        let write = |hash: &str, when: SystemTime| {
            for ext in ["p.jpg", "t.jpg", "json"] {
                let f = shard.join(format!("{hash}.{ext}"));
                std::fs::write(&f, [0u8; 100]).unwrap();
                std::fs::File::options().write(true).open(&f).unwrap().set_modified(when).unwrap();
            }
        };
        write("aaa", old);
        write("bbb", old - std::time::Duration::from_secs(60));
        write("ccc", SystemTime::now());
        // Room for two photos; "bbb" is oldest but in use, so "aaa" goes.
        let keep = HashSet::from(["bbb".to_string()]);
        prune(&dir, 600, &keep);
        assert!(!shard.join("aaa.p.jpg").exists() && !shard.join("aaa.json").exists());
        assert!(shard.join("bbb.t.jpg").exists());
        assert!(shard.join("ccc.p.jpg").exists());
        assert_eq!(dir_size(&dir), 600);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
