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

#[derive(serde::Deserialize)]
#[cfg_attr(not(windows), allow(dead_code))]
pub struct PdfOptions {
    folder: Option<String>,
    outline: bool,
    backgrounds: bool,
}

#[cfg(windows)]
async fn choose_pdf_path(
    window: &tauri::WebviewWindow,
    name: &str,
) -> Result<Option<std::path::PathBuf>, String> {
    use tauri::async_runtime::channel;
    use tauri_plugin_dialog::DialogExt;

    let (picked, mut choice) = channel(1);
    window
        .dialog()
        .file()
        .set_parent(window)
        .set_title("Save as PDF")
        .set_file_name(format!("{name}.pdf"))
        .add_filter("PDF", &["pdf"])
        .save_file(move |path| {
            let _ = picked.try_send(path);
        });
    let Some(path) = choice.recv().await.ok_or("The save dialog closed.")? else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|error| error.to_string())?;
    if !is_pdf(&path) {
        return Err("Choose a file name ending in .pdf.".into());
    }
    Ok(Some(path))
}

#[cfg(windows)]
#[tauri::command]
pub async fn save_print_pdf(
    window: tauri::WebviewWindow,
    name: String,
    slides: bool,
    options: Option<PdfOptions>,
) -> Result<bool, String> {
    if name.is_empty()
        || name
            .chars()
            .any(|c| c.is_control() || "<>:\"/\\|?*".contains(c))
    {
        return Err("Choose a valid PDF file name.".into());
    }
    if let Some(options) = options {
        let batch = options.folder.is_some();
        let path = if let Some(folder) = &options.folder {
            let folder = Path::new(folder);
            let scope = window.fs_scope();
            if !folder.is_absolute() || !scope.is_allowed(folder) {
                return Err("Choose a folder for the exported PDFs.".into());
            }
            let folder = dunce::canonicalize(folder).map_err(|error| error.to_string())?;
            if !folder.is_dir() || !scope.is_allowed(&folder) {
                return Err("The PDF destination is outside the selected folders.".into());
            }
            folder.join(format!("{name}.pdf"))
        } else {
            let Some(path) = choose_pdf_path(&window, &name).await? else {
                return Ok(false);
            };
            path
        };
        let pdf = render_print_pdf(&window, &options).await?;
        tauri::async_runtime::spawn_blocking(move || write_print_pdf(&path, &name, &pdf, batch))
            .await
            .map_err(|error| error.to_string())??;
        return Ok(true);
    }
    let Some(path) = choose_pdf_path(&window, &name).await? else {
        return Ok(false);
    };
    print_pdf_to_path(&window, path, slides).await
}

#[cfg(windows)]
async fn render_print_pdf(
    window: &tauri::WebviewWindow,
    options: &PdfOptions,
) -> Result<String, String> {
    use tauri::async_runtime::channel;
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use windows::core::{w, HSTRING, PCWSTR};

    let parameters = HSTRING::from(
        serde_json::json!({
            "preferCSSPageSize": true,
            "printBackground": options.backgrounds,
            "generateTaggedPDF": true,
            "generateDocumentOutline": options.outline,
        })
        .to_string(),
    );
    let (completed, mut result) = channel(1);
    window
        .with_webview(move |view| {
            let callback = completed.clone();
            let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(
                move |status, response| {
                    let _ = callback
                        .try_send(status.map(|()| response).map_err(|error| error.to_string()));
                    Ok(())
                },
            ));
            let start = unsafe {
                view.controller().CoreWebView2().and_then(|webview| {
                    webview.CallDevToolsProtocolMethod(
                        w!("Page.printToPDF"),
                        PCWSTR(parameters.as_ptr()),
                        &handler,
                    )
                })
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

#[cfg(windows)]
fn write_print_pdf(path: &Path, name: &str, response: &str, batch: bool) -> Result<(), String> {
    use base64::{engine::general_purpose::STANDARD, read::DecoderReader};
    use std::io;

    #[derive(serde::Deserialize)]
    struct PrintedPdf<'a> {
        data: &'a str,
    }
    let pdf: PrintedPdf<'_> = serde_json::from_str(response).map_err(|error| error.to_string())?;
    let folder = path.parent().ok_or("Choose a PDF destination folder.")?;
    let mut temporary =
        tempfile::NamedTempFile::new_in(folder).map_err(|error| error.to_string())?;
    io::copy(
        &mut DecoderReader::new(pdf.data.as_bytes(), &STANDARD),
        &mut temporary,
    )
    .map_err(|error| error.to_string())?;
    if !batch {
        temporary
            .persist(path)
            .map_err(|error| error.error.to_string())?;
        return Ok(());
    }
    for copy in 1..=1000 {
        let destination = if copy == 1 {
            path.to_path_buf()
        } else {
            folder.join(format!("{name} ({copy}).pdf"))
        };
        match temporary.persist_noclobber(destination) {
            Ok(_) => return Ok(()),
            Err(failure) if failure.error.kind() == io::ErrorKind::AlreadyExists => {
                temporary = failure.file
            }
            Err(failure) => return Err(failure.error.to_string()),
        }
    }
    Err("Too many PDFs with the same name in the destination folder.".into())
}

#[cfg(windows)]
async fn print_pdf_to_path(
    window: &tauri::WebviewWindow,
    path: std::path::PathBuf,
    slides: bool,
) -> Result<bool, String> {
    use tauri::async_runtime::channel;
    use webview2_com::{
        Microsoft::Web::WebView2::Win32::{ICoreWebView2Environment6, ICoreWebView2_7},
        PrintToPdfCompletedHandler,
    };
    use windows::core::{Interface, HSTRING, PCWSTR};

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
pub async fn save_print_pdf(
    name: String,
    slides: bool,
    options: Option<PdfOptions>,
) -> Result<bool, String> {
    let _ = (name, slides, options);
    Err("Save as PDF from the system print dialog.".into())
}
