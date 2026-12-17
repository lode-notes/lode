use tauri::{
    menu::{Menu, MenuEvent, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WebviewWindow,
};

const OPEN: &str = "tray-open-lode";
const QUIT: &str = "tray-quit-lode";

pub fn background_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.webview_windows()
        .into_values()
        .find(|window| app.tray_by_id(window.label()).is_some())
}

pub fn restore(window: &WebviewWindow) {
    if window.show().is_ok() {
        window.app_handle().remove_tray_by_id(window.label());
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn on_menu_event(app: &AppHandle, event: MenuEvent) {
    let action = event.id().as_ref();
    if matches!(action, OPEN | QUIT) {
        if let Some(window) = background_window(app) {
            restore(&window);
            if action == QUIT {
                let _ = app.emit_to(window.label(), "tray-quit-requested", ());
            }
        }
    }
}

#[tauri::command]
pub fn hide_to_tray(window: WebviewWindow) -> Result<bool, String> {
    hide_last_window(&window).map_err(|error| error.to_string())
}

fn hide_last_window(window: &WebviewWindow) -> tauri::Result<bool> {
    let app = window.app_handle();
    if app.webview_windows().len() != 1 {
        return Ok(false);
    }

    #[cfg(target_os = "linux")]
    if !app_indicator_available() {
        return Ok(false);
    }

    let Some(icon) = app.default_window_icon() else {
        return Ok(false);
    };
    let open = MenuItem::with_id(app, OPEN, "Open Lode", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, QUIT, "Quit Lode", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    TrayIconBuilder::with_id(window.label())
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
                if let Some(window) = tray.app_handle().get_webview_window(tray.id().as_ref()) {
                    restore(&window);
                }
            }
        })
        .build(app)?;

    if let Err(error) = window.hide() {
        app.remove_tray_by_id(window.label());
        return Err(error);
    }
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
