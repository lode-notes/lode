use cap_fs_ext::{DirExt, FollowSymlinks, OpenOptionsFollowExt, OpenOptionsSyncExt};
use cap_std::fs::{Dir, Metadata, OpenOptions as CapOpenOptions};
use std::{
    fs,
    io::{self, Read, Seek, Write},
    path::Path,
};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};
#[cfg(any(desktop, test))]
use {
    cap_std::ambient_authority,
    std::path::{Component, PathBuf},
};
#[cfg(any(desktop, mobile, test))]
use {std::collections::HashMap, std::fs::OpenOptions, zip::ZipArchive};

const PROJECT_LIMIT: u64 = 1024 * 1024 * 1024;
const ENTRY_LIMIT: usize = 20_000;
const UNSUPPORTED_ENTRY: &str = "Project ZIPs cannot include symbolic links or special files.";
type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

pub fn portable_name(name: &str) -> bool {
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    !name.is_empty()
        && name.len() <= 240
        && name.trim() == name
        && !name.ends_with('.')
        && !name
            .chars()
            .any(|c| c.is_control() || "<>:\"/\\|?*".contains(c))
        && !matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        && !["COM", "LPT"].iter().any(|prefix| {
            stem.strip_prefix(prefix).is_some_and(|digit| {
                matches!(
                    digit,
                    "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
                )
            })
        })
}

fn ignored(name: &str) -> bool {
    matches!(
        name,
        ".git" | "__MACOSX" | ".DS_Store" | "Thumbs.db" | "desktop.ini"
    ) || (cfg!(windows) && name.eq_ignore_ascii_case(".git"))
        || name.starts_with("._")
        || (name.starts_with("lode-save-") && name.ends_with(".tmp"))
}

fn archive_parts(name: &str) -> Result<Vec<&str>> {
    let parts: Vec<_> = name.strip_suffix('/').unwrap_or(name).split('/').collect();
    if parts.len() > 64 || !parts.iter().all(|part| portable_name(part)) {
        return Err(format!("ZIP contains an unsupported project path: {name}").into());
    }
    Ok(parts)
}

#[cfg(any(desktop, mobile, test))]
pub fn unpack(source: impl Read + Seek, destination: &Path) -> Result<()> {
    inspect(source, Some(destination)).map(|_| ())
}

#[cfg(any(desktop, mobile, test))]
pub(crate) fn inspect(source: impl Read + Seek, destination: Option<&Path>) -> Result<Vec<String>> {
    let mut zip = ZipArchive::new(source)?;
    if zip.len() > ENTRY_LIMIT {
        return Err("This ZIP has too many files and folders (maximum 20,000).".into());
    }
    let mut seen = HashMap::<String, (String, bool)>::new();
    let mut entries = std::collections::HashSet::new();
    let mut paths = Vec::new();
    let mut remaining = PROJECT_LIMIT;
    for index in 0..zip.len() {
        let mut item = zip.by_index(index)?;
        let raw = std::str::from_utf8(item.name_raw())?.to_string();
        let parts = archive_parts(&raw)?;
        if parts.iter().any(|part| ignored(part)) {
            continue;
        }
        if !entries.insert(raw.trim_end_matches('/').to_owned()) {
            return Err(format!("ZIP contains a duplicate path: {raw}").into());
        }
        if item.is_symlink() || (!item.is_file() && !item.is_dir()) {
            return Err(
                "ZIP entries must be regular files or folders, without symbolic links.".into(),
            );
        }
        let mut relative = String::new();
        let mut path = destination.map(Path::to_owned);
        for (i, part) in parts.iter().enumerate() {
            if i != 0 {
                relative.push('/');
            }
            relative.push_str(part);
            if let Some(path) = &mut path {
                path.push(part);
            }
            let directory = i + 1 != parts.len() || item.is_dir();
            let existing = seen
                .entry(relative.to_lowercase())
                .or_insert_with(|| (relative.clone(), directory));
            if *existing != (relative.clone(), directory) {
                return Err(format!("ZIP contains conflicting paths: {relative}").into());
            }
            if let Some(path) = path.as_ref().filter(|_| directory) {
                fs::create_dir_all(path)?;
            }
        }
        if item.is_dir() {
            paths.push(raw);
            continue;
        }
        if item.size() > remaining {
            return Err("This project exceeds the 1 GiB unpacked limit.".into());
        }
        let mut input = item.by_ref().take(remaining + 1);
        let written = if let Some(path) = path {
            let mut output = OpenOptions::new().create_new(true).write(true).open(path)?;
            io::copy(&mut input, &mut output)?
        } else {
            io::copy(&mut input, &mut io::sink())?
        };
        if written > remaining || written != item.size() {
            return Err(
                "The ZIP has an invalid file size or exceeds the 1 GiB unpacked limit.".into(),
            );
        }
        remaining -= written;
        paths.push(raw);
    }
    paths.sort_unstable();
    Ok(paths)
}

