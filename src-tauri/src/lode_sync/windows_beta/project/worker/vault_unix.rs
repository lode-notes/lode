use super::*;
use rustix::fs::{self as at, AtFlags, Mode, OFlags, RenameFlags};
use std::os::unix::fs::MetadataExt;

pub(in crate::lode_sync::windows_beta::project::worker) const RECOVERY: &str =
    ".lode-sync-recovery";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Deserialize, Serialize)]
pub(in crate::lode_sync) struct Identity(u64, u64, u64);

pub(super) fn identity(handle: &fs::File) -> io::Result<Identity> {
    let info = handle.metadata()?;
    Ok(Identity(info.dev(), info.ino(), file_times(&info).1))
}

fn entry(dir: &fs::File, name: &str, folder: bool) -> io::Result<fs::File> {
    // NONBLOCK prevents a FIFO swapped in before open from hanging the worker.
    let mut flags = OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC;
    if folder {
        flags |= OFlags::DIRECTORY;
    }
    #[cfg(target_os = "macos")]
    let fd = at::openat(dir, name, flags, Mode::empty())?;
    #[cfg(target_os = "linux")]
    let fd = at::openat2(
        dir,
        name,
        flags,
        Mode::empty(),
        at::ResolveFlags::NO_SYMLINKS | at::ResolveFlags::NO_XDEV | at::ResolveFlags::BENEATH,
    )?;
    let file = fs::File::from(fd);
    let info = file.metadata()?;
    if excluded_metadata(&info)
        || !(if folder {
            info.is_dir()
        } else {
            info.is_file()
        })
    {
        return Err(invalid("Unsafe Lode Sync project entry"));
    }
    Ok(file)
}

fn mkdir(dir: &fs::File, name: &str, mode: Mode) -> io::Result<()> {
    match at::mkdirat(dir, name, mode) {
        Ok(()) | Err(rustix::io::Errno::EXIST) => Ok(()),
        Err(error) => Err(error.into()),
    }
}

fn parent<'a>(
    root: &Path,
    relative: &'a str,
    create: bool,
) -> io::Result<(fs::File, fs::File, &'a str)> {
    if !legacy_path_ok(relative) {
        return Err(invalid("Unsafe Lode Sync project path"));
    }
    if cfg!(target_os = "linux") && !relative_path_ok(relative) {
        return Err(io::Error::from(ErrorKind::NotFound));
    }
    let root = unix::open_root(root)?;
    let device = root.metadata()?.dev();
    let mut dir = root.try_clone()?;
    let mut parts = relative.split('/').peekable();
    while let Some(name) = parts.next() {
        if parts.peek().is_none() {
            return Ok((root, dir, name));
        }
        if create {
            mkdir(&dir, name, Mode::from_raw_mode(0o777))?;
        }
        dir = entry(&dir, name, true)?;
        if dir.metadata()?.dev() != device {
            return Err(invalid(
                "Lode Sync does not cross mounted volumes within a project",
            ));
        }
    }
    unreachable!("validated nonempty path")
}

pub(in crate::lode_sync) fn open_entry(
    root: &Path,
    relative: &str,
    folder: bool,
) -> io::Result<(fs::File, Vec<fs::File>)> {
    let (root, dir, name) = parent(root, relative, false)?;
    let file = entry(&dir, name, folder)?;
    if file.metadata()?.dev() != root.metadata()?.dev() {
        return Err(invalid(
            "Lode Sync does not cross mounted volumes within a project",
        ));
    }
    Ok((file, vec![]))
}

