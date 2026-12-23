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
        rename_or_claim(
            from,
            to,
            |from, to| renameat_with(CWD, from, CWD, to, RenameFlags::NOREPLACE),
            |from, to| std::fs::rename(from, to),
        )
    }
    #[cfg(windows)]
    {
        move_file(from, to)
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
    {
        claim_and_rename(from, to, |from, to| std::fs::rename(from, to))
    }
}

/// `exclusive`, or a claim and `plain` where the system can't do it.
#[cfg(any(target_os = "linux", target_os = "macos"))]
fn rename_or_claim(
    from: &Path,
    to: &Path,
    exclusive: impl Fn(&Path, &Path) -> rustix::io::Result<()>,
    plain: impl Fn(&Path, &Path) -> io::Result<()>,
) -> io::Result<()> {
    use rustix::io::Errno;
    match exclusive(from, to) {
        // The filesystem (some FUSE, NFS and 9p mounts, exFAT on macOS) or
        // an old kernel doesn't know the flag. Errno::OPNOTSUPP and NOTSUP
        // are one number on Linux, two on macOS.
        Err(e) if [Errno::INVAL, Errno::NOSYS, Errno::OPNOTSUPP, Errno::NOTSUP].contains(&e) => {
            claim_and_rename(from, to, plain)
        }
        other => Ok(other?),
    }
}

/// Take the name with an empty file, which fails if anything has it, then
/// rename over that file. Only something that overwrites the empty file in
/// between could be lost. A crash in between leaves the empty file next to
/// `from`. The next copy removes it if `from` is named after it; otherwise, and
/// in the export, it only makes the next file take another suffix.
///
/// Some mounts (sshfs to a server without posix-rename) refuse to rename over
/// any file. There the empty file goes and the rename is tried once more: that
/// refusal now guards the name. The error code doesn't tell those mounts apart
/// (it depends on the server), so one that does replace gets here too when its
/// first rename failed for another reason. Then a file that appears between
/// the last two calls could be lost.
#[cfg(any(not(windows), test))]
fn claim_and_rename(from: &Path, to: &Path, rename: impl Fn(&Path, &Path) -> io::Result<()>) -> io::Result<()> {
    std::fs::OpenOptions::new().write(true).create_new(true).open(to)?;
    let Err(e) = rename(from, to) else {
        return Ok(());
    };
    // Such mounts report a taken name as "not permitted" or an I/O error.
    let explain = |e| match to.symlink_metadata() {
        Ok(_) => io::Error::from(io::ErrorKind::AlreadyExists),
        Err(_) => e,
    };
    if !is_empty_file(to) {
        return Err(explain(e));
    }
    std::fs::remove_file(to)?;
    rename(from, to).map_err(explain)
}

/// A regular file with nothing in it, like the one `claim_and_rename` makes.
pub fn is_empty_file(path: &Path) -> bool {
    path.symlink_metadata().is_ok_and(|m| m.is_file() && m.len() == 0)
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
/// character limit it gets its `\\?\` form, as in std's own calls: made
/// absolute as text, so mapped drives and junctions stay as they are.
#[cfg(windows)]
fn wide(path: &Path) -> io::Result<Vec<u16>> {
    use std::os::windows::ffi::OsStrExt;
    let mut wide: Vec<u16> = std::path::absolute(path)?.as_os_str().encode_wide().collect();
    if wide.contains(&0) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "NUL in a file name"));
    }
    if wide.len() >= 247 {
        wide = verbatim(wide);
    }
    wide.push(0);
    Ok(wide)
}

