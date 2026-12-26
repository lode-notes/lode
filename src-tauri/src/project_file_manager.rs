use crate::project_folders::remembered_project_directory;
use std::path::{Path, PathBuf};
use tauri_plugin_fs::FsExt;
use tauri_plugin_opener::OpenerExt;

fn project_item(
    root: &Path,
    file: Option<&Path>,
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
    let Some(file) = file else { return Ok(root) };
    if !file.is_absolute() || !is_allowed(file) {
        return Err(outside.into());
    }
    let file = dunce::canonicalize(file).map_err(|error| error.to_string())?;
    if !file.starts_with(&root) || !file.is_file() || !is_allowed(&file) {
        return Err(outside.into());
    }
    Ok(file)
}

#[tauri::command]
pub async fn show_project_in_file_manager(
    window: tauri::WebviewWindow,
    root: String,
    file: Option<String>,
) -> Result<(), String> {
    let scope = window.fs_scope();
    let root = Path::new(&root);
    let path = match project_item(root, file.as_deref().map(Path::new), |path| scope.is_allowed(path)) {
        Err(_) if file.is_none() => remembered_project_directory(&window, root)?,
        result => result?,
    };
    let opener = window.opener();
    if file.is_some() {
        opener.reveal_item_in_dir(path)
    } else {
        opener.open_path(path.to_string_lossy(), None::<&str>)
    }
    .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn project_item_checks_file_type_scope_and_project_boundary() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().join("Project");
        let sibling = directory.path().join("Project backups");
        std::fs::create_dir(&root).unwrap();
        std::fs::create_dir(&sibling).unwrap();
        let note = root.join("Note.md");
        let other = sibling.join("Note.md");
        std::fs::write(&note, "note").unwrap();
        std::fs::write(&other, "outside").unwrap();

        assert_eq!(
            project_item(&root, None, |_| true).unwrap(),
            dunce::canonicalize(&root).unwrap()
        );
        assert_eq!(
            project_item(&root, Some(&note), |_| true).unwrap(),
            dunce::canonicalize(&note).unwrap()
        );
        assert!(project_item(&root, Some(&other), |_| true).is_err());
        assert!(project_item(&root, Some(&root), |_| true).is_err());
        assert!(project_item(&root, Some(&note), |path| path == root).is_err());
    }
}
