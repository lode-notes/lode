use super::*;
use serde_json::{json, Value};
use std::{
    io::Seek,
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};
use tauri::WebviewWindow;
use tauri_plugin_dialog::DialogExt;

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase", deny_unknown_fields)]
pub enum Action {
    Status,
    Locate,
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

fn session(window: &WebviewWindow, token: &str) -> Result<mounts::Identity> {
    let app = window.app_handle();
    let state = app.state::<Community>();
    let _guard = state.store.lock().map_err(error)?;
    let (identity, _) = mounts::session(app, &state, window.label(), token)?;
    if identity.id != PANDOC_PLUGIN {
        return Err("This session cannot use the Pandoc helper.".into());
    }
    let folder = plugin_folder(&root(app)?, &identity.id)?;
    let release = selection(&folder)?
        .ok_or("Install Pandoc Export first.")?
        .active;
    if !release.official() {
        return Err("Install Pandoc Export from the official Lode catalog.".into());
    }
    Ok(identity)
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
            let valid_extension = |value: &str| {
                !value.is_empty()
                    && value.len() <= 12
                    && value.bytes().all(|byte| byte.is_ascii_alphanumeric())
            };
            if source.len() > 256 * 1024 * 1024
                || name.is_empty()
                || name.len() > 640
                || name
                    .chars()
                    .any(|ch| ch.is_control() || "<>:\"/\\|?*".contains(ch))
                || name.trim_matches(['.', ' ']) != name
                || label.is_empty()
                || label.len() > 80
                || label.chars().any(char::is_control)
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
            let Some(file) = window
                .dialog()
                .file()
                .set_parent(window)
                .set_title(format!("Export {label}"))
                .set_file_name(format!("{name}.{extension}"))
                .add_filter(&label, &[&extension])
                .blocking_save_file()
            else {
                return Ok(None);
            };
            json!({
                "type": "export", "writer": writer, "source": source,
                "options": { "metadata": metadata, "tableOfContents": table_of_contents },
                "files": { "reference": reference, "template": template, "bibliography": bibliography },
                "destination": file.into_path().map_err(error)?
            })
        }
    }))
}

fn run(app: &AppHandle, sha256: &str, request: Value) -> Result<Value> {
    let (stage, helper) = stage_native_helper(app, PANDOC_PLUGIN, "lode-pandoc", sha256)?;
    let input = stage.path().join("request.json");
    serde_json::to_writer(File::create(&input).map_err(error)?, &request).map_err(error)?;
    let setting = app
        .path()
        .app_config_dir()
        .map_err(error)?
        .join("pandoc-path.json");
    let mut output = tempfile::tempfile().map_err(error)?;
    let mut command = Command::new(helper);
    command
        .current_dir(stage.path())
        .arg(setting)
        .arg(input)
        .stdin(Stdio::null())
        .stdout(output.try_clone().map_err(error)?)
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    let mut child = command.spawn().map_err(error)?;
    let deadline = Instant::now() + Duration::from_secs(105);
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => break,
            Ok(Some(status)) => return Err(format!("The Pandoc helper failed ({status}).")),
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(50)),
            result => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(result
                    .err()
                    .map_or_else(|| "The Pandoc helper timed out.".into(), error));
            }
        }
    }
    output.rewind().map_err(error)?;
    let bytes = read_limited(output, 128 * 1024)?;
    let mut reply: Value = serde_json::from_slice(&bytes).map_err(error)?;
    if let Some(message) = reply.get("error").and_then(Value::as_str) {
        return Err(message.into());
    }
    reply
        .as_object_mut()
        .and_then(|response| response.remove("result"))
        .ok_or("Invalid response from the Pandoc helper.".into())
}

#[tauri::command]
pub async fn community_native_export(
    window: WebviewWindow,
    token: String,
    action: Action,
) -> Result<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        session(&window, &token)?;
        let Some(request) = request(&window, action)? else {
            return Ok(Value::Null);
        };
        let identity = session(&window, &token)?;
        run(window.app_handle(), &identity.sha256, request)
    })
    .await
    .map_err(error)?
}