/// The `\\?\` form of an absolute Windows path: `\\?\C:\...`, or
/// `\\?\UNC\server\share\...` for a network one.
#[cfg(any(windows, test))]
fn verbatim(path: Vec<u16>) -> Vec<u16> {
    let starts = |prefix: &str| path.iter().copied().take(prefix.len()).eq(prefix.encode_utf16());
    if starts(r"\\?\") || starts(r"\\.\") {
        return path;
    }
    let (prefix, skip) = if starts(r"\\") { (r"\\?\UNC\", 2) } else { (r"\\?\", 0) };
    prefix.encode_utf16().chain(path.into_iter().skip(skip)).collect()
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

    type Rename = fn(&Path, &Path) -> io::Result<()>;

    fn claim(from: &Path, to: &Path) -> io::Result<()> {
        claim_and_rename(from, to, |from, to| std::fs::rename(from, to))
    }

    /// A mount that renames over nothing and says "not permitted", like sshfs
    /// to a server without posix-rename.
    fn refusing(from: &Path, to: &Path) -> io::Result<()> {
        claim_and_rename(from, to, |from, to| {
            rename_new(from, to).map_err(|e| match e.kind() {
                io::ErrorKind::AlreadyExists => io::ErrorKind::PermissionDenied.into(),
                _ => e,
            })
        })
    }

    const WAYS: [(&str, Rename); 3] = [("system", rename_new), ("claim", claim), ("refusing", refusing)];

    /// Every way keeps the same promises.
    fn check(tag: &str, rename: Rename) {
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
        for (tag, rename) in WAYS {
            check(tag, rename);
        }
    }

    #[test]
    fn one_of_many_racing_renames_wins() {
        for (tag, rename) in WAYS {
            let dir = scratch(&format!("race-{tag}"));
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

    #[test]
    fn a_file_that_takes_the_claimed_name_is_kept() {
        let dir = scratch("claimed");
        let (from, to) = (dir.join("a.part"), dir.join("a.jpg"));
        std::fs::write(&from, b"ours").unwrap();
        // Written into the claim, or in place of it once it's gone.
        for claimed in [true, false] {
            let _ = std::fs::remove_file(&to);
            let err = claim_and_rename(&from, &to, |_, to| {
                if to.exists() == claimed {
                    std::fs::write(to, b"theirs").unwrap();
                }
                Err(io::ErrorKind::PermissionDenied.into())
            });
            assert_eq!(err.unwrap_err().kind(), io::ErrorKind::AlreadyExists);
            assert_eq!(std::fs::read(&to).unwrap(), b"theirs");
            assert_eq!(std::fs::read(&from).unwrap(), b"ours");
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(any(target_os = "linux", target_os = "macos"))]
    #[test]
    fn only_an_unknown_flag_chooses_the_claim() {
        use rustix::io::Errno;
        let dir = scratch("codes");
        let (from, to) = (dir.join("a.part"), dir.join("a.jpg"));
        std::fs::write(&from, b"new").unwrap();
        for e in [Errno::EXIST, Errno::ACCESS, Errno::PERM, Errno::NOENT, Errno::NOSPC, Errno::IO, Errno::XDEV] {
            let err = rename_or_claim(&from, &to, |_, _| Err(e), |_, _| panic!("{e} is final")).unwrap_err();
            assert_eq!(err.raw_os_error(), Some(e.raw_os_error()));
            assert!(!to.exists());
        }
        for e in [Errno::INVAL, Errno::NOSYS, Errno::OPNOTSUPP, Errno::NOTSUP] {
            rename_or_claim(&from, &to, |_, _| Err(e), |from, to| std::fs::rename(from, to)).unwrap();
            assert_eq!(std::fs::read(&to).unwrap(), b"new", "{e}");
            std::fs::rename(&to, &from).unwrap();
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn verbatim_paths_keep_their_drive_or_share() {
        for (path, want) in [
            (r"Z:\photos\a.jpg", r"\\?\Z:\photos\a.jpg"),
            (r"\\nas\club\a.jpg", r"\\?\UNC\nas\club\a.jpg"),
            (r"\\?\C:\a.jpg", r"\\?\C:\a.jpg"),
            (r"\\?\UNC\nas\club\a.jpg", r"\\?\UNC\nas\club\a.jpg"),
            (r"\\.\C:\a.jpg", r"\\.\C:\a.jpg"),
        ] {
            assert_eq!(String::from_utf16(&verbatim(path.encode_utf16().collect())).unwrap(), want);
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
        // Only the longer name of the two is over the limit.
        let edge = dir.join("f".repeat(238 - dir.as_os_str().len()));
        std::fs::create_dir_all(&edge).unwrap();
        std::fs::write(edge.join("a.part"), b"new").unwrap();
        rename_new(&edge.join("a.part"), &edge.join("a-longer-name.jpg")).unwrap();
        assert_eq!(std::fs::read(edge.join("a-longer-name.jpg")).unwrap(), b"new");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
