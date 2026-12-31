use crate::project_folders::remembered_project_directory;
use std::path::{Path, PathBuf};
use tauri_plugin_fs::FsExt;
use tauri_plugin_opener::OpenerExt;

fn project_item(
    root: &Path,
    item: Option<&Path>,
    is_folder: bool,
    is_allowed: impl Fn(&Path) -> bool,
) -> Result<PathBuf, String> {
    let outside = "Select a file or folder inside the open project.";
    if !root.is_absolute() || !is_allowed(root) {
        return Err(outside.into());
    }
    let root = dunce::canonicalize(root).map_err(|error| error.to_string())?;
    if !root.is_dir() || !is_allowed(&root) {
        return Err(outside.into());
    }
    let Some(item) = item else { return Ok(root) };
    if !item.is_absolute() || !is_allowed(item) {
        return Err(outside.into());
    }
    let item = dunce::canonicalize(item).map_err(|error| error.to_string())?;
    let matches_kind = if is_folder {
        item.is_dir()
    } else {
        item.is_file()
    };
    if item == root || !item.starts_with(&root) || !matches_kind || !is_allowed(&item) {
        return Err(outside.into());
    }
    Ok(item)
}

#[tauri::command]
pub async fn show_project_in_file_manager(
    window: tauri::WebviewWindow,
    root: String,
    file: Option<String>,
    is_folder: Option<bool>,
) -> Result<(), String> {
    let scope = window.fs_scope();
    let root = Path::new(&root);
    let is_folder = is_folder.unwrap_or(false);
    let path = match project_item(root, file.as_deref().map(Path::new), is_folder, |path| {
        scope.is_allowed(path)
    }) {
        Err(_) if file.is_none() => remembered_project_directory(&window, root)?,
        result => result?,
    };
    let opener = window.opener();
    if file.is_some() && !is_folder {
        opener.reveal_item_in_dir(path)
    } else {
        opener.open_path(path.to_string_lossy(), None::<&str>)
    }
    .map_err(|error| error.to_string())
}

fn supported_attachment(path: &Path) -> bool {
    const EXTENSIONS: &str = include_str!("../../src/lib/external-attachment-extensions.txt");
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            EXTENSIONS
                .split_ascii_whitespace()
                .any(|supported| extension.eq_ignore_ascii_case(supported))
        })
}

#[tauri::command]
pub async fn open_project_attachment(
    window: tauri::WebviewWindow,
    root: String,
    file: String,
    choose_app: bool,
) -> Result<(), String> {
    let scope = window.fs_scope();
    let original = Path::new(&file);
    let path = project_item(Path::new(&root), Some(original), false, |path| {
        scope.is_allowed(path)
    })?;
    if !supported_attachment(original) || !supported_attachment(&path) {
        return Err("Select a supported project attachment.".into());
    }
    if choose_app {
        #[cfg(windows)]
        return open_with(&window, path).await;
        #[cfg(not(windows))]
        return Err("The app picker is available on Windows.".into());
    }
    window
        .opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|error| error.to_string())
}

#[cfg(windows)]
async fn open_with(window: &tauri::WebviewWindow, path: PathBuf) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::Win32::Foundation::{ERROR_CANCELLED, HWND};
    use windows::Win32::UI::Shell::{OAIF_EXEC, OPENASINFO, SHOpenWithDialog};
    use windows::core::PCWSTR;

    let (sender, mut receiver) = tauri::async_runtime::channel(1);
    let parent = window.clone();
    window
        .run_on_main_thread(move || {
            let result = parent.hwnd().map_err(|error| error.to_string()).and_then(|hwnd| {
                let name: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
                let info = OPENASINFO {
                    pcszFile: PCWSTR(name.as_ptr()),
                    oaifInFlags: OAIF_EXEC,
                    ..Default::default()
                };
                // The path stays alive for the duration of the native dialog call.
                match unsafe { SHOpenWithDialog(Some(HWND(hwnd.0)), &info) } {
                    Err(error) if error.code() != ERROR_CANCELLED.to_hresult() => {
                        Err(error.to_string())
                    }
                    _ => Ok(()),
                }
            });
            let _ = sender.try_send(result);
        })
        .map_err(|error| error.to_string())?;
    receiver
        .recv()
        .await
        .ok_or("The app picker closed unexpectedly.")?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn project_item_checks_file_type_scope_and_project_boundary() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().join("Project");
        let sibling = directory.path().join("Project backups");
        let folder = root.join("Notes");
        std::fs::create_dir(&root).unwrap();
        std::fs::create_dir(&sibling).unwrap();
        std::fs::create_dir(&folder).unwrap();
        let note = root.join("Note.md");
        let other = sibling.join("Note.md");
        std::fs::write(&note, "note").unwrap();
        std::fs::write(&other, "outside").unwrap();

        assert_eq!(
            project_item(&root, None, false, |_| true).unwrap(),
            dunce::canonicalize(&root).unwrap()
        );
        assert_eq!(
            project_item(&root, Some(&note), false, |_| true).unwrap(),
            dunce::canonicalize(&note).unwrap()
        );
        assert_eq!(
            project_item(&root, Some(&folder), true, |_| true).unwrap(),
            dunce::canonicalize(&folder).unwrap()
        );
        assert!(project_item(&root, Some(&other), false, |_| true).is_err());
        assert!(project_item(&root, Some(&sibling), true, |_| true).is_err());
        assert!(project_item(&root, Some(&root), true, |_| true).is_err());
        assert!(project_item(&root, Some(&folder), false, |_| true).is_err());
        assert!(project_item(&root, Some(&note), true, |_| true).is_err());
        assert!(project_item(&root, Some(&note), false, |path| path == root).is_err());
    }

    #[test]
    fn external_attachment_types_exclude_programs_shortcuts_and_scripts() {
        for file in ["Résumé final.DOCX", "diagram.png", "report.pdf", "track.mp3", "data.csv"] {
            assert!(supported_attachment(Path::new(file)), "{file}");
        }
        for file in [
            "report.pdf.exe",
            "setup.msi",
            "link.lnk",
            "site.url",
            "app.desktop",
            "run.sh",
            "script.js",
            "README",
        ] {
            assert!(!supported_attachment(Path::new(file)), "{file}");
        }
    }
}
