//! Colour spaces for the web versions. A JPEG without a profile is shown as
//! sRGB everywhere, so photos in a wider space are converted: those with an
//! embedded ICC profile (phones in Display P3) and those the camera marks as
//! Adobe RGB in the EXIF (the A6000 can shoot that way, without a profile).

use exif::{Exif, In, Tag, Value};
use image::RgbImage;
use qcms::{DataType, Intent, Profile, Transform};

/// The colour space of a photo's pixels.
#[derive(Debug, PartialEq)]
pub enum Space {
    Srgb,
    AdobeRgb,
    Icc(Vec<u8>),
}

/// The space of a JPEG from its ICC profile and EXIF. An embedded profile
/// wins; an sRGB one needs nothing done.
pub fn source_space(icc: Option<&[u8]>, exif: Option<&Exif>) -> Space {
    if let Some(icc) = icc.filter(|p| !p.is_empty()) {
        return if says_srgb(icc) { Space::Srgb } else { Space::Icc(icc.to_vec()) };
    }
    // DCF: "uncalibrated" colour space with the R03 interoperability index.
    let uncalibrated = exif
        .and_then(|e| e.get_field(Tag::ColorSpace, In::PRIMARY))
        .and_then(|f| f.value.get_uint(0))
        == Some(0xFFFF);
    let r03 = exif
        .and_then(|e| e.get_field(Tag::InteroperabilityIndex, In::PRIMARY))
        .is_some_and(|f| matches!(&f.value, Value::Ascii(v) if v.first().is_some_and(|s| s.starts_with(b"R03"))));
    if uncalibrated && r03 {
        Space::AdobeRgb
    } else {
        Space::Srgb
    }
}

/// An sRGB profile names itself so in its description ("sRGB IEC61966-2.1").
fn says_srgb(icc: &[u8]) -> bool {
    icc.windows(4).any(|w| w == b"sRGB")
}

fn adobe_rgb() -> Option<Box<Profile>> {
    let xy = |x, y| qcms::CIE_xyY { x, y, Y: 1.0 };
    let primaries = qcms::CIE_xyYTRIPLE { red: xy(0.64, 0.33), green: xy(0.21, 0.71), blue: xy(0.15, 0.06) };
    // Gamma 563/256, as the Adobe RGB (1998) specification has it.
    let gamma = 563.0 / 256.0;
    Profile::new_rgb_with_gamma_set(xy(0.3127, 0.3290), primaries, gamma, gamma, gamma)
}

