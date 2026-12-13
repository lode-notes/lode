use std::sync::atomic::{AtomicBool, Ordering};

const CAPTURE_ARGUMENT: &str = "--capture";

pub struct CaptureRequest(AtomicBool);

impl CaptureRequest {
    pub fn from_arguments() -> Self {
        Self(AtomicBool::new(
            std::env::args_os()
                .skip(1)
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
    let portable_flag = std::env::args_os().skip(1).any(|arg| arg == "--portable");
    (portable_name || portable_flag).then(|| executable.with_file_name("Lode-data"))
}

#[cfg(windows)]
pub fn forward_launch(app: &tauri::AppHandle, args: Vec<String>, _cwd: String) {
    use tauri::{Emitter, Manager};

    let capture = args.iter().skip(1).any(|arg| arg == CAPTURE_ARGUMENT);
    if capture {
        app.state::<CaptureRequest>()
            .0
            .store(true, Ordering::Relaxed);
    }
    let window = app.get_webview_window("main").or_else(|| {
        app.webview_windows()
            .into_values()
            .find(|window| window.label().starts_with("project-"))
    });
    if let Some(window) = window {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        if capture {
            let _ = window.emit_to(window.label(), "quick-capture-requested", ());
        }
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
