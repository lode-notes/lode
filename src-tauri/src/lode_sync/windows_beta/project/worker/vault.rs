use super::*;
use crate::lode_sync::windows_beta::{
    attachment,
    record::{relative_path_ok, MAX_NOTE, NOTE_ENCODING, NOTE_SIZE_LIMIT},
};
pub(super) use crate::lode_sync::windows_beta::record::path_ok;
use std::io::{self, Read};
#[cfg(windows)]
use std::{
    os::windows::{ffi::OsStringExt, fs::OpenOptionsExt, io::AsRawHandle},
};
#[cfg(windows)]
use windows::Win32::{
    Foundation::HANDLE,
    Storage::FileSystem::{
        FileDispositionInfo, GetFileInformationByHandle, GetFinalPathNameByHandleW, SetFileInformationByHandle,
        BY_HANDLE_FILE_INFORMATION, FILE_DISPOSITION_INFO, FILE_FLAG_BACKUP_SEMANTICS,
        FILE_FLAG_OPEN_REPARSE_POINT, FILE_GENERIC_READ, FILE_NAME_NORMALIZED, FILE_SHARE_READ, FILE_SHARE_WRITE,
    },
};

#[cfg(windows)]
const DELETE_ACCESS: u32 = 0x10000;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Deserialize, Serialize)]
#[cfg(windows)]
pub(in crate::lode_sync) struct Identity(u32, u32, u32, u64);

#[cfg(any(target_os = "macos", target_os = "linux"))]
#[path = "vault_unix.rs"]
mod posix;
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub(super) use posix::{attachment_recovered, create, create_attachment, recover_attachment, retire};
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub(in crate::lode_sync) use posix::Identity;
#[cfg(all(any(target_os = "macos", target_os = "linux"), test))]
pub(super) use posix::RECOVERY;
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub(in crate::lode_sync) use posix::open_entry;
#[cfg(any(target_os = "macos", target_os = "linux"))]
use posix::identity;

