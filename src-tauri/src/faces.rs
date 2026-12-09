//! Counting faces, for the "Group" suggestion and the estimate of people at an
//! event. YuNet (OpenCV Zoo, MIT) runs in tract, pure Rust, on the cached
//! 2560 px previews scaled to 1920 px. Results are cached per photo hash in
//! the app's cache folder, like the EXIF of the index: each computer keeps its
//! own, and a rescan costs nothing.

use std::collections::HashMap;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use image::RgbImage;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tract_onnx::prelude::*;

use crate::export::archive_file;
use crate::imaging::{self, FilterType};
use crate::jobs::{CancelToken, Jobs, Throttle, PROGRESS_EVERY};
use crate::manifest::load_manifest;
use crate::preview;
use crate::roots::Roots;

/// `face_detection_yunet_2026may.onnx` from OpenCV Zoo (see models/).
const MODEL: &[u8] = include_bytes!("../models/face_detection_yunet_2026may.onnx");
/// The long side the detector sees: faces in a group shot from the front are
/// still 15 px or more there, and a frame takes about 0.2 s.
const SIDE: u32 = 1920;
/// The model's coarsest stride: the input is padded to a multiple of it.
const ALIGN: usize = 32;
const STRIDES: [usize; 3] = [8, 16, 32];
/// Faces below this score are left out (FaceDetectorYN's default is 0.9,
/// which misses small faces at the back of a group).
const SCORE: f32 = 0.7;
/// Overlapping boxes above this IoU are one face.
const NMS_IOU: f32 = 0.3;
/// Background threads: the preview warm-up runs beside it.
const THREADS: usize = 2;

const CACHE_FILE: &str = "faces-cache.json";
/// Bump when the model, its input size or the thresholds change: older
/// results are then counted again.
const CACHE_VERSION: u32 = 1;
/// Results not used for this long are dropped on save.
const CACHE_MAX_AGE_SECS: i64 = 365 * 24 * 3600;

/// One face: its box as a share of the upright picture (x, y, width, height).
pub type FaceBox = [f32; 4];

#[derive(Debug, Clone, Copy, PartialEq)]
struct Detection {
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    score: f32,
}

type Plan = Arc<TypedRunnableModel>;

static MODEL_PARSED: OnceLock<Result<InferenceModel, String>> = OnceLock::new();
/// Optimized plans by input size: photos come in a few shapes only.
static PLANS: Mutex<Vec<((usize, usize), Plan)>> = Mutex::new(Vec::new());

fn plan_for(w: usize, h: usize) -> Result<Plan, String> {
    let mut plans = PLANS.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, p)) = plans.iter().find(|(size, _)| *size == (w, h)) {
        return Ok(p.clone());
    }
    let model = MODEL_PARSED
        .get_or_init(|| {
            tract_onnx::onnx()
                .model_for_read(&mut Cursor::new(MODEL))
                .map_err(|e| format!("cannot load the face model: {e}"))
        })
        .clone()?;
    let plan = model
        .with_input_fact(0, f32::fact([1, 3, h, w]).into())
        .and_then(|m| m.into_optimized())
        .and_then(|m| m.into_runnable())
        .map_err(|e| format!("cannot prepare the face model: {e}"))?;
    plans.push(((w, h), plan.clone()));
    Ok(plan)
}

/// The picture as the model wants it: BGR, 0-255, planar, padded with black
/// to a multiple of 32.
fn input(img: &RgbImage) -> (Tensor, usize, usize) {
    let (w, h) = (img.width() as usize, img.height() as usize);
    let (pw, ph) = (w.div_ceil(ALIGN) * ALIGN, h.div_ceil(ALIGN) * ALIGN);
    let mut data = vec![0f32; 3 * pw * ph];
    for (x, y, p) in img.enumerate_pixels() {
        let at = y as usize * pw + x as usize;
        data[at] = p[2] as f32;
        data[pw * ph + at] = p[1] as f32;
        data[2 * pw * ph + at] = p[0] as f32;
    }
    let tensor = tract_ndarray::Array4::from_shape_vec((1, 3, ph, pw), data)
        .map(Tensor::from)
        .unwrap_or_else(|_| Tensor::zero::<f32>(&[1, 3, ph, pw]).expect("zero tensor"));
    (tensor, pw, ph)
}

