use crate::note_save::{read_note, save_text, NoteSaveError};
use std::{
    collections::{HashMap, VecDeque},
    ffi::OsStr,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{Emitter, Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

const LIMIT: u64 = 2 * 1024 * 1024;
const EVENT: &str = "loose-file-requested";

#[derive(Default)]
struct WindowFiles {
    pending: VecDeque<PathBuf>,
    open: Option<PathBuf>,
}

#[derive(Default)]
pub struct LooseFiles(Mutex<HashMap<String, WindowFiles>>);

impl LooseFiles {
    pub fn from_arguments() -> Self {
        let state = Self::default();
        if let Ok(cwd) = std::env::current_dir() {
            let args: Vec<_> = std::env::args_os().skip(1).collect();
            if let Some(path) = launch_path(&args, &cwd) {
                state.queue("main", path);
            }
        }
        state
    }

    fn queue(&self, window: &str, path: PathBuf) {
        let mut files = self.0.lock().unwrap();
        let pending = &mut files.entry(window.into()).or_default().pending;
        if pending.len() == 16 {
            pending.pop_front();
        }
        pending.push_back(path);
    }

    pub fn close_window(&self, label: &str) {
        self.0.lock().unwrap().remove(label);
    }
}

fn markdown_file(path: &Path) -> Option<bool> {
    let extension = path.extension()?;
    if extension.eq_ignore_ascii_case("md") || extension.eq_ignore_ascii_case("markdown") {
        Some(true)
    } else if extension.eq_ignore_ascii_case("txt") {
        Some(false)
    } else {
        None
    }
}

pub fn launch_path(args: &[impl AsRef<OsStr>], cwd: &Path) -> Option<PathBuf> {
    let mut args = args.iter().map(AsRef::as_ref).peekable();
    while args
        .next_if(|arg| *arg == "--portable" || *arg == "--safe-mode")
        .is_some()
    {}
    let literal = args.next_if(|arg| *arg == "--").is_some();
    let arg = args.next()?;
    let text = arg.to_string_lossy();
    if args.next().is_some() || (!literal && text.starts_with('-')) {
        return None;
    }
    let path = if text.contains("://") {
        let url = reqwest::Url::parse(&text).ok()?;
        if url.scheme() != "file" || url.query().is_some() || url.fragment().is_some() {
            return None;
        }
        url.to_file_path().ok()?
    } else {
        cwd.join(arg)
    };
    (path.is_absolute() && markdown_file(&path).is_some()).then_some(path)
}

pub fn queue_launch(window: &WebviewWindow, path: PathBuf) {
    if path.is_absolute() && markdown_file(&path).is_some() {
        window.state::<LooseFiles>().queue(window.label(), path);
        crate::tray::restore(window);
        let _ = window.emit_to(window.label(), EVENT, ());
    }
}

#[derive(serde::Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum LooseFileRequest {
    Pick { title: String, filter: String },
    Launch,
    Reload,
    Close,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launch_accepts_a_loose_file_without_treating_other_launch_args_as_paths() {
        let cwd = std::env::current_dir().unwrap();
        let relative = "Project notes/Résumé.MARKDOWN";
        assert_eq!(
            launch_path(&["--portable", relative], &cwd),
            Some(cwd.join(relative))
        );
        let url = reqwest::Url::from_file_path(cwd.join(relative)).unwrap();
        assert_eq!(launch_path(&[url.as_str()], &cwd), Some(cwd.join(relative)));
        assert_eq!(
            launch_path(&["--", "-draft.txt"], &cwd),
            Some(cwd.join("-draft.txt"))
        );
        assert_eq!(launch_path(&["--capture", "--to=Inbox.md"], &cwd), None);
        assert_eq!(launch_path(&["--draft.txt"], &cwd), None);
        assert_eq!(launch_path(&["https://example.org/note.md"], &cwd), None);
        assert_eq!(launch_path(&["image.jpg"], &cwd), None);
    }

    #[test]
    fn opens_only_supported_regular_utf8_files_within_the_limit() {
        let dir = tempfile::tempdir().unwrap();
        let note = dir.path().join("README.md");
        let text = "\u{feff}# Title\r\n";
        std::fs::write(&note, text).unwrap();
        let (opened, path) = readable_file(&note).unwrap();
        assert!(opened.markdown);
        assert_eq!(opened.text, text);
        assert_eq!(path, dunce::canonicalize(&note).unwrap());

        let binary = dir.path().join("binary.txt");
        std::fs::write(&binary, [0xff]).unwrap();
        assert!(readable_file(&binary).is_err());
        let large = dir.path().join("large.txt");
        let large_file = std::fs::File::create(&large).unwrap();
        large_file.set_len(LIMIT + 1).unwrap();
        assert!(readable_file(&large).is_err());
        let folder = dir.path().join("folder.md");
        std::fs::create_dir(&folder).unwrap();
        assert!(readable_file(&folder).is_err());
    }
}

#[derive(serde::Serialize)]
pub struct LooseFile {
    path: String,
    name: String,
    markdown: bool,
    text: String,
}

fn readable_file(path: &Path) -> Result<(LooseFile, PathBuf), String> {
    let unsupported = "Choose a UTF-8 Markdown or plain-text file.";
    let markdown = markdown_file(path).ok_or(unsupported)?;
    let name = path.file_name().ok_or(unsupported)?;
    // Keep the selected filename, without following a symlink or opening a Windows alternate stream.
    if !path.is_absolute() || (cfg!(windows) && name.to_string_lossy().contains(':')) {
        return Err(unsupported.into());
    }
    let path = dunce::canonicalize(path.parent().ok_or(unsupported)?)
        .map_err(|error| error.to_string())?
        .join(name);
    let (text, _) = read_note(&path, Some(LIMIT)).map_err(|error| error.to_string())?;
    if text.contains('\0') {
        return Err(unsupported.into());
    }
    let file = LooseFile {
        path: path.to_string_lossy().into_owned(),
        name: name.to_string_lossy().into_owned(),
        markdown,
        text,
    };
    Ok((file, path))
}

#[tauri::command]
pub async fn loose_file(
    window: WebviewWindow,
    request: LooseFileRequest,
) -> Result<Option<LooseFile>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = window.state::<LooseFiles>();
        let label = window.label();
        let path = match request {
            LooseFileRequest::Pick { title, filter } => window
                .dialog()
                .file()
                .set_parent(&window)
                .set_title(title)
                .add_filter(filter, &["md", "markdown", "txt"])
                .blocking_pick_file()
                .map(|file| file.into_path().map_err(|error| error.to_string()))
                .transpose()?,
            LooseFileRequest::Launch => state
                .0
                .lock()
                .unwrap()
                .get_mut(label)
                .and_then(|files| files.pending.pop_front()),
            LooseFileRequest::Reload => state
                .0
                .lock()
                .unwrap()
                .get(label)
                .and_then(|files| files.open.clone()),
            LooseFileRequest::Close => {
                if let Some(files) = state.0.lock().unwrap().get_mut(label) {
                    files.open = None;
                }
                return Ok(None);
            }
        };
        let Some(path) = path else { return Ok(None) };
        let (file, path) = readable_file(&path)?;
        state
            .0
            .lock()
            .unwrap()
            .entry(label.into())
            .or_default()
            .open = Some(path);
        Ok(Some(file))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn save_loose_file(
    window: WebviewWindow,
    previous: String,
    text: String,
) -> Result<bool, NoteSaveError> {
    if previous.len() as u64 > LIMIT || text.len() as u64 > LIMIT || text.contains('\0') {
        return Err("Loose files must be UTF-8 text up to 2 MiB."
            .to_owned()
            .into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let state = window.state::<LooseFiles>();
        let path = state
            .0
            .lock()
            .unwrap()
            .get(window.label())
            .and_then(|files| files.open.clone())
            .ok_or_else(|| "Open the loose file first.".to_owned())?;
        save_text(&path, &previous, &text, Some(LIMIT), || {}).map(|outside| outside.is_none())
    })
    .await
    .map_err(|error| error.to_string())?
}