pub(super) fn attachment_path_ok(path: &str) -> bool {
    relative_path_ok(path) && file_kind(path) == Some(Kind::Attachment)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(super) struct AttachmentFile {
    pub(super) identity: Identity,
    pub(super) bytes: u64,
    modified: u64,
}

pub(super) fn attachment_file(root: &Path, relative: &str) -> io::Result<AttachmentFile> {
    if !attachment_path_ok(relative) { return Err(invalid("Unsafe attachment path")); }
    let (file, _pins) = open_entry(root, relative, false)?;
    let meta = file.metadata()?;
    Ok(AttachmentFile { identity: identity(&file)?, bytes: meta.len(), modified: file_times(&meta).0 })
}

#[cfg(windows)]
pub(super) fn create_attachment(root: &Path, relative: &str, bytes: &[u8]) -> io::Result<()> {
    if !attachment_path_ok(relative) {
        return Err(invalid("Unsafe attachment path"));
    }
    let (path, _pins) = parents(root, relative, true)?;
    let mut temp = tempfile::Builder::new()
        .prefix(".lode-sync-")
        .tempfile_in(path.parent().unwrap())?;
    temp.write_all(bytes)?;
    temp.as_file().sync_all()?;
    temp.persist_noclobber(&path).map_err(|e| e.error)?;
    Ok(())
}

pub(super) fn read_attachment(
    root: &Path,
    relative: &str,
    limit: usize,
) -> io::Result<Zeroizing<Vec<u8>>> {
    if !attachment_path_ok(relative) {
        return Err(invalid("Unsafe attachment path"));
    }
    let (file, _pins) = open_entry(root, relative, false)?;
    read_attachment_handle(&file, limit)
}

fn read_attachment_handle(file: &fs::File, limit: usize) -> io::Result<Zeroizing<Vec<u8>>> {
    let before = file.metadata()?;
    let size = before.len();
    if size > limit as u64 {
        return Err(invalid(attachment::SIZE_LIMIT));
    }
    let mut bytes = Zeroizing::new(Vec::with_capacity(size as usize));
    file.take(size + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 != size || changed(&before, &file.metadata()?) {
        return Err(invalid("Attachment changed while it was being read"));
    }
    Ok(bytes)
}

#[cfg(windows)]
fn attachment_recovery_path(previous: &Stamp, token: Uuid) -> String {
    format!(".lode-sync-recovery/{token}/{}", previous.path.rsplit('/').next().unwrap())
}

#[cfg(windows)]
pub(super) fn attachment_recovered(root: &Path, previous: &Stamp, token: Uuid) -> io::Result<bool> {
    if !attachment_path_ok(&previous.path) { return Err(invalid("Unsafe attachment path")); }
    let attempt = || -> io::Result<bool> {
        let (path, _pins) = parents(root, &attachment_recovery_path(previous, token), false)?;
        let handle = open(&path, false, false)?;
        let bytes = read_attachment_handle(&handle, crate::lode_sync::windows_beta::attachment::PLAINTEXT_LIMIT)?;
        Ok(digest(&bytes) == previous.hash)
    };
    match attempt() {
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(false),
        other => other,
    }
}

#[cfg(windows)]
pub(super) fn recover_attachment(root: &Path, previous: &Stamp, token: Uuid) -> io::Result<bool> {
    if !attachment_path_ok(&previous.path) { return Err(invalid("Unsafe attachment path")); }
    let (path, _pins) = parents(root, &previous.path, false)?;
    let handle = match open(&path, false, true) {
        Ok(handle) => handle,
        Err(err) if matches!(err.kind(), ErrorKind::NotFound | ErrorKind::PermissionDenied) || matches!(err.raw_os_error(), Some(32 | 33)) => return Ok(false),
        Err(err) => return Err(err),
    };
    let bytes = read_attachment_handle(&handle, crate::lode_sync::windows_beta::attachment::PLAINTEXT_LIMIT)?;
    if digest(&bytes) != previous.hash { return Ok(false); }
    let recovery = attachment_recovery_path(previous, token);
    let (destination, _pins) = parents(root, &recovery, true)?;
    if !attachment_recovered(root, previous, token)? {
        let mut file = tempfile::NamedTempFile::new_in(destination.parent().unwrap())?;
        file.write_all(&bytes)?;
        file.as_file().sync_all()?;
        file.persist_noclobber(destination).map_err(|error| error.error)?;
    }
    delete_locked(&handle)?;
    Ok(true)
}

#[cfg(windows)]
fn delete_locked(handle: &fs::File) -> io::Result<()> {
    let info = FILE_DISPOSITION_INFO { DeleteFile: true };
    unsafe {
        SetFileInformationByHandle(
            HANDLE(handle.as_raw_handle()), FileDispositionInfo, (&info as *const FILE_DISPOSITION_INFO).cast(),
            std::mem::size_of_val(&info) as u32,
        )?;
    }
    Ok(())
}

pub(in crate::lode_sync) fn changed(before: &fs::Metadata, after: &fs::Metadata) -> bool {
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    {
        use std::os::unix::fs::MetadataExt;
        if (before.ctime(), before.ctime_nsec()) != (after.ctime(), after.ctime_nsec()) {
            return true;
        }
    }
    before.len() != after.len() || file_times(before) != file_times(after)
}

#[cfg(windows)]
fn final_path(file: &fs::File) -> io::Result<PathBuf> {
    let handle = HANDLE(file.as_raw_handle());
    let mut buffer = vec![0; 512];
    loop {
        let count = unsafe { GetFinalPathNameByHandleW(handle, &mut buffer, FILE_NAME_NORMALIZED) };
        if count == 0 {
            return Err(io::Error::last_os_error());
        }
        let count = count as usize;
        if count < buffer.len() {
            return Ok(PathBuf::from(std::ffi::OsString::from_wide(&buffer[..count])));
        }
        buffer.resize(count + 1, 0);
    }
}

#[cfg(windows)]
fn open(path: &Path, folder: bool, delete: bool) -> io::Result<fs::File> {
    let mut flags = FILE_FLAG_OPEN_REPARSE_POINT.0;
    if folder {
        flags |= FILE_FLAG_BACKUP_SEMANTICS.0;
    }
    let handle = fs::File::options()
        .read(true)
        .access_mode(FILE_GENERIC_READ.0 | if delete { DELETE_ACCESS } else { 0 })
        .share_mode(
            FILE_SHARE_READ.0
                | if folder && !delete {
                    FILE_SHARE_WRITE.0
                } else {
                    0
                },
        )
        .custom_flags(flags)
        .open(path)?;
    let meta = handle.metadata()?;
    if meta.file_attributes() & (REPARSE_POINT | HIDDEN_OR_SYSTEM) != 0
        || (if folder {
            !meta.is_dir()
        } else {
            !meta.is_file()
        })
        || folded(&dunce::simplified(&final_path(&handle)?).to_string_lossy())
            != folded(&dunce::simplified(path).to_string_lossy())
    {
        return Err(io::Error::other("Unsafe or changed Lode Sync project path"));
    }
    Ok(handle)
}

// Pin directory names while using a path-based create. Do not follow junctions
// or allow a validated directory to be moved out from under the worker.
#[cfg(windows)]
fn parents(root: &Path, relative: &str, create: bool) -> io::Result<(PathBuf, Vec<fs::File>)> {
    let mut path = root.to_owned();
    let mut pins = vec![open(&path, true, false)?];
    let mut parts = relative.split('/').peekable();
    while let Some(part) = parts.next() {
        path.push(part);
        if parts.peek().is_some() {
            if create {
                match fs::create_dir(&path) {
                    Ok(()) => {}
                    Err(e) if e.kind() == ErrorKind::AlreadyExists => {}
                    Err(e) => return Err(e),
                }
            }
            pins.push(open(&path, true, false)?);
        }
    }
    Ok((path, pins))
}

#[cfg(windows)]
fn identity(handle: &fs::File) -> io::Result<Identity> {
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    unsafe { GetFileInformationByHandle(HANDLE(handle.as_raw_handle()), &mut info)? };
    Ok(Identity(
        info.dwVolumeSerialNumber,
        info.nFileIndexHigh,
        info.nFileIndexLow,
        handle.metadata()?.creation_time(),
    ))
}

#[cfg(windows)]
pub(in crate::lode_sync) fn open_entry(root: &Path, relative: &str, folder: bool) -> io::Result<(fs::File, Vec<fs::File>)> {
    if !legacy_path_ok(relative) {
        return Err(invalid("Unsafe Lode Sync project path"));
    }
    let (path, _pins) = parents(root, relative, false)?;
    Ok((open(&path, folder, false)?, _pins))
}

pub(in crate::lode_sync::windows_beta::project) fn note_identity(root: &Path, relative: &str) -> io::Result<Identity> {
    entry_identity(root, relative, false)
}

pub(super) fn entry_identity(root: &Path, relative: &str, folder: bool) -> io::Result<Identity> {
    let (file, _pins) = open_entry(root, relative, folder)?;
    identity(&file)
}

pub(in crate::lode_sync) fn root_identity(root: &Path) -> io::Result<Identity> {
    #[cfg(windows)]
    let handle = open(root, true, false)?;
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    let handle = unix::open_root(root)?;
    identity(&handle)
}

fn read(handle: &fs::File) -> io::Result<String> {
    let before = handle.metadata()?;
    if before.len() > MAX_NOTE as u64 {
        return Err(invalid(NOTE_SIZE_LIMIT));
    }
    let mut bytes = Vec::new();
    handle.take(MAX_NOTE as u64 + 1).read_to_end(&mut bytes)?;
    if bytes.len() > MAX_NOTE {
        return Err(invalid(NOTE_SIZE_LIMIT));
    }
    if changed(&before, &handle.metadata()?) {
        return Err(io::Error::new(ErrorKind::WouldBlock, "Note changed while being read"));
    }
    String::from_utf8(bytes).map_err(|_| invalid(NOTE_ENCODING))
}

pub(super) fn observe(root: &Path, relative: &str, kind: FileKind) -> io::Result<Observation> {
    let (handle, _pins) = open_entry(root, relative, kind == FileKind::Folder)?;
    let text = if kind == FileKind::Note {
        let text = read(&handle)?;
        super::super::super::record::validate_project_settings(relative, text.as_bytes())?;
        Some(text)
    } else {
        None
    };
    Ok(Observation {
        identity: identity(&handle)?,
        record: Record {
            path: relative.into(),
            text,
        },
    })
}

#[cfg(windows)]
pub(super) fn create(root: &Path, record: &Record) -> io::Result<()> {
    let kind = if record.text.is_some() { FileKind::Note } else { FileKind::Folder };
    if !path_ok(&record.path, kind) {
        return Err(invalid("Unsafe Lode Sync record path"));
    }
    let (path, _pins) = parents(root, &record.path, true)?;
    if let Some(text) = &record.text {
        let mut temp = tempfile::Builder::new()
            .prefix(".lode-sync-")
            .tempfile_in(path.parent().unwrap())?;
        temp.write_all(text.as_bytes())?;
        temp.as_file().sync_all()?;
        match temp.persist_noclobber(&path) {
            Ok(_) => {}
            Err(e) if e.error.kind() == ErrorKind::AlreadyExists => {
                if read(&open(&path, false, false)?)? != *text {
                    return Err(e.error);
                }
            }
            Err(e) => return Err(e.error),
        }
    } else {
        match fs::create_dir(&path) {
            Ok(()) => {}
            Err(e) if e.kind() == ErrorKind::AlreadyExists => {
                open(&path, true, false)?;
            }
            Err(e) => return Err(e),
        }
    }
    Ok(())
}

// Returns false only for a nonempty folder that has to be left in place.
#[cfg(windows)]
pub(super) fn retire(root: &Path, previous: &Stamp, kind: FileKind) -> io::Result<bool> {
    let attempt = || -> io::Result<bool> {
        let (path, _pins) = parents(root, &previous.path, false)?;
        let handle = open(&path, kind == FileKind::Folder, true)?;
        if kind == FileKind::Folder {
            if fs::read_dir(&path)?.next().transpose()?.is_some() {
                return Ok(false);
            }
        } else if digest(read(&handle)?.as_bytes()) != previous.hash {
            return Err(io::Error::new(
                ErrorKind::WouldBlock,
                "A note changed during sync; it was not removed",
            ));
        }
        // Delete exactly the verified handle (no path lookup after hashing).
        // Share mode denies a concurrent write/rename until this handle closes.
        delete_locked(&handle)?;
        Ok(true)
    };
    match attempt() {
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(true),
        other => other,
    }
}
