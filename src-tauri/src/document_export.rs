use std::path::Path;
use tauri_plugin_fs::FsExt;
use tauri_plugin_opener::OpenerExt;

fn is_pdf(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("pdf"))
}

#[tauri::command]
pub async fn open_pdf_attachment(window: tauri::WebviewWindow, path: String) -> Result<(), String> {
    let original = Path::new(&path);
    let scope = window.fs_scope();
    if !original.is_absolute() || !is_pdf(original) || !scope.is_allowed(original) {
        return Err("Select a PDF attachment in an open project.".into());
    }
    let file = dunce::canonicalize(original).map_err(|error| error.to_string())?;
    if !is_pdf(&file) || !file.is_file() || !scope.is_allowed(&file) {
        return Err("The PDF attachment is outside the selected files and folders.".into());
    }
    window
        .opener()
        .open_path(file.to_string_lossy(), None::<&str>)
        .map_err(|error| error.to_string())
}

#[cfg(windows)]
#[tauri::command]
pub async fn save_print_pdf(
    window: tauri::WebviewWindow,
    name: String,
    slides: bool,
) -> Result<bool, String> {
    use tauri::async_runtime::channel;
    use tauri_plugin_dialog::DialogExt;
    use webview2_com::{
        Microsoft::Web::WebView2::Win32::{ICoreWebView2Environment6, ICoreWebView2_7},
        PrintToPdfCompletedHandler,
    };
    use windows::core::{Interface, HSTRING, PCWSTR};

    let (picked, mut choice) = channel(1);
    window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Save as PDF")
        .set_file_name(format!("{name}.pdf"))
        .add_filter("PDF", &["pdf"])
        .save_file(move |path| {
            let _ = picked.try_send(path);
        });
    let Some(path) = choice.recv().await.ok_or("The save dialog closed.")? else {
        return Ok(false);
    };
    let path = path.into_path().map_err(|error| error.to_string())?;
    if !is_pdf(&path) {
        return Err("Choose a file name ending in .pdf.".into());
    }

    let (completed, mut result) = channel(1);
    window
        .with_webview(move |view| {
            let callback = completed.clone();
            let start = unsafe {
                (|| -> windows::core::Result<()> {
                    let webview: ICoreWebView2_7 = view.controller().CoreWebView2()?.cast()?;
                    let environment: ICoreWebView2Environment6 = view.environment().cast()?;
                    let settings = environment.CreatePrintSettings()?;
                    settings.SetShouldPrintHeaderAndFooter(false)?;
                    settings.SetShouldPrintBackgrounds(true)?;
                    if slides {
                        settings.SetPageWidth(10.0)?;
                        settings.SetPageHeight(5.625)?;
                        settings.SetMarginTop(0.0)?;
                        settings.SetMarginBottom(0.0)?;
                        settings.SetMarginLeft(0.0)?;
                        settings.SetMarginRight(0.0)?;
                    }
                    let handler =
                        PrintToPdfCompletedHandler::create(Box::new(move |status, saved| {
                            let output = status.map_err(|error| error.to_string()).and_then(|()| {
                                if saved {
                                    Ok(true)
                                } else {
                                    Err("WebView2 could not save the PDF.".into())
                                }
                            });
                            let _ = callback.try_send(output);
                            Ok(())
                        }));
                    let output = HSTRING::from(path.as_os_str());
                    webview.PrintToPdf(PCWSTR(output.as_ptr()), &settings, &handler)
                })()
            };
            if let Err(error) = start {
                let _ = completed.try_send(Err(error.to_string()));
            }
        })
        .map_err(|error| error.to_string())?;
    result
        .recv()
        .await
        .ok_or("The PDF export was interrupted.")?
}

#[cfg(not(windows))]
#[tauri::command]
pub async fn save_print_pdf(name: String, slides: bool) -> Result<bool, String> {
    let _ = (name, slides);
    Err("Save as PDF from the system print dialog.".into())
}
