use std::{
    fs, io,
    path::{Path, PathBuf},
};
use tauri_plugin_fs::FsExt;

#[tauri::command]
pub async fn move_project_file(
    window: tauri::WebviewWindow,
    root: PathBuf,
    source: PathBuf,
    destination: PathBuf,
) -> Result<(), String> {
    let scope = window.fs_scope();
    tauri::async_runtime::spawn_blocking(move || {
        let denied = "Select files inside the open project.";
        if !root.is_absolute() || !scope.is_allowed(&root) {
            return Err(denied.into());
        }
        let root = fs::canonicalize(root).map_err(|error| error.to_string())?;
        let scoped_path = |path: &Path| -> Result<PathBuf, String> {
            if !path.is_absolute() || !scope.is_allowed(path) {
                return Err(denied.into());
            }
            let parent = fs::canonicalize(path.parent().ok_or(denied)?)
                .map_err(|error| error.to_string())?;
            let path = parent.join(path.file_name().ok_or(denied)?);
            if !parent.starts_with(&root) || !scope.is_allowed(&parent) || !scope.is_allowed(&path)
            {
                return Err(denied.into());
            }
            Ok(path)
        };
        move_file(&scoped_path(&source)?, &scoped_path(&destination)?)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn move_file(source: &Path, destination: &Path) -> Result<(), String> {
    let info = fs::symlink_metadata(source).map_err(|error| error.to_string())?;
    if !info.is_file() {
        return Err("The source is no longer a regular file.".into());
    }
    rename_no_replace(source, destination)
        .or_else(|error| {
            // Linux reports a collision even when the destination is another
            // spelling of the same directory entry on a case-insensitive volume.
            #[cfg(any(target_os = "linux", target_os = "android"))]
            if error.kind() == io::ErrorKind::AlreadyExists
                && case_alias(source, destination, &info)
            {
                return rename_case_alias(source, destination);
            }
            Err(error)
        })
        .map_err(|error| match error.kind() {
            io::ErrorKind::AlreadyExists => {
                "A file or folder with that name already exists.".into()
            }
            _ => error.to_string(),
        })
}

#[cfg(any(target_os = "linux", target_os = "android"))]
fn case_alias(source: &Path, destination: &Path, info: &fs::Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;

    let (Some(parent), Some(source_name), Some(destination_name)) =
        (source.parent(), source.file_name(), destination.file_name())
    else {
        return false;
    };
    Some(parent) == destination.parent()
        && source_name != destination_name
        && source_name.to_string_lossy().to_lowercase()
            == destination_name.to_string_lossy().to_lowercase()
        && fs::symlink_metadata(destination)
            .is_ok_and(|other| other.dev() == info.dev() && other.ino() == info.ino())
        && fs::read_dir(parent).is_ok_and(|mut entries| {
            entries.all(|entry| entry.is_ok_and(|entry| entry.file_name() != destination_name))
        })
}

#[cfg(any(target_os = "linux", target_os = "android"))]
fn rename_case_alias(source: &Path, destination: &Path) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt;

    let scratch = tempfile::Builder::new()
        .prefix("._lode-move-")
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir_in(source.parent().expect("source has a parent"))?
        .keep();
    let staged = scratch.join(source.file_name().expect("source has a file name"));
    let result = (|| {
        rename_no_replace(source, &staged)?;
        if let Err(error) = rename_no_replace(&staged, destination) {
            if rename_no_replace(&staged, source).is_err() {
                return Err(io::Error::other(format!(
                    "Could not finish moving the file. {error} Recover the original from {}",
                    staged.display()
                )));
            }
            return Err(error);
        }
        Ok(())
    })();
    // Remove only an empty scratch directory. A failed rollback leaves the source here.
    let _ = fs::remove_dir(scratch);
    result
}

#[cfg(unix)]
fn rename_no_replace(source: &Path, destination: &Path) -> io::Result<()> {
    use rustix::fs::{renameat_with, RenameFlags, CWD};
    renameat_with(CWD, source, CWD, destination, RenameFlags::NOREPLACE)?;
    Ok(())
}

#[cfg(windows)]
fn rename_no_replace(source: &Path, destination: &Path) -> io::Result<()> {
    use windows::{
        core::{HRESULT, HSTRING},
        Win32::{
            Foundation::{ERROR_ALREADY_EXISTS, ERROR_FILE_EXISTS},
            Storage::FileSystem::{MoveFileExW, MOVE_FILE_FLAGS},
        },
    };

    let source = HSTRING::from(source.as_os_str());
    let destination = HSTRING::from(destination.as_os_str());
    // Both strings live through the call. Zero flags require a same-volume move without replacement.
    unsafe { MoveFileExW(&source, &destination, MOVE_FILE_FLAGS(0)) }.map_err(|error| {
        if [ERROR_ALREADY_EXISTS, ERROR_FILE_EXISTS]
            .iter()
            .any(|status| HRESULT::from_win32(status.0) == error.code())
        {
            io::Error::from(io::ErrorKind::AlreadyExists)
        } else {
            io::Error::other(error)
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_an_occupied_destination_without_changing_either_file() {
        let directory = tempfile::tempdir().unwrap();
        let source = directory.path().join("Source.md");
        let destination = directory.path().join("Destination.md");
        fs::write(&source, "original").unwrap();
        fs::write(&destination, "outside edit").unwrap();

        assert_eq!(
            move_file(&source, &destination).unwrap_err(),
            "A file or folder with that name already exists."
        );
        assert_eq!(fs::read_to_string(&source).unwrap(), "original");
        assert_eq!(fs::read_to_string(&destination).unwrap(), "outside edit");
        assert_eq!(fs::read_dir(directory.path()).unwrap().count(), 2);
    }

    #[test]
    fn concurrent_moves_to_the_same_destination_preserve_both_files() {
        let directory = tempfile::tempdir().unwrap();
        let first = directory.path().join("First.md");
        let second = directory.path().join("Second.md");
        let destination = directory.path().join("Destination.md");
        fs::write(&first, "first").unwrap();
        fs::write(&second, "second").unwrap();

        let start = std::sync::Barrier::new(2);
        let run = |source: &Path| {
            start.wait();
            move_file(source, &destination).is_ok()
        };
        let (first_moved, second_moved) = std::thread::scope(|threads| {
            let first = threads.spawn(|| run(&first));
            let second = threads.spawn(|| run(&second));
            (first.join().unwrap(), second.join().unwrap())
        });
        assert_ne!(first_moved, second_moved);
        let (winner, winner_text, loser, loser_text) = if first_moved {
            (&first, "first", &second, "second")
        } else {
            (&second, "second", &first, "first")
        };
        assert!(!winner.exists());
        assert_eq!(fs::read_to_string(&destination).unwrap(), winner_text);
        assert_eq!(fs::read_to_string(loser).unwrap(), loser_text);
        assert_eq!(fs::read_dir(directory.path()).unwrap().count(), 2);
    }

    #[test]
    fn moves_a_note_when_only_the_case_changes() {
        let directory = tempfile::tempdir().unwrap();
        let parent = fs::canonicalize(directory.path()).unwrap();
        let source = parent.join("note.md");
        let destination = parent.join("Note.md");
        fs::write(&source, "original").unwrap();

        move_file(&source, &destination).unwrap();
        let mut entries = fs::read_dir(directory.path()).unwrap();
        assert_eq!(entries.next().unwrap().unwrap().file_name(), "Note.md");
        assert!(entries.next().is_none());
        assert_eq!(fs::read_to_string(&destination).unwrap(), "original");
    }
}
