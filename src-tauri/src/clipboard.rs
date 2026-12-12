use tauri::{Manager, Url};
use webview2_com::{
    take_pwstr,
    Microsoft::Web::WebView2::Win32::{
        ICoreWebView2PermissionRequestedEventArgs3, COREWEBVIEW2_PERMISSION_KIND,
        COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ, COREWEBVIEW2_PERMISSION_STATE_ALLOW,
    },
    PermissionRequestedEventHandler,
};
use windows::core::{Interface, BOOL, PWSTR};

pub fn allow_app_paste(app: &tauri::App) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    let origin = if tauri::is_dev() {
        app.config().build.dev_url.clone()
    } else {
        Url::parse("http://tauri.localhost").ok()
    }
    .map(|url| url.origin());

    // WebView2's clipboard prompt can block editor shortcuts and menu commands.
    // Grant only user-initiated clipboard reads from the bundled app (or its dev server).
    window.with_webview(move |view| unsafe {
        let Ok(webview) = view.controller().CoreWebView2() else {
            return;
        };
        let handler = PermissionRequestedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
            args.PermissionKind(&mut kind)?;
            if kind != COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ {
                return Ok(());
            }
            let mut initiated = BOOL::default();
            args.IsUserInitiated(&mut initiated)?;
            let mut uri = PWSTR::null();
            args.Uri(&mut uri)?;
            let url = Url::parse(&take_pwstr(uri));
            if initiated.as_bool() && url.is_ok_and(|url| origin.as_ref() == Some(&url.origin())) {
                if let Ok(args) = args.cast::<ICoreWebView2PermissionRequestedEventArgs3>() {
                    args.SetSavesInProfile(false)?;
                }
                args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
            }
            Ok(())
        }));
        let _ = webview.add_PermissionRequested(&handler, &mut 0);
    })
}
