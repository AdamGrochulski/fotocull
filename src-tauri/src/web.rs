//! The web version of a photo: long side 2048 px, upright pixels, JPEG 85,
//! and only the EXIF a photo site needs (dates, camera, lens, exposure). No
//! GPS, serial numbers, maker notes or thumbnail.

use std::io::Cursor;

use exif::experimental::Writer;
use exif::{Field, In, Tag};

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

/// Make the web version of a JPEG.
pub fn render(bytes: &[u8]) -> Result<Vec<u8>, String> {
    let decoded = imaging::decode(bytes, Some(SIDE))?;
    let small = imaging::fit(&decoded.image, SIDE, FilterType::Lanczos3)?;
    let upright = imaging::upright(small, imaging::orientation(bytes));
    let exif = kept_exif(bytes);
    let segments: Vec<(u8, &[u8])> = exif.iter().map(|e| (1u8, e.as_slice())).collect();
    imaging::encode(&upright, QUALITY, &segments)
}

/// The APP1 payload (`Exif\0\0` + TIFF) with the kept tags, if the original
/// has any of them.
fn kept_exif(bytes: &[u8]) -> Option<Vec<u8>> {
    let exif = exif::Reader::new().read_from_container(&mut Cursor::new(bytes)).ok()?;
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
    fn web_version_is_2048_upright_and_without_gps_or_serial() {
        // Stored landscape, shown portrait (rotate 90 clockwise).
        let jpg = camera_jpeg(3000, 2000, 6);
        let web = render(&jpg).unwrap();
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

    /// `FOTOCULL_SAMPLE=/path/DSC1.JPG cargo test web -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn renders_a_sample() {
        let path = std::env::var("FOTOCULL_SAMPLE").expect("set FOTOCULL_SAMPLE");
        let bytes = std::fs::read(&path).unwrap();
        let t = std::time::Instant::now();
        let web = render(&bytes).unwrap();
        let img = image::load_from_memory(&web).unwrap();
        println!("{}x{}, {} KB in {:?}", img.width(), img.height(), web.len() / 1024, t.elapsed());
    }

    #[test]
    fn small_photos_are_not_enlarged_and_need_no_exif() {
        let plain = imaging::encode(&RgbImage::new(800, 600), 90, &[]).unwrap();
        let web = render(&plain).unwrap();
        let img = image::load_from_memory(&web).unwrap();
        assert_eq!((img.width(), img.height()), (800, 600));
        assert!(exif::Reader::new().read_from_container(&mut Cursor::new(&web)).is_err());
    }
}
