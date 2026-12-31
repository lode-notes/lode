use std::{collections::VecDeque, sync::Mutex};

#[cfg(desktop)]
const CAPTURE_ARGUMENT: &str = "--capture";

#[derive(Debug, Default, PartialEq, Eq, serde::Serialize)]
pub struct CaptureRequest {
    path: Option<String>,
    text: Option<String>,
    today: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    direct: Option<String>,
}

impl CaptureRequest {
    #[cfg(desktop)]
    fn parse(args: &[String], pipe_delimited: bool) -> Option<Self> {
        let args = match args {
            [flag, rest @ ..] if flag == "--portable" => rest,
            _ => args,
        };
        let [flag, rest @ ..] = args else { return None };
        if flag != CAPTURE_ARGUMENT {
            return None;
        }
        let (path, rest) = match rest {
            [arg, rest @ ..] if arg.starts_with("--to=") => (Some(arg[5..].to_owned()), rest),
            _ => (None, rest),
        };
        let text = match rest {
            [] => None,
            [arg] => Some(arg.strip_prefix("--text=")?.to_owned()),
            // The Windows single-instance transport splits arguments on every pipe.
            // Text is the final argument, so its pipes can be reconstructed here.
            [arg, tail @ ..] if pipe_delimited => {
                let mut text = arg.strip_prefix("--text=")?.to_owned();
                for part in tail {
                    text.push('|');
                    text.push_str(part);
                }
                Some(text)
            }
            _ => return None,
        };
        Some(Self { path, text, ..Self::default() })
    }

    #[cfg(any(mobile, test))]
    fn from_link(url: &reqwest::Url) -> Option<Self> {
        if url.scheme() != "lode"
            || url.as_str().len() > 32 * 1024
            || !url.username().is_empty()
            || url.password().is_some()
            || url.port().is_some()
            || !matches!(url.path(), "" | "/")
            || url.fragment().is_some()
        {
            return None;
        }
        match url.host_str()? {
            "today" | "daily" if url.query().is_none() => Some(Self {
                today: true,
                ..Self::default()
            }),
            "capture" => {
                let mut request = Self::default();
                for (key, value) in url.query_pairs() {
                    let field = match key.as_ref() {
                        "text" => &mut request.text,
                        "path" => &mut request.path,
                        "direct" => &mut request.direct,
                        _ => return None,
                    };
                    if field.is_some() {
                        return None;
                    }
                    *field = Some(value.into_owned());
                }
                if let Some(token) = &request.direct {
                    if uuid::Uuid::parse_str(token).is_err() || request.path.is_some()
                        || request.text.as_deref().is_none_or(|text| text.trim().is_empty())
                    {
                        return None;
                    }
                }
                Some(request)
            }
            _ => None,
        }
    }
}

#[derive(Default)]
pub struct CaptureRequests(Mutex<VecDeque<CaptureRequest>>);

impl CaptureRequests {
    pub fn from_arguments() -> Self {
        let requests = Self::default();
        #[cfg(desktop)]
        if let Ok(args) = std::env::args_os()
            .skip(1)
            .map(|arg| arg.into_string())
            .collect::<Result<Vec<_>, _>>()
        {
            if let Some(request) = CaptureRequest::parse(&args, false) {
                requests.push(request);
            }
        }
        requests
    }

    fn push(&self, request: CaptureRequest) {
        if let Ok(mut queue) = self.0.lock() {
            if queue.len() == 16 {
                queue.pop_front();
            }
            queue.push_back(request);
        }
    }
}

#[cfg(mobile)]
pub fn mobile_shortcuts() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    use tauri::{Emitter, Manager};
    use tauri_plugin_deep_link::DeepLinkExt;

    tauri::plugin::Builder::new("mobile-shortcuts")
        .setup(|app, _| {
            // Install the listener before Tauri creates the WebView so cold launches enter the same queue.
            let handle = app.clone();
            app.deep_link().on_open_url(move |event| {
                let queue = handle.state::<CaptureRequests>();
                let mut queued = false;
                for url in event.urls() {
                    if let Some(request) = CaptureRequest::from_link(&url) {
                        queue.push(request);
                        queued = true;
                    }
                }
                if queued {
                    let _ = handle.emit("quick-capture-requested", ());
                }
            });
            Ok(())
        })
        .build()
}

