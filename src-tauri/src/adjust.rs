//! Quick JPG corrections for a category or one photo, applied when the
//! category folders are exported: exposure, white balance (temperature and
//! tint), contrast and straightening. Tone changes are three 256-entry tables,
//! one per channel; `src/lib/adjust.ts` builds the same tables for the live
//! preview, so both must keep the same formulas.

use image::{Rgb, RgbImage};
use serde::{Deserialize, Serialize};

/// Ranges stay moderate: an 8-bit JPG has little room to give.
pub const EV_MAX: f64 = 1.5;
pub const WB_MAX: f64 = 50.0;
pub const CONTRAST_MAX: f64 = 50.0;
pub const ANGLE_MAX: f64 = 10.0;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq)]
pub struct Adjust {
    /// Exposure in stops.
    #[serde(default)]
    pub ev: f64,
    /// Warmer (+) or cooler (-), -50..50.
    #[serde(default)]
    pub temp: f64,
    /// Magenta (+) or green (-), -50..50.
    #[serde(default)]
    pub tint: f64,
    /// -50..50.
    #[serde(default)]
    pub contrast: f64,
    /// Degrees, clockwise.
    #[serde(default)]
    pub angle: f64,
}

fn clamp(v: f64, max: f64) -> f64 {
    if v.is_finite() {
        v.clamp(-max, max)
    } else {
        0.0
    }
}

impl Adjust {
    /// Within the ranges, whatever the file held.
    pub fn clamped(self) -> Adjust {
        Adjust {
            ev: clamp(self.ev, EV_MAX),
            temp: clamp(self.temp, WB_MAX),
            tint: clamp(self.tint, WB_MAX),
            contrast: clamp(self.contrast, CONTRAST_MAX),
            angle: clamp(self.angle, ANGLE_MAX),
        }
    }

    pub fn changes_tone(&self) -> bool {
        self.ev != 0.0 || self.temp != 0.0 || self.tint != 0.0 || self.contrast != 0.0
    }

    pub fn is_none(&self) -> bool {
        !self.changes_tone() && self.angle == 0.0
    }

    /// The correction as a stable piece of an export recipe.
    pub fn key(&self) -> String {
        format!(
            "ev{:.2},t{:.0},m{:.0},c{:.0},a{:.1}",
            self.ev, self.temp, self.tint, self.contrast, self.angle
        )
    }
}

fn to_linear(v: f64) -> f64 {
    if v <= 0.04045 {
        v / 12.92
    } else {
        ((v + 0.055) / 1.055).powf(2.4)
    }
}

fn to_srgb(v: f64) -> f64 {
    if v <= 0.0031308 {
        v * 12.92
    } else {
        1.055 * v.powf(1.0 / 2.4) - 0.055
    }
}

/// Channel gains for the white balance, scaled so a grey keeps its
/// brightness: temperature trades red against blue, tint green against both.
pub fn gains(a: &Adjust) -> [f64; 3] {
    let t = a.temp / WB_MAX;
    let m = a.tint / WB_MAX;
    let r = 2f64.powf(0.25 * t + 0.075 * m);
    let g = 2f64.powf(-0.15 * m);
    let b = 2f64.powf(-0.25 * t + 0.075 * m);
    let y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    [r / y, g / y, b / y]
}

/// An S curve through 0 and 1: more contrast for k > 0, less for k < 0.
fn contrast(s: f64, k: f64) -> f64 {
    s - k * s * (1.0 - s) * (1.0 - 2.0 * s)
}

/// The tone tables: per channel, an 8-bit value in, an 8-bit value out.
pub fn tables(a: &Adjust) -> [[u8; 256]; 3] {
    let gain = gains(a);
    let exposure = 2f64.powf(a.ev);
    let k = a.contrast / CONTRAST_MAX;
    let mut out = [[0u8; 256]; 3];
    for (c, table) in out.iter_mut().enumerate() {
        for (v, slot) in table.iter_mut().enumerate() {
            let linear = (to_linear(v as f64 / 255.0) * exposure * gain[c]).clamp(0.0, 1.0);
            let s = contrast(to_srgb(linear), k).clamp(0.0, 1.0);
            *slot = (s * 255.0).round() as u8;
        }
    }
    out
}

pub fn apply_tone(img: &mut RgbImage, a: &Adjust) {
    if !a.changes_tone() {
        return;
    }
    let t = tables(a);
    for p in img.pixels_mut() {
        *p = Rgb([t[0][p[0] as usize], t[1][p[1] as usize], t[2][p[2] as usize]]);
    }
}

/// How much of a `w` x `h` picture turned by `angle` degrees stays when cut to
/// its own proportions without empty corners.
pub fn crop_scale(w: f64, h: f64, angle: f64) -> f64 {
    let t = angle.abs().to_radians();
    let (sin, cos) = t.sin_cos();
    (w / (w * cos + h * sin)).min(h / (w * sin + h * cos))
}