/// Faces from the model's outputs, as FaceDetectorYN reads them: per stride
/// a class and an objectness score per cell, and a box as an offset from the
/// cell plus a log size, all in strides. Outputs come as cls 8/16/32,
/// obj 8/16/32, bbox 8/16/32 (then landmarks, unused).
fn decode(outputs: &[&[f32]], pw: usize, ph: usize) -> Result<Vec<Detection>, String> {
    if outputs.len() < 9 {
        return Err(format!("the face model gave {} outputs, not 12", outputs.len()));
    }
    let mut found = Vec::new();
    for (i, &stride) in STRIDES.iter().enumerate() {
        let (cols, rows) = (pw / stride, ph / stride);
        let (cls, obj, bbox) = (outputs[i], outputs[3 + i], outputs[6 + i]);
        if cls.len() != cols * rows || obj.len() != cols * rows || bbox.len() != 4 * cols * rows {
            return Err("the face model's outputs don't match its input".to_string());
        }
        for r in 0..rows {
            for c in 0..cols {
                let at = r * cols + c;
                let score = (cls[at].clamp(0.0, 1.0) * obj[at].clamp(0.0, 1.0)).sqrt();
                if score < SCORE {
                    continue;
                }
                let b = &bbox[4 * at..4 * at + 4];
                let s = stride as f32;
                let (cx, cy) = ((c as f32 + b[0]) * s, (r as f32 + b[1]) * s);
                let (w, h) = (b[2].exp() * s, b[3].exp() * s);
                found.push(Detection { x: cx - w / 2.0, y: cy - h / 2.0, w, h, score });
            }
        }
    }
    Ok(found)
}

fn iou(a: &Detection, b: &Detection) -> f32 {
    let x0 = a.x.max(b.x);
    let y0 = a.y.max(b.y);
    let x1 = (a.x + a.w).min(b.x + b.w);
    let y1 = (a.y + a.h).min(b.y + b.h);
    let inter = (x1 - x0).max(0.0) * (y1 - y0).max(0.0);
    let union = a.w * a.h + b.w * b.h - inter;
    if union <= 0.0 {
        0.0
    } else {
        inter / union
    }
}

/// Keep the best of each group of overlapping boxes.
fn suppress(mut found: Vec<Detection>) -> Vec<Detection> {
    found.sort_by(|a, b| b.score.total_cmp(&a.score));
    let mut kept: Vec<Detection> = Vec::new();
    for d in found {
        if kept.iter().all(|k| iou(k, &d) <= NMS_IOU) {
            kept.push(d);
        }
    }
    kept
}

/// The faces in an upright picture, as shares of its size.
pub fn detect(img: &RgbImage) -> Result<Vec<FaceBox>, String> {
    let small;
    let img = if img.width().max(img.height()) > SIDE {
        small = imaging::fit(img, SIDE, FilterType::Bilinear)?;
        &small
    } else {
        img
    };
    let (w, h) = (img.width() as f32, img.height() as f32);
    if w < 1.0 || h < 1.0 {
        return Ok(Vec::new());
    }
    let (tensor, pw, ph) = input(img);
    let plan = plan_for(pw, ph)?;
    let outputs = plan.run(tvec!(tensor.into())).map_err(|e| format!("face model failed: {e}"))?;
    let slices: Vec<&[f32]> = outputs
        .iter()
        .map(|o| {
            o.try_as_plain_ram()
                .and_then(|v| v.as_slice::<f32>())
                .map_err(|e| format!("face model output: {e}"))
        })
        .collect::<Result<_, _>>()?;
    let faces = suppress(decode(&slices, pw, ph)?);
    let round = |v: f32| (v.clamp(0.0, 1.0) * 10_000.0).round() / 10_000.0;
    Ok(faces
        .iter()
        .map(|d| [round(d.x / w), round(d.y / h), round(d.w / w), round(d.h / h)])
        .collect())
}

// --- cache -------------------------------------------------------------------

#[derive(Serialize, Deserialize, Default)]
struct FaceCache {
    #[serde(default)]
    version: u32,
    #[serde(default)]
    entries: HashMap<String, Cached>,
}

#[derive(Serialize, Deserialize, Clone)]
struct Cached {
    boxes: Vec<FaceBox>,
    /// Unix seconds of the last use.
    seen: i64,
}

static CACHE: Mutex<Option<FaceCache>> = Mutex::new(None);

fn now_secs() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

fn load_cache(path: &Path) -> FaceCache {
    std::fs::read(path)
        .ok()
        .and_then(|b| serde_json::from_slice::<FaceCache>(&b).ok())
        .filter(|c| c.version == CACHE_VERSION)
        .unwrap_or(FaceCache { version: CACHE_VERSION, entries: HashMap::new() })
}

/// Through a temp file and a rename. Losing it only costs counting again.
fn save_cache(path: &Path) {
    let json = {
        let mut guard = CACHE.lock().unwrap_or_else(|e| e.into_inner());
        let Some(cache) = guard.as_mut() else { return };
        let oldest = now_secs() - CACHE_MAX_AGE_SECS;
        cache.entries.retain(|_, c| c.seen >= oldest);
        serde_json::to_vec(&*cache)
    };
    let Ok(json) = json else { return };
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let tmp = path.with_extension("json.tmp");
    if std::fs::write(&tmp, json).is_ok() {
        let _ = std::fs::rename(&tmp, path);
    }
}