#[tauri::command]
pub fn take_capture_request(
    window: tauri::Window,
    requests: tauri::State<'_, CaptureRequests>,
) -> VecDeque<CaptureRequest> {
    if window.label() != "main" && !window.label().starts_with("project-") {
        return VecDeque::new();
    }
    requests
        .0
        .lock()
        .map(|mut queue| std::mem::take(&mut *queue))
        .unwrap_or_default()
}

#[cfg(target_os = "ios")]
#[derive(serde::Serialize, serde::Deserialize)]
struct SharedCapture {
    #[serde(default)]
    id: String,
    text: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    files: Vec<String>,
}

#[cfg(target_os = "ios")]
fn capture_bytes(path: &std::path::Path, limit: usize) -> Option<Vec<u8>> {
    use std::{fs, io::Read};

    let metadata = fs::symlink_metadata(path).ok()?;
    if !metadata.is_file() || metadata.len() > limit as u64 {
        return None;
    }
    let mut bytes = Vec::with_capacity(metadata.len() as usize);
    fs::File::open(path)
        .ok()?
        .take(limit as u64 + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    (bytes.len() <= limit).then_some(bytes)
}

#[cfg(target_os = "ios")]
#[tauri::command]
pub async fn shared_captures(
    window: tauri::Window,
    received: Option<Vec<String>>,
    known: Option<Vec<String>>,
    file: Option<(String, usize)>,
) -> Result<tauri::ipc::InvokeResponseBody, String> {
    use std::{fs, io::ErrorKind};
    use tauri::{ipc::InvokeResponseBody, Manager};

    const ERROR: &str = "Could not open shared captures.";
    let empty = || Ok(InvokeResponseBody::Json("[]".into()));
    let valid_id = |id: &str| uuid::Uuid::parse_str(id).is_ok_and(|uuid| id == uuid.to_string());
    if window.label() != "main" {
        return empty();
    }
    let Some(directory) =
        crate::community::platform::mobile_folders::shared_capture_directory(window.app_handle())?
    else {
        return empty();
    };
    if let Some((id, index)) = file {
        if !valid_id(&id) || index >= 8 {
            return Err(ERROR.into());
        }
        let folder = directory.join(format!("{id}.capture"));
        if !fs::symlink_metadata(&folder).is_ok_and(|metadata| metadata.is_dir()) {
            return Err(ERROR.into());
        }
        return capture_bytes(&folder.join(index.to_string()), 16 * 1024 * 1024)
            .map(InvokeResponseBody::Raw)
            .ok_or_else(|| ERROR.into());
    }
    if let Some(received) = received {
        for id in received.into_iter().filter(|id| valid_id(id)) {
            for result in [
                fs::remove_file(directory.join(format!("{id}.txt"))),
                fs::remove_dir_all(directory.join(format!("{id}.capture"))),
            ] {
                if result.is_err_and(|error| error.kind() != ErrorKind::NotFound) {
                    return Err(ERROR.into());
                }
            }
        }
        return empty();
    }

    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(error) if error.kind() == ErrorKind::NotFound => return empty(),
        Err(_) => return Err(ERROR.into()),
    };
    let known = known.unwrap_or_default();
    let mut drafts = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(id) = path
            .file_stem()
            .and_then(|name| name.to_str())
            .filter(|id| valid_id(id))
        else {
            continue;
        };
        let Ok(metadata) = fs::symlink_metadata(&path) else {
            continue;
        };
        let rich = metadata.is_dir() && path.extension().is_some_and(|ext| ext == "capture");
        let legacy = metadata.is_file() && path.extension().is_some_and(|ext| ext == "txt");
        if legacy || rich && !known.iter().any(|previous| previous == id) {
            drafts.push((metadata.modified().ok(), id.to_owned(), path, rich));
        }
    }
    drafts.sort_by_key(|(time, _, _, _)| *time);
    let drafts: Vec<_> = drafts
        .into_iter()
        .filter_map(|(_, id, path, rich)| {
            if rich {
                let bytes = capture_bytes(&path.join("draft.json"), 2 * 1024 * 1024)?;
                let mut draft: SharedCapture = serde_json::from_slice(&bytes).ok()?;
                if draft.text.len() > 256 * 1024 || !(1..=8).contains(&draft.files.len()) {
                    return None;
                }
                draft.id = id;
                Some(draft)
            } else {
                let text = String::from_utf8(capture_bytes(&path, 256 * 1024)?).ok()?;
                Some(SharedCapture {
                    id,
                    text,
                    files: Vec::new(),
                })
            }
        })
        .take(8)
        .collect();
    serde_json::to_string(&drafts)
        .map(InvokeResponseBody::Json)
        .map_err(|_| ERROR.into())
}

