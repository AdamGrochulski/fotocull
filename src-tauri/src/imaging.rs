//! Decoding, resizing and encoding JPEGs, shared by the review previews and
//! the web versions of the category folders.

use std::io::Cursor;

use fast_image_resize as fr;
use image::{metadata::Orientation, DynamicImage, RgbImage};

use crate::exif::parse_meta;

pub use fr::FilterType;

/// A decoded JPEG.
pub struct Decoded {
    pub image: RgbImage,
    /// The stored size (before orientation), whatever scale it was decoded at.
    pub size: (u32, u32),
    /// The embedded ICC colour profile, if any.
    pub icc: Option<Vec<u8>>,
}

/// Decode a JPEG at the smallest DCT scale (1/8 to 1) that still covers
/// `side` on the long edge, or at full size without one. A 24 MP frame for a
/// 2048 or 2560 px result decodes at 1/2, about twice as fast. Falls back to
/// the general decoder for anything jpeg-decoder rejects.
pub fn decode(bytes: &[u8], side: Option<u32>) -> Result<Decoded, String> {
    let mut decoder = jpeg_decoder::Decoder::new(Cursor::new(bytes));
    let scaled = decoder.read_info().ok().and_then(|_| {
        let info = decoder.info()?;
        let (w, h) = (info.width as u32, info.height as u32);
        if let Some(side) = side {
            let long = w.max(h).max(1);
            let want = |n: u32| ((n as u64 * side as u64).div_ceil(long as u64)).min(n as u64) as u16;
            decoder.scale(want(w), want(h)).ok()?;
        }
        let pixels = decoder.decode().ok()?;
        let info = decoder.info()?;
        let rgb = to_rgb(pixels, info.pixel_format, info.width as u32, info.height as u32)?;
        Some(Decoded { image: rgb, size: (w, h), icc: decoder.icc_profile() })
    });
    if let Some(done) = scaled {
        return Ok(done);
    }
    let img = image::load_from_memory(bytes).map_err(|e| format!("cannot decode: {e}"))?;
    let size = (img.width(), img.height());
    Ok(Decoded { image: img.into_rgb8(), size, icc: None })
}

/// A JPEG's stored size, from its header only.
pub fn size(bytes: &[u8]) -> Option<(u32, u32)> {
    let mut decoder = jpeg_decoder::Decoder::new(Cursor::new(bytes));
    decoder.read_info().ok()?;
    let info = decoder.info()?;
    Some((info.width as u32, info.height as u32))
}

fn to_rgb(pixels: Vec<u8>, format: jpeg_decoder::PixelFormat, w: u32, h: u32) -> Option<RgbImage> {
    use jpeg_decoder::PixelFormat::*;
    let rgb = match format {
        RGB24 => pixels,
        L8 => pixels.iter().flat_map(|&l| [l, l, l]).collect(),
        L16 => pixels.chunks_exact(2).flat_map(|c| [c[0], c[0], c[0]]).collect(),
        CMYK32 => pixels
            .chunks_exact(4)
            .flat_map(|c| {
                let k = 255 - c[3] as u16;
                let ch = |v: u8| ((255 - v as u16) * k / 255) as u8;
                [ch(c[0]), ch(c[1]), ch(c[2])]
            })
            .collect(),
    };
    RgbImage::from_raw(w, h, rgb)
}

/// The EXIF orientation of a JPEG (upright when it has none).
pub fn orientation(bytes: &[u8]) -> Orientation {
    parse_meta(&bytes[..bytes.len().min(1024 * 1024)])
        .and_then(|m| m.orientation)
        .and_then(|o| Orientation::from_exif(o as u8))
        .unwrap_or(Orientation::NoTransforms)
}

/// Turn the pixels the way the EXIF orientation says.
pub fn upright(img: RgbImage, orientation: Orientation) -> RgbImage {
    if orientation == Orientation::NoTransforms {
        return img;
    }
    let mut img = DynamicImage::ImageRgb8(img);
    img.apply_orientation(orientation);
    img.into_rgb8()
}

/// Whether an orientation swaps width and height.
pub fn turns_sideways(orientation: Orientation) -> bool {
    matches!(
        orientation,
        Orientation::Rotate90 | Orientation::Rotate270 | Orientation::Rotate90FlipH | Orientation::Rotate270FlipH
    )
}

/// Downscale to fit within `side` x `side` (never upscales).
pub fn fit(img: &RgbImage, side: u32, filter: FilterType) -> Result<RgbImage, String> {
    let (w, h) = img.dimensions();
    let long = w.max(h);
    if long <= side {
        return Ok(img.clone());
    }
    let nw = ((w as u64 * side as u64) / long as u64).max(1) as u32;
    let nh = ((h as u64 * side as u64) / long as u64).max(1) as u32;
    let mut dst = fr::images::Image::new(nw, nh, fr::PixelType::U8x3);
    fr::Resizer::new()
        .resize(img, &mut dst, &fr::ResizeOptions::new().resize_alg(fr::ResizeAlg::Convolution(filter)))
        .map_err(|e| format!("cannot resize: {e}"))?;
    RgbImage::from_raw(nw, nh, dst.into_vec()).ok_or_else(|| "resize failed".to_string())
}

/// Encode as a baseline JPEG; `segments` are APPn segments to add (number,
/// payload), e.g. EXIF in APP1.
pub fn encode(img: &RgbImage, quality: u8, segments: &[(u8, &[u8])]) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    let mut encoder = jpeg_encoder::Encoder::new(&mut out, quality);
    for (nr, data) in segments {
        encoder.add_app_segment(*nr, data).map_err(|e| format!("cannot add segment: {e}"))?;
    }
    encoder
        .encode(img.as_raw(), img.width() as u16, img.height() as u16, jpeg_encoder::ColorType::Rgb)
        .map_err(|e| format!("cannot encode: {e}"))?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fit_keeps_aspect_and_never_upscales() {
        let img = RgbImage::new(6000, 4000);
        assert_eq!(fit(&img, 2560, FilterType::Bilinear).unwrap().dimensions(), (2560, 1706));
        let small = RgbImage::new(300, 200);
        assert_eq!(fit(&small, 2560, FilterType::Lanczos3).unwrap().dimensions(), (300, 200));
    }

    #[test]
    fn decodes_at_the_smallest_scale_that_covers_the_side() {
        let jpg = encode(&RgbImage::new(1600, 1200), 80, &[]).unwrap();
        let full = decode(&jpg, None).unwrap();
        assert_eq!((full.image.dimensions(), full.size), ((1600, 1200), (1600, 1200)));
        let half = decode(&jpg, Some(700)).unwrap();
        assert_eq!((half.image.dimensions(), half.size), ((800, 600), (1600, 1200)));
        let never_up = decode(&jpg, Some(4000)).unwrap();
        assert_eq!(never_up.image.dimensions(), (1600, 1200));
    }

    #[test]
    fn upright_turns_portrait_frames() {
        let img = RgbImage::new(30, 20);
        assert_eq!(upright(img.clone(), Orientation::Rotate90).dimensions(), (20, 30));
        assert_eq!(upright(img, Orientation::NoTransforms).dimensions(), (30, 20));
        assert!(turns_sideways(Orientation::Rotate270) && !turns_sideways(Orientation::Rotate180));
    }
}
