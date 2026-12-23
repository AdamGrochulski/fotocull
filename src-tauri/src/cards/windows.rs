//! Windows: drive letters that report as removable.

use std::fs::{File, OpenOptions};
use std::io;
use std::os::windows::fs::OpenOptionsExt;
use std::os::windows::io::AsRawHandle;
use std::path::{Path, PathBuf};
use std::ptr::{null, null_mut};

use windows_sys::Win32::Foundation::{
    ERROR_FILE_NOT_FOUND, ERROR_INVALID_FUNCTION, ERROR_NOT_READY, ERROR_NOT_SUPPORTED, ERROR_NO_MEDIA_IN_DRIVE,
};
use windows_sys::Win32::Storage::FileSystem::{
    GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE,
};
use windows_sys::Win32::System::Diagnostics::Debug::{SetThreadErrorMode, SEM_FAILCRITICALERRORS};
use windows_sys::Win32::System::Ioctl::IOCTL_STORAGE_CHECK_VERIFY2;
use windows_sys::Win32::System::WindowsProgramming::DRIVE_REMOVABLE;
use windows_sys::Win32::System::IO::DeviceIoControl;

use super::{Identity, Volume};

/// No "insert a disk" window from this thread.
pub fn no_dialogs() {
    // SAFETY: changes only this thread's error mode; the old one is not asked for.
    unsafe { SetThreadErrorMode(SEM_FAILCRITICALERRORS, null_mut()) };
}

/// Drives with a letter that report as removable: card readers, USB sticks,
/// cameras. A disk that reports as fixed is not found, even on USB. A and B
/// are left out: asking a floppy drive for its medium starts the motor. Asks
/// for letters and types only, which no drive has to answer.
pub fn volumes() -> Vec<Volume> {
    let system = std::env::var("SystemDrive").unwrap_or_default();
    // SAFETY: no arguments.
    let mask = unsafe { GetLogicalDrives() };
    ('C'..='Z')
        .filter(|letter| mask & (1 << (*letter as u32 - 'A' as u32)) != 0)
        .map(|letter| format!("{letter}:"))
        .filter(|drive| !drive.eq_ignore_ascii_case(&system))
        .filter_map(|drive| {
            let path = format!("{drive}\\");
            // SAFETY: the path ends with a zero.
            let kind = unsafe { GetDriveTypeW(wide(&path).as_ptr()) };
            (kind == DRIVE_REMOVABLE).then(|| Volume { path: PathBuf::from(path), id: drive })
        })
        .collect()
}

/// The number of the medium in a drive (it changes with every card put in);
/// nothing for an empty reader. An error means the drive did not say.
pub fn medium(root: &Path) -> io::Result<Option<u32>> {
    let root = root.to_str().ok_or(io::ErrorKind::InvalidInput)?;
    answer(open(root.trim_end_matches('\\')).and_then(|device| media_count(&device)))
}

fn answer(count: io::Result<u32>) -> io::Result<Option<u32>> {
    let error = match count {
        Ok(count) => return Ok(Some(count)),
        Err(e) => e,
    };
    match error.raw_os_error().map(|code| code as u32) {
        Some(ERROR_NOT_READY | ERROR_NO_MEDIA_IN_DRIVE | ERROR_FILE_NOT_FOUND) => Ok(None),
        // A driver that does not count never does, so this stays the same.
        Some(ERROR_INVALID_FUNCTION | ERROR_NOT_SUPPORTED) => Ok(Some(0)),
        _ => Err(error),
    }
}

/// The device behind a letter, with no read or write access: enough to ask
/// for the medium, and it neither mounts nor locks the volume.
fn open(drive: &str) -> io::Result<File> {
    OpenOptions::new()
        .access_mode(0)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
        .open(format!(r"\\.\{drive}"))
}

fn media_count(device: &File) -> io::Result<u32> {
    let mut count = 0u32;
    let mut returned = 0u32;
    // SAFETY: the output buffer is `count`, with its size.
    let ok = unsafe {
        DeviceIoControl(
            device.as_raw_handle(),
            IOCTL_STORAGE_CHECK_VERIFY2,
            null(),
            0,
            (&raw mut count).cast(),
            size_of_val(&count) as u32,
            &mut returned,
            null_mut(),
        )
    };
    if ok == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(count)
}

/// Serial number and label of a volume.
pub fn identity(root: &Path) -> io::Result<Identity> {
    let root = root.to_str().map(wide).ok_or(io::ErrorKind::InvalidInput)?;
    let mut label = [0u16; 261];
    let mut serial = 0u32;
    // SAFETY: `root` ends with a zero, `label` is passed with its length, and
    // the values not needed are null.
    let ok = unsafe {
        GetVolumeInformationW(
            root.as_ptr(),
            label.as_mut_ptr(),
            label.len() as u32,
            &mut serial,
            null_mut(),
            null_mut(),
            null_mut(),
            0,
        )
    };
    if ok == 0 {
        return Err(io::Error::last_os_error());
    }
    let end = label.iter().position(|c| *c == 0).unwrap_or(label.len());
    Ok(Identity {
        id: (serial != 0).then(|| format!("{:04X}-{:04X}", serial >> 16, serial & 0xffff)),
        label: Some(String::from_utf16_lossy(&label[..end])),
    })
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn system_drive() -> PathBuf {
        PathBuf::from(format!("{}\\", std::env::var("SystemDrive").unwrap()))
    }

    #[test]
    fn system_drive_is_never_listed() {
        assert!(volumes().iter().all(|v| v.path != system_drive()));
    }

    #[test]
    fn asks_a_real_drive() {
        assert!(medium(&system_drive()).unwrap().is_some());
        assert_eq!(identity(&system_drive()).unwrap().id.map(|id| id.len()), Some(9));
    }

    #[test]
    fn missing_drive() {
        assert!(!matches!(medium(Path::new("?:\\")), Ok(Some(_))));
        assert!(identity(Path::new("no such root")).is_err());
    }

    #[test]
    fn unknown_error_is_no_answer() {
        let of = |code: u32| answer(Err(io::Error::from_raw_os_error(code as i32)));
        assert_eq!(answer(Ok(7)).unwrap(), Some(7));
        assert_eq!(of(ERROR_NOT_READY).unwrap(), None);
        assert_eq!(of(ERROR_NO_MEDIA_IN_DRIVE).unwrap(), None);
        assert_eq!(of(ERROR_NOT_SUPPORTED).unwrap(), Some(0));
        // ERROR_MEDIA_CHANGED, ERROR_IO_DEVICE, ERROR_ACCESS_DENIED.
        for code in [1110, 1117, 5] {
            assert!(of(code).is_err(), "{code}");
        }
    }
}