#[cfg(desktop)]
#[tauri::command]
pub async fn open_capture_window(window: tauri::WebviewWindow, title: String) -> Result<(), String> {
    use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

    let owner = window.label();
    if owner != "main" && !owner.starts_with("project-") && !owner.starts_with("note-") {
        return Err("Quick Capture requires a workspace window.".into());
    }
    let label = format!("capture-{owner}");
    if let Some(capture) = window.get_webview_window(&label) {
        return capture.set_focus().map_err(|error| error.to_string());
    }
    WebviewWindowBuilder::new(window.app_handle(), label, WebviewUrl::App("index.html".into()))
        .title(title)
        .inner_size(440.0, 340.0)
        .min_inner_size(350.0, 280.0)
        .maximizable(false)
        .minimizable(false)
        .disable_drag_drop_handler()
        .build()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[cfg(desktop)]
pub fn close_capture_window(window: &tauri::Window) {
    use tauri::Manager;

    let owner = window.label();
    if owner == "main" || owner.starts_with("project-") || owner.starts_with("note-") {
        if let Some(capture) = window.get_webview_window(&format!("capture-{owner}")) {
            let _ = capture.destroy();
        }
    }
}

#[cfg(windows)]
pub fn portable_profile() -> Option<std::path::PathBuf> {
    let executable = std::env::current_exe().ok()?;
    let portable_name = executable
        .file_name()?
        .eq_ignore_ascii_case("Lode-portable.exe");
    let portable_flag = std::env::args_os()
        .skip(1)
        .take_while(|arg| arg != "--")
        .any(|arg| arg == "--portable");
    (portable_name || portable_flag).then(|| executable.with_file_name("Lode-data"))
}

#[cfg(desktop)]
pub fn forward_launch(app: &tauri::AppHandle, args: Vec<String>, cwd: String) {
    use tauri::{Emitter, Manager};

    let launch_args = args.get(1..).unwrap_or_default();
    if launch_args.is_empty() || launch_args == ["--portable"] {
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || {
            if let Err(error) = crate::open_workspace_window(app, None, true) {
                eprintln!("Could not open a new project window: {error}");
            }
        });
        return;
    }
    if let Some(path) = crate::loose_file::launch_path(launch_args, std::path::Path::new(&cwd)) {
        crate::loose_file::forward_launch(app, path);
        return;
    }
    if launch_args.iter().filter(|arg| arg.starts_with("lode://mcp-note/"))
        .filter_map(|arg| reqwest::Url::parse(arg).ok())
        .any(|url| crate::local_mcp::open_citation(app, &url))
    {
        return;
    }
    let request = CaptureRequest::parse(launch_args, cfg!(windows));
    let capture = request.is_some();
    let launch = PluginLaunch::parse(launch_args);
    let plugin_launch = launch.is_some()
        || args
            .get(1)
            .is_some_and(|arg| arg.starts_with("lode://plugin-global/"));
    #[cfg(windows)]
    let show_window = !matches!(launch, Some(PluginLaunch::Wake(_)));
    #[cfg(not(windows))]
    let show_window = true;
    if let Some(launch) = launch {
        app.state::<PluginLaunches>().push(launch);
    }
    if let Some(request) = request {
        app.state::<CaptureRequests>().push(request);
    }
    let window = if plugin_launch {
        launch_window(app)
    } else {
        app.get_webview_window("main")
            .or_else(|| launch_window(app))
            .or_else(|| crate::tray::background_window(app))
    };
    if let Some(window) = window {
        if show_window {
            crate::tray::restore(&window);
        }
        if capture {
            let _ = window.emit_to(window.label(), "quick-capture-requested", ());
        }
        let _ = window.emit_to(window.label(), "plugin-launch-requested", ());
    } else if show_window {
        // A Markdown file opened from the OS can start Lode without a workspace.
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || {
            if launch_window(&app).is_some() {
                return;
            }
            let Some(config) = app
                .config()
                .app
                .windows
                .iter()
                .find(|config| config.label == "main")
            else {
                return;
            };
            match tauri::WebviewWindowBuilder::from_config(&app, config)
                .and_then(|builder| builder.build())
            {
                Ok(window) => {
                    #[cfg(windows)]
                    let _ = crate::clipboard::allow_app_paste(&window);
                    crate::tray::restore(&window);
                }
                Err(error) => eprintln!("Could not open the workspace: {error}"),
            }
        });
    }
}

