use crate::note_save::{open_regular_file, save_text, NoteSaveError};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use std::{
    collections::{HashMap, VecDeque},
    ffi::OsStr,
    fs::File,
    io::Read,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{Emitter, Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

const TEXT_LIMIT: u64 = 2 * 1024 * 1024;
const IMAGE_LIMIT: u64 = 16 * 1024 * 1024;
const PDF_LIMIT: u64 = 100 * 1024 * 1024;
const DOCX_LIMIT: u64 = 25 * 1024 * 1024;
const EVENT: &str = "loose-file-requested";
const RECENT_LIMIT: usize = 24;

#[derive(Default)]
struct WindowFiles {
    pending: VecDeque<PathBuf>,
    open: Option<PathBuf>,
    project: Option<OpenProject>,
    #[cfg(windows)]
    dropped: Vec<PathBuf>,
    #[cfg(windows)]
    drop_id: u64,
}

struct OpenProject {
    root: PathBuf,
    name: String,
    canonical: Option<PathBuf>,
    tabs: Vec<String>,
    detached: bool,
}

#[derive(Default)]
pub struct LooseFiles(Mutex<HashMap<String, WindowFiles>>, Mutex<()>);

impl LooseFiles {
    pub fn from_arguments() -> (Self, Option<PathBuf>) {
        let state = Self::default();
        if let Ok(cwd) = std::env::current_dir() {
            let args: Vec<_> = std::env::args_os().skip(1).collect();
            if let Some(path) = launch_path(&args, &cwd) {
                if is_markdown(&extension(&path)) {
                    if let Ok(document) = regular_path(&path) {
                        return (state, Some(document));
                    }
                }
                state.queue("main", path);
            }
        }
        (state, None)
    }

    fn queue(&self, window: &str, path: PathBuf) {
        let mut files = self.0.lock().unwrap();
        let pending = &mut files.entry(window.into()).or_default().pending;
        if pending.len() == RECENT_LIMIT {
            pending.pop_front();
        }
        pending.push_back(path);
    }

    pub fn close_window(&self, label: &str) {
        self.0.lock().unwrap().remove(label);
    }

    #[cfg(windows)]
    pub fn record_drop(
        webview: &tauri::Webview,
        paths: &[PathBuf],
        position: &tauri::PhysicalPosition<f64>,
    ) {
        let paths: Vec<_> = paths
            .iter()
            .filter(|path| path.is_file())
            .take(RECENT_LIMIT)
            .cloned()
            .collect();
        if paths.is_empty() {
            return;
        }
        let state = webview.state::<Self>();
        let id = {
            let mut windows = state.0.lock().unwrap();
            let files = windows.entry(webview.label().into()).or_default();
            files.dropped = paths.to_vec();
            files.drop_id += 1;
            files.drop_id
        };
        let _ = webview.emit_to(
            tauri::EventTarget::webview_window(webview.label()),
            "lode-files-dropped",
            (id, paths, position),
        );
    }

    fn project_target(&self, path: &Path, current: &str) -> Option<(String, ProjectDocument)> {
        self.0
            .lock()
            .unwrap()
            .iter()
            .filter_map(|(label, files)| {
                let project = files.project.as_ref()?;
                let canonical = project.canonical.as_ref()?;
                let relative = path.strip_prefix(canonical).ok()?;
                let relative = relative.to_str()?.replace(std::path::MAIN_SEPARATOR, "/");
                if relative.split('/').any(|part| part.starts_with('.')) {
                    return None;
                }
                let open = project.tabs.iter().any(|tab| {
                    if cfg!(windows) {
                        tab.to_lowercase() == relative.to_lowercase()
                    } else {
                        tab == &relative
                    }
                });
                if project.detached && !open {
                    return None;
                }
                let priority = (open, canonical.components().count(), label == current);
                Some((
                    priority,
                    label.clone(),
                    ProjectDocument {
                        root: project.root.to_string_lossy().into_owned(),
                        relative,
                    },
                ))
            })
            .max_by(|a, b| a.0.cmp(&b.0).then_with(|| b.1.cmp(&a.1)))
            .map(|(_, label, document)| (label, document))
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

// Keep the loose-file text allowlist aligned with text-preview.ts.
fn is_text(extension: &str) -> bool {
    is_markdown(extension)
        || matches!(
            extension,
            "txt" | "csv" | "tsv" | "json" | "yaml" | "yml" | "log" | "ini" | "toml"
                | "text" | "properties" | "cfg" | "conf" | "xml" | "html" | "htm" | "xhtml"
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
    is_text(&extension) || image(&extension).is_some() || matches!(extension.as_str(), "pdf" | "docx")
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

fn queue_launch(window: &WebviewWindow, path: PathBuf) {
    if path.is_absolute() && can_preview(&path) {
        window.state::<LooseFiles>().queue(window.label(), path);
        crate::tray::restore(window);
        let _ = window.emit_to(window.label(), EVENT, ());
    }
}

pub fn forward_launch(app: &tauri::AppHandle, path: PathBuf) {
    if !path.is_absolute() || !can_preview(&path) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if let Ok(selected) = regular_path(&path) {
            if let Some((label, _)) = app.state::<LooseFiles>().project_target(&selected, "main") {
                if let Some(window) = app.get_webview_window(&label) {
                    queue_launch(&window, selected);
                    return;
                }
            }
            if is_markdown(&extension(&selected)) {
                if let Err(error) = open_loose_window(&app, selected) {
                    eprintln!("Could not open document window: {error}");
                }
                return;
            }
        }
        let window = crate::capture::launch_window(&app).or_else(|| {
            crate::tray::background_window(&app)
                .filter(|window| !window.label().starts_with("loose-"))
        });
        if let Some(window) = window {
            queue_launch(&window, path);
        } else if let Ok(selected) = regular_path(&path) {
            let _ = open_loose_window(&app, selected);
        }
    });
}

pub fn open_loose_window(app: &tauri::AppHandle, path: PathBuf) -> Result<(), String> {
    let state = app.state::<LooseFiles>();
    let label = {
        let mut windows = state.0.lock().unwrap();
        if let Some((label, _)) = windows.iter().find(|(label, files)| {
            label.starts_with("loose-") && files.open.as_ref() == Some(&path)
        }) {
            let label = label.clone();
            drop(windows);
            if let Some(window) = app.get_webview_window(&label) {
                crate::tray::restore(&window);
            }
            return Ok(());
        }
        // Reserve the document before building so the first read and concurrent opens find it.
        let label = format!("loose-{}", uuid::Uuid::new_v4());
        windows.entry(label.clone()).or_default().open = Some(path);
        label
    };
    let built =
        tauri::WebviewWindowBuilder::new(app, &label, tauri::WebviewUrl::App("index.html".into()))
            .title("Lode")
            .inner_size(850.0, 680.0)
            .min_inner_size(400.0, 300.0)
            .disable_drag_drop_handler()
            .build();
    match built {
        Ok(window) => crate::tray::restore(&window),
        Err(error) => {
            state.close_window(&label);
            return Err(error.to_string());
        }
    }
    Ok(())
}

#[derive(serde::Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum LooseFileRequest {
    Pick {
        title: String,
    },
    Launch,
    #[cfg(windows)]
    Drop {
        id: u64,
        open: bool,
    },
    Recent {
        path: PathBuf,
    },
    Remember,
    Forget {
        path: PathBuf,
    },
    PickerState,
    Workspace {
        root: Option<PathBuf>,
        name: String,
        local: bool,
        tabs: Vec<String>,
        detached: bool,
    },
    FocusProject {
        label: String,
    },
    Preview,
    Reload,
    Close,
    Detach,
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
    fn project_routing_prefers_an_existing_tab_and_handles_nested_projects() {
        let dir = tempfile::tempdir().unwrap();
        let outer = dir.path().join("Writing");
        let inner = outer.join("Notebook");
        let unrelated = dir.path().join("Writing archive");
        let note = inner.join("Note.md");
        let state = LooseFiles::default();
        let workspace = |root: &Path, tabs: Vec<String>, detached| WindowFiles {
            project: Some(OpenProject {
                root: root.to_owned(),
                canonical: Some(root.to_owned()),
                name: "Project".into(),
                tabs,
                detached,
            }),
            ..Default::default()
        };
        state.0.lock().unwrap().extend([
            ("main".into(), workspace(&outer, vec![], false)),
            ("project-child".into(), workspace(&inner, vec![], false)),
            (
                "note-detached".into(),
                workspace(&inner, vec!["Note.md".into()], true),
            ),
        ]);

        let (label, document) = state.project_target(&note, "main").unwrap();
        assert_eq!(
            (label.as_str(), document.relative.as_str()),
            ("note-detached", "Note.md")
        );
        state.close_window("note-detached");
        let (label, document) = state.project_target(&note, "main").unwrap();
        assert_eq!(
            (label.as_str(), document.relative.as_str()),
            ("project-child", "Note.md")
        );
        assert!(state
            .project_target(&unrelated.join("Note.md"), "main")
            .is_none());
        assert!(state
            .project_target(&inner.join(".hidden/Note.md"), "main")
            .is_none());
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
    fn previews_raster_images_and_dispatches_documents_to_the_viewer() {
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
            Preview::Pdf
        ));
        let docx = dir.path().join("Report.DOCX");
        std::fs::write(&docx, b"PK\x03\x04").unwrap();
        assert!(matches!(
            readable_file(&docx).unwrap().0.preview,
            Preview::Docx
        ));
        assert_eq!(launch_path(&["Report.DOCX"], dir.path()), Some(docx));
    }
}

#[derive(serde::Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum Preview {
    Markdown { text: String },
    Text { text: String },
    Image { url: String },
    Pdf,
    Docx,
    External,
}

#[derive(serde::Serialize)]
pub struct LooseFile {
    path: String,
    name: String,
    #[serde(flatten)]
    preview: Preview,
}

#[derive(serde::Serialize)]
pub struct ProjectDocument {
    root: String,
    relative: String,
}

#[derive(serde::Serialize)]
pub struct OpenProjectWindow {
    root: String,
    label: String,
    name: String,
}

#[derive(serde::Serialize)]
#[serde(untagged)]
pub enum OpenResponse {
    File(LooseFile),
    Project {
        project: ProjectDocument,
    },
    Forwarded {
        forwarded: bool,
    },
    Picker {
        recent: Vec<String>,
        projects: Vec<OpenProjectWindow>,
    },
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
    match extension.as_str() {
        "pdf" => return Some(Preview::Pdf),
        "docx" => return Some(Preview::Docx),
        _ => {}
    }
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

#[cfg(test)]
fn readable_file(path: &Path) -> Result<(LooseFile, PathBuf), String> {
    let path = regular_path(path)?;
    Ok((describe_file(&path), path))
}

fn describe_file(path: &Path) -> LooseFile {
    LooseFile {
        path: path.to_string_lossy().into_owned(),
        name: path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned(),
        preview: preview_file(path).unwrap_or(Preview::External),
    }
}

fn recent_files(
    window: &WebviewWindow,
    state: &LooseFiles,
    update: Option<(&Path, bool)>,
) -> Result<Vec<PathBuf>, String> {
    use tauri_plugin_fs::FsExt;

    let directory = window
        .path()
        .app_config_dir()
        .map_err(|error| error.to_string())?
        .join(".loose-files");
    window
        .fs_scope()
        .forbid_directory(&directory, true)
        .map_err(|error| error.to_string())?;
    let file = directory.join("recent.json");
    let _lock = state.1.lock().unwrap();
    let mut paths: Vec<PathBuf> = match File::open(&file) {
        Ok(file) => serde_json::from_reader(file).unwrap_or_default(),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Vec::new(),
        Err(error) => return Err(error.to_string()),
    };
    if let Some((path, remember)) = update {
        paths.retain(|saved| saved != path);
        if remember {
            paths.insert(0, path.to_owned());
        }
        paths.truncate(RECENT_LIMIT);
        std::fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
        let mut stage =
            tempfile::NamedTempFile::new_in(directory).map_err(|error| error.to_string())?;
        serde_json::to_writer(&mut stage, &paths).map_err(|error| error.to_string())?;
        stage.persist(file).map_err(|error| error.to_string())?;
    }
    paths.truncate(RECENT_LIMIT);
    Ok(paths)
}

#[tauri::command]
pub async fn read_loose_pdf(
    window: WebviewWindow,
    path: PathBuf,
) -> Result<tauri::ipc::Response, String> {
    read_loose_document(
        window,
        path,
        "pdf",
        PDF_LIMIT,
        "Open a PDF in this window first.",
        "Choose a PDF no larger than 100 MiB.",
    )
    .await
}

#[tauri::command]
pub async fn read_loose_docx(
    window: WebviewWindow,
    path: PathBuf,
) -> Result<tauri::ipc::Response, String> {
    read_loose_document(
        window,
        path,
        "docx",
        DOCX_LIMIT,
        "Open a Word document in this window first.",
        "Choose a Word document no larger than 25 MiB.",
    )
    .await
}

async fn read_loose_document(
    window: WebviewWindow,
    path: PathBuf,
    expected_extension: &'static str,
    limit: u64,
    not_selected: &'static str,
    too_large: &'static str,
) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = window.state::<LooseFiles>();
        let selected = state
            .0
            .lock()
            .unwrap()
            .get(window.label())
            .and_then(|files| files.open.clone());
        if selected.as_ref() != Some(&path) || extension(&path) != expected_extension {
            return Err(not_selected.into());
        }
        if regular_path(&path)? != path {
            return Err("The selected file moved. Open it again.".into());
        }
        let (file, metadata) = open_regular_file(&path).map_err(|error| error.to_string())?;
        if metadata.len() > limit {
            return Err(too_large.into());
        }
        let mut bytes = Vec::new();
        file.take(limit + 1)
            .read_to_end(&mut bytes)
            .map_err(|error| error.to_string())?;
        if bytes.len() as u64 > limit {
            return Err(too_large.into());
        }
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(windows)]
#[tauri::command]
pub async fn read_dropped_file(
    window: WebviewWindow,
    path: PathBuf,
    id: u64,
) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = window.state::<LooseFiles>();
        let authorized = state
            .0
            .lock()
            .unwrap()
            .get(window.label())
            .is_some_and(|files| files.drop_id == id && files.dropped.contains(&path));
        if !authorized {
            return Err("Drop the file into Lode again.".into());
        }
        let path = regular_path(&path)?;
        const LIMIT: u64 = 128 * 1024 * 1024;
        let (file, metadata) = open_regular_file(&path).map_err(|error| error.to_string())?;
        let too_large = "Use the file picker to attach files larger than 128 MiB.";
        if metadata.len() > LIMIT {
            return Err(too_large.into());
        }
        let mut bytes = Vec::new();
        file.take(LIMIT + 1)
            .read_to_end(&mut bytes)
            .map_err(|error| error.to_string())?;
        if bytes.len() as u64 > LIMIT {
            return Err(too_large.into());
        }
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn loose_file(
    window: WebviewWindow,
    request: LooseFileRequest,
) -> Result<Option<OpenResponse>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = window.state::<LooseFiles>();
        let label = window.label();
        let standalone = label.starts_with("loose-");
        if standalone
            && !matches!(
                &request,
                LooseFileRequest::Launch
                    | LooseFileRequest::Remember
                    | LooseFileRequest::Reload
                    | LooseFileRequest::OpenDefault
            )
        {
            return Err("This action requires a workspace window.".into());
        }
        let current = || {
            state
                .0
                .lock()
                .unwrap()
                .get(label)
                .and_then(|files| files.open.clone())
        };
        let reopening = standalone
            || matches!(
                &request,
                LooseFileRequest::Preview | LooseFileRequest::Reload
            );
        let route = !reopening;
        let path = match request {
            LooseFileRequest::Pick { title } => window
                .dialog()
                .file()
                .set_parent(&window)
                .set_title(title)
                .blocking_pick_file()
                .map(|file| file.into_path().map_err(|error| error.to_string()))
                .transpose()?,
            LooseFileRequest::Launch if standalone => current(),
            LooseFileRequest::Launch => state
                .0
                .lock()
                .unwrap()
                .get_mut(label)
                .and_then(|files| files.pending.pop_front()),
            #[cfg(windows)]
            LooseFileRequest::Drop { id, open } => {
                let mut windows = state.0.lock().unwrap();
                let files = windows.entry(label.into()).or_default();
                if id != files.drop_id {
                    return Ok(None);
                }
                let paths = std::mem::take(&mut files.dropped);
                if open {
                    let remaining = RECENT_LIMIT.saturating_sub(files.pending.len());
                    files.pending.extend(paths.into_iter().take(remaining));
                }
                return Ok(None);
            }
            LooseFileRequest::Recent { path } => {
                if !recent_files(&window, &state, None)?.contains(&path) {
                    return Err("This file is no longer in Recent files.".into());
                }
                if regular_path(&path)? != path {
                    return Err("The selected file moved. Open it again.".into());
                }
                Some(path)
            }
            LooseFileRequest::Remember => {
                if let Some(path) = current() {
                    recent_files(&window, &state, Some((&path, true)))?;
                }
                return Ok(None);
            }
            LooseFileRequest::Forget { path } => {
                recent_files(&window, &state, Some((&path, false)))?;
                return Ok(None);
            }
            LooseFileRequest::PickerState => {
                let mut projects: Vec<_> = state
                    .0
                    .lock()
                    .unwrap()
                    .iter()
                    .filter_map(|(label, files)| {
                        let project = files.project.as_ref()?;
                        (!project.detached).then(|| OpenProjectWindow {
                            root: project.root.to_string_lossy().into_owned(),
                            label: label.clone(),
                            name: project.name.clone(),
                        })
                    })
                    .collect();
                projects.sort_by(|a, b| a.root.cmp(&b.root).then_with(|| a.label.cmp(&b.label)));
                let recent = recent_files(&window, &state, None)?
                    .into_iter()
                    .filter_map(|path| path.into_os_string().into_string().ok())
                    .collect();
                return Ok(Some(OpenResponse::Picker { recent, projects }));
            }
            LooseFileRequest::Workspace {
                root,
                name,
                local,
                tabs,
                detached,
            } => {
                let project = root.map(|root| {
                    let canonical = local.then(|| dunce::canonicalize(&root).ok()).flatten();
                    OpenProject {
                        root,
                        name,
                        canonical,
                        tabs,
                        detached,
                    }
                });
                state
                    .0
                    .lock()
                    .unwrap()
                    .entry(label.into())
                    .or_default()
                    .project = project;
                return Ok(None);
            }
            LooseFileRequest::FocusProject { label } => {
                let open = state
                    .0
                    .lock()
                    .unwrap()
                    .get(&label)
                    .is_some_and(|files| files.project.is_some());
                let target = window
                    .get_webview_window(&label)
                    .filter(|_| open)
                    .ok_or("This project window is no longer open.")?;
                crate::tray::restore(&target);
                return Ok(None);
            }
            LooseFileRequest::Preview | LooseFileRequest::Reload => current(),
            LooseFileRequest::Close => {
                if let Some(files) = state.0.lock().unwrap().get_mut(label) {
                    files.open = None;
                }
                return Ok(None);
            }
            LooseFileRequest::Detach => {
                let path = current().ok_or("Select a file first.")?;
                if label.starts_with("loose-") {
                    return Err("The file is already in a separate window.".into());
                }
                if regular_path(&path)? != path {
                    return Err("The selected file moved. Open it again.".into());
                }
                open_loose_window(window.app_handle(), path)?;
                return Ok(None);
            }
            LooseFileRequest::OpenDefault => {
                let path = current().ok_or("Select a file first.")?;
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
        let canonical = regular_path(&path)?;
        if reopening && canonical != path {
            return Err("The selected file moved. Open it again.".into());
        }
        let path = canonical;
        let target = if route {
            state.project_target(&path, label)
        } else {
            None
        };
        if let Some((other, _)) = &target {
            if other != label {
                if let Some(target) = window.get_webview_window(other) {
                    state.queue(other, path);
                    crate::tray::restore(&target);
                    let _ = target.emit_to(other.as_str(), EVENT, ());
                    return Ok(Some(OpenResponse::Forwarded { forwarded: true }));
                }
            }
        }
        let response = match target {
            Some((owner, project)) if owner == label => OpenResponse::Project { project },
            _ => OpenResponse::File(describe_file(&path)),
        };
        if !standalone {
            state.0.lock().unwrap().entry(label.into()).or_default().open = Some(path);
        }
        Ok(Some(response))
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
        if !is_text(&extension(&path)) {
            return Err("This file cannot be edited in Lode.".to_owned().into());
        }
        let canonical = regular_path(&path)?;
        if canonical != path {
            return Err("The selected file moved. Open it again.".to_owned().into());
        }
        save_text(&path, &previous, &text, Some(TEXT_LIMIT), || {}).map(|outside| outside.is_none())
    })
    .await
    .map_err(|error| error.to_string())?
}