fn with_cache<T>(path: &Path, f: impl FnOnce(&mut FaceCache) -> T) -> T {
    let mut guard = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    let cache = guard.get_or_insert_with(|| load_cache(path));
    f(cache)
}

// --- the job -----------------------------------------------------------------

#[derive(Deserialize, Clone)]
pub struct FaceRequest {
    pub hash: String,
    /// The JPG on the scanned card; none for a photo known only from the
    /// destination's archive, whose JPG is used then.
    pub path: Option<String>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FacesFound {
    pub hash: String,
    pub boxes: Vec<FaceBox>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FacesProgress {
    pub job_id: String,
    pub done: usize,
    pub total: usize,
}

#[derive(Serialize, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FacesReport {
    pub counted: usize,
    pub failed: usize,
    pub cancelled: bool,
}

/// Where each photo's JPG is: the card's file (only ones the scan found) or
/// its copy in the archive. Photos with neither are left out.
fn sources(app: &AppHandle, items: Vec<FaceRequest>) -> Vec<(String, PathBuf)> {
    let roots = app.state::<Roots>();
    let dest = roots.dest();
    let manifest = dest.as_ref().and_then(|d| load_manifest(&d.to_string_lossy()).ok());
    items
        .into_iter()
        .filter_map(|r| {
            let path = match r.path {
                Some(p) => roots.check(&p).ok().map(|_| PathBuf::from(p)),
                None => {
                    let (dest, manifest) = (dest.as_ref()?, manifest.as_ref()?);
                    let stored = manifest.entries.get(&r.hash)?.target_jpg_path.as_deref()?;
                    archive_file(dest, stored).filter(|f| f.is_file())
                }
            }?;
            Some((r.hash, path))
        })
        .collect()
}

/// Faces of one photo, from its preview (made first if it isn't cached).
fn count(previews: &Path, hash: &str, source: &Path) -> Result<Vec<FaceBox>, String> {
    let info = preview::ensure(previews, hash, &source.to_string_lossy())?;
    let bytes = std::fs::read(&info.preview).map_err(|e| format!("cannot read the preview: {e}"))?;
    detect(&imaging::decode(&bytes, None)?.image)
}

/// Count the faces on these photos in the background, emitting
/// `faces://found` (batches, the cached ones at once) and `faces://progress`.
/// `cancel_job(job_id)` stops it; what was counted stays cached.
#[tauri::command]
pub async fn detect_faces(app: AppHandle, job_id: String, items: Vec<FaceRequest>) -> Result<FacesReport, String> {
    let previews = preview::cache_dir()?;
    let cache_file = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("No cache folder: {e}"))?
        .join(CACHE_FILE);
    let token = app.state::<Jobs>().start(&job_id);
    let handle = app.clone();
    let id = job_id.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let items = sources(&handle, items);
        run(&handle, &id, &token, previews, &cache_file, items)
    })
    .await
    .map_err(|e| format!("Face task aborted: {e}"));
    app.state::<Jobs>().finish(&job_id);
    result
}