#[cfg(desktop)]
pub(crate) fn launch_window(app: &tauri::AppHandle) -> Option<tauri::WebviewWindow> {
    use tauri::Manager;
    let views = app.webview_windows();
    let mut windows = views
        .values()
        .filter(|window| window.label() == "main" || window.label().starts_with("project-"));
    windows
        .clone()
        .find(|window| window.is_focused().unwrap_or(false))
        .cloned()
        .or_else(|| app.get_webview_window("main"))
        .or_else(|| windows.next().cloned())
}

#[cfg(desktop)]
pub fn register_global_links(app: &tauri::AppHandle) {
    use tauri::{Emitter, Manager};
    use tauri_plugin_deep_link::DeepLinkExt;
    let handle = app.clone();
    let push = move |urls: Vec<reqwest::Url>| {
        let mut queued = false;
        for url in urls {
            if crate::local_mcp::open_citation(&handle, &url) {
                continue;
            }
            if url.scheme() == "lode"
                && url.host_str() == Some("plugin-global")
                && url.as_str().len() <= 8192
            {
                handle
                    .state::<PluginLaunches>()
                    .push(PluginLaunch::Protocol(url.to_string()));
                queued = true;
            }
        }
        if queued {
            if let Some(window) = launch_window(&handle) {
                let _ = window.emit_to(window.label(), "plugin-launch-requested", ());
            }
        }
    };
    if let Ok(Some(urls)) = app.deep_link().get_current() {
        push(urls);
    }
    app.deep_link().on_open_url(move |event| push(event.urls()));
}

#[cfg(desktop)]
enum PluginLaunch {
    Cli {
        owner: String,
        action: String,
        args: Vec<String>,
    },
    Protocol(String),
    #[cfg(windows)]
    Wake(uuid::Uuid),
}

#[cfg(desktop)]
impl PluginLaunch {
    fn parse(args: &[String]) -> Option<Self> {
        let args = if args.first().is_some_and(|arg| arg == "--portable") {
            &args[1..]
        } else {
            args
        };
        match args {
            [flag, owner, action, separator, payload @ ..]
                if flag == "--plugin-hook" && separator == "--" =>
            {
                if !crate::community::plugin_id(owner)
                    || !crate::community::slug(action, 48)
                    || payload.len() > 32
                    || payload.iter().map(String::len).sum::<usize>() > 8192
                {
                    return None;
                }
                Some(Self::Cli {
                    owner: owner.clone(),
                    action: action.clone(),
                    args: payload.to_vec(),
                })
            }
            #[cfg(windows)]
            [flag, id] if flag == "--plugin-wake" => uuid::Uuid::parse_str(id).ok().map(Self::Wake),
            _ => None,
        }
    }
}

#[cfg(desktop)]
pub struct PluginLaunches(std::sync::Mutex<std::collections::VecDeque<PluginLaunch>>);

#[cfg(desktop)]
impl PluginLaunches {
    pub fn from_arguments() -> Self {
        let launches = Self(Default::default());
        // Non-Unicode arguments cannot be passed into plugin JavaScript.
        if let Ok(args) = std::env::args_os()
            .skip(1)
            .map(|arg| arg.into_string())
            .collect::<Result<Vec<_>, _>>()
        {
            if let Some(launch) = PluginLaunch::parse(&args) {
                launches.push(launch);
            }
        }
        launches
    }

