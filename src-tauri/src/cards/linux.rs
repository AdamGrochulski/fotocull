//! Linux: mounted volumes on removable or external disks.

use std::ffi::OsString;
use std::io;
use std::os::unix::ffi::OsStringExt;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};

use super::{Identity, Volume};

pub fn no_dialogs() {}

/// Always one: an empty reader has no mount.
pub fn medium(_root: &Path) -> io::Result<Option<u32>> {
    Ok(Some(0))
}

/// UUID of the volume mounted at `root`, and its label: udisks names the
/// mount folder after the label.
pub fn identity(root: &Path) -> io::Result<Identity> {
    let id = uuid(Path::new("/dev/disk/by-uuid"), root.metadata()?.dev())?;
    let label = root.file_name().and_then(|n| label(&n.to_string_lossy(), id.as_deref()));
    Ok(Identity { id, label })
}

/// The name of the link in `links` that leads to this block device; nothing
/// if there is no such link. An error means one could not be followed.
fn uuid(links: &Path, device: u64) -> io::Result<Option<String>> {
    let entries = match std::fs::read_dir(links) {
        Ok(entries) => entries,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e),
    };
    let mut failed = None;
    for entry in entries {
        let entry = entry?;
        match std::fs::metadata(entry.path()) {
            Ok(meta) if meta.rdev() == device => return Ok(entry.file_name().into_string().ok()),
            Ok(_) => {}
            // Left behind by a disk that is gone.
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(e) => failed = Some(e),
        }
    }
    failed.map_or(Ok(None), Err)
}

/// A volume without a label is mounted under its UUID, with a number added
/// when that folder is taken.
fn label(folder: &str, uuid: Option<&str>) -> Option<String> {
    let rest = uuid.and_then(|uuid| folder.strip_prefix(uuid));
    let unnamed = rest.is_some_and(|rest| rest.bytes().all(|b| b.is_ascii_digit()));
    (!unnamed).then(|| folder.to_string())
}

/// Mounted volumes on removable or external disks, wherever they are
/// mounted. Reads only /proc and /sys, so neither a sleeping disk nor a
/// dead network mount is asked.
pub fn volumes() -> Vec<Volume> {
    let table = std::fs::read("/proc/self/mountinfo").unwrap_or_default();
    external_volumes(&table, Path::new("/sys"))
}

struct Mount {
    id: String,
    /// "major:minor" of the block device.
    device: String,
    path: PathBuf,
}

fn external_volumes(table: &[u8], sys: &Path) -> Vec<Volume> {
    let mounts: Vec<Mount> = table.split(|b| *b == b'\n').filter_map(parse_mount).collect();
    // A Raspberry Pi runs from its SD card.
    let system = mounts.iter().rev().find(|m| m.path == Path::new("/")).and_then(|m| disk(sys, &m.device));
    let mut seen = Vec::new();
    let mut volumes = Vec::new();
    for mount in mounts {
        if seen.contains(&mount.device) {
            continue;
        }
        let Some(disk) = disk(sys, &mount.device) else {
            continue;
        };
        if Some(&disk) != system.as_ref() && is_external(&disk) {
            // The kernel gives the id of a gone mount to a new one, so the
            // path is a part of ours.
            let id = format!("{} {} {}", mount.id, mount.device, mount.path.display());
            volumes.push(Volume { path: mount.path, id });
            seen.push(mount.device);
        }
    }
    volumes
}

/// One line of mountinfo: id, parent, device, root, mount point, ...
/// Nothing for a mount of a folder inside a volume.
fn parse_mount(line: &[u8]) -> Option<Mount> {
    let mut fields = line.split(|b| *b == b' ');
    let id = String::from_utf8(fields.next()?.to_vec()).ok()?;
    let device = String::from_utf8(fields.nth(1)?.to_vec()).ok()?;
    if fields.next()? != b"/" {
        return None;
    }
    let path = PathBuf::from(OsString::from_vec(unescape(fields.next()?)));
    Some(Mount { id, device, path })
}

