//! The web version of a photo: long side 2048 px, sRGB, upright pixels,
//! JPEG 85, and only the EXIF a photo site needs (dates, camera, lens,
//! exposure). No GPS, serial numbers, maker notes or thumbnail.

use std::io::Cursor;

use exif::experimental::Writer;
use exif::{Exif, Field, In, Tag};

use crate::adjust::{self, Adjust};
use crate::color;
use crate::imaging::{self, FilterType};

pub const SIDE: u32 = 2048;
pub const QUALITY: u8 = 85;
/// Written with each web file: a change here makes every web version again.
pub const RECIPE: &str = "web-2048-q85-v1";

/// Tags copied from the original. Everything else (GPS, serial numbers, maker
/// notes, the thumbnail, the orientation of pixels already turned) is left out.
const KEEP: &[Tag] = &[
    Tag::DateTime,
    Tag::DateTimeOriginal,
    Tag::DateTimeDigitized,
    Tag::OffsetTime,
    Tag::OffsetTimeOriginal,
    Tag::OffsetTimeDigitized,
    Tag::SubSecTime,
    Tag::SubSecTimeOriginal,
    Tag::SubSecTimeDigitized,
    Tag::Make,
    Tag::Model,
    Tag::LensMake,
    Tag::LensModel,
    Tag::ExposureTime,
    Tag::FNumber,
    Tag::PhotographicSensitivity,
    Tag::ExposureProgram,
    Tag::ExposureBiasValue,
    Tag::MeteringMode,
    Tag::Flash,
    Tag::FocalLength,
    Tag::FocalLengthIn35mmFilm,
    Tag::WhiteBalance,
    Tag::Artist,
    Tag::Copyright,
];

/// A corrected full-size version: the same steps at the original's size.
pub const FULL_RECIPE: &str = "full-adj-q95-v1";
const FULL_QUALITY: u8 = 95;

/// Make the web version of a JPEG, with a correction if given.
pub fn render(bytes: &[u8], adjust: Option<&Adjust>) -> Result<Vec<u8>, String> {
    make(bytes, Some(SIDE), QUALITY, adjust.copied().unwrap_or_default())
}

/// The corrected version of a JPEG at its full size.
pub fn render_full(bytes: &[u8], adjust: &Adjust) -> Result<Vec<u8>, String> {
    make(bytes, None, FULL_QUALITY, *adjust)
}

fn make(bytes: &[u8], side: Option<u32>, quality: u8, adjust: Adjust) -> Result<Vec<u8>, String> {
    // Straightening cuts the picture down: start that much bigger.
    let (w, h) = imaging::size(bytes).unwrap_or((1, 1));
    let keep = adjust::crop_scale(w as f64, h as f64, adjust.angle);
    let side = side.map(|s| (s as f64 / keep).ceil() as u32);
    let decoded = imaging::decode(bytes, side)?;
    let exif = exif::Reader::new().read_from_container(&mut Cursor::new(bytes)).ok();
    let mut img = match side {
        Some(side) => imaging::fit(&decoded.image, side, FilterType::Lanczos3)?,
        None => decoded.image,
    };
    color::to_srgb(&mut img, &color::source_space(decoded.icc.as_deref(), exif.as_ref()))?;
    let mut img = imaging::upright(img, imaging::orientation(bytes));
    if adjust.angle != 0.0 {
        img = adjust::straighten(&img, adjust.angle);
    }
    adjust::apply_tone(&mut img, &adjust);
    let kept = exif.as_ref().and_then(kept_exif);
    let segments: Vec<(u8, &[u8])> = kept.iter().map(|e| (1u8, e.as_slice())).collect();
    imaging::encode(&img, quality, &segments)
}

