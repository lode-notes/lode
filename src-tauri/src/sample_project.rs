use crate::project_archive::portable_name;
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, Manager};
use tauri_plugin_fs::FsExt;

static SAMPLE_CREATION: Mutex<()> = Mutex::new(());

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SampleEntry {
    Folder { path: String },
    Note { path: String, markdown: String },
}

#[derive(Serialize)]
pub struct SampleProject {
    root: String,
    created: bool,
}

fn sample_folder(projects: &Path, entries: &[SampleEntry]) -> io::Result<(PathBuf, bool)> {
    fs::create_dir_all(projects)?;
    if !fs::symlink_metadata(projects)?.is_dir() {
        return Err(io::Error::other(
            "The local projects folder is unavailable.",
        ));
    }
    let root = projects.join("Sample project");
    match fs::symlink_metadata(&root) {
        Ok(data) if data.is_dir() => return Ok((root, false)),
        Ok(_) => {
            return Err(io::Error::other(
                "The sample project path is already in use.",
            ))
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        Err(error) => return Err(error),
    }

    let staging = tempfile::Builder::new()
        .prefix(".sample-")
        .tempdir_in(projects)?;
    for entry in entries {
        let path = match entry {
            SampleEntry::Folder { path } | SampleEntry::Note { path, .. } => path,
        };
        if !path
            .split('/')
            .all(|part| !part.starts_with('.') && portable_name(part))
        {
            return Err(io::Error::other("Invalid sample project path."));
        }
        let destination = staging.path().join(path);
        match entry {
            SampleEntry::Folder { .. } => fs::create_dir_all(destination)?,
            SampleEntry::Note { markdown, .. } => {
                fs::create_dir_all(destination.parent().expect("sample note has a parent"))?;
                OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(destination)?
                    .write_all(markdown.as_bytes())?;
            }
        }
    }
    if let Err(error) = fs::rename(staging.path(), &root) {
        if fs::symlink_metadata(&root).is_ok_and(|data| data.is_dir()) {
            return Ok((root, false));
        }
        return Err(error);
    }
    Ok((root, true))
}

#[tauri::command]
pub async fn open_sample_project(
    app: AppHandle,
    entries: Vec<SampleEntry>,
) -> Result<SampleProject, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let projects = app
            .path()
            .app_local_data_dir()
            .map_err(|error| error.to_string())?
            .join("Projects");
        let _lock = SAMPLE_CREATION.lock().map_err(|error| error.to_string())?;
        let (root, created) =
            sample_folder(&projects, &entries).map_err(|error| error.to_string())?;
        let path = root
            .to_str()
            .ok_or_else(|| "Invalid project folder.".to_owned())?;
        app.fs_scope()
            .allow_directory(&root, true)
            .map_err(|error| error.to_string())?;
        Ok(SampleProject {
            root: path.to_owned(),
            created,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sample_folder_rolls_back_failed_seeds_and_preserves_project_edits() {
        let temp = tempfile::tempdir().unwrap();
        let projects = temp.path().join("Projects");
        let note = SampleEntry::Note {
            path: "Writing/Start here.md".into(),
            markdown: "# Saved draft".into(),
        };
        let invalid = SampleEntry::Folder {
            path: "../outside".into(),
        };
        assert!(sample_folder(&projects, &[note, invalid]).is_err());
        assert_eq!(fs::read_dir(&projects).unwrap().count(), 0);

        let entries = [
            SampleEntry::Note {
                path: "Writing/Start here.md".into(),
                markdown: "# Saved draft".into(),
            },
            SampleEntry::Folder {
                path: "Archive".into(),
            },
        ];
        let (root, created) = sample_folder(&projects, &entries).unwrap();
        let path = root.join("Writing/Start here.md");
        assert!(created && root.join("Archive").is_dir());
        assert_eq!(fs::read_to_string(&path).unwrap(), "# Saved draft");
        fs::write(&path, "# Edited on disk").unwrap();
        assert_eq!(sample_folder(&projects, &entries).unwrap(), (root, false));
        assert_eq!(fs::read_to_string(path).unwrap(), "# Edited on disk");
    }
}
