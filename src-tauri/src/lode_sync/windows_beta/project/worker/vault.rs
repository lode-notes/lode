use super::*;
use std::{
    io::{self, Read},
    os::windows::{fs::OpenOptionsExt, io::AsRawHandle},
};
use windows::Win32::{
    Foundation::HANDLE,
    Storage::FileSystem::{
        FileDispositionInfo, GetFileInformationByHandle, SetFileInformationByHandle,
        BY_HANDLE_FILE_INFORMATION, FILE_DISPOSITION_INFO, FILE_FLAG_BACKUP_SEMANTICS,
        FILE_FLAG_OPEN_REPARSE_POINT, FILE_GENERIC_READ, FILE_SHARE_READ, FILE_SHARE_WRITE,
    },
};

pub(super) const MAX_NOTE: usize = 360 * 1024;
const DELETE_ACCESS: u32 = 0x10000;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Deserialize, Serialize)]
pub(super) struct Identity(u32, u32, u32, u64);

fn relative_path_ok(path: &str) -> bool {
    !path.is_empty()
        && path.encode_utf16().count() <= 4000
        && path.split('/').all(|part| {
            let device = part
                .split('.')
                .next()
                .unwrap_or_default()
                .trim_end()
                .to_ascii_uppercase();
            !part.is_empty()
                && part.encode_utf16().count() <= 255
                && !part.starts_with('.')
                && !part.ends_with(['.', ' '])
                && !part.eq_ignore_ascii_case("Lode Trash")
                && !part
                    .chars()
                    .any(|c| c.is_control() || r#"<>:"\|?*"#.contains(c))
                && !matches!(
                    device.as_str(),
                    "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
                )
                && !["COM", "LPT"].iter().any(|prefix| {
                    device.strip_prefix(prefix).is_some_and(|n| {
                        [
                            "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "¹", "²", "³",
                        ]
                        .contains(&n)
                    })
                })
        })
}

pub(super) fn path_ok(path: &str, kind: FileKind) -> bool {
    relative_path_ok(path) && (kind == FileKind::Folder || file_kind(path) == Some(Kind::Note))
}

pub(super) fn attachment_path_ok(path: &str) -> bool {
    relative_path_ok(path) && file_kind(path) == Some(Kind::Attachment)
}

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
    let (path, _pins) = parents(root, relative, false)?;
    let file = open(&path, false, false)?;
    let size = file.metadata()?.len();
    if size > limit as u64 {
        return Err(invalid(
            "Attachment exceeds the 25 MiB encrypted sync limit",
        ));
    }
    let mut bytes = Zeroizing::new(Vec::with_capacity(size as usize));
    file.take(size + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 != size {
        return Err(invalid("Attachment changed while it was being read"));
    }
    Ok(bytes)
}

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
        || folded(&dunce::simplified(&consent::final_path(&handle)?).to_string_lossy())
            != folded(&dunce::simplified(path).to_string_lossy())
    {
        return Err(io::Error::other("Unsafe or changed Lode Sync vault path"));
    }
    Ok(handle)
}

// Pin directory names while using a path-based create. Do not follow junctions
// or allow a validated directory to be moved out from under the worker.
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

pub(super) fn note_identity(root: &Path, relative: &str) -> io::Result<Identity> {
    let (path, _pins) = parents(root, relative, false)?;
    identity(&open(&path, false, false)?)
}

fn read(handle: &fs::File) -> io::Result<String> {
    let mut bytes = Vec::new();
    handle.take(MAX_NOTE as u64 + 1).read_to_end(&mut bytes)?;
    if bytes.len() > MAX_NOTE {
        return Err(io::Error::other("Note exceeds the sync size limit"));
    }
    String::from_utf8(bytes).map_err(io::Error::other)
}

pub(super) fn observe(root: &Path, relative: &str, kind: FileKind) -> io::Result<Observation> {
    let (path, _pins) = parents(root, relative, false)?;
    let handle = open(&path, kind == FileKind::Folder, false)?;
    let text = if kind == FileKind::Note {
        Some(read(&handle)?)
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

pub(super) fn create(root: &Path, record: &Record) -> io::Result<()> {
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
        let info = FILE_DISPOSITION_INFO { DeleteFile: true };
        unsafe {
            SetFileInformationByHandle(
                HANDLE(handle.as_raw_handle()),
                FileDispositionInfo,
                (&info as *const FILE_DISPOSITION_INFO).cast(),
                std::mem::size_of_val(&info) as u32,
            )?
        };
        Ok(true)
    };
    match attempt() {
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(true),
        other => other,
    }
}