fn run(
    app: &AppHandle,
    job_id: &str,
    token: &CancelToken,
    previews: &Path,
    cache_file: &Path,
    items: Vec<(String, PathBuf)>,
) -> FacesReport {
    let total = items.len();
    let now = now_secs();
    let (known, todo): (Vec<_>, Vec<_>) = with_cache(cache_file, |cache| {
        items.into_iter().partition(|(hash, _)| match cache.entries.get_mut(hash) {
            Some(c) => {
                c.seen = now;
                true
            }
            None => false,
        })
    });
    let found: Vec<FacesFound> = with_cache(cache_file, |cache| {
        known
            .iter()
            .filter_map(|(hash, _)| cache.entries.get(hash).map(|c| FacesFound { hash: hash.clone(), boxes: c.boxes.clone() }))
            .collect()
    });
    let done = AtomicUsize::new(found.len());
    if !found.is_empty() {
        let _ = app.emit("faces://found", &found);
    }
    let progress = |done: usize| {
        let _ = app.emit("faces://progress", FacesProgress { job_id: job_id.to_string(), done, total });
    };
    progress(done.load(Ordering::Relaxed));

    let pending: Mutex<Vec<FacesFound>> = Mutex::new(Vec::new());
    let throttle = Mutex::new(Throttle::new(PROGRESS_EVERY));
    let failed = AtomicUsize::new(0);
    let flush = |force: bool| {
        let ready = force || throttle.lock().unwrap_or_else(|e| e.into_inner()).ready();
        if !ready {
            return;
        }
        let batch = std::mem::take(&mut *pending.lock().unwrap_or_else(|e| e.into_inner()));
        if !batch.is_empty() {
            let _ = app.emit("faces://found", &batch);
        }
        progress(done.load(Ordering::Relaxed));
    };
    let counted_since_save = AtomicUsize::new(0);
    let work = |(hash, source): &(String, PathBuf)| {
        if token.is_cancelled() {
            return;
        }
        match count(previews, hash, source) {
            Ok(boxes) => {
                with_cache(cache_file, |cache| {
                    cache.entries.insert(hash.clone(), Cached { boxes: boxes.clone(), seen: now });
                });
                pending.lock().unwrap_or_else(|e| e.into_inner()).push(FacesFound { hash: hash.clone(), boxes });
                if counted_since_save.fetch_add(1, Ordering::Relaxed) % 100 == 99 {
                    save_cache(cache_file);
                }
            }
            Err(e) => {
                eprintln!("fotocull: no faces for {hash}: {e}");
                failed.fetch_add(1, Ordering::Relaxed);
            }
        }
        done.fetch_add(1, Ordering::Relaxed);
        flush(false);
    };
    match rayon::ThreadPoolBuilder::new().num_threads(THREADS).build() {
        Ok(pool) => pool.install(|| todo.par_iter().for_each(work)),
        Err(_) => todo.iter().for_each(work),
    }
    flush(true);
    save_cache(cache_file);
    let failed = failed.load(Ordering::Relaxed);
    FacesReport {
        counted: done.load(Ordering::Relaxed) - failed,
        failed,
        cancelled: token.is_cancelled(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn det(x: f32, y: f32, w: f32, score: f32) -> Detection {
        Detection { x, y, w, h: w, score }
    }

    #[test]
    fn overlapping_boxes_are_one_face_and_the_best_stays() {
        let kept = suppress(vec![det(0.0, 0.0, 10.0, 0.8), det(1.0, 1.0, 10.0, 0.9), det(50.0, 0.0, 10.0, 0.75)]);
        assert_eq!(kept, [det(1.0, 1.0, 10.0, 0.9), det(50.0, 0.0, 10.0, 0.75)]);
    }

    #[test]
    fn outputs_are_read_per_stride_and_cell() {
        // A 64x32 input: strides 8, 16, 32 give 8x4, 4x2 and 2x1 cells.
        let (pw, ph) = (64, 32);
        let cells = |s: usize| (pw / s) * (ph / s);
        let mut cls: Vec<Vec<f32>> = STRIDES.iter().map(|&s| vec![0.0; cells(s)]).collect();
        let mut obj = cls.clone();
        let mut bbox: Vec<Vec<f32>> = STRIDES.iter().map(|&s| vec![0.0; 4 * cells(s)]).collect();
        // A face on stride 16, row 1, column 2: centre (2.5, 1.5) cells, 2x2 cells big.
        let at = 4 + 2;
        cls[1][at] = 0.9;
        obj[1][at] = 0.9;
        bbox[1][4 * at..4 * at + 4].copy_from_slice(&[0.5, 0.5, 2f32.ln(), 2f32.ln()]);
        // Too weak to count.
        cls[0][3] = 0.5;
        obj[0][3] = 0.5;
        let outputs: Vec<&[f32]> = cls.iter().chain(&obj).chain(&bbox).map(Vec::as_slice).collect();
        let found = decode(&outputs, pw, ph).unwrap();
        assert_eq!(found.len(), 1);
        let d = found[0];
        assert!((d.score - 0.9).abs() < 1e-6);
        assert_eq!((d.x.round(), d.y.round(), d.w.round(), d.h.round()), (24.0, 8.0, 32.0, 32.0));
        assert!(decode(&outputs[..6], pw, ph).is_err());
        assert!(decode(&outputs, pw * 2, ph).is_err());
    }

    #[test]
    fn the_model_runs_on_a_picture_without_faces() {
        let img = RgbImage::from_fn(300, 200, |x, y| image::Rgb([(x % 256) as u8, (y % 256) as u8, 128]));
        assert!(detect(&img).unwrap().is_empty());
    }

    /// `FOTOCULL_FACES_SAMPLE=photo.jpg cargo test faces -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn counts_faces_on_a_sample() {
        let path = std::env::var("FOTOCULL_FACES_SAMPLE").expect("FOTOCULL_FACES_SAMPLE");
        let bytes = std::fs::read(path).unwrap();
        let decoded = imaging::decode(&bytes, Some(2560)).unwrap();
        let img = imaging::upright(imaging::fit(&decoded.image, 2560, FilterType::Bilinear).unwrap(), imaging::orientation(&bytes));
        let t = std::time::Instant::now();
        let faces = detect(&img).unwrap();
        println!("{} faces in {:?}", faces.len(), t.elapsed());
        for f in &faces {
            println!("{f:?}");
        }
    }
}
