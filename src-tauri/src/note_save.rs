#[cfg(unix)]
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::{
    fs,
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri_plugin_fs::FsExt;

static SAVES: Mutex<()> = Mutex::new(());
pub(crate) const PROJECT_SETTINGS_PATH: &str = ".lode";
pub(crate) const PROJECT_SETTINGS_LIMIT: u64 = 360 * 1024;

pub(crate) fn is_project_settings_file(bytes: &[u8]) -> bool {
    if bytes.len() as u64 > PROJECT_SETTINGS_LIMIT {
        return false;
    }
    let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
    let Ok(file) = serde_json::from_slice::<serde_json::Value>(bytes) else {
        return false;
    };
    // Keep the stored format check independent of what this app can apply.
    file["format"] == "lode-project-settings"
        && file["version"].as_u64().is_some()
        && file["settings"].is_object()
}

#[derive(serde::Deserialize)]
pub struct ProjectSettingsWrite {
    previous: Option<String>,
    text: String,
}

#[derive(Debug, serde::Serialize)]
#[serde(untagged)]
pub enum NoteSaveError {
    Message(String),
    Unavailable { unavailable: String },
}

impl From<String> for NoteSaveError {
    fn from(message: String) -> Self {
        Self::Message(message)
    }
}

fn unavailable(error: io::Error) -> NoteSaveError {
    NoteSaveError::Unavailable {
        unavailable: error.to_string(),
    }
}

fn unavailable_if_missing(error: io::Error) -> NoteSaveError {
    if error.kind() == io::ErrorKind::NotFound {
        unavailable(error)
    } else {
        error.to_string().into()
    }
}

#[tauri::command]
pub async fn save_project_text(
    window: tauri::WebviewWindow,
    root: PathBuf,
    path: PathBuf,
    previous: String,
    markdown: String,
) -> Result<Option<String>, NoteSaveError> {
    let scope = window.fs_scope();
    tauri::async_runtime::spawn_blocking(move || {
        let denied = "Select a file inside the open project.".to_owned();
        if !root.is_absolute()
            || !path.is_absolute()
            || !scope.is_allowed(&root)
            || !scope.is_allowed(&path)
        {
            return Err(denied.into());
        }
        let root = dunce::canonicalize(root).map_err(unavailable_if_missing)?;
        let parent = dunce::canonicalize(path.parent().ok_or_else(|| denied.clone())?)
            .map_err(unavailable_if_missing)?;
        let path = parent.join(path.file_name().ok_or_else(|| denied.clone())?);
        if !parent.starts_with(&root)
            || !scope.is_allowed(&root)
            || !scope.is_allowed(&parent)
            || !scope.is_allowed(&path)
        {
            return Err(denied.into());
        }
        save(&path, &previous, &markdown, || {})
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn project_settings(
    window: tauri::WebviewWindow,
    root: PathBuf,
    write: Option<ProjectSettingsWrite>,
) -> Result<Option<String>, String> {
    let scope = window.fs_scope();
    tauri::async_runtime::spawn_blocking(move || {
        let denied = "Select the project folder before opening its settings.";
        if !root.is_absolute() || !scope.is_allowed(&root) {
            return Err(denied.into());
        }
        let root = dunce::canonicalize(root).map_err(|error| error.to_string())?;
        let path = root.join(PROJECT_SETTINGS_PATH);
        // Authorize the fixed settings path through its project folder so other
        // dotfiles remain subject to Tauri's normal leading-dot rules.
        if !scope.is_allowed(&root) || scope.is_forbidden(&path) {
            return Err(denied.into());
        }
        access_project_settings(&path, write)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn access_project_settings(path: &Path, write: Option<ProjectSettingsWrite>) -> Result<Option<String>, String> {
    let limit = Some(PROJECT_SETTINGS_LIMIT);
    let Some(write) = write else {
        return match read_note(path, limit) {
            Ok((text, _)) => Ok(Some(text)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error.to_string()),
        };
    };
    if write.text.len() as u64 > PROJECT_SETTINGS_LIMIT {
        return Err("Project settings exceed 360 KiB.".into());
    }
    if !is_project_settings_file(write.text.as_bytes()) {
        return Err("The .lode file is not a Lode project settings file.".into());
    }
    if let Some(previous) = write.previous {
        return match save_text(path, &previous, &write.text, limit, || {}) {
            Ok(None) => Ok(None),
            Ok(Some(_)) => Err("Project settings changed on disk.".into()),
            Err(NoteSaveError::Message(error) | NoteSaveError::Unavailable { unavailable: error }) => Err(error),
        };
    }
    let mut draft = tempfile::Builder::new()
        .prefix("._lode-save-")
        .tempfile_in(path.parent().expect("project settings have a parent"))
        .map_err(|error| error.to_string())?;
    draft.write_all(write.text.as_bytes()).map_err(|error| error.to_string())?;
    draft.as_file().sync_all().map_err(|error| error.to_string())?;
    draft.persist_noclobber(path).map_err(|error| error.error.to_string())?;
    Ok(None)
}

fn read_note(path: &Path, limit: Option<u64>) -> io::Result<(String, fs::Metadata)> {
    let (mut file, metadata) = open_regular_file(path)?;
    let mut text = String::new();
    if let Some(limit) = limit {
        if metadata.len() > limit || file.take(limit + 1).read_to_string(&mut text)? as u64 > limit {
            return Err(io::Error::other(format!("The file exceeds the {} KiB limit.", limit / 1024)));
        }
    } else {
        file.read_to_string(&mut text)?;
    }
    Ok((text, metadata))
}

pub(crate) fn open_regular_file(path: &Path) -> io::Result<(fs::File, fs::Metadata)> {
    #[cfg(unix)]
    let file = {
        use rustix::fs::{open, Mode, OFlags};
        fs::File::from(open(
            path,
            OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC,
            Mode::empty(),
        )?)
    };
    #[cfg(windows)]
    let file = {
        use std::os::windows::fs::OpenOptionsExt;
        use windows::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT;
        fs::OpenOptions::new()
            .read(true)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT.0)
            .open(path)?
    };
    let metadata = file.metadata()?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
        if metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0 {
            return Err(io::Error::other("The note is no longer a regular file."));
        }
    }
    if !metadata.is_file() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "The note is no longer a regular file.",
        ));
    }
    Ok((file, metadata))
}

fn save(
    path: &Path,
    previous: &str,
    markdown: &str,
    before_replace: impl FnOnce(),
) -> Result<Option<String>, NoteSaveError> {
    save_text(path, previous, markdown, None, before_replace)
}

pub(crate) fn save_text(
    path: &Path,
    previous: &str,
    markdown: &str,
    limit: Option<u64>,
    before_replace: impl FnOnce(),
) -> Result<Option<String>, NoteSaveError> {
    let error = |error: io::Error| error.to_string();
    // Project listing, Sync, and archive export skip this temporary directory.
    let mut scratch_options = tempfile::Builder::new();
    #[cfg(unix)]
    scratch_options.permissions(fs::Permissions::from_mode(0o700));
    let scratch = scratch_options
        .prefix("._lode-save-")
        .tempdir_in(path.parent().expect("note has a parent"))
        .map_err(unavailable_if_missing)?;
    let draft = scratch.path().join("draft.md");
    let outside = scratch.path().join("outside.md");
    let replaced = scratch.path().join("replaced.md");
    let mut draft_options = fs::OpenOptions::new();
    draft_options.write(true).create_new(true);
    #[cfg(unix)]
    draft_options.mode(0o600);
    let mut draft_file = draft_options.open(&draft).map_err(error)?;
    draft_file.write_all(markdown.as_bytes()).map_err(error)?;
    #[cfg(windows)]
    drop(draft_file);

    // All workspaces share this lock, including detached windows. Also inspect
    // the actual file displaced by the replacement because other editors do not.
    let _guard = SAVES
        .lock()
        .map_err(|_| "Could not lock the note for saving.".to_owned())?;
    let (current, _) = read_note(path, limit).map_err(unavailable)?;
    if current != previous {
        return Ok(Some(current));
    }

    before_replace();
    let outcome = (|| {
        let outside = replace(path, &draft, &outside)?;
        let displaced = read_note(&outside, limit);
        if let Ok((text, _metadata)) = &displaced {
            if text == previous {
                // Keep the draft private until we know which file it replaced.
                // chmod through the open handle so an outside rename can't redirect it.
                #[cfg(unix)]
                draft_file.set_permissions(fs::Permissions::from_mode(
                    _metadata.permissions().mode() & 0o777,
                ))?;
                return Ok(None);
            }
        }

        // Restore the outside edit for the normal conflict UI. If the note
        // changed again, preserve the captured files and report their location.
        if read_note(path, limit)?.0 != markdown || !fs::symlink_metadata(&outside)?.is_file() {
            return Err(io::Error::other("The note changed again while saving."));
        }
        let replaced = replace(path, &outside, &replaced)?;
        if read_note(&replaced, limit)?.0 != markdown {
            return Err(io::Error::other("The note changed again while saving."));
        }
        displaced.map(|(text, _)| Some(text))
    })();

    match outcome {
        Ok(result) => Ok(result),
        Err(error) => Err(format!(
            "Could not finish saving the note. {error} Recovery files: {}",
            scratch.keep().display()
        )
        .into()),
    }
}

fn restore_if_missing(path: &Path, backup: &Path) {
    if matches!(fs::symlink_metadata(path), Err(error) if error.kind() == io::ErrorKind::NotFound)
        && fs::symlink_metadata(backup).is_ok()
    {
        let _ = move_without_overwrite(backup, path);
    }
}

fn move_without_overwrite(source: &Path, path: &Path) -> io::Result<()> {
    let mut source = tempfile::TempPath::try_from_path(source)?;
    source.disable_cleanup(true);
    source.persist_noclobber(path).map_err(|error| error.error)
}

#[cfg(windows)]
fn replace(path: &Path, incoming: &Path, backup: &Path) -> io::Result<PathBuf> {
    use windows::{
        core::HSTRING,
        Win32::Storage::FileSystem::{ReplaceFileW, REPLACE_FILE_FLAGS},
    };

    let destination = HSTRING::from(path.as_os_str());
    let source = HSTRING::from(incoming.as_os_str());
    let displaced = HSTRING::from(backup.as_os_str());
    // All three paths are on the same volume and their strings outlive the call.
    let result = unsafe {
        ReplaceFileW(
            &destination,
            &source,
            &displaced,
            REPLACE_FILE_FLAGS(0),
            None,
            None,
        )
    };
    if let Err(error) = result {
        restore_if_missing(path, backup);
        return Err(error.into());
    }
    Ok(backup.to_owned())
}

#[cfg(unix)]
fn replace(path: &Path, incoming: &Path, backup: &Path) -> io::Result<PathBuf> {
    use rustix::fs::{renameat_with, RenameFlags, CWD};
    use rustix::io::Errno;

    match renameat_with(CWD, path, CWD, incoming, RenameFlags::EXCHANGE) {
        Ok(()) => return Ok(incoming.to_owned()),
        Err(Errno::NOSYS | Errno::NOTSUP | Errno::INVAL) => (),
        Err(error) => return Err(error.into()),
    }
    // Some filesystems only support an ordinary rename. Move the old note
    // aside first and use a no-overwrite install so a new file wins the race.
    let pending = backup.with_extension("pending");
    move_without_overwrite(incoming, &pending)?;
    fs::rename(path, backup)?;
    if let Err(error) = move_without_overwrite(&pending, path) {
        restore_if_missing(path, backup);
        return Err(error);
    }
    Ok(backup.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn project_settings_can_be_created_and_compare_before_replacing() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join(PROJECT_SETTINGS_PATH);
        let first = r#"{"format":"lode-project-settings","version":1,"settings":{"appearance":{"mode":"light"}}}"#;
        let second = r#"{"format":"lode-project-settings","version":1,"settings":{"appearance":{"mode":"dark"}}}"#;
        let write = |previous: Option<&str>, text: &str| {
            access_project_settings(&path, Some(ProjectSettingsWrite {
                previous: previous.map(str::to_owned),
                text: text.to_owned(),
            }))
        };
        assert_eq!(access_project_settings(&path, None).unwrap(), None);
        assert!(write(None, "unrelated file").is_err());
        write(None, first).unwrap();
        assert!(write(None, second).is_err());
        assert!(write(Some("stale"), second).is_err());
        assert!(write(Some(first), "<<<<<<< HEAD").is_err());
        write(Some(first), second).unwrap();
        assert_eq!(access_project_settings(&path, None).unwrap().as_deref(), Some(second));
    }

    #[cfg(unix)]
    #[test]
    fn save_preserves_unix_file_permissions() {
        let directory = tempfile::tempdir().unwrap();
        let note = directory.path().join("Note.md");
        for mode in [0o600, 0o640] {
            fs::write(&note, "original").unwrap();
            fs::set_permissions(&note, fs::Permissions::from_mode(mode)).unwrap();

            assert_eq!(save(&note, "original", "draft", || {}).unwrap(), None);
            assert_eq!(fs::read_to_string(&note).unwrap(), "draft");
            assert_eq!(
                fs::metadata(&note).unwrap().permissions().mode() & 0o777,
                mode
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn save_preserves_permissions_changed_during_save() {
        let directory = tempfile::tempdir().unwrap();
        let note = directory.path().join("Note.md");
        fs::write(&note, "original").unwrap();
        fs::set_permissions(&note, fs::Permissions::from_mode(0o644)).unwrap();

        let result = save(&note, "original", "draft", || {
            fs::set_permissions(&note, fs::Permissions::from_mode(0o600)).unwrap();
        })
        .unwrap();

        assert_eq!(result, None);
        assert_eq!(fs::read_to_string(&note).unwrap(), "draft");
        assert_eq!(
            fs::metadata(&note).unwrap().permissions().mode() & 0o777,
            0o600
        );
    }

    #[test]
    fn one_of_two_saves_from_the_same_version_reports_the_winner() {
        let directory = tempfile::tempdir().unwrap();
        let note = directory.path().join("Note.md");
        let original = "\u{feff}original\r\n";
        let first = "\u{feff}first\r\n";
        let second = "\u{feff}second\r\n";
        fs::write(&note, original).unwrap();
        let start = std::sync::Barrier::new(2);
        std::thread::scope(|threads| {
            let save_edit = |text| {
                start.wait();
                save(&note, original, text, || {}).unwrap()
            };
            let a = threads.spawn(move || save_edit(first));
            let b = threads.spawn(move || save_edit(second));
            let a = a.join().unwrap();
            let b = b.join().unwrap();
            let saved = fs::read_to_string(&note).unwrap();
            assert!(saved == first || saved == second);
            assert_eq!(a, (saved != first).then(|| saved.clone()));
            assert_eq!(b, (saved != second).then_some(saved));
        });
        assert_eq!(fs::read_dir(directory.path()).unwrap().count(), 1);
    }

    #[test]
    fn outside_edit_after_comparison_is_restored_and_reported() {
        let directory = tempfile::tempdir().unwrap();
        let note = directory.path().join("Note.md");
        fs::write(&note, "original").unwrap();
        let result = save(&note, "original", "draft", || {
            let edit = tempfile::NamedTempFile::new_in(directory.path()).unwrap();
            fs::write(edit.path(), "external").unwrap();
            edit.persist(&note).unwrap();
        })
        .unwrap();
        assert_eq!(result.as_deref(), Some("external"));
        assert_eq!(fs::read_to_string(&note).unwrap(), "external");
        assert_eq!(fs::read_dir(directory.path()).unwrap().count(), 1);
    }

    #[test]
    fn missing_note_reports_unavailability_without_creating_a_file() {
        let directory = tempfile::tempdir().unwrap();
        let note = directory.path().join("Note.md");
        let result = save(&note, "original", "draft", || {});

        assert!(matches!(result, Err(NoteSaveError::Unavailable { .. })));
        assert_eq!(fs::read_dir(directory.path()).unwrap().count(), 0);
    }

    #[test]
    fn fallback_install_preserves_a_competing_file_and_the_recovery_copy() {
        let directory = tempfile::tempdir().unwrap();
        let note = directory.path().join("Note.md");
        let recovery = directory.path().join("Recovery.md");
        fs::write(&note, "newer edit").unwrap();
        fs::write(&recovery, "outside edit").unwrap();

        assert!(move_without_overwrite(&recovery, &note).is_err());
        assert_eq!(fs::read_to_string(&note).unwrap(), "newer edit");
        assert_eq!(fs::read_to_string(&recovery).unwrap(), "outside edit");
    }
}
