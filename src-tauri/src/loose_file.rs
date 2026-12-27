use crate::note_save::{open_regular_file, save_text, NoteSaveError};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use std::{
    collections::{HashMap, VecDeque},
    ffi::OsStr,
    io::Read,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{Emitter, Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

const TEXT_LIMIT: u64 = 2 * 1024 * 1024;
const IMAGE_LIMIT: u64 = 16 * 1024 * 1024;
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

fn extension(path: &Path) -> String {
    path.extension()
        .and_then(OsStr::to_str)
        .unwrap_or_default()
        .to_ascii_lowercase()
}

fn is_markdown(extension: &str) -> bool {
    matches!(extension, "md" | "markdown")
}

fn is_editable_text(extension: &str) -> bool {
    is_markdown(extension)
        || matches!(
            extension,
            "txt" | "csv" | "tsv" | "json" | "yaml" | "yml" | "log" | "ini" | "toml"
        )
}

// Keep the loose-file preview allowlist aligned with text-preview.ts.
fn is_text(extension: &str) -> bool {
    is_editable_text(extension)
        || matches!(
            extension,
            "text" | "properties" | "cfg" | "conf" | "xml" | "html" | "htm" | "xhtml"
                | "css" | "js" | "mjs" | "cjs" | "jsx" | "ts" | "mts" | "cts" | "tsx"
                | "py" | "rs" | "sh" | "bash" | "zsh" | "sql" | "c" | "h" | "cpp" | "cc"
                | "hpp" | "java" | "cs" | "go" | "rb"
        )
}

fn image(extension: &str) -> Option<&'static str> {
    match extension {
        "jpg" | "jpeg" => Some("image/jpeg"),
        "png" => Some("image/png"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        _ => None,
    }
}

fn can_preview(path: &Path) -> bool {
    let extension = extension(path);
    is_text(&extension) || image(&extension).is_some()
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
    (path.is_absolute() && can_preview(&path)).then_some(path)
}

pub fn queue_launch(window: &WebviewWindow, path: PathBuf) {
    if path.is_absolute() && can_preview(&path) {
        window.state::<LooseFiles>().queue(window.label(), path);
        crate::tray::restore(window);
        let _ = window.emit_to(window.label(), EVENT, ());
    }
}

#[derive(serde::Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum LooseFileRequest {
    Pick { title: String },
    Launch,
    Reload,
    Close,
    OpenDefault,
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
        assert_eq!(
            launch_path(&["image.jpg"], &cwd),
            Some(cwd.join("image.jpg"))
        );
        assert_eq!(launch_path(&["installer.exe"], &cwd), None);
    }

    #[test]
    fn opens_only_supported_regular_utf8_files_within_the_limit() {
        let dir = tempfile::tempdir().unwrap();
        let note = dir.path().join("README.md");
        let text = "\u{feff}# Title\r\n";
        std::fs::write(&note, text).unwrap();
        let (opened, path) = readable_file(&note).unwrap();
        assert!(matches!(opened.preview, Preview::Markdown { text: actual } if actual == text));
        assert_eq!(path, dunce::canonicalize(&note).unwrap());

        let source = dir.path().join("main.RS");
        std::fs::write(&source, "fn main() {}").unwrap();
        assert!(matches!(
            readable_file(&source).unwrap().0.preview,
            Preview::Text { text } if text == "fn main() {}"
        ));
        assert!(!is_editable_text(&extension(&source)));

        let binary = dir.path().join("binary.txt");
        std::fs::write(&binary, [0xff]).unwrap();
        assert!(matches!(
            readable_file(&binary).unwrap().0.preview,
            Preview::External
        ));
        let large = dir.path().join("large.txt");
        let large_file = std::fs::File::create(&large).unwrap();
        large_file.set_len(TEXT_LIMIT + 1).unwrap();
        assert!(matches!(
            readable_file(&large).unwrap().0.preview,
            Preview::External
        ));
        let folder = dir.path().join("folder.md");
        std::fs::create_dir(&folder).unwrap();
        assert!(readable_file(&folder).is_err());
    }

    #[test]
    fn previews_raster_images_and_leaves_other_files_for_the_default_app() {
        let dir = tempfile::tempdir().unwrap();
        let png = dir.path().join("Image.PNG");
        std::fs::write(&png, b"\x89PNG\r\n\x1a\n").unwrap();
        assert!(matches!(
            readable_file(&png).unwrap().0.preview,
            Preview::Image { url } if url.starts_with("data:image/png;base64,")
        ));
        let renamed = dir.path().join("Renamed.jpg");
        std::fs::write(&renamed, "<svg></svg>").unwrap();
        assert!(matches!(
            readable_file(&renamed).unwrap().0.preview,
            Preview::External
        ));
        let pdf = dir.path().join("Report.pdf");
        std::fs::write(&pdf, "%PDF").unwrap();
        assert!(matches!(
            readable_file(&pdf).unwrap().0.preview,
            Preview::External
        ));
    }
}