pub(crate) fn validate_entry(metadata: &Metadata, directory: bool) -> Result<()> {
    // Windows has reparse points (including junctions) beyond regular symlinks.
    #[cfg(windows)]
    {
        use cap_std::fs::MetadataExt;
        use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;

        if metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0 {
            return Err(UNSUPPORTED_ENTRY.into());
        }
    }
    if (directory && metadata.is_dir()) || (!directory && metadata.is_file()) {
        Ok(())
    } else {
        Err(UNSUPPORTED_ENTRY.into())
    }
}

pub(crate) fn open_directory(parent: &Dir, name: &Path) -> Result<Dir> {
    let dir = parent.open_dir_nofollow(name)?;
    validate_entry(&dir.dir_metadata()?, true)?;
    Ok(dir)
}

#[cfg(any(desktop, test))]
pub(crate) fn open_project_dir(path: &Path) -> Result<Dir> {
    if !path.is_absolute() {
        return Err("The project folder is unavailable.".into());
    }

    // Open only the filesystem root by absolute path. Every subsequent
    // component must be a real directory opened from its parent handle.
    let mut components = path.components();
    let mut anchor = PathBuf::new();
    for component in &mut components {
        anchor.push(component);
        if component == Component::RootDir {
            break;
        }
        if !matches!(component, Component::Prefix(_)) {
            return Err("The project folder is unavailable.".into());
        }
    }
    let mut dir = Dir::open_ambient_dir(anchor, ambient_authority())?;
    validate_entry(&dir.dir_metadata()?, true)?;
    for component in components {
        let Component::Normal(name) = component else {
            return Err("The project folder is unavailable.".into());
        };
        dir = open_directory(&dir, Path::new(name))?;
    }
    Ok(dir)
}

#[cfg(all(desktop, unix))]
pub(crate) fn publish_new(from: &Path, to: &Path) -> io::Result<()> {
    use rustix::fs::{renameat_with, RenameFlags, CWD};
    renameat_with(CWD, from, CWD, to, RenameFlags::NOREPLACE)?;
    Ok(())
}

#[cfg(all(desktop, windows))]
pub(crate) fn publish_new(from: &Path, to: &Path) -> io::Result<()> {
    use windows::{
        core::HSTRING,
        Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_WRITE_THROUGH},
    };
    let from = HSTRING::from(from.as_os_str());
    let to = HSTRING::from(to.as_os_str());
    unsafe { MoveFileExW(&from, &to, MOVEFILE_WRITE_THROUGH) }.map_err(io::Error::other)
}

pub(crate) fn pack(
    root: Dir,
    output: impl Write + Seek,
    include: impl Fn(&Path) -> Result<bool>,
) -> Result<()> {
    pack_with_report(root, output, |path, _| include(Path::new(path)), |_| {})
}

