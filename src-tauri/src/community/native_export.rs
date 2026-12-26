use super::native_helpers::{official_session, run, Helper};
use super::*;
use serde_json::{json, Value};
use std::time::Duration;
use tauri::WebviewWindow;
use tauri_plugin_dialog::DialogExt;

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase", deny_unknown_fields)]
pub enum Action {
    Status,
    Locate,
    Ebook {
        writer: String,
        label: String,
        extension: String,
        readers: Vec<EbookReader>,
    },
    Export {
        writer: String,
        source: String,
        name: String,
        label: String,
        extension: String,
        reference: bool,
        template: Option<String>,
        citations: bool,
        metadata: Value,
        #[serde(rename = "tableOfContents")]
        table_of_contents: bool,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EbookReader {
    Epub,
    Fb2,
}

impl EbookReader {
    fn extension(&self) -> &'static str {
        match self {
            Self::Epub => "epub",
            Self::Fb2 => "fb2",
        }
    }
}

fn valid_extension(value: &str) -> bool {
    !value.is_empty() && value.len() <= 12 && value.bytes().all(|byte| byte.is_ascii_alphanumeric())
}

fn valid_label(value: &str) -> bool {
    !value.is_empty() && value.len() <= 80 && !value.chars().any(char::is_control)
}

fn pick_input(
    window: &WebviewWindow,
    title: &str,
    label: &str,
    extensions: &[&str],
) -> Result<Option<PathBuf>> {
    window
        .dialog()
        .file()
        .set_parent(window)
        .set_title(title)
        .add_filter(label, extensions)
        .blocking_pick_file()
        .map(|file| file.into_path().map_err(error))
        .transpose()
}

fn pick_destination(
    window: &WebviewWindow,
    title: String,
    name: &str,
    label: &str,
    extension: &str,
) -> Result<Option<PathBuf>> {
    window
        .dialog()
        .file()
        .set_parent(window)
        .set_title(title)
        .set_file_name(format!("{name}.{extension}"))
        .add_filter(label, &[extension])
        .blocking_save_file()
        .map(|file| file.into_path().map_err(error))
        .transpose()
}

fn request(window: &WebviewWindow, action: Action) -> Result<Option<Value>> {
    Ok(Some(match action {
        Action::Status => json!({ "type": "status" }),
        Action::Locate => {
            let dialog = window
                .dialog()
                .file()
                .set_parent(window)
                .set_title("Locate your Pandoc installation");
            #[cfg(windows)]
            let dialog = dialog.add_filter("Pandoc executable", &["exe"]);
            let Some(file) = dialog.blocking_pick_file() else {
                return Ok(None);
            };
            json!({ "type": "locate", "path": file.into_path().map_err(error)? })
        }
        Action::Ebook {
            writer,
            label,
            extension,
            readers,
        } => {
            if !valid_label(&label) || !valid_extension(&extension) || readers.is_empty() {
                return Err("Invalid ebook conversion options.".into());
            }
            let extensions: Vec<_> = readers.iter().map(EbookReader::extension).collect();
            let Some(input) = pick_input(window, "Choose a DRM-free ebook", "Ebook", &extensions)?
            else {
                return Ok(None);
            };
            if !input.extension().is_some_and(|extension| {
                extensions
                    .iter()
                    .any(|allowed| extension.eq_ignore_ascii_case(allowed))
            }) {
                return Err("Choose an ebook in one of the supported input formats.".into());
            }
            let name = input
                .file_stem()
                .and_then(|name| name.to_str())
                .unwrap_or("ebook");
            let Some(destination) = pick_destination(
                window,
                format!("Convert to {label}"),
                name,
                &label,
                &extension,
            )?
            else {
                return Ok(None);
            };
            json!({ "type": "ebook", "writer": writer, "input": input, "destination": destination })
        }
        Action::Export {
            writer,
            source,
            name,
            label,
            extension,
            reference,
            template,
            citations,
            metadata,
            table_of_contents,
        } => {
            if source.len() > 256 * 1024 * 1024
                || name.is_empty()
                || name.len() > 640
                || name
                    .chars()
                    .any(|ch| ch.is_control() || "<>:\"/\\|?*".contains(ch))
                || name.trim_matches(['.', ' ']) != name
                || !valid_label(&label)
                || !valid_extension(&extension)
                || template.as_deref().is_some_and(|ext| !valid_extension(ext))
            {
                return Err("Invalid export options or export exceeds 256 MiB.".into());
            }
            let reference = if reference {
                let Some(path) =
                    pick_input(window, "Choose a reference document", &label, &[&extension])?
                else {
                    return Ok(None);
                };
                Some(path)
            } else {
                None
            };
            let template = if let Some(ext) = template {
                let Some(path) = pick_input(
                    window,
                    "Choose a Pandoc template",
                    "Pandoc template",
                    &[&ext],
                )?
                else {
                    return Ok(None);
                };
                Some(path)
            } else {
                None
            };
            let bibliography = if citations {
                let Some(path) = pick_input(
                    window,
                    "Choose a bibliography",
                    "BibTeX or CSL JSON bibliography",
                    &["bib", "bibtex", "json"],
                )?
                else {
                    return Ok(None);
                };
                Some(path)
            } else {
                None
            };
            let Some(destination) =
                pick_destination(window, format!("Export {label}"), &name, &label, &extension)?
            else {
                return Ok(None);
            };
            json!({
                "type": "export", "writer": writer, "source": source,
                "options": { "metadata": metadata, "tableOfContents": table_of_contents },
                "files": { "reference": reference, "template": template, "bibliography": bibliography },
                "destination": destination
            })
        }
    }))
}

#[tauri::command]
pub async fn community_native_export(
    window: WebviewWindow,
    token: String,
    action: Action,
) -> Result<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        official_session(&window, &token, PANDOC_PLUGIN)?;
        let Some(request) = request(&window, action)? else {
            return Ok(Value::Null);
        };
        let identity = official_session(&window, &token, PANDOC_PLUGIN)?;
        let app = window.app_handle();
        let setting = app
            .path()
            .app_config_dir()
            .map_err(error)?
            .join("pandoc-path.json");
        let mut reply = run(
            app,
            &identity,
            Helper {
                executable: "lode-pandoc",
                name: "Pandoc",
                timeout: Duration::from_secs(105),
                response_limit: 128 * 1024,
            },
            &setting,
            &request,
        )?;
        // Only expose ebook conversion when this Lode build can pick the input and destination.
        if matches!(request["type"].as_str(), Some("status" | "locate")) {
            if let Some(info) = reply.as_object_mut() {
                info.insert("ebookConversion".into(), Value::Bool(true));
            }
        }
        Ok(reply)
    })
    .await
    .map_err(error)?
}