/// Convert pixels in `space` to sRGB in place.
pub fn to_srgb(img: &mut RgbImage, space: &Space) -> Result<(), String> {
    let input = match space {
        Space::Srgb => return Ok(()),
        Space::AdobeRgb => adobe_rgb(),
        Space::Icc(icc) => Profile::new_from_slice(icc, false),
    }
    .ok_or("cannot read the colour profile")?;
    let mut output = Profile::new_sRGB();
    output.precache_output_transform();
    let transform = Transform::new(&input, &output, DataType::RGB8, Intent::Perceptual)
        .ok_or("cannot convert the colour profile to sRGB")?;
    let raw: &mut [u8] = img;
    transform.apply(raw);
    Ok(())
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// A minimal ICC v2 display profile: D50-adapted colorants and one gamma.
    pub(crate) fn icc_profile(colorants: [[f64; 3]; 3], gamma: f64, desc: &str) -> Vec<u8> {
        let s15 = |v: f64| ((v * 65536.0).round() as i32).to_be_bytes();
        let xyz = |c: [f64; 3]| {
            let mut t = b"XYZ \0\0\0\0".to_vec();
            for v in c {
                t.extend(s15(v));
            }
            t
        };
        let mut curv = b"curv\0\0\0\0".to_vec();
        curv.extend(1u32.to_be_bytes());
        curv.extend(((gamma * 256.0).round() as u16).to_be_bytes());
        curv.extend([0, 0]);
        let mut text = b"desc\0\0\0\0".to_vec();
        text.extend((desc.len() as u32 + 1).to_be_bytes());
        text.extend(desc.as_bytes());
        text.extend([0; 1 + 8 + 3 + 67]);
        while !text.len().is_multiple_of(4) {
            text.push(0);
        }
        let tags: Vec<(&[u8; 4], Vec<u8>)> = vec![
            (b"desc", text),
            (b"wtpt", xyz([0.9642, 1.0, 0.8249])),
            (b"rXYZ", xyz(colorants[0])),
            (b"gXYZ", xyz(colorants[1])),
            (b"bXYZ", xyz(colorants[2])),
            (b"rTRC", curv.clone()),
            (b"gTRC", curv.clone()),
            (b"bTRC", curv),
        ];
        let mut offset = 128 + 4 + 12 * tags.len();
        let mut table = (tags.len() as u32).to_be_bytes().to_vec();
        let mut data = Vec::new();
        for (sig, body) in &tags {
            table.extend(*sig);
            table.extend((offset as u32).to_be_bytes());
            table.extend((body.len() as u32).to_be_bytes());
            offset += body.len();
            data.extend(body);
        }
        let size = 128 + table.len() + data.len();
        let mut head = vec![0u8; 128];
        head[0..4].copy_from_slice(&(size as u32).to_be_bytes());
        head[8..12].copy_from_slice(&[2, 0x10, 0, 0]);
        head[12..16].copy_from_slice(b"mntr");
        head[16..20].copy_from_slice(b"RGB ");
        head[20..24].copy_from_slice(b"XYZ ");
        head[36..40].copy_from_slice(b"acsp");
        for (i, v) in [0.9642, 1.0, 0.8249].into_iter().enumerate() {
            head[68 + 4 * i..72 + 4 * i].copy_from_slice(&s15(v));
        }
        [head, table, data].concat()
    }

    /// Adobe RGB (1998) colorants adapted to D50.
    pub(crate) const ADOBE_D50: [[f64; 3]; 3] =
        [[0.6097, 0.3111, 0.0195], [0.2053, 0.6257, 0.0609], [0.1492, 0.0632, 0.7446]];

    fn convert(space: &Space, rgb: [u8; 3]) -> [u8; 3] {
        let mut img = RgbImage::from_pixel(4, 4, image::Rgb(rgb));
        to_srgb(&mut img, space).unwrap();
        img.get_pixel(1, 1).0
    }

    #[test]
    fn wide_gamut_colours_get_more_saturated_numbers_in_srgb() {
        let green = [60, 160, 60];
        let adobe = convert(&Space::AdobeRgb, green);
        assert!(adobe[1] as i32 - adobe[0] as i32 > 100, "{adobe:?}");
        let icc = convert(&Space::Icc(icc_profile(ADOBE_D50, 2.2, "Adobe RGB")), green);
        for c in 0..3 {
            assert!((icc[c] as i32 - adobe[c] as i32).abs() <= 3, "{icc:?} vs {adobe:?}");
        }
        assert_eq!(convert(&Space::Srgb, green), green);
    }

    #[test]
    fn neutral_grey_stays_grey() {
        let [r, g, b] = convert(&Space::AdobeRgb, [128, 128, 128]);
        assert!(r.abs_diff(g) <= 1 && g.abs_diff(b) <= 1, "{r} {g} {b}");
    }

    #[test]
    fn the_space_comes_from_the_profile_or_the_exif() {
        let srgb = icc_profile(ADOBE_D50, 2.2, "sRGB IEC61966-2.1");
        assert_eq!(source_space(Some(&srgb), None), Space::Srgb);
        let wide = icc_profile(ADOBE_D50, 2.2, "Display P3");
        assert_eq!(source_space(Some(&wide), None), Space::Icc(wide.clone()));
        assert_eq!(source_space(None, None), Space::Srgb);
        assert_eq!(source_space(Some(&[]), None), Space::Srgb);
    }
}