fn create_file(dir: &fs::File, name: &str, data: &[u8]) -> io::Result<()> {
    let temp = format!(".lode-sync-{}", Uuid::new_v4());
    let mut file = fs::File::from(at::openat(
        dir,
        &temp,
        OFlags::WRONLY | OFlags::CREATE | OFlags::EXCL | OFlags::NOFOLLOW | OFlags::CLOEXEC,
        Mode::RUSR | Mode::WUSR,
    )?);
    let result = (|| -> io::Result<()> {
        file.write_all(data)?;
        file.sync_all()?;
        at::renameat_with(dir, &temp, dir, name, RenameFlags::NOREPLACE)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = at::unlinkat(dir, &temp, AtFlags::empty());
    }
    result
}

pub(in crate::lode_sync::windows_beta::project::worker) fn create(
    root: &Path,
    record: &Record,
) -> io::Result<()> {
    let kind = if record.text.is_some() {
        FileKind::Note
    } else {
        FileKind::Folder
    };
    if !path_ok(&record.path, kind) {
        return Err(invalid("Unsafe Lode Sync record path"));
    }
    let (root, dir, name) = parent(root, &record.path, true)?;
    if let Some(text) = &record.text {
        match create_file(&dir, name, text.as_bytes()) {
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {
                // Retry an interrupted apply, but never replace differing bytes.
                if read(&entry(&dir, name, false)?)? != *text {
                    return Err(error);
                }
            }
            result => result?,
        }
    } else {
        mkdir(&dir, name, Mode::from_raw_mode(0o777))?;
        if entry(&dir, name, true)?.metadata()?.dev() != root.metadata()?.dev() {
            return Err(invalid(
                "Lode Sync does not cross mounted volumes within a project",
            ));
        }
    }
    Ok(())
}

pub(in crate::lode_sync::windows_beta::project::worker) fn create_attachment(
    root: &Path,
    relative: &str,
    data: &[u8],
) -> io::Result<()> {
    if !attachment_path_ok(relative) {
        return Err(invalid("Unsafe attachment path"));
    }
    let (_, dir, name) = parent(root, relative, true)?;
    create_file(&dir, name, data)
}

pub(in crate::lode_sync::windows_beta::project::worker) fn retire(
    root: &Path,
    previous: &Stamp,
    kind: FileKind,
) -> io::Result<bool> {
    let attempt = || -> io::Result<bool> {
        let (root, dir, name) = parent(root, &previous.path, false)?;
        let file = entry(&dir, name, kind == FileKind::Folder)?;
        if kind == FileKind::Folder {
            // rmdir is never recursive and atomically refuses a nonempty folder.
            return match at::unlinkat(&dir, name, AtFlags::REMOVEDIR) {
                Ok(()) => Ok(true),
                Err(rustix::io::Errno::NOTEMPTY | rustix::io::Errno::EXIST) => Ok(false),
                Err(error) => Err(error.into()),
            };
        }
        let hash = |file: &fs::File| read(file).map(|text| digest(text.as_bytes()));
        recover_file(&root, &dir, name, &file, previous.hash, Uuid::new_v4(), hash)
    };
    match attempt() {
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(true),
        result => result,
    }
}

fn attachment_hash(file: &fs::File) -> io::Result<[u8; 32]> {
    read_attachment_handle(file, crate::lode_sync::windows_beta::attachment::PLAINTEXT_LIMIT).map(|bytes| digest(&bytes))
}

pub(in crate::lode_sync::windows_beta::project::worker) fn attachment_recovered(root: &Path, previous: &Stamp, token: Uuid) -> io::Result<bool> {
    if !attachment_path_ok(&previous.path) { return Err(invalid("Unsafe attachment path")); }
    let attempt = || -> io::Result<bool> {
        let root = unix::open_root(root)?;
        let recovery = entry(&root, RECOVERY, true)?;
        let bucket = entry(&recovery, &token.to_string(), true)?;
        let file = entry(&bucket, previous.path.rsplit('/').next().unwrap(), false)?;
        Ok(file.metadata()?.dev() == root.metadata()?.dev() && attachment_hash(&file)? == previous.hash)
    };
    match attempt() {
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(false),
        other => other,
    }
}

pub(in crate::lode_sync::windows_beta::project::worker) fn recover_attachment(root: &Path, previous: &Stamp, token: Uuid) -> io::Result<bool> {
    if !attachment_path_ok(&previous.path) { return Err(invalid("Unsafe attachment path")); }
    let attempt = || {
        let (root, dir, name) = parent(root, &previous.path, false)?;
        let file = entry(&dir, name, false)?;
        if file.metadata()?.dev() != root.metadata()?.dev() { return Err(invalid("Attachment is on a mounted volume")); }
        recover_file(&root, &dir, name, &file, previous.hash, token, attachment_hash)
    };
    match attempt() {
        Err(error) if matches!(error.kind(), ErrorKind::WouldBlock | ErrorKind::NotFound | ErrorKind::AlreadyExists) => Ok(false),
        other => other,
    }
}

fn recover_file(root: &fs::File, dir: &fs::File, name: &str, file: &fs::File, expected: [u8; 32], token: Uuid, hash: impl Fn(&fs::File) -> io::Result<[u8; 32]>) -> io::Result<bool> {
        let late_edit = || io::Error::new(ErrorKind::WouldBlock, "A file changed during sync");
        if hash(file)? != expected { return Err(late_edit()); }
        // POSIX cannot deny other writers like Windows. Save the displaced inode
        // intact, including writes through handles already open in another editor.
        mkdir(&root, RECOVERY, Mode::RWXU)?;
        let recovery = entry(&root, RECOVERY, true)?;
        let revision = token.to_string();
        mkdir(&recovery, &revision, Mode::RWXU)?;
        let bucket = entry(&recovery, &revision, true)?;
        if let Err(error) = at::renameat_with(&dir, name, &bucket, name, RenameFlags::NOREPLACE) {
            let _ = at::unlinkat(&recovery, &revision, AtFlags::REMOVEDIR);
            return Err(error.into());
        }
        let verified = entry(&bucket, name, false).and_then(|moved| {
            Ok(identity(&file)? == identity(&moved)?
                && hash(&moved)? == expected)
        });
        if !matches!(verified, Ok(true)) {
            // An external replacement won the race. Put it back if still vacant;
            // otherwise keep both files and retry without overwriting either one.
            if at::renameat_with(&bucket, name, &dir, name, RenameFlags::NOREPLACE).is_ok() {
                let _ = at::unlinkat(&recovery, &revision, AtFlags::REMOVEDIR);
                return Err(late_edit());
            }
            return Err(io::Error::other(
                "A concurrently replaced file was kept in .lode-sync-recovery",
            ));
        }
        // Sync both directory entries before acknowledging retirement in the journal.
        at::fsync(&bucket)?;
        at::fsync(&recovery)?;
        at::fsync(root)?;
        at::fsync(dir)?;
        Ok(true)
}