    fn push(&self, launch: PluginLaunch) {
        if let Ok(mut queue) = self.0.lock() {
            if queue.len() >= 16 {
                queue.pop_front();
            }
            queue.push_back(launch);
        }
    }
}

#[cfg(desktop)]
#[tauri::command]
pub fn take_plugin_launches(
    window: tauri::Window,
    queue: tauri::State<'_, PluginLaunches>,
) -> Vec<serde_json::Value> {
    let label = window.label();
    if label != "main" && !label.starts_with("project-") {
        return Vec::new();
    }
    let requests = queue
        .0
        .lock()
        .map(|mut queue| std::mem::take(&mut *queue))
        .unwrap_or_default();
    requests.into_iter().filter_map(|launch| match launch {
        PluginLaunch::Cli { owner, action, args } => Some(serde_json::json!({ "type": "cli", "owner": owner, "action": action, "args": args })),
        PluginLaunch::Protocol(url) => Some(serde_json::json!({ "type": "protocol", "url": url })),
        #[cfg(windows)]
        PluginLaunch::Wake(id) => {
            use tauri::Manager;
            crate::community::platform::jobs::wake(window.app_handle(), id).ok().flatten()
        }
    }).collect()
}

#[cfg(all(test, desktop))]
mod tests {
    use super::*;

    #[test]
    fn capture_launch_keeps_destination_and_literal_text() {
        let args = ["--portable", "--capture", "--to=Inbox/Meeting Notes.md", "--text=Résumé\n--safe-mode | a"]
            .map(str::to_owned);
        let expected = CaptureRequest {
            path: Some("Inbox/Meeting Notes.md".into()),
            text: Some("Résumé\n--safe-mode | a".into()),
            ..CaptureRequest::default()
        };
        assert_eq!(CaptureRequest::parse(&args, false), Some(expected));
        let wire = args.join("|");
        let forwarded = wire.split('|').map(str::to_owned).collect::<Vec<_>>();
        assert_eq!(CaptureRequest::parse(&forwarded, true), CaptureRequest::parse(&args, false));
        assert!(CaptureRequest::parse(&forwarded, false).is_none());
    }

    #[test]
    fn capture_launch_requires_its_own_command() {
        assert_eq!(CaptureRequest::parse(&["--capture".into()], false), Some(CaptureRequest::default()));
        for args in [
            ["--plugin-hook", "--capture"],
            ["--capture", "--to"],
            ["--", "--capture"],
        ] {
            assert!(CaptureRequest::parse(&args.map(str::to_owned), true).is_none());
        }
    }

    #[test]
    fn mobile_links_validate_review_and_direct_capture() {
        let parse = |text: &str| CaptureRequest::from_link(&reqwest::Url::parse(text).unwrap());
        assert_eq!(
            parse("lode://today"),
            Some(CaptureRequest {
                today: true,
                ..CaptureRequest::default()
            })
        );
        assert_eq!(parse("lode://daily"), parse("lode://today"));
        assert_eq!(parse("lode://capture"), Some(CaptureRequest::default()));
        assert_eq!(
            parse("lode://capture?text=R%C3%A9sum%C3%A9%20%26%20%2B%0Asecond%20line%20%2523"),
            Some(CaptureRequest {
                text: Some("Résumé & +\nsecond line %23".into()),
                ..CaptureRequest::default()
            })
        );
        assert_eq!(
            parse("lode://capture?path=Inbox%2FMeeting%20notes.md&text=Hi"),
            Some(CaptureRequest {
                path: Some("Inbox/Meeting notes.md".into()),
                text: Some("Hi".into()),
                ..CaptureRequest::default()
            })
        );
        let token = "92c778c7-3090-45fe-86d1-ff975783c0e4";
        assert_eq!(
            parse(&format!("lode://capture?direct={token}&text=Hi")),
            Some(CaptureRequest { direct: Some(token.into()), text: Some("Hi".into()), ..CaptureRequest::default() })
        );
        assert!(parse(&format!("lode://capture?direct={token}&text=Hi&path=Other.md")).is_none());
        assert!(parse(&format!("lode://capture?direct={token}&text=%20")).is_none());
        for url in [
            "https://capture?text=Hi",
            "lode://today?text=Hi",
            "lode://plugin-global/hook",
            "lode://capture?text=Hi&save=true",
            "lode://capture?direct=true&text=Hi",
            "lode://capture?path=One.md&path=Two.md",
            "lode://capture?text=Hi&text=Again",
            "lode://capture/other",
            "lode://user@capture",
            "lode://capture:7",
            "lode://capture#ignored",
        ] {
            assert!(parse(url).is_none(), "{url}");
        }
        assert!(parse(&format!("lode://capture?text={}", "a".repeat(32 * 1024))).is_none());
    }

