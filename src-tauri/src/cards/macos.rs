//! macOS: volumes in /Volumes that are removable or external.

use std::ffi::{c_void, CStr, OsStr};
use std::io;
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::ptr::{null, null_mut};

use core_foundation::base::{Boolean, CFType, CFTypeRef, TCFType};
use core_foundation::boolean::CFBoolean;
use core_foundation::error::CFErrorRef;
use core_foundation::string::{CFString, CFStringRef};
use core_foundation::url::{
    kCFURLVolumeIsInternalKey, kCFURLVolumeIsRemovableKey, kCFURLVolumeNameKey, kCFURLVolumeUUIDStringKey, CFURLRef,
    CFURL,
};
use core_foundation::ConcreteCFType;

use super::{Identity, Volume};

// Missing from core-foundation-sys.
extern "C" {
    fn CFURLCopyResourcePropertyForKey(
        url: CFURLRef,
        key: CFStringRef,
        value: *mut c_void,
        error: *mut CFErrorRef,
    ) -> Boolean;
}

pub fn no_dialogs() {}

/// Nothing for a volume that is neither removable (a card in a built-in slot
/// is) nor on an external bus. There are no empty readers here, only mounts.
pub fn medium(root: &Path) -> io::Result<Option<u32>> {
    let url = CFURL::from_path(root, true).ok_or(io::ErrorKind::InvalidInput)?;
    // SAFETY: reading constants of the framework.
    let (removable, internal) = unsafe { (kCFURLVolumeIsRemovableKey, kCFURLVolumeIsInternalKey) };
    let is = |key| property::<CFBoolean>(&url, key).map(|flag| flag.map(bool::from));
    Ok((is(removable)? == Some(true) || is(internal)? == Some(false)).then_some(0))
}

/// UUID and name of a volume.
pub fn identity(root: &Path) -> io::Result<Identity> {
    let url = CFURL::from_path(root, true).ok_or(io::ErrorKind::InvalidInput)?;
    // SAFETY: reading constants of the framework.
    let (uuid, name) = unsafe { (kCFURLVolumeUUIDStringKey, kCFURLVolumeNameKey) };
    let text = |key| property::<CFString>(&url, key).map(|s| s.map(|s| s.to_string()));
    Ok(Identity { id: text(uuid)?, label: text(name)? })
}

/// Local volumes in /Volumes, from the mount table the kernel keeps: no drive
/// and no network mount has to answer.
pub fn volumes() -> Vec<Volume> {
    mounts()
        .iter()
        .filter(|m| m.f_flags & libc::MNT_LOCAL as u32 != 0 && m.f_flags & libc::MNT_DONTBROWSE as u32 == 0)
        .filter_map(|m| {
            // SAFETY: the kernel ends both names with a zero.
            let (path, device) =
                unsafe { (CStr::from_ptr(m.f_mntonname.as_ptr()), CStr::from_ptr(m.f_mntfromname.as_ptr())) };
            let path = PathBuf::from(OsStr::from_bytes(path.to_bytes()));
            let id = format!("{} {}", device.to_string_lossy(), path.display());
            path.starts_with("/Volumes").then_some(Volume { path, id })
        })
        .collect()
}

fn mounts() -> Vec<libc::statfs> {
    // SAFETY: with no buffer it only returns the number of mounts.
    let count = unsafe { libc::getfsstat(null_mut(), 0, libc::MNT_NOWAIT) };
    // Room for a few mounted since.
    let room = usize::try_from(count).unwrap_or(0) + 8;
    // SAFETY: statfs is plain data, valid when zeroed.
    let mut mounts = vec![unsafe { std::mem::zeroed::<libc::statfs>() }; room];
    let size = (room * size_of::<libc::statfs>()) as libc::c_int;
    // SAFETY: the buffer is passed with its size in bytes.
    let filled = unsafe { libc::getfsstat(mounts.as_mut_ptr(), size, libc::MNT_NOWAIT) };
    mounts.truncate(usize::try_from(filled).unwrap_or(0));
    mounts
}

/// A property of a volume; nothing if the volume does not have it.
fn property<T: ConcreteCFType>(url: &CFURL, key: CFStringRef) -> io::Result<Option<T>> {
    let mut value: CFTypeRef = null();
    // SAFETY: the call stores one CF object, which is ours to release, or null
    // when it succeeds and there is no such property.
    let value = unsafe {
        let ok =
            CFURLCopyResourcePropertyForKey(url.as_concrete_TypeRef(), key, (&raw mut value).cast(), null_mut());
        if ok == 0 {
            return Err(io::Error::other("the volume did not answer"));
        }
        (!value.is_null()).then(|| CFType::wrap_under_create_rule(value))
    };
    Ok(value.and_then(|v| v.downcast_into::<T>()))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Calls the system for real. Whether "/" is internal depends on the
    /// machine, a virtual one may say no.
    #[test]
    fn asks_the_system_volume() {
        assert!(mounts().iter().any(|m| m.f_mntonname[0] == b'/' as libc::c_char && m.f_mntonname[1] == 0));
        assert!(volumes().iter().all(|v| v.path.starts_with("/Volumes")));
        medium(Path::new("/")).unwrap();
        let root = identity(Path::new("/")).unwrap();
        assert_eq!(root.id.map(|id| id.len()), Some(36));
        assert!(root.label.is_some_and(|label| !label.is_empty()));
    }

    #[test]
    fn missing_volume() {
        assert!(identity(Path::new("/Volumes/no such volume")).is_err());
    }
}
