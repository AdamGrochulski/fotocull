//! Give a finished file its name without ever replacing another file.

use std::io;
use std::path::Path;

/// Rename `from` to `to` (same folder), failing with `AlreadyExists` when `to`
/// exists. The system checks and renames in one step where it can, so a file
/// another program or a sync client puts there at the last moment is kept.
///
/// `std::fs::rename` replaces the target, and a hard link instead of a rename
/// doesn't work on exFAT and many network folders.
pub fn rename_new(from: &Path, to: &Path) -> io::Result<()> {
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    {
        use rustix::fs::{renameat_with, RenameFlags, CWD};
        use rustix::io::Errno;
        match renameat_with(CWD, from, CWD, to, RenameFlags::NOREPLACE) {
            // The filesystem (some FUSE, NFS and 9p mounts, exFAT on macOS) or
            // an old kernel doesn't know the flag. Errno::OPNOTSUPP and NOTSUP
            // are one number on Linux, two on macOS.
            Err(e) if [Errno::INVAL, Errno::NOSYS, Errno::OPNOTSUPP, Errno::NOTSUP].contains(&e) => {
                claim_and_rename(from, to)
            }
            other => Ok(other?),
        }
    }
    #[cfg(windows)]
    {
        move_file(from, to)
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
    {
        claim_and_rename(from, to)
    }
}

/// Take the name with an empty file, which fails if anything has it, then
/// rename over that file. Only something that overwrites the empty file in
/// between could be lost. A crash in between leaves the empty file, which later
/// copies step around.
#[cfg(any(not(windows), test))]
fn claim_and_rename(from: &Path, to: &Path) -> io::Result<()> {
    std::fs::OpenOptions::new().write(true).create_new(true).open(to)?;
    std::fs::rename(from, to).inspect_err(|_| {
        let _ = std::fs::remove_file(to);
    })
}

/// `MoveFileExW` without `MOVEFILE_REPLACE_EXISTING` refuses an existing
/// target on every filesystem.
#[cfg(windows)]
fn move_file(from: &Path, to: &Path) -> io::Result<()> {
    use windows_sys::Win32::Storage::FileSystem::MoveFileExW;
    let (from, to) = (wide(from)?, wide(to)?);
    // SAFETY: both are NUL-terminated and outlive the call.
    if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), 0) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

/// `path` for a Windows call: UTF-16, NUL-terminated. Near the old 260
/// character limit the folder is written in its `\\?\` form, as std does for
/// its own calls.
#[cfg(windows)]
fn wide(path: &Path) -> io::Result<Vec<u16>> {
    use std::os::windows::ffi::OsStrExt;
    let encode = |p: &Path| p.as_os_str().encode_wide().collect::<Vec<u16>>();
    let mut wide = encode(path);
    if wide.len() >= 247 {
        if let (Some(dir), Some(name)) = (path.parent(), path.file_name()) {
            wide = encode(&dir.canonicalize()?.join(name));
        }
    }
    if wide.contains(&0) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "NUL in a file name"));
    }
    wide.push(0);
    Ok(wide)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn scratch(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("fotocull-rename-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// Both ways keep the same promises.
    fn check(tag: &str, rename: fn(&Path, &Path) -> io::Result<()>) {
        let dir = scratch(tag);
        let (from, to) = (dir.join("a.part"), dir.join("a.jpg"));
        std::fs::write(&from, b"new").unwrap();
        rename(&from, &to).unwrap();
        assert!(!from.exists());
        assert_eq!(std::fs::read(&to).unwrap(), b"new");

        std::fs::write(&from, b"newer").unwrap();
        assert_eq!(rename(&from, &to).unwrap_err().kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(std::fs::read(&to).unwrap(), b"new");
        assert_eq!(std::fs::read(&from).unwrap(), b"newer");

        // A failed rename leaves nothing under the new name.
        let other = dir.join("b.jpg");
        assert_eq!(rename(&dir.join("missing"), &other).unwrap_err().kind(), io::ErrorKind::NotFound);
        assert!(!other.exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn never_replaces_a_file() {
        check("system", rename_new);
        check("claim", claim_and_rename);
    }

    #[test]
    fn one_of_many_racing_renames_wins() {
        for (tag, rename) in [("race", rename_new as fn(&Path, &Path) -> _), ("race-claim", claim_and_rename)] {
            let dir = scratch(tag);
            let to = dir.join("a.jpg");
            let won: Vec<usize> = std::thread::scope(|s| {
                let threads: Vec<_> = (0..8)
                    .map(|i| {
                        let (from, to) = (dir.join(format!("{i}.part")), &to);
                        std::fs::write(&from, [i as u8]).unwrap();
                        s.spawn(move || rename(&from, to).is_ok().then_some(i))
                    })
                    .collect();
                threads.into_iter().filter_map(|t| t.join().unwrap()).collect()
            });
            assert_eq!(won.len(), 1);
            assert_eq!(std::fs::read(&to).unwrap(), [won[0] as u8]);
            assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 8, "the losers keep their files");
            std::fs::remove_dir_all(dir).unwrap();
        }
    }

    #[cfg(windows)]
    #[test]
    fn long_paths_work() {
        let dir = scratch("long");
        let deep = dir.join("d".repeat(120)).join("e".repeat(120));
        std::fs::create_dir_all(&deep).unwrap();
        std::fs::write(deep.join("a.part"), b"new").unwrap();
        rename_new(&deep.join("a.part"), &deep.join("a.jpg")).unwrap();
        assert_eq!(std::fs::read(deep.join("a.jpg")).unwrap(), b"new");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
