use super::*;
use rustix::fs::{self as at, Mode, OFlags};
use std::{
    ffi::OsStr,
    io,
    os::unix::ffi::OsStrExt,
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
        return Err(io::Error::other("Unsafe Lode Sync project root"));
    }
    Ok(root)
}

pub(super) fn binding_root(root: &Path) -> io::Result<(PathBuf, String)> {
    let handle = open_root(root)?;
    let name = at::getpath(&handle)?;
    let actual = PathBuf::from(OsStr::from_bytes(name.as_bytes()));
    let key = actual
        .to_str()
        .ok_or_else(|| io::Error::other("Non-UTF-8 project root"))?
        .to_owned();
    // Do not fold case-sensitive volumes into one profile. Use the filesystem's
    // actual pathname rather than the spelling typed by the user.
    Ok((actual, key))
}

pub(super) fn excluded_metadata(info: &fs::Metadata) -> bool {
    const UF_HIDDEN: u32 = 0x8000;
    // Finder-hidden entries, aliases implemented as symlinks, and special files
    // are not part of the catalog. Finder alias files are not followed either.
    info.file_type().is_symlink()
        || std::os::macos::fs::MetadataExt::st_flags(info) & UF_HIDDEN != 0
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
