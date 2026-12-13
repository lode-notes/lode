use std::{
    fs::{self, File},
    io::{self, Read, Seek, Write},
    path::{Path, PathBuf},
};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};
#[cfg(any(mobile, test))]
use {std::collections::HashMap, std::fs::OpenOptions, zip::ZipArchive};

const PROJECT_LIMIT: u64 = 1024 * 1024 * 1024;
const ENTRY_LIMIT: usize = 20_000;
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
    ) || name.starts_with("._")
        || (name.starts_with("lode-save-") && name.ends_with(".tmp"))
}

fn archive_parts(name: &str) -> Result<Vec<&str>> {
    let parts: Vec<_> = name.strip_suffix('/').unwrap_or(name).split('/').collect();
    if parts.len() > 64 || !parts.iter().all(|part| portable_name(part)) {
        return Err(format!("ZIP contains an unsupported project path: {name}").into());
    }
    Ok(parts)
}

#[cfg(any(mobile, test))]
pub fn unpack(source: impl Read + Seek, destination: &Path) -> Result<()> {
    let mut zip = ZipArchive::new(source)?;
    if zip.len() > ENTRY_LIMIT {
        return Err("This ZIP has too many files and folders (maximum 20,000).".into());
    }
    let mut seen = HashMap::<String, (String, bool)>::new();
    let mut remaining = PROJECT_LIMIT;
    for index in 0..zip.len() {
        let mut item = zip.by_index(index)?;
        let raw = std::str::from_utf8(item.name_raw())?.to_string();
        let parts = archive_parts(&raw)?;
        if parts.iter().any(|part| ignored(part)) {
            continue;
        }
        if item.is_symlink() || (!item.is_file() && !item.is_dir()) {
            return Err(
                "ZIP entries must be regular files or folders, without symbolic links.".into(),
            );
        }
        let mut relative = String::new();
        let mut path = destination.to_owned();
        for (i, part) in parts.iter().enumerate() {
            if i != 0 {
                relative.push('/');
            }
            relative.push_str(part);
            path.push(part);
            let directory = i + 1 != parts.len() || item.is_dir();
            let existing = seen
                .entry(relative.to_lowercase())
                .or_insert_with(|| (relative.clone(), directory));
            if *existing != (relative.clone(), directory) {
                return Err(format!("ZIP contains conflicting paths: {relative}").into());
            }
            if directory {
                fs::create_dir_all(&path)?;
            }
        }
        if item.is_dir() {
            continue;
        }
        if item.size() > remaining {
            return Err("This project exceeds the 1 GiB unpacked limit.".into());
        }
        let mut output = OpenOptions::new().create_new(true).write(true).open(path)?;
        let written = io::copy(&mut item.by_ref().take(remaining + 1), &mut output)?;
        if written > remaining || written != item.size() {
            return Err(
                "The ZIP has an invalid file size or exceeds the 1 GiB unpacked limit.".into(),
            );
        }
        remaining -= written;
    }
    Ok(())
}

pub fn pack(
    root: &Path,
    output: impl Write + Seek,
    include: impl Fn(&Path) -> Result<bool>,
) -> Result<()> {
    let mut zip = ZipWriter::new(output);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let mut folders = vec![(PathBuf::from(root), String::new())];
    let mut count = 0;
    let mut remaining = PROJECT_LIMIT;
    let mut seen = std::collections::HashSet::new();
    while let Some((parent, prefix)) = folders.pop() {
        for entry in fs::read_dir(parent)? {
            let entry = entry?;
            let name = entry
                .file_name()
                .into_string()
                .map_err(|_| "Project contains a filename that is not UTF-8.")?;
            if ignored(&name) || !include(&entry.path())? {
                continue;
            }
            let path = format!("{prefix}{name}");
            archive_parts(&path)?;
            if !seen.insert(path.to_lowercase()) {
                return Err(format!("Project contains conflicting paths: {path}").into());
            }
            count += 1;
            if count > ENTRY_LIMIT {
                return Err("This project has too many files and folders (maximum 20,000).".into());
            }
            let kind = entry.file_type()?;
            if kind.is_dir() {
                zip.add_directory(format!("{path}/"), options)?;
                folders.push((entry.path(), format!("{path}/")));
            } else if kind.is_file() {
                let file = File::open(entry.path())?;
                if file.metadata()?.len() > remaining {
                    return Err("This project exceeds the 1 GiB unpacked limit.".into());
                }
                zip.start_file(path, options)?;
                let written = io::copy(&mut file.take(remaining + 1), &mut zip)?;
                remaining = remaining
                    .checked_sub(written)
                    .ok_or("This project exceeds the 1 GiB unpacked limit.")?;
            } else {
                return Err("Project ZIPs cannot include symbolic links or special files.".into());
            }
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
        if !root.is_dir() || !scope.is_allowed(&root) {
            return Err("Open the project before exporting it.".into());
        }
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
        pack(&root, archive.as_file_mut(), |path| {
            let canonical = dunce::canonicalize(path)?;
            if !canonical.starts_with(&root)
                || !scope.is_allowed(path)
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
    fn project_archive_preserves_markdown_paths_and_binary_attachments() {
        let source = tempfile::tempdir().unwrap();
        fs::create_dir(source.path().join("Folder")).unwrap();
        fs::create_dir(source.path().join("Empty")).unwrap();
        fs::write(source.path().join("Folder/Café.md"), "[[Photo.png]]\n").unwrap();
        fs::write(source.path().join("Photo.png"), [0, 42, 255]).unwrap();
        fs::write(source.path().join(".DS_Store"), []).unwrap();
        let mut bytes = Cursor::new(Vec::new());
        pack(source.path(), &mut bytes, |_| Ok(true)).unwrap();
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
        assert!(target.path().join("Empty").is_dir());
        assert!(!target.path().join(".DS_Store").exists());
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
}
