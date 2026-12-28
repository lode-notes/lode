use crate::note_save::{is_project_settings_file, PROJECT_SETTINGS_LIMIT, PROJECT_SETTINGS_PATH};
use crate::project_archive::{open_directory, open_project_dir, portable_name, validate_entry};
use cap_fs_ext::{FollowSymlinks, OpenOptionsFollowExt, OpenOptionsSyncExt};
use cap_std::fs::{Dir, File, OpenOptions};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    io::{self, Read, Write},
    path::Path,
};
use tauri::WebviewWindow;
use tauri_plugin_fs::FsExt;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;
const MAX_ENTRIES: usize = 20_000;
const MAX_BYTES: u64 = 1024 * 1024 * 1024;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ImportFile {
    path: String,
    destination: String,
    collision: bool,
    digest: String,
}

#[derive(Serialize)]
pub struct ImportReview {
    files: Vec<ImportFile>,
    identical: usize,
}

struct Entry {
    path: String,
    directory: bool,
    regular: bool,
}

fn private_name(name: &str) -> bool {
    name.starts_with('.')
        || name.eq_ignore_ascii_case("Lode Trash")
        || name.eq_ignore_ascii_case("Thumbs.db")
        || name.eq_ignore_ascii_case("desktop.ini")
        || name.starts_with("._")
        || (name.starts_with("lode-save-") && name.ends_with(".tmp"))
}

fn inventory(
    dir: &Dir,
    prefix: &str,
    depth: usize,
    source: bool,
    entries: &mut BTreeMap<String, Entry>,
) -> Result<()> {
    if depth > 48 {
        return Err("The project has too many nested folders.".into());
    }
    for result in dir.entries()? {
        let item = result?;
        let name = item
            .file_name()
            .into_string()
            .map_err(|_| "The project has a non-UTF-8 filename.")?;
        let root_settings = prefix.is_empty() && name.eq_ignore_ascii_case(PROJECT_SETTINGS_PATH);
        if private_name(&name) && !root_settings {
            continue;
        }
        let kind = item.file_type()?;
        // Import only a regular root settings file. In the clone, reserve any
        // case variant or entry type at that name so it cannot be overwritten.
        let settings = root_settings
            && if source {
                name == PROJECT_SETTINGS_PATH && kind.is_file()
            } else {
                name.eq_ignore_ascii_case(PROJECT_SETTINGS_PATH)
            };
        if root_settings && !settings {
            continue;
        }
        if !portable_name(&name) {
            return Err(format!("Unsupported path: {prefix}{name}").into());
        }
        let path = format!("{prefix}{name}");
        let directory = if kind.is_dir() && !settings {
            match open_directory(dir, Path::new(&name)) {
                Ok(child) => Some(child),
                Err(_) if !source => None,
                Err(error) => return Err(error),
            }
        } else {
            None
        };
        if entries
            .insert(
                path.to_lowercase(),
                Entry {
                    path: path.clone(),
                    directory: directory.is_some(),
                    regular: kind.is_file(),
                },
            )
            .is_some()
        {
            return Err(format!("Paths differ only by case: {path}").into());
        }
        if entries.len() > MAX_ENTRIES {
            return Err("The project exceeds 20,000 paths.".into());
        }
        if let Some(directory) = directory {
            inventory(&directory, &format!("{path}/"), depth + 1, source, entries)?;
        }
    }
    Ok(())
}

fn parent(root: &Dir, path: &str, create: bool) -> Result<(Dir, String)> {
    let mut dir = root.try_clone()?;
    let (folders, name) = path.rsplit_once('/').unwrap_or(("", path));
    for folder in folders.split('/').filter(|part| !part.is_empty()) {
        if create {
            match dir.create_dir(folder) {
                Ok(()) => (),
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => (),
                Err(error) => return Err(error.into()),
            }
        }
        dir = open_directory(&dir, Path::new(folder))?;
    }
    Ok((dir, name.into()))
}

fn read_file(root: &Dir, path: &str) -> Result<File> {
    let (dir, name) = parent(root, path, false)?;
    let file = dir.open_with(
        name,
        OpenOptions::new()
            .read(true)
            .follow(FollowSymlinks::No)
            .nonblock(true),
    )?;
    validate_entry(&file.metadata()?, false)?;
    Ok(file)
}

fn contents(file: impl Read, remaining: &mut u64, mut writer: impl Write) -> Result<String> {
    let mut hash = Sha256::new();
    let mut file = file.take(*remaining + 1);
    let mut buffer = [0; 64 * 1024];
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        *remaining = remaining
            .checked_sub(read as u64)
            .ok_or("Import review exceeds 1 GiB.")?;
        hash.update(&buffer[..read]);
        writer.write_all(&buffer[..read])?;
    }
    Ok(format!("{:x}", hash.finalize()))
}