/// The APP1 payload (`Exif\0\0` + TIFF) with the kept tags, if the original
/// has any of them.
fn kept_exif(exif: &Exif) -> Option<Vec<u8>> {
    let fields: Vec<&Field> = exif
        .fields()
        .filter(|f| f.ifd_num == In::PRIMARY && KEEP.contains(&f.tag))
        .collect();
    if fields.is_empty() {
        return None;
    }
    let mut writer = Writer::new();
    for f in &fields {
        writer.push_field(f);
    }
    let mut tiff = Cursor::new(Vec::new());
    writer.write(&mut tiff, false).ok()?;
    let mut payload = b"Exif\0\0".to_vec();
    payload.extend(tiff.into_inner());
    Some(payload)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use exif::Value;
    use image::RgbImage;

    /// A JPEG of `w` x `h` with an EXIF block: orientation, a date, a camera
    /// serial number and a GPS latitude.
    pub(crate) fn camera_jpeg(w: u32, h: u32, orientation: u16) -> Vec<u8> {
        let ascii = |s: &str| Value::Ascii(vec![s.as_bytes().to_vec()]);
        let fields = [
            Field { tag: Tag::Orientation, ifd_num: In::PRIMARY, value: Value::Short(vec![orientation]) },
            Field { tag: Tag::Model, ifd_num: In::PRIMARY, value: ascii("ILCE-6000") },
            Field { tag: Tag::DateTimeOriginal, ifd_num: In::PRIMARY, value: ascii("2026:10:13 10:05:00") },
            Field { tag: Tag::BodySerialNumber, ifd_num: In::PRIMARY, value: ascii("3141592") },
            Field { tag: Tag::GPSLatitudeRef, ifd_num: In::PRIMARY, value: ascii("N") },
        ];
        let mut writer = Writer::new();
        for f in &fields {
            writer.push_field(f);
        }
        let mut tiff = Cursor::new(Vec::new());
        writer.write(&mut tiff, false).unwrap();
        let mut app1 = b"Exif\0\0".to_vec();
        app1.extend(tiff.into_inner());
        let mut img = RgbImage::new(w, h);
        // A bright top-left corner, to see where it ends up.
        for y in 0..h / 4 {
            for x in 0..w / 4 {
                img.put_pixel(x, y, image::Rgb([255, 255, 255]));
            }
        }
        imaging::encode(&img, 90, &[(1, &app1)]).unwrap()
    }

    #[test]
    fn a_straightened_web_version_is_still_2048_and_the_full_one_full_size() {
        let jpg = camera_jpeg(3000, 2000, 6);
        let a = Adjust { angle: 3.0, ev: 0.5, ..Default::default() };
        let web = image::load_from_memory(&render(&jpg, Some(&a)).unwrap()).unwrap();
        assert!((2046..=2050).contains(&web.height()), "{}", web.height());
        let full = image::load_from_memory(&render_full(&jpg, &a).unwrap()).unwrap();
        let keep = adjust::crop_scale(2000.0, 3000.0, 3.0);
        assert_eq!((full.width(), full.height()), ((2000.0 * keep).round() as u32, (3000.0 * keep).round() as u32));
    }

    #[test]
    fn web_version_is_2048_upright_and_without_gps_or_serial() {
        // Stored landscape, shown portrait (rotate 90 clockwise).
        let jpg = camera_jpeg(3000, 2000, 6);
        let web = render(&jpg, None).unwrap();
        let img = image::load_from_memory(&web).unwrap();
        assert_eq!((img.width(), img.height()), (1365, 2048));
        // The bright corner moved from top-left to top-right.
        let px = |x: u32, y: u32| img.to_rgb8().get_pixel(x, y)[0];
        assert!(px(1300, 50) > 200 && px(50, 50) < 50, "{} {}", px(1300, 50), px(50, 50));

        let exif = exif::Reader::new().read_from_container(&mut Cursor::new(&web)).unwrap();
        let has = |t: Tag| exif.get_field(t, In::PRIMARY).is_some();
        assert!(has(Tag::DateTimeOriginal) && has(Tag::Model));
        assert!(!has(Tag::Orientation) && !has(Tag::BodySerialNumber) && !has(Tag::GPSLatitudeRef));
    }

    /// A flat green JPEG with these EXIF fields and maybe an ICC profile.
    fn green_jpeg(fields: &[Field], icc: Option<&[u8]>) -> Vec<u8> {
        let mut segments: Vec<(u8, Vec<u8>)> = Vec::new();
        if !fields.is_empty() {
            let mut writer = Writer::new();
            for f in fields {
                writer.push_field(f);
            }
            let mut tiff = Cursor::new(Vec::new());
            writer.write(&mut tiff, false).unwrap();
            segments.push((1, [b"Exif\0\0".to_vec(), tiff.into_inner()].concat()));
        }
        if let Some(icc) = icc {
            segments.push((2, [b"ICC_PROFILE\0\x01\x01".as_slice(), icc].concat()));
        }
        let refs: Vec<(u8, &[u8])> = segments.iter().map(|(n, d)| (*n, d.as_slice())).collect();
        imaging::encode(&RgbImage::from_pixel(64, 48, image::Rgb([60, 160, 60])), 95, &refs).unwrap()
    }

    fn centre(jpeg: &[u8]) -> [i32; 3] {
        let p = image::load_from_memory(jpeg).unwrap().to_rgb8().get_pixel(32, 24).0;
        p.map(i32::from)
    }

    #[test]
    fn wide_gamut_photos_are_converted_to_srgb() {
        let plain = centre(&render(&green_jpeg(&[], None), None).unwrap());
        let adobe_exif = [
            Field { tag: Tag::ColorSpace, ifd_num: In::PRIMARY, value: Value::Short(vec![0xFFFF]) },
            Field { tag: Tag::InteroperabilityIndex, ifd_num: In::PRIMARY, value: Value::Ascii(vec![b"R03".to_vec()]) },
        ];
        let adobe_web = render(&green_jpeg(&adobe_exif, None), None).unwrap();
        let adobe = centre(&adobe_web);
        let profile = crate::color::tests::icc_profile(crate::color::tests::ADOBE_D50, 2.2, "Adobe RGB (1998)");
        let icc = centre(&render(&green_jpeg(&[], Some(&profile)), None).unwrap());
        let spread = |c: [i32; 3]| c[1] - c[0];
        assert!(spread(adobe) > spread(plain) + 20, "{adobe:?} vs {plain:?}");
        assert!((0..3).all(|i| (icc[i] - adobe[i]).abs() <= 4), "{icc:?} vs {adobe:?}");
        // Nothing in the web file says Adobe RGB any more.
        let exif = exif::Reader::new().read_from_container(&mut Cursor::new(&adobe_web));
        assert!(exif.map_or(true, |e| e.get_field(Tag::ColorSpace, In::PRIMARY).is_none()));
    }

    /// `FOTOCULL_SAMPLE=/path/DSC1.JPG cargo test web -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn renders_a_sample() {
        let path = std::env::var("FOTOCULL_SAMPLE").expect("set FOTOCULL_SAMPLE");
        let bytes = std::fs::read(&path).unwrap();
        let t = std::time::Instant::now();
        let web = render(&bytes, None).unwrap();
        let img = image::load_from_memory(&web).unwrap();
        println!("{}x{}, {} KB in {:?}", img.width(), img.height(), web.len() / 1024, t.elapsed());
    }

    #[test]
    fn small_photos_are_not_enlarged_and_need_no_exif() {
        let plain = imaging::encode(&RgbImage::new(800, 600), 90, &[]).unwrap();
        let web = render(&plain, None).unwrap();
        let img = image::load_from_memory(&web).unwrap();
        assert_eq!((img.width(), img.height()), (800, 600));
        assert!(exif::Reader::new().read_from_container(&mut Cursor::new(&web)).is_err());
    }
}