pub(crate) fn pack_with_report(
    root: Dir,
    output: impl Write + Seek,
    include: impl Fn(&str, bool) -> Result<bool>,
    mut excluded: impl FnMut(&str),
) -> Result<()> {
    let mut zip = ZipWriter::new(output);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let mut file_options = CapOpenOptions::new();
    // Nonblocking open prevents a substituted FIFO from hanging export on Unix.
    file_options
        .read(true)
        .follow(FollowSymlinks::No)
        .nonblock(true);

    // Keep only the handles along the current branch open.
    let mut folders = vec![(root.entries()?, root, String::new())];
    let mut remaining = PROJECT_LIMIT;
    let mut seen = std::collections::HashSet::new();
    while let Some((entries, parent, prefix)) = folders.last_mut() {
        let Some(entry) = entries.next() else {
            folders.pop();
            continue;
        };
        let entry = entry?;
        let name = entry
            .file_name()
            .into_string()
            .map_err(|_| "Project contains a filename that is not UTF-8.")?;
        let path = format!("{prefix}{name}");
        if ignored(&name) {
            excluded(&path);
            continue;
        }
        // The directory entry hints at which kind of handle to open. The
        // opened handle determines whether it is safe to traverse or read.
        let kind = entry.file_type()?;
        if !include(&path, kind.is_file())? {
            excluded(&path);
            continue;
        }
        archive_parts(&path)?;
        if !seen.insert(path.to_lowercase()) {
            return Err(format!("Project contains conflicting paths: {path}").into());
        }
        if seen.len() > ENTRY_LIMIT {
            return Err("This project has too many files and folders (maximum 20,000).".into());
        }

        if kind.is_dir() {
            let dir = open_directory(parent, Path::new(&name))
                .map_err(|error| format!("Cannot read {path}: {error}"))?;
            let prefix = format!("{path}/");
            zip.add_directory(&prefix, options)?;
            folders.push((dir.entries()?, dir, prefix));
        } else if kind.is_file() {
            let mut file = parent
                .open_with(&name, &file_options)
                .map_err(|error| format!("Cannot read {path}: {error}"))?;
            let metadata = file.metadata()?;
            validate_entry(&metadata, false).map_err(|error| format!("{path}: {error}"))?;
            if metadata.len() > remaining {
                return Err("This project exceeds the 1 GiB unpacked limit.".into());
            }
            zip.start_file(&path, options)?;
            let written = io::copy(&mut Read::by_ref(&mut file).take(remaining + 1), &mut zip)
                .map_err(|error| format!("Cannot archive {path}: {error}"))?;
            remaining = remaining
                .checked_sub(written)
                .ok_or("This project exceeds the 1 GiB unpacked limit.")?;
            let after = file.metadata()?;
            if written != metadata.len()
                || after.len() != metadata.len()
                || after.modified().ok() != metadata.modified().ok()
            {
                return Err(format!("File changed while being archived: {path}").into());
            }
        } else {
            return Err(format!("{path}: {UNSUPPORTED_ENTRY}").into());
        }
    }
    zip.finish()?;
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
pub async fn export_project_archive(
    window: tauri::WebviewWindow,
    root: String,
) -> std::result::Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;
    use tauri_plugin_fs::FsExt;

    tauri::async_runtime::spawn_blocking(move || -> Result<bool> {
        let scope = window.fs_scope();
        let requested = Path::new(&root);
        if !requested.is_absolute() || !scope.is_allowed(requested) {
            return Err("Open the project before exporting it.".into());
        }
        let root = dunce::canonicalize(requested)?;
        if !scope.is_allowed(&root) {
            return Err("Open the project before exporting it.".into());
        }
        let project = open_project_dir(&root)?;
        let name = root
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("Project");
        let Some(output) = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Export project archive")
            .set_file_name(format!("{name}.zip"))
            .add_filter("ZIP archive", &["zip"])
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let output = output.into_path()?;
        if !output
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("zip"))
        {
            return Err("Choose a file name ending in .zip.".into());
        }
        let parent = dunce::canonicalize(output.parent().ok_or("Choose a destination folder.")?)?;
        let destination = parent.join(output.file_name().ok_or("Choose a ZIP file name.")?);
        let previous = fs::symlink_metadata(&destination);
        let existing = previous
            .as_ref()
            .ok()
            .filter(|info| info.is_file())
            .map(|_| dunce::canonicalize(&destination))
            .transpose()?;
        let mut archive = tempfile::Builder::new()
            .prefix("lode-save-")
            .suffix(".tmp")
            .tempfile_in(&parent)?;
        pack(project, archive.as_file_mut(), |relative| {
            // Use absolute paths for the scope and destination checks only.
            let path = root.join(relative);
            let canonical = dunce::canonicalize(&path)?;
            if !canonical.starts_with(&root)
                || !scope.is_allowed(&path)
                || !scope.is_allowed(&canonical)
            {
                return Err("A file or folder is outside the granted project access.".into());
            }
            Ok(path != destination && existing.as_deref() != Some(&canonical))
        })?;
        archive.as_file().sync_all()?;
        match previous {
            Ok(_) => archive.persist(destination)?,
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                archive.persist_noclobber(destination)?
            }
            Err(error) => return Err(error.into()),
        };
        Ok(true)
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn project_archive_preserves_markdown_paths_attachments_and_project_settings() {
        let source = tempfile::tempdir().unwrap();
        fs::create_dir(source.path().join("Folder")).unwrap();
        fs::create_dir(source.path().join("Empty")).unwrap();
        fs::write(source.path().join("Folder/Café.md"), "[[Photo.png]]\n").unwrap();
        fs::write(source.path().join("Photo.png"), [0, 42, 255]).unwrap();
        let settings = r#"{"format":"lode-project-settings","version":1,"settings":{"appearance":{"mode":"light"}}}"#;
        fs::write(source.path().join(".lode"), settings).unwrap();
        fs::write(source.path().join(".DS_Store"), []).unwrap();
        let mut bytes = Cursor::new(Vec::new());
        let dir = open_project_dir(&dunce::canonicalize(source.path()).unwrap()).unwrap();
        pack(dir, &mut bytes, |_| Ok(true)).unwrap();
        let target = tempfile::tempdir().unwrap();
        unpack(bytes, target.path()).unwrap();
        assert_eq!(
            fs::read_to_string(target.path().join("Folder/Café.md")).unwrap(),
            "[[Photo.png]]\n"
        );
        assert_eq!(
            fs::read(target.path().join("Photo.png")).unwrap(),
            [0, 42, 255]
        );
        assert_eq!(fs::read_to_string(target.path().join(".lode")).unwrap(), settings);
        assert!(target.path().join("Empty").is_dir());
        assert!(!target.path().join(".DS_Store").exists());
    }

    #[test]
    fn project_archive_stays_bound_to_the_open_project() {
        let temp = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(temp.path()).unwrap();
        let root = base.join("project");
        fs::create_dir(&root).unwrap();
        fs::write(root.join("Note.md"), "original").unwrap();
        let dir = open_project_dir(&root).unwrap();

        let rename = fs::rename(&root, base.join("renamed"));
        #[cfg(windows)]
        assert!(rename.is_err(), "the open Windows directory is pinned");
        #[cfg(unix)]
        {
            rename.unwrap();
            fs::create_dir(&root).unwrap();
            fs::write(root.join("Note.md"), "replacement").unwrap();
        }

        let mut bytes = Cursor::new(Vec::new());
        pack(dir, &mut bytes, |_| Ok(true)).unwrap();
        let mut zip = ZipArchive::new(bytes).unwrap();
        let mut note = String::new();
        zip.by_name("Note.md")
            .unwrap()
            .read_to_string(&mut note)
            .unwrap();
        assert_eq!(note, "original");
    }

    #[cfg(unix)]
    #[test]
    fn project_archive_rejects_symlink_entries() {
        let temp = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(temp.path()).unwrap();
        let root = base.join("project");
        fs::create_dir(&root).unwrap();
        fs::write(base.join("Note.md"), "note").unwrap();
        fs::create_dir(base.join("Folder")).unwrap();
        for name in ["Note.md", "Folder"] {
            let link = root.join(name);
            std::os::unix::fs::symlink(base.join(name), &link).unwrap();
            let dir = open_project_dir(&root).unwrap();
            assert!(pack(dir, Cursor::new(Vec::new()), |_| Ok(true)).is_err());
            fs::remove_file(link).unwrap();
        }
    }

    #[test]
    fn project_archive_rejects_external_and_ambiguous_paths() {
        for names in [
            vec!["../Escape.md"],
            vec!["C:/Escape.md"],
            vec!["a\\b.md"],
            vec!["x/../../Escape.md"],
            vec!["A/n.md", "a/n.md"],
            vec!["A", "A/n.md"],
        ] {
            let root = tempfile::tempdir().unwrap();
            let target = root.path().join("project");
            fs::create_dir(&target).unwrap();
            let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
            for name in names {
                zip.start_file(name, SimpleFileOptions::default()).unwrap();
            }
            assert!(unpack(zip.finish().unwrap(), &target).is_err());
            assert!(!root.path().join("Escape.md").exists());
        }
    }

    #[test]
    fn project_archive_verification_detects_corrupt_file_contents() {
        let payload = b"unique backup integrity payload";
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        zip.start_file(
            "Note.md",
            SimpleFileOptions::default().compression_method(CompressionMethod::Stored),
        )
        .unwrap();
        zip.write_all(payload).unwrap();
        let intact = zip.finish().unwrap().into_inner();
        assert_eq!(inspect(Cursor::new(&intact), None).unwrap(), ["Note.md"]);
        let mut corrupt = intact;
        let offset = corrupt
            .windows(payload.len())
            .position(|part| part == payload)
            .unwrap();
        corrupt[offset] ^= 1;
        assert!(inspect(Cursor::new(corrupt), None).is_err());
    }
}
