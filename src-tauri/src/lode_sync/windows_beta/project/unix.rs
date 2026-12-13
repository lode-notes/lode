use super::*;
use std::{
    os::unix::fs::{MetadataExt, OpenOptionsExt},
    sync::Mutex,
};

#[cfg(target_os = "macos")]
pub(super) use super::macos::open_root;

#[cfg(target_os = "linux")]
pub(super) fn open_root(root: &Path) -> std::io::Result<fs::File> {
    use rustix::fs::{openat2, Mode, OFlags, ResolveFlags, CWD};

    Ok(fs::File::from(openat2(
        CWD,
        root,
        OFlags::RDONLY | OFlags::DIRECTORY | OFlags::CLOEXEC,
        Mode::empty(),
        ResolveFlags::NO_SYMLINKS,
    )?))
}

#[cfg(target_os = "linux")]
pub(super) fn open_catalog_dir(root: &fs::File, relative: &str) -> std::io::Result<fs::File> {
    use rustix::fs::{openat2, Mode, OFlags, ResolveFlags};

    let path = if relative.is_empty() { "." } else { relative };
    Ok(fs::File::from(openat2(
        root,
        path,
        OFlags::RDONLY | OFlags::DIRECTORY | OFlags::CLOEXEC,
        Mode::empty(),
        ResolveFlags::BENEATH | ResolveFlags::NO_SYMLINKS | ResolveFlags::NO_XDEV,
    )?))
}

#[cfg(target_os = "linux")]
pub(super) fn catalog_path(dir: &fs::File) -> PathBuf {
    use std::os::fd::AsRawFd;

    // Keep enumeration and child metadata anchored to the opened directory.
    Path::new("/proc/self/fd").join(dir.as_raw_fd().to_string())
}

pub(super) fn nfc(name: &str) -> String {
    icu_normalizer::ComposingNormalizer::new_nfc()
        .normalize(name)
        .into_owned()
}

pub(super) fn file_times(info: &fs::Metadata) -> (u64, u64) {
    let modified = (info.mtime() as u64)
        .wrapping_mul(1_000_000_000)
        .wrapping_add(info.mtime_nsec() as u64);
    let created = info
        .created()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |t| t.as_nanos() as u64);
    (modified, created)
}

// Guard separate processes sharing the same credential rotation and worker journal.
pub(in crate::lode_sync) fn lock_profile(app: &tauri::AppHandle) -> Result<()> {
    static LOCK: Mutex<Option<fs::File>> = Mutex::new(None);
    let error = "Lode Sync could not lock its profile. Close other Lode instances and try again.";
    let mut lock = LOCK.lock().map_err(|_| error)?;
    if lock.is_none() {
        let dir = app
            .path()
            .app_local_data_dir()
            .map_err(|_| error)?
            .join("lode-sync");
        fs::create_dir_all(&dir).map_err(|_| error)?;
        let file = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .mode(0o600)
            .open(dir.join("profile.lock"))
            .map_err(|_| error)?;
        file.try_lock().map_err(|_| error)?;
        *lock = Some(file);
    }
    Ok(())
}