/// Spaces and the like are written as `\040`.
fn unescape(field: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(field.len());
    let mut rest = field;
    while let [first, tail @ ..] = rest {
        rest = tail;
        if let (b'\\', [a @ b'0'..=b'3', b @ b'0'..=b'7', c @ b'0'..=b'7', after @ ..]) = (first, tail) {
            out.push((a - b'0') * 64 + (b - b'0') * 8 + (c - b'0'));
            rest = after;
        } else {
            out.push(*first);
        }
    }
    out
}

/// The sysfs folder of the disk a device is, or is a partition of. Nothing
/// for network and virtual mounts, and for a drive already pulled out.
fn disk(sys: &Path, device: &str) -> Option<PathBuf> {
    let dir = sys.join("dev/block").join(device).canonicalize().ok()?;
    if dir.join("partition").exists() {
        dir.parent().map(Path::to_path_buf)
    } else {
        Some(dir)
    }
}

/// Removable medium, an SD card (a slot on the SD bus reports those as not
/// removable; built-in eMMC says "MMC"), or a disk on USB or FireWire.
fn is_external(disk: &Path) -> bool {
    let is = |file: &str, value: &str| std::fs::read_to_string(disk.join(file)).is_ok_and(|s| s.trim() == value);
    let on_bus = disk.components().filter_map(|c| c.as_os_str().to_str()).any(|name| {
        ["usb", "fw"].iter().any(|bus| {
            name.strip_prefix(bus).is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
        })
    });
    is("removable", "1") || is("device/type", "SD") || on_bus
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A sysfs with one disk per kind, each with a partition 1.
    fn sysfs(name: &str) -> PathBuf {
        let sys = std::env::temp_dir().join(format!("fotocull-cards-sys-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&sys);
        std::fs::create_dir_all(sys.join("dev/block")).unwrap();
        for (disk, major, removable, kind) in [
            ("pci0/ata1/block/sda", 8, "0", ""),
            ("pci0/usb2/2-1/block/sdb", 9, "0", ""),
            ("pci0/reader/block/sdc", 10, "1", ""),
            ("pci0/mmc_host/mmc0/block/mmcblk0", 11, "0", "SD"),
            ("pci0/mmc_host/mmc1/block/mmcblk1", 12, "0", "MMC"),
        ] {
            let dir = sys.join("devices").join(disk);
            std::fs::create_dir_all(dir.join("device")).unwrap();
            std::fs::create_dir_all(dir.join("part1")).unwrap();
            std::fs::write(dir.join("removable"), format!("{removable}\n")).unwrap();
            std::fs::write(dir.join("device/type"), format!("{kind}\n")).unwrap();
            std::fs::write(dir.join("part1/partition"), "1\n").unwrap();
            std::os::unix::fs::symlink(&dir, sys.join(format!("dev/block/{major}:0"))).unwrap();
            std::os::unix::fs::symlink(dir.join("part1"), sys.join(format!("dev/block/{major}:1"))).unwrap();
        }
        sys
    }

    fn paths(table: &str, sys: &Path) -> Vec<String> {
        external_volumes(table.as_bytes(), sys).into_iter().map(|v| v.path.display().to_string()).collect()
    }

    #[test]
    fn only_removable_and_external_disks() {
        let sys = sysfs("kinds");
        let table = "20 1 8:1 / / rw - ext4 /dev/sda1 rw\n\
            21 20 0:5 / /proc rw - proc proc rw\n\
            22 20 0:40 / /mnt/nas rw - nfs nas:/photos rw\n\
            23 20 8:0 / /data rw - ext4 /dev/sda rw\n\
            24 20 9:1 / /media/adam/USB\\040DISK rw - exfat /dev/sdb1 rw\n\
            25 20 10:0 / /run/media/adam/READER rw - vfat /dev/sdc rw\n\
            26 20 11:1 / /mnt/sd rw - exfat /dev/mmcblk0p1 rw\n\
            27 20 12:1 / /mnt/emmc rw - ext4 /dev/mmcblk1p1 rw\n\
            28 20 11:1 / /mnt/again rw - exfat /dev/mmcblk0p1 rw\n\
            29 20 10:1 /DCIM /mnt/bind rw - vfat /dev/sdc1 rw\n";
        assert_eq!(paths(table, &sys), ["/media/adam/USB DISK", "/run/media/adam/READER", "/mnt/sd"]);
        std::fs::remove_dir_all(sys).unwrap();
    }

    #[test]
    fn system_on_an_sd_card_is_skipped() {
        let sys = sysfs("pi");
        let table = "1 0 11:1 / / rw - ext4 /dev/mmcblk0p1 rw\n\
            2 1 11:0 / /boot rw - vfat /dev/mmcblk0 rw\n\
            3 1 10:1 / /media/card rw - vfat /dev/sdc1 rw\n";
        assert_eq!(paths(table, &sys), ["/media/card"]);
        std::fs::remove_dir_all(sys).unwrap();
    }

    #[test]
    fn broken_mount_table() {
        let sys = sysfs("broken");
        for table in ["", "\n\n", "1", "1 2 3", "1 2 10:1 /", "x y ../../.. / /p", "1 2 99:9 / /gone rw"] {
            assert_eq!(paths(table, &sys), Vec::<String>::new(), "{table:?}");
        }
        std::fs::remove_dir_all(sys).unwrap();
    }

    #[test]
    fn reused_mount_id_is_another_volume() {
        let sys = sysfs("reused");
        let id = |path: &str| external_volumes(format!("7 1 10:1 / {path} rw").as_bytes(), &sys)[0].id.clone();
        assert_eq!(id("/media/a"), id("/media/a"));
        assert_ne!(id("/media/a"), id("/media/b"));
        std::fs::remove_dir_all(sys).unwrap();
    }

    #[test]
    fn uuid_by_device() {
        let links = std::env::temp_dir().join(format!("fotocull-cards-uuid-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&links);
        std::fs::create_dir_all(&links).unwrap();
        std::os::unix::fs::symlink("/dev/gone", links.join("0000-0000")).unwrap();
        std::os::unix::fs::symlink("/dev/null", links.join("3131-3634")).unwrap();
        let null = std::fs::metadata("/dev/null").unwrap().rdev();
        assert_eq!(uuid(&links, null).unwrap().as_deref(), Some("3131-3634"));
        assert_eq!(uuid(&links, null + 1).unwrap(), None);
        assert_eq!(uuid(&links.join("missing"), null).unwrap(), None);
        // A link to itself can't be followed: it may be the one.
        std::os::unix::fs::symlink(links.join("loop"), links.join("loop")).unwrap();
        assert!(uuid(&links, null + 1).is_err());
        assert_eq!(uuid(&links, null).unwrap().as_deref(), Some("3131-3634"));
        assert!(identity(&links.join("missing")).is_err());
        std::fs::remove_dir_all(links).unwrap();
    }

    #[test]
    fn uuid_is_no_label() {
        assert_eq!(label("SONY", Some("3131-3634")).as_deref(), Some("SONY"));
        assert_eq!(label("SONY", None).as_deref(), Some("SONY"));
        assert_eq!(label("3131-3634", Some("3131-3634")), None);
        assert_eq!(label("3131-36341", Some("3131-3634")), None);
        assert_eq!(label("3131-3634 A", Some("3131-3634")).as_deref(), Some("3131-3634 A"));
    }

    #[test]
    fn escapes() {
        assert_eq!(unescape(br"a\040b\134c"), br"a b\c");
        assert_eq!(unescape(br"\04"), br"\04");
        assert_eq!(unescape(br"\999\"), br"\999\");
        assert_eq!(unescape(br"\777"), br"\777");
        assert_eq!(unescape(b""), b"");
    }
}
