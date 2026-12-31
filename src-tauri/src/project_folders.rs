use std::{
    collections::BTreeMap,
    fs::{self, File},
    io,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{Manager, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_fs::FsExt;

static PROJECT_ACCESS: Mutex<()> = Mutex::new(());

type Approvals = BTreeMap<PathBuf, PathBuf>;

fn load_approvals(file: &Path) -> Result<Approvals, String> {
    match File::open(file) {
        Ok(file) => serde_json::from_reader(file).map_err(|error| error.to_string()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Approvals::new()),
        Err(error) => Err(error.to_string()),
    }
}

fn save_approval(file: &Path, root: &Path, canonical: &Path) -> Result<(), String> {
    let _lock = PROJECT_ACCESS.lock().map_err(|error| error.to_string())?;
    let mut approvals = load_approvals(file)?;
    if approvals.get(root).is_some_and(|saved| saved == canonical) {
        return Ok(());
    }
    approvals.insert(root.to_owned(), canonical.to_owned());
    let directory = file.parent().expect("project access file has a parent");
    fs::create_dir_all(directory).map_err(|error| error.to_string())?;
    let mut stage =
        tempfile::NamedTempFile::new_in(directory).map_err(|error| error.to_string())?;
    serde_json::to_writer(&mut stage, &approvals).map_err(|error| error.to_string())?;
    stage.persist(file).map_err(|error| error.to_string())?;
    Ok(())
}

fn project_directory(root: &Path) -> Result<PathBuf, String> {
    if root.is_absolute() {
        if let Ok(path) = dunce::canonicalize(root) {
            if path.is_dir() {
                return Ok(path);
            }
        }
    }
    Err("This project folder is unavailable. Use Open folder… if it has moved.".into())
}

fn approvals_directory(window: &WebviewWindow) -> Result<PathBuf, String> {
    window
        .path()
        .app_config_dir()
        .map(|directory| directory.join(".project-access"))
        .map_err(|error| error.to_string())
}

fn protected_approval_file(window: &WebviewWindow) -> Result<PathBuf, String> {
    let directory = approvals_directory(window)?;
    // Keep the native approval store outside the webview's file scope.
    window
        .fs_scope()
        .forbid_directory(&directory, true)
        .map_err(|error| error.to_string())?;
    Ok(directory.join("folders.json"))
}

pub(crate) fn remember_created_project(window: &WebviewWindow, root: &Path) -> Result<(), String> {
    let approvals = protected_approval_file(window)?;
    let canonical = project_directory(root)?;
    let scope = window.fs_scope();
    if scope.is_forbidden(root) || scope.is_forbidden(&canonical) {
        return Err("Lode cannot open this folder as a project.".into());
    }
    save_approval(&approvals, root, &canonical)?;
    scope
        .allow_directory(&canonical, true)
        .map_err(|error| error.to_string())
}

pub(crate) fn remembered_project_directory(
    window: &WebviewWindow,
    root: &Path,
) -> Result<PathBuf, String> {
    let canonical = project_directory(root)?;
    let approvals_dir = approvals_directory(window)?;
    let scope = window.fs_scope();
    if !scope.is_forbidden(root)
        && !scope.is_forbidden(&canonical)
        && load_approvals(&approvals_dir.join("folders.json"))?.get(root) == Some(&canonical)
    {
        return Ok(canonical);
    }
    Err("Open the project in Lode before showing it in the file manager.".into())
}

#[tauri::command]
pub async fn select_project_folder(
    window: WebviewWindow,
    recent: Option<String>,
    title: Option<String>,
    remembered_only: Option<bool>,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let remembered_only = remembered_only.unwrap_or(false);
        if remembered_only && recent.is_none() {
            return Ok(None);
        }
        let app = window.app_handle();
        let scope = app.fs_scope();
        let approvals = protected_approval_file(&window)?;
        let reopening = recent.is_some();
        let root = if let Some(recent) = recent {
            PathBuf::from(recent)
        } else {
            let picker = app
                .dialog()
                .file()
                .set_title(title.as_deref().unwrap_or("Open project"));
            #[cfg(any(windows, target_os = "macos"))]
            let picker = picker.set_parent(&window);
            let Some(folder) = picker.blocking_pick_folder() else {
                return Ok(None);
            };
            folder.simplified().into_path().map_err(|error| error.to_string())?
        };
        let canonical = project_directory(&root)?;
        if scope.is_forbidden(&canonical) {
            return Err("Lode cannot open this folder as a project.".into());
        }
        let root_string = root.to_str().ok_or("Invalid project folder.")?.to_owned();
        let approved = reopening && load_approvals(&approvals)?.get(&root) == Some(&canonical);
        // A startup restore must never prompt for new folder access.
        if remembered_only && !approved {
            return Ok(None);
        }
        if !approved {
            if reopening {
                let confirm = app
                    .dialog()
                    .message(format!(
                        "Allow Lode to open and edit this project folder and remember access?\n\n{}",
                        canonical.display()
                    ))
                    .title(title.unwrap_or_else(|| "Confirm project folder".into()))
                    .buttons(MessageDialogButtons::OkCancelCustom(
                        "Open project".into(),
                        "Cancel".into(),
                    ));
                #[cfg(any(windows, target_os = "macos"))]
                let confirm = confirm.parent(&window);
                if !confirm.blocking_show() {
                    return Ok(None);
                }
                if project_directory(&root)? != canonical {
                    return Err("The project folder changed. Choose it again.".into());
                }
            }
            save_approval(&approvals, &root, &canonical)?;
        }
        scope.allow_directory(&canonical, true).map_err(|error| error.to_string())?;
        Ok(Some(root_string))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saved_access_persists_for_each_confirmed_folder() {
        let workspace = tempfile::tempdir().unwrap();
        let approvals = workspace.path().join("profile").join("folders.json");
        let first = workspace.path().join("First");
        let second = workspace.path().join("Second");
        let unapproved = workspace.path().join("Unapproved");
        for directory in [&first, &second, &unapproved] {
            fs::create_dir(directory).unwrap();
        }
        assert!(load_approvals(&approvals).unwrap().is_empty());

        let first_directory = project_directory(&first).unwrap();
        let second_directory = project_directory(&second).unwrap();
        save_approval(&approvals, &first, &first_directory).unwrap();
        save_approval(&approvals, &second, &second_directory).unwrap();

        let saved = load_approvals(&approvals).unwrap();
        assert_eq!(saved.get(&first), Some(&first_directory));
        assert_eq!(saved.get(&second), Some(&second_directory));
        assert!(!saved.contains_key(&unapproved));
    }

    #[test]
    fn reopening_requires_an_existing_absolute_directory() {
        let workspace = tempfile::tempdir().unwrap();
        let file = workspace.path().join("note.md");
        File::create(&file).unwrap();

        for invalid in [Path::new("."), &workspace.path().join("Missing"), &file] {
            assert!(project_directory(invalid).is_err());
        }
    }
}