#[derive(serde::Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum Preview {
    Markdown { text: String },
    Text { text: String },
    Image { url: String },
    External,
}

#[derive(serde::Serialize)]
pub struct LooseFile {
    path: String,
    name: String,
    #[serde(flatten)]
    preview: Preview,
}

fn regular_path(path: &Path) -> Result<PathBuf, String> {
    let unsupported = "Choose a regular local file.";
    let name = path.file_name().ok_or(unsupported)?;
    // Keep the selected filename, without following a symlink or opening a Windows alternate stream.
    if !path.is_absolute() || (cfg!(windows) && name.to_string_lossy().contains(':')) {
        return Err(unsupported.into());
    }
    let path = dunce::canonicalize(path.parent().ok_or(unsupported)?)
        .map_err(|error| error.to_string())?
        .join(name);
    if !std::fs::symlink_metadata(&path)
        .map_err(|error| error.to_string())?
        .is_file()
    {
        return Err(unsupported.into());
    }
    Ok(path)
}

fn matching_image(mime: &str, bytes: &[u8]) -> bool {
    match mime {
        "image/jpeg" => bytes.starts_with(b"\xff\xd8\xff"),
        "image/png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "image/webp" => bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"),
        "image/gif" => bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a"),
        _ => false,
    }
}

fn preview_file(path: &Path) -> Option<Preview> {
    let extension = extension(path);
    let mime = image(&extension);
    let limit = if mime.is_some() {
        IMAGE_LIMIT
    } else if is_text(&extension) {
        TEXT_LIMIT
    } else {
        return None;
    };
    let (file, metadata) = open_regular_file(path).ok()?;
    if metadata.len() > limit {
        return None;
    }
    let mut bytes = Vec::new();
    if file.take(limit + 1).read_to_end(&mut bytes).ok()? as u64 > limit {
        return None;
    }
    if let Some(mime) = mime {
        return matching_image(mime, &bytes).then(|| Preview::Image {
            url: format!("data:{mime};base64,{}", STANDARD.encode(bytes)),
        });
    }
    let text = String::from_utf8(bytes).ok()?;
    if text.contains('\0') {
        return None;
    }
    Some(if is_markdown(&extension) {
        Preview::Markdown { text }
    } else {
        Preview::Text { text }
    })
}

fn readable_file(path: &Path) -> Result<(LooseFile, PathBuf), String> {
    let path = regular_path(path)?;
    let file = LooseFile {
        path: path.to_string_lossy().into_owned(),
        name: path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned(),
        preview: preview_file(&path).unwrap_or(Preview::External),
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
            LooseFileRequest::Pick { title } => window
                .dialog()
                .file()
                .set_parent(&window)
                .set_title(title)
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
            LooseFileRequest::OpenDefault => {
                let path = state
                    .0
                    .lock()
                    .unwrap()
                    .get(label)
                    .and_then(|files| files.open.clone())
                    .ok_or("Select a file first.")?;
                let current = regular_path(&path)?;
                if current != path {
                    return Err("The selected file moved. Open it again.".into());
                }
                tauri_plugin_opener::open_path(&current, None::<&str>)
                    .map_err(|error| error.to_string())?;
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
    if previous.len() as u64 > TEXT_LIMIT || text.len() as u64 > TEXT_LIMIT || text.contains('\0') {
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
        if !is_editable_text(&extension(&path)) {
            return Err("This file cannot be edited in Lode.".to_owned().into());
        }
        save_text(&path, &previous, &text, Some(TEXT_LIMIT), || {}).map(|outside| outside.is_none())
    })
    .await
    .map_err(|error| error.to_string())?
}