fn parent_collision(entries: &BTreeMap<String, Entry>, path: &str) -> bool {
    path.match_indices('/').any(|(end, _)| {
        let prefix = &path[..end];
        entries
            .get(&prefix.to_lowercase())
            .is_some_and(|entry| !entry.directory || entry.path != prefix)
    })
}

fn review(source: &Dir, destination: &Dir) -> Result<ImportReview> {
    let mut local = BTreeMap::new();
    let mut remote = BTreeMap::new();
    inventory(source, "", 0, true, &mut local)?;
    inventory(destination, "", 0, false, &mut remote)?;
    let recovery = (1..=MAX_ENTRIES + 1)
        .map(|number| {
            if number == 1 {
                "Recovered local files".into()
            } else {
                format!("Recovered local files {number}")
            }
        })
        .find(|name| {
            !remote.contains_key(&name.to_lowercase()) && !local.contains_key(&name.to_lowercase())
        })
        .ok_or("Choose a clone with space for a recovery folder.")?;
    let mut files = Vec::new();
    let mut identical = 0;
    let mut remaining = MAX_BYTES;
    let mut remote_remaining = MAX_BYTES;
    for entry in local.into_values().filter(|entry| entry.regular) {
        let path = entry.path;
        let file = read_file(source, &path)?;
        let digest = if path == PROJECT_SETTINGS_PATH {
            let mut bytes = Vec::new();
            file.take(PROJECT_SETTINGS_LIMIT + 1).read_to_end(&mut bytes)?;
            if !is_project_settings_file(&bytes) {
                continue;
            }
            contents(bytes.as_slice(), &mut remaining, io::sink())?
        } else {
            contents(file, &mut remaining, io::sink())?
        };
        let existing = remote.get(&path.to_lowercase());
        if let Some(other) = existing.filter(|other| other.regular && other.path == path) {
            if contents(
                read_file(destination, &other.path)?,
                &mut remote_remaining,
                io::sink(),
            )? == digest
            {
                identical += 1;
                continue;
            }
        }
        let collision = existing.is_some() || parent_collision(&remote, &path);
        let destination = if collision {
            format!("{recovery}/{path}")
        } else {
            path.clone()
        };
        files.push(ImportFile {
            path,
            destination,
            collision,
            digest,
        });
    }
    Ok(ImportReview { files, identical })
}

fn copy(source: &Dir, destination: &Dir, file: &ImportFile, remaining: &mut u64) -> Result<()> {
    let (dir, name) = parent(destination, &file.destination, true)?;
    let temporary = format!(".lode-git-import-{}.tmp", uuid::Uuid::new_v4());
    let mut output = dir.open_with(&temporary, OpenOptions::new().write(true).create_new(true))?;
    let result = (|| -> Result<()> {
        if contents(read_file(source, &file.path)?, remaining, &mut output)? != file.digest {
            return Err("The source file changed. Refresh the review.".into());
        }
        output.sync_all()?;
        drop(output);
        dir.hard_link(&temporary, &dir, name)?;
        Ok(())
    })();
    let _ = dir.remove_file(&temporary);
    result
}

pub(super) fn scoped_paths(
    window: &WebviewWindow,
    source: &str,
    destination: &str,
) -> Result<(std::path::PathBuf, std::path::PathBuf)> {
    let scope = window.fs_scope();
    let resolve = |root: &str| -> Result<_> {
        let requested = Path::new(root);
        if !requested.is_absolute() || !scope.is_allowed(requested) {
            return Err("Open the source project and create a clone first.".into());
        }
        let canonical = dunce::canonicalize(requested)?;
        if canonical != requested || !scope.is_allowed(&canonical) {
            return Err("The project folder changed. Open it again.".into());
        }
        Ok(canonical)
    };
    let source = resolve(source)?;
    let destination = resolve(destination)?;
    if source.starts_with(&destination) || destination.starts_with(&source) {
        return Err("Choose a clone outside the original project folder.".into());
    }
    Ok((source, destination))
}

fn scoped_roots(window: &WebviewWindow, source: &str, destination: &str) -> Result<(Dir, Dir)> {
    let (source, destination) = scoped_paths(window, source, destination)?;
    let destination = open_project_dir(&destination)?;
    open_directory(&destination, Path::new(".git"))
        .map_err(|_| "Choose a Git clone as the destination.")?;
    Ok((open_project_dir(&source)?, destination))
}