/// Turn the picture `angle` degrees clockwise about its centre and cut it to
/// the largest rectangle of the same proportions inside (bilinear).
pub fn straighten(img: &RgbImage, angle: f64) -> RgbImage {
    if angle == 0.0 {
        return img.clone();
    }
    let (w, h) = (img.width() as f64, img.height() as f64);
    let s = crop_scale(w, h, angle);
    let (ow, oh) = (((w * s).round() as u32).max(1), ((h * s).round() as u32).max(1));
    let (sin, cos) = angle.to_radians().sin_cos();
    let sample = |x: f64, y: f64, c: usize| -> f64 {
        let x = x.clamp(0.0, w - 1.0);
        let y = y.clamp(0.0, h - 1.0);
        let (x0, y0) = (x.floor() as u32, y.floor() as u32);
        let (x1, y1) = ((x0 + 1).min(img.width() - 1), (y0 + 1).min(img.height() - 1));
        let (fx, fy) = (x - x0 as f64, y - y0 as f64);
        let p = |x, y| img.get_pixel(x, y)[c] as f64;
        let top = p(x0, y0) * (1.0 - fx) + p(x1, y0) * fx;
        let bottom = p(x0, y1) * (1.0 - fx) + p(x1, y1) * fx;
        top * (1.0 - fy) + bottom * fy
    };
    RgbImage::from_fn(ow, oh, |ox, oy| {
        // Output pixel centre, from the centre of the picture.
        let u = ox as f64 + 0.5 - ow as f64 / 2.0;
        let v = oy as f64 + 0.5 - oh as f64 / 2.0;
        // Where it was before turning clockwise by `angle`.
        let x = u * cos + v * sin + w / 2.0 - 0.5;
        let y = -u * sin + v * cos + h / 2.0 - 0.5;
        Rgb([0, 1, 2].map(|c| sample(x, y, c).round().clamp(0.0, 255.0) as u8))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_correction_changes_nothing() {
        let t = tables(&Adjust::default());
        for table in t {
            assert!(table.iter().enumerate().all(|(i, &v)| v as usize == i));
        }
        assert!(Adjust::default().is_none());
    }

    #[test]
    fn tables_rise_and_match_the_preview() {
        let a = Adjust { ev: 0.5, temp: 20.0, tint: -10.0, contrast: 30.0, angle: 0.0 };
        let t = tables(&a);
        for table in t {
            assert!(table.windows(2).all(|w| w[0] <= w[1]));
        }
        // The same numbers as src/lib/adjust.test.ts: keep them in step.
        assert_eq!([t[0][64], t[0][128], t[0][192]], [65, 160, 239]);
        assert_eq!([t[1][64], t[1][128], t[1][192]], [63, 157, 236]);
        assert_eq!([t[2][64], t[2][128], t[2][192]], [59, 148, 228]);
        // Warmer: red up, blue down, on a grey.
        let warm = tables(&Adjust { temp: 30.0, ..Default::default() });
        assert!(warm[0][128] > 128 && warm[2][128] < 128);
    }

    #[test]
    fn out_of_range_values_are_held_in() {
        let a = Adjust { ev: 9.0, temp: -80.0, tint: f64::NAN, contrast: 51.0, angle: -45.0 }.clamped();
        assert_eq!(a, Adjust { ev: 1.5, temp: -50.0, tint: 0.0, contrast: 50.0, angle: -10.0 });
    }

    #[test]
    fn straightening_cuts_to_the_same_proportions_without_corners() {
        let img = RgbImage::from_pixel(300, 200, Rgb([200, 100, 50]));
        let out = straighten(&img, 5.0);
        let s = crop_scale(300.0, 200.0, 5.0);
        assert_eq!((out.width(), out.height()), ((300.0 * s).round() as u32, (200.0 * s).round() as u32));
        assert!(out.width() < 300);
        // Every pixel comes from inside the picture: no black corners.
        assert!(out.pixels().all(|p| *p == Rgb([200, 100, 50])));
        assert_eq!(straighten(&img, 0.0), img);
    }

    #[test]
    fn straightening_turns_clockwise() {
        // A bright dot right of centre moves down when turned clockwise.
        let mut img = RgbImage::new(201, 201);
        img.put_pixel(160, 100, Rgb([255, 255, 255]));
        let out = straighten(&img, 10.0);
        let (cx, cy) = (out.width() as f64 / 2.0, out.height() as f64 / 2.0);
        let (bx, by) = out
            .enumerate_pixels()
            .max_by_key(|(_, _, p)| p[0])
            .map(|(x, y, _)| (x as f64 + 0.5 - cx, y as f64 + 0.5 - cy))
            .unwrap();
        assert!(bx > 50.0 && by > 5.0, "{bx} {by}");
    }
}
