use std::{collections::HashSet, sync::Mutex, time::Duration};
use tauri::{
    menu::{Menu, MenuEvent, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WebviewWindow,
};
use tokio::sync::watch;

const TRAY_ID: &str = "lode";
const OPEN: &str = "tray-open-lode";
const QUIT: &str = "tray-quit-lode";

#[derive(Clone, Copy, Default)]
struct Preferences {
    close_to_tray: bool,
    minimize_to_tray: bool,
}

#[derive(Default)]
pub struct Tray {
    preferences: watch::Sender<Preferences>,
    hidden: Mutex<HashSet<String>>,
}

fn hidden_windows(app: &AppHandle) -> Vec<WebviewWindow> {
    let tray = app.state::<Tray>();
    let hidden = tray.hidden.lock().unwrap();
    hidden
        .iter()
        .filter_map(|label| app.get_webview_window(label))
        .collect()
}

pub fn background_window(app: &AppHandle) -> Option<WebviewWindow> {
    hidden_windows(app).into_iter().next()
}

pub fn forget_window(app: &AppHandle, label: &str) {
    if app.state::<Tray>().hidden.lock().unwrap().remove(label) {
        remove_unused_icon(app);
    }
}

pub fn restore(window: &WebviewWindow) {
    if window.show().is_ok() {
        let _ = window.unminimize();
        let _ = window.set_focus();
        forget_window(window.app_handle(), window.label());
    }
}

pub fn open(app: &AppHandle) {
    let hidden = hidden_windows(app);
    if hidden.is_empty() {
        let windows = app.webview_windows();
        if let Some(window) = windows
            .values()
            .find(|window| window.is_focused().unwrap_or(false))
            .or_else(|| windows.get("main"))
            .or_else(|| windows.values().next())
        {
            restore(window);
        }
    } else {
        for window in hidden {
            restore(&window);
        }
    }
}

pub fn on_menu_event(app: &AppHandle, event: MenuEvent) {
    match event.id().as_ref() {
        OPEN => open(app),
        QUIT => {
            // Show hidden windows so any prompts during shutdown can be answered.
            for window in hidden_windows(app) {
                restore(&window);
            }
            let _ = app.emit("tray-quit-requested", ());
        }
        _ => {}
    }
}

pub fn watch_minimized_windows(app: &AppHandle) {
    let app = app.clone();
    let mut preferences = app.state::<Tray>().preferences.subscribe();
    // Tauri exposes the native minimized state but has no cross-platform minimize event.
    tauri::async_runtime::spawn(async move {
        while preferences
            .wait_for(|prefs| prefs.minimize_to_tray)
            .await
            .is_ok()
        {
            tokio::time::sleep(Duration::from_millis(150)).await;
            let handle = app.clone();
            if app
                .run_on_main_thread(move || hide_minimized_windows(&handle))
                .is_err()
            {
                break;
            }
        }
    });
}

fn hide_minimized_windows(app: &AppHandle) {
    let tray = app.state::<Tray>();
    if !tray.preferences.borrow().minimize_to_tray {
        return;
    }
    for window in app.webview_windows().into_values() {
        if window.is_minimized().unwrap_or(false)
            && !tray.hidden.lock().unwrap().contains(window.label())
        {
            let _ = hide(&window, true);
        }
    }
}

#[tauri::command]
pub fn set_tray_preferences(
    app: AppHandle,
    close_to_tray: bool,
    minimize_to_tray: bool,
) -> Result<(), String> {
    let tray = app.state::<Tray>();
    tray.preferences.send_replace(Preferences {
        close_to_tray,
        minimize_to_tray: minimize_to_tray && tray_available(&app),
    });
    if close_to_tray {
        ensure_icon(&app).map_err(|error| error.to_string())?;
    } else {
        remove_unused_icon(&app);
    }
    Ok(())
}

#[tauri::command]
pub fn hide_to_tray(window: WebviewWindow) -> Result<bool, String> {
    if window.app_handle().webview_windows().len() != 1 {
        return Ok(false);
    }
    hide(&window, false).map_err(|error| error.to_string())
}

fn hide(window: &WebviewWindow, minimized: bool) -> tauri::Result<bool> {
    let app = window.app_handle();
    if !ensure_icon(app)? {
        return Ok(false);
    }
    // On macOS, remove the minimized window from the Dock before hiding it.
    #[cfg(target_os = "macos")]
    if minimized {
        let _ = window.unminimize();
    }
    #[cfg(not(target_os = "macos"))]
    let _ = minimized;

    if let Err(error) = window.hide() {
        remove_unused_icon(app);
        return Err(error);
    }
    app.state::<Tray>()
        .hidden
        .lock()
        .unwrap()
        .insert(window.label().to_string());
    Ok(true)
}

fn remove_unused_icon(app: &AppHandle) {
    let tray = app.state::<Tray>();
    if !tray.preferences.borrow().close_to_tray && tray.hidden.lock().unwrap().is_empty() {
        app.remove_tray_by_id(TRAY_ID);
    }
}

fn tray_available(app: &AppHandle) -> bool {
    #[cfg(target_os = "linux")]
    {
        static AVAILABLE: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
        if !AVAILABLE.get_or_init(app_indicator_available) {
            return false;
        }
    }
    app.default_window_icon().is_some()
}

fn ensure_icon(app: &AppHandle) -> tauri::Result<bool> {
    if app.tray_by_id(TRAY_ID).is_some() {
        return Ok(true);
    }
    if !tray_available(app) {
        return Ok(false);
    }
    let Some(icon) = app.default_window_icon() else {
        return Ok(false);
    };
    let open_item = MenuItem::with_id(app, OPEN, "Open Lode", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, QUIT, "Quit Lode", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open_item, &quit_item])?;
    TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon.clone())
        .tooltip("Lode")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                open(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(true)
}

#[cfg(target_os = "linux")]
fn app_indicator_available() -> bool {
    // The tray backend panics if it cannot load any of these system libraries.
    [
        "libayatana-appindicator3.so.1",
        "libappindicator3.so.1",
        "libayatana-appindicator3.so",
        "libappindicator3.so",
    ]
    .into_iter()
    .any(|library| {
        // SAFETY: These are the same trusted system libraries the tray backend loads.
        unsafe { libloading::Library::new(library) }.is_ok()
    })
}