    #[test]
    fn plugin_cli_keeps_arguments_after_the_separator() {
        let args = [
            "--plugin-hook",
            "example.inbox",
            "import",
            "--",
            "--capture",
            "a b",
            "--safe-mode",
        ]
        .map(str::to_owned);
        let Some(PluginLaunch::Cli {
            owner,
            action,
            args: payload,
        }) = PluginLaunch::parse(&args)
        else {
            panic!("expected a CLI hook request");
        };
        assert_eq!(owner, "example.inbox");
        assert_eq!(action, "import");
        assert_eq!(payload, ["--capture", "a b", "--safe-mode"]);
        let mut invalid = args;
        invalid[3] = "--capture".into();
        assert!(PluginLaunch::parse(&invalid).is_none());
        invalid[3] = "--".into();
        invalid[1] = "bad/owner".into();
        assert!(PluginLaunch::parse(&invalid).is_none());
    }
}

#[cfg(windows)]
#[tauri::command]
pub async fn save_capture_shortcut(window: tauri::WebviewWindow) -> Result<bool, String> {
    use tauri::Manager;
    use tauri_plugin_dialog::DialogExt;

    let (picked, mut selection) = tauri::async_runtime::channel(1);
    let mut dialog = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Save Quick Capture shortcut")
        .set_file_name("Lode Quick Capture.lnk")
        .add_filter("Windows shortcut", &["lnk"]);
    if let Ok(desktop) = window.path().desktop_dir() {
        dialog = dialog.set_directory(desktop);
    }
    dialog.save_file(move |path| {
        let _ = picked.try_send(path);
    });
    let Some(path) = selection.recv().await.ok_or("The save dialog closed.")? else {
        return Ok(false);
    };
    let path = path.into_path().map_err(|error| error.to_string())?;
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("lnk"))
    {
        return Err("Choose a shortcut name ending in .lnk.".into());
    }
    let executable = std::env::current_exe().map_err(|error| error.to_string())?;
    let portable = portable_profile().is_some();
    tauri::async_runtime::spawn_blocking(move || write_shortcut(&path, &executable, portable))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())?;
    Ok(true)
}

#[cfg(windows)]
fn write_shortcut(
    path: &std::path::Path,
    executable: &std::path::Path,
    portable: bool,
) -> windows::core::Result<()> {
    use windows::{
        core::{w, Interface, HSTRING, PCWSTR},
        Win32::{
            System::Com::{
                CoCreateInstance, CoInitializeEx, CoUninitialize, IPersistFile,
                CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
            },
            UI::Shell::{IShellLinkW, ShellLink},
        },
    };

    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
        let result = (|| {
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
            let target = HSTRING::from(executable.as_os_str());
            link.SetPath(PCWSTR(target.as_ptr()))?;
            if let Some(parent) = executable.parent() {
                let parent = HSTRING::from(parent.as_os_str());
                link.SetWorkingDirectory(PCWSTR(parent.as_ptr()))?;
            }
            let args = HSTRING::from(if portable {
                format!("--portable {CAPTURE_ARGUMENT}")
            } else {
                CAPTURE_ARGUMENT.into()
            });
            link.SetArguments(PCWSTR(args.as_ptr()))?;
            link.SetDescription(w!("Open Lode Quick Capture"))?;
            let file: IPersistFile = link.cast()?;
            let path = HSTRING::from(path.as_os_str());
            file.Save(PCWSTR(path.as_ptr()), true)
        })();
        CoUninitialize();
        result
    }
}

#[cfg(all(desktop, not(windows)))]
#[tauri::command]
pub async fn save_capture_shortcut() -> Result<bool, String> {
    Err("Saving a Quick Capture shortcut is available on Windows.".into())
}
