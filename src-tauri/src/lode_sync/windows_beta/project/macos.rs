use super::*;
use rustix::fs::{self as at, Mode, OFlags};
use std::{
    ffi::OsStr,
    io,
    os::unix::{
        ffi::OsStrExt,
        fs::{MetadataExt, OpenOptionsExt},
    },
    sync::Mutex,
};

pub(super) fn open_root(root: &Path) -> io::Result<fs::File> {
    // Darwin's standard temporary directory can be reported through /var or /tmp.
    // Resolve only these OS aliases; never follow symlinks in the vault path.
    let private;
    let root = if root.starts_with("/var") || root.starts_with("/tmp") {
        private = Path::new("/private").join(root.strip_prefix("/").unwrap());
        &private
    } else {
        root
    };
    let root = fs::File::from(at::open(
        root,
        OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW_ANY | OFlags::CLOEXEC,
        Mode::empty(),
    )?);
    if excluded_metadata(&root.metadata()?) {
        return Err(io::Error::other("Unsafe Lode Sync vault root"));
    }
    Ok(root)
}

pub(super) fn binding_root(root: &Path) -> io::Result<(PathBuf, String)> {
    let handle = open_root(root)?;
    let name = at::getpath(&handle)?;
    let actual = PathBuf::from(OsStr::from_bytes(name.as_bytes()));
    let key = actual
        .to_str()
        .ok_or_else(|| io::Error::other("Non-UTF-8 vault root"))?
        .to_owned();
    // Do not fold case-sensitive volumes into one profile. Use the filesystem's
    // actual pathname rather than the spelling typed by the user.
    Ok((actual, key))
}

pub(super) fn nfc(name: &str) -> String {
    icu_normalizer::ComposingNormalizer::new_nfc()
        .normalize(name)
        .into_owned()
}

pub(super) fn excluded_metadata(info: &fs::Metadata) -> bool {
    const UF_HIDDEN: u32 = 0x8000;
    // Finder-hidden entries, aliases implemented as symlinks, and special files
    // are not part of the catalog. Finder alias files are not followed either.
    info.file_type().is_symlink()
        || std::os::macos::fs::MetadataExt::st_flags(info) & UF_HIDDEN != 0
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

pub(super) fn check_cloud_folders(root: &Path) -> Result<()> {
    if let Some(home) = std::env::var_os("HOME") {
        check_cloud_folders_in(root, Path::new(&home))?;
    }
    Ok(())
}

fn check_cloud_folders_in(root: &Path, home: &Path) -> Result<()> {
    // File Provider volumes (OneDrive, Dropbox, and others) and iCloud Drive.
    // Desktop/Documents are not assumed to be in iCloud without confirmation.
    for folder in ["Library/CloudStorage", "Library/Mobile Documents"] {
        let path = home.join(folder);
        if root.starts_with(&path) || path.canonicalize().is_ok_and(|path| root.starts_with(path)) {
            return Err(
                "Choose a project outside iCloud Drive and other cloud-synced folders.".into(),
            );
        }
    }
    Ok(())
}

// Finder normally opens one instance. Also guard copied bundles and direct
// launches from racing the same credential rotation or worker journal.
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

#[test]
fn apple_cloud_locations_are_rejected_by_component() {
    let home = Path::new("/Users/tester");
    for folder in [
        "Library/CloudStorage/OneDrive/Vault",
        "Library/Mobile Documents/com~apple~CloudDocs/Vault",
    ] {
        assert!(check_cloud_folders_in(&home.join(folder), home).is_err());
    }
    assert!(check_cloud_folders_in(&home.join("Library/CloudStorage Local/Vault"), home).is_ok());
}
