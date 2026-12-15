use std::sync::atomic::{AtomicBool, Ordering};

const CAPTURE_ARGUMENT: &str = "--capture";

pub struct CaptureRequest(AtomicBool);

impl CaptureRequest {
    pub fn from_arguments() -> Self {
        Self(AtomicBool::new(
            std::env::args_os()
                .skip(1)
                .take_while(|arg| arg != "--")
                .any(|arg| arg == CAPTURE_ARGUMENT),
        ))
    }
}

#[tauri::command]
pub fn take_capture_request(request: tauri::State<'_, CaptureRequest>) -> bool {
    request.0.swap(false, Ordering::Relaxed)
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
pub fn forward_launch(app: &tauri::AppHandle, args: Vec<String>, _cwd: String) {
    use tauri::{Emitter, Manager};

    let capture = args
        .iter()
        .skip(1)
        .take_while(|arg| *arg != "--")
        .any(|arg| arg == CAPTURE_ARGUMENT);
    let launch = PluginLaunch::parse(args.get(1..).unwrap_or_default());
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
    if capture {
        app.state::<CaptureRequest>()
            .0
            .store(true, Ordering::Relaxed);
    }
    let window = if plugin_launch {
        launch_window(app)
    } else {
        app.get_webview_window("main")
            .or_else(|| launch_window(app))
    };
    if let Some(window) = window {
        if show_window {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
        if capture {
            let _ = window.emit_to(window.label(), "quick-capture-requested", ());
        }
        let _ = window.emit_to(window.label(), "plugin-launch-requested", ());
    }
}

#[cfg(desktop)]
fn launch_window(app: &tauri::AppHandle) -> Option<tauri::WebviewWindow> {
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
