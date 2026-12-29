use crate::project_archive::{self, portable_name};
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File},
    io::{self, Read, Seek, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::{FsExt, OpenOptions};

type Result<T> = std::result::Result<T, String>;
static PROJECT_CHANGES: Mutex<()> = Mutex::new(());
static ZIP_PREVIEW: Mutex<Option<File>> = Mutex::new(None);
const ZIP_LIMIT: u64 = 512 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ProjectAction {
    List,
    Open { name: String },
    Create { name: String },
    Import { name: String },
    PreviewZip,
    CloseZipPreview,
    RestoreZip { name: String },
    Export { name: String },
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum ProjectResult {
    List(Vec<String>),
    Value(Option<String>),
    Preview { paths: Vec<String> },
}

fn error(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn projects(app: &AppHandle) -> Result<PathBuf> {
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(error)?
        .join("Projects");
    fs::create_dir_all(&root).map_err(error)?;
    if fs::symlink_metadata(&root).map_err(error)?.is_symlink() {
        return Err("The local projects folder is unavailable.".into());
    }
    Ok(root)
}

fn project_path(root: &Path, name: &str) -> Result<PathBuf> {
    if !portable_name(name) || name.starts_with('.') || name.len() > 160 {
        return Err("Enter a project name without leading dots or special filename characters (up to 160 UTF-8 bytes).".into());
    }
    Ok(root.join(name))
}

fn existing(root: &Path, name: &str) -> Result<PathBuf> {
    let path = project_path(root, name)?;
    if !fs::symlink_metadata(&path).is_ok_and(|data| data.is_dir()) {
        return Err("This project is no longer available on this device.".into());
    }
    Ok(path)
}

fn ensure_available(root: &Path, name: &str) -> Result<()> {
    let key = name.to_lowercase();
    for entry in fs::read_dir(root).map_err(error)? {
        if entry
            .map_err(error)?
            .file_name()
            .to_string_lossy()
            .to_lowercase()
            == key
        {
            return Err("A project with that name already exists.".into());
        }
    }
    Ok(())
}

fn grant(app: &AppHandle, path: &Path) -> Result<String> {
    app.fs_scope().allow_directory(path, true).map_err(error)?;
    path.to_str()
        .map(str::to_owned)
        .ok_or_else(|| "Invalid project folder.".into())
}

pub(crate) fn stage_recovery(app: &AppHandle, name: &str) -> Result<tempfile::TempDir> {
    let root = projects(app)?;
    project_path(&root, name)?;
    ensure_available(&root, name)?;
    tempfile::Builder::new().prefix(".recovery-").tempdir_in(root).map_err(error)
}

pub(crate) fn finish_recovery(app: &AppHandle, name: &str, staging: tempfile::TempDir) -> Result<String> {
    let root = projects(app)?;
    let path = project_path(&root, name)?;
    let _lock = PROJECT_CHANGES.lock().map_err(error)?;
    ensure_available(&root, name)?;
    fs::rename(staging.path(), &path).map_err(error)?;
    grant(app, &path)
}

#[tauri::command]
pub async fn mobile_projects(
    app: AppHandle,
    action: ProjectAction,
    zip_filter: Option<String>,
) -> Result<ProjectResult> {
    tauri::async_runtime::spawn_blocking(move || run_projects(&app, action, zip_filter.as_deref()))
        .await
        .map_err(error)?
}

fn pick_project_zip(app: &AppHandle, root: &Path, zip_filter: Option<&str>) -> Result<Option<File>> {
    let Some(picked) = app
        .dialog()
        .file()
        .add_filter(zip_filter.unwrap_or("ZIP archive"), &["zip"])
        .blocking_pick_file()
    else {
        return Ok(None);
    };
    // Android document providers can return a non-seekable descriptor.
    let mut zip = tempfile::tempfile_in(root).map_err(error)?;
    let mut options = OpenOptions::new();
    options.read(true);
    let file = app.fs().open(picked.clone(), options).map_err(error)?;
    let copied = io::copy(&mut file.take(ZIP_LIMIT + 1), &mut zip);
    #[cfg(target_os = "ios")]
    let _ = app.fs().stop_accessing_security_scoped_resource(picked);
    if copied.map_err(error)? > ZIP_LIMIT {
        return Err("The ZIP exceeds 512 MiB.".into());
    }
    zip.rewind().map_err(error)?;
    Ok(Some(zip))
}

fn restore_zip(app: &AppHandle, name: &str, zip: &mut File) -> Result<String> {
    let staging = stage_recovery(app, name)?;
    zip.rewind().map_err(error)?;
    project_archive::unpack(zip, staging.path()).map_err(error)?;
    finish_recovery(app, name, staging)
}

fn run_projects(
    app: &AppHandle,
    action: ProjectAction,
    zip_filter: Option<&str>,
) -> Result<ProjectResult> {
    let root = projects(app)?;
    let value = match action {
        ProjectAction::List => {
            let mut names = Vec::new();
            for entry in fs::read_dir(&root).map_err(error)? {
                let entry = entry.map_err(error)?;
                if let Ok(name) = entry.file_name().into_string() {
                    if project_path(&root, &name).is_ok()
                        && entry.file_type().map_err(error)?.is_dir()
                    {
                        names.push(name);
                    }
                }
            }
            names.sort_by_key(|name| name.to_lowercase());
            return Ok(ProjectResult::List(names));
        }
        ProjectAction::Open { name } => Some(grant(app, &existing(&root, &name)?)?),
        ProjectAction::Create { name } => {
            let path = project_path(&root, &name)?;
            let _lock = PROJECT_CHANGES.lock().map_err(error)?;
            ensure_available(&root, &name)?;
            fs::create_dir(&path).map_err(error)?;
            Some(grant(app, &path)?)
        }
        ProjectAction::Import { name } => {
            project_path(&root, &name)?;
            ensure_available(&root, &name)?;
            let Some(mut zip) = pick_project_zip(app, &root, zip_filter)? else {
                return Ok(ProjectResult::Value(None));
            };
            Some(restore_zip(app, &name, &mut zip)?)
        }
        ProjectAction::PreviewZip => {
            let Some(mut zip) = pick_project_zip(app, &root, zip_filter)? else {
                return Ok(ProjectResult::Value(None));
            };
            let paths = project_archive::inspect(&mut zip, None).map_err(error)?;
            *ZIP_PREVIEW.lock().map_err(error)? = Some(zip);
            return Ok(ProjectResult::Preview { paths });
        }
        ProjectAction::CloseZipPreview => {
            *ZIP_PREVIEW.lock().map_err(error)? = None;
            None
        }
        ProjectAction::RestoreZip { name } => {
            let mut preview = ZIP_PREVIEW.lock().map_err(error)?;
            let zip = preview.as_mut().ok_or("Open a ZIP preview first.")?;
            let result = restore_zip(app, &name, zip)?;
            *preview = None;
            Some(result)
        }
        ProjectAction::Export { name } => {
            project_path(&root, &name)?;
            let app_data = root
                .parent()
                .ok_or("The local projects folder is unavailable.")?;
            let app_data =
                cap_std::fs::Dir::open_ambient_dir(app_data, cap_std::ambient_authority())
                    .map_err(error)?;
            let projects =
                project_archive::open_directory(&app_data, Path::new("Projects")).map_err(error)?;
            let project =
                project_archive::open_directory(&projects, Path::new(&name)).map_err(error)?;
            let mut zip = tempfile::tempfile_in(&root).map_err(error)?;
            project_archive::pack(project, &mut zip, |_| Ok(true)).map_err(error)?;
            if zip.metadata().map_err(error)?.len() > ZIP_LIMIT {
                return Err("The ZIP exceeds 512 MiB.".into());
            }
            zip.rewind().map_err(error)?;
            save_copy(app, &format!("{name}.zip"), zip)?
        }
    };
    Ok(ProjectResult::Value(value))
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ExportSource {
    Text {
        name: String,
        text: String,
    },
    Attachment {
        project: String,
        path: String,
    },
    Archive {
        project: String,
        name: String,
        files: Vec<(String, String)>,
        attachments: Vec<(String, String)>,
    },
}

#[tauri::command]
pub async fn mobile_export(app: AppHandle, source: ExportSource) -> Result<Option<String>> {
    tauri::async_runtime::spawn_blocking(move || match source {
        ExportSource::Text { name, text } => {
            if !portable_name(&name) || text.len() > 64 * 1024 * 1024 {
                return Err("Invalid filename or export exceeds 64 MiB.".into());
            }
            save_copy(&app, &name, text.as_bytes())
        }
        ExportSource::Attachment { project, path } => {
            let root = existing(&projects(&app)?, &project)?;
            let file = open_attachment(&app, &root, &path)?;
            save_copy(&app, path.rsplit('/').next().unwrap_or_default(), file)
        }
        ExportSource::Archive { project, name, files, attachments } => {
            if !portable_name(&name) || !name.ends_with(".zip") {
                return Err("Choose a valid ZIP filename.".into());
            }
            let directory = projects(&app)?;
            let root = existing(&directory, &project)?;
            if !app.fs_scope().is_allowed(&root) {
                return Err("Open the project before exporting an archive.".into());
            }
            let mut zip = tempfile::tempfile_in(directory).map_err(error)?;
            crate::export_archive::pack(&mut zip, files, attachments, |path| {
                if path.split('/').any(|part| part.starts_with('.'))
                    || path.rsplit_once('.').is_some_and(|(_, extension)| extension.eq_ignore_ascii_case("md"))
                {
                    return Err("Choose an attachment from the open project.".into());
                }
                open_attachment(&app, &root, path)
            })?;
            zip.rewind().map_err(error)?;
            save_copy(&app, &name, zip)
        }
    })
    .await
    .map_err(error)?
}

fn open_attachment(app: &AppHandle, root: &Path, path: &str) -> Result<File> {
    let mut source = root.to_owned();
    let mut parts = path.split('/').peekable();
    while let Some(part) = parts.next() {
        if !portable_name(part) {
            return Err("Invalid attachment path.".into());
        }
        source.push(part);
        let kind = fs::symlink_metadata(&source).map_err(error)?.file_type();
        if parts.peek().is_some() && kind.is_dir() {
            continue;
        }
        if parts.peek().is_none() && kind.is_file() && app.fs_scope().is_allowed(&source) {
            return File::open(source).map_err(error);
        }
        break;
    }
    Err("Choose a regular attachment in the open project.".into())
}

#[cfg(target_os = "android")]
pub(crate) fn save_copy(app: &AppHandle, name: &str, mut source: impl Read) -> Result<Option<String>> {
    let mut picker = app.dialog().file().set_file_name(name);
    if let Some((_, extension)) = name.rsplit_once('.') {
        picker = picker.add_filter("Export", &[extension]);
    }
    let Some(destination) = picker.blocking_save_file() else {
        return Ok(None);
    };
    let mut options = OpenOptions::new();
    options.write(true).truncate(true);
    let mut file = app.fs().open(destination, options).map_err(error)?;
    io::copy(&mut source, &mut file).map_err(error)?;
    file.flush().map_err(error)?;
    Ok(Some(format!("Saved {name}.")))
}

#[cfg(target_os = "ios")]
pub(crate) fn save_copy(app: &AppHandle, name: &str, mut source: impl Read) -> Result<Option<String>> {
    let directory = app
        .path()
        .document_dir()
        .map_err(error)?
        .join("Lode Exports");
    fs::create_dir_all(&directory).map_err(error)?;
    let mut file = tempfile::NamedTempFile::new_in(&directory).map_err(error)?;
    io::copy(&mut source, &mut file).map_err(error)?;
    file.flush().map_err(error)?;
    let (stem, extension) = name
        .rsplit_once('.')
        .map_or((name, String::new()), |(stem, ext)| {
            (stem, format!(".{ext}"))
        });
    for copy in 1..=1000 {
        let candidate = if copy == 1 {
            name.to_string()
        } else {
            format!("{stem} ({copy}){extension}")
        };
        match file.persist_noclobber(directory.join(&candidate)) {
            Ok(_) => {
                return Ok(Some(format!(
                    "Saved {candidate} in Files → On My iPhone → Lode → Lode Exports."
                )))
            }
            Err(failure) if failure.error.kind() == io::ErrorKind::AlreadyExists => {
                file = failure.file
            }
            Err(failure) => return Err(error(failure.error)),
        }
    }
    Err("Too many copies with that filename in Lode Exports.".into())
}