#[tauri::command]
pub async fn preview_git_import(
    window: WebviewWindow,
    source: String,
    destination: String,
) -> std::result::Result<ImportReview, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<_> {
        let (source, destination) = scoped_roots(&window, &source, &destination)?;
        review(&source, &destination)
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn apply_git_import(
    window: WebviewWindow,
    source: String,
    destination: String,
    selected: Vec<ImportFile>,
) -> std::result::Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<_> {
        let (source, destination) = scoped_roots(&window, &source, &destination)?;
        let current: BTreeMap<_, _> = review(&source, &destination)?
            .files
            .into_iter()
            .map(|file| (file.path.clone(), file))
            .collect();
        let mut unique = std::collections::BTreeSet::new();
        for file in &selected {
            if current.get(&file.path) != Some(file) || !unique.insert(&file.path) {
                return Err("The files changed. Refresh the review.".into());
            }
        }
        let mut remaining = MAX_BYTES;
        for (imported, file) in selected.iter().enumerate() {
            copy(&source, &destination, file, &mut remaining).map_err(|error| {
                format!(
                    "{imported} files copied. Could not copy {}. {error}",
                    file.path
                )
            })?;
        }
        Ok(selected.len())
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| error.to_string())
}

#[cfg(test)]
#[test]
fn git_import_preserves_remote_files_and_rejects_changed_sources() {
    let folder = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(folder.path()).unwrap();
    let source_path = base.join("source");
    let destination_path = base.join("destination");
    std::fs::create_dir(&source_path).unwrap();
    std::fs::create_dir(&destination_path).unwrap();
    for (path, bytes) in [
        ("Same.md", "same"),
        ("New.md", "new"),
        ("Existing.md", "local"),
    ] {
        std::fs::write(source_path.join(path), bytes).unwrap();
    }
    std::fs::write(destination_path.join("Same.md"), "same").unwrap();
    std::fs::write(destination_path.join("Existing.md"), "remote").unwrap();
    let source = open_project_dir(&source_path).unwrap();
    let destination = open_project_dir(&destination_path).unwrap();
    let review = review(&source, &destination).unwrap();
    assert_eq!(review.identical, 1);
    assert_eq!(review.files.len(), 2);
    let collision = &review.files[0];
    assert!(collision.collision);
    assert_eq!(collision.destination, "Recovered local files/Existing.md");
    let mut remaining = MAX_BYTES;
    copy(&source, &destination, collision, &mut remaining).unwrap();
    assert!(copy(&source, &destination, collision, &mut remaining).is_err());
    assert_eq!(
        std::fs::read_to_string(destination_path.join("Existing.md")).unwrap(),
        "remote"
    );
    assert_eq!(
        std::fs::read_to_string(destination_path.join(&collision.destination)).unwrap(),
        "local"
    );
    std::fs::write(source_path.join("New.md"), "newer").unwrap();
    assert!(copy(&source, &destination, &review.files[1], &mut remaining).is_err());
    assert!(!destination_path.join("New.md").exists());
}

#[cfg(test)]
#[test]
fn git_import_preserves_root_project_settings_and_keeps_conflicts_in_recovery() {
    let folder = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(folder.path()).unwrap();
    let source_path = base.join("source");
    let clone_path = base.join("clone");
    std::fs::create_dir_all(source_path.join("Notes")).unwrap();
    std::fs::create_dir(&clone_path).unwrap();
    let local = r#"{"format":"lode-project-settings","version":1,"settings":{"appearance":{"mode":"dark"}}}"#;
    std::fs::write(source_path.join("Notes").join(PROJECT_SETTINGS_PATH), "nested").unwrap();
    let source = open_project_dir(&source_path).unwrap();
    let clone = open_project_dir(&clone_path).unwrap();
    std::fs::write(source_path.join(PROJECT_SETTINGS_PATH), "unrelated dotfile").unwrap();
    assert!(review(&source, &clone).unwrap().files.is_empty());

    std::fs::write(source_path.join(PROJECT_SETTINGS_PATH), local).unwrap();
    let files = review(&source, &clone).unwrap().files;
    assert_eq!(files.len(), 1);
    assert_eq!(files[0].destination, PROJECT_SETTINGS_PATH);
    let mut remaining = MAX_BYTES;
    copy(&source, &clone, &files[0], &mut remaining).unwrap();
    assert_eq!(review(&source, &clone).unwrap().identical, 1);

    let remote = local.replace("dark", "light");
    std::fs::write(clone_path.join(PROJECT_SETTINGS_PATH), &remote).unwrap();
    let files = review(&source, &clone).unwrap().files;
    assert_eq!(files.len(), 1);
    assert!(files[0].collision);
    assert_eq!(files[0].destination, "Recovered local files/.lode");
    copy(&source, &clone, &files[0], &mut remaining).unwrap();
    assert_eq!(std::fs::read_to_string(clone_path.join(PROJECT_SETTINGS_PATH)).unwrap(), remote);
    assert_eq!(std::fs::read_to_string(clone_path.join(&files[0].destination)).unwrap(), local);
}
