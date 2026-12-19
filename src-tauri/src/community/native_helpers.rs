use super::*;
use serde_json::Value;
use std::{
    io::Seek,
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};
use tauri::WebviewWindow;

pub(super) struct Helper {
    pub executable: &'static str,
    pub name: &'static str,
    pub timeout: Duration,
    pub response_limit: usize,
}

// Look up the active release and project by trusted WebView session. IPC callers
// never supply a project directory or the helper they want to launch.
pub(super) fn official_session(
    window: &WebviewWindow,
    token: &str,
    id: &str,
) -> Result<mounts::Identity> {
    let app = window.app_handle();
    let state = app.state::<Community>();
    let _guard = state.store.lock().map_err(error)?;
    let (identity, _) = mounts::session(app, &state, window.label(), token)?;
    if identity.id != id || mounts::scoped_project(app, &identity.project)? != identity.project {
        return Err("This session cannot use the official plugin helper.".into());
    }
    let folder = plugin_folder(&root(app)?, &identity.id)?;
    if !selection(&folder)?.is_some_and(|selected| selected.active.official()) {
        return Err("Install this plugin from the official Lode catalog.".into());
    }
    Ok(identity)
}

pub(super) fn run(
    app: &AppHandle,
    identity: &mounts::Identity,
    helper: Helper,
    scope: &Path,
    request: &Value,
) -> Result<Value> {
    let (stage, executable) =
        stage_native_helper(app, &identity.id, helper.executable, &identity.sha256)?;
    let input = stage.path().join("request.json");
    serde_json::to_writer(File::create(&input).map_err(error)?, request).map_err(error)?;
    let mut output = tempfile::tempfile().map_err(error)?;
    let mut command = Command::new(executable);
    command
        .current_dir(stage.path())
        .arg(scope)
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
    let deadline = Instant::now() + helper.timeout;
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => break,
            Ok(Some(status)) => {
                return Err(format!("The {} helper failed ({status}).", helper.name))
            }
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(50)),
            result => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(result.err().map_or_else(
                    || {
                        format!(
                            "The {} helper timed out. Refresh to check the result.",
                            helper.name
                        )
                    },
                    error,
                ));
            }
        }
    }
    output.rewind().map_err(error)?;
    let bytes = read_limited(output, helper.response_limit)?;
    let mut reply: Value = serde_json::from_slice(&bytes).map_err(error)?;
    if let Some(message) = reply.get("error").and_then(Value::as_str) {
        return Err(message.into());
    }
    reply
        .as_object_mut()
        .and_then(|response| response.remove("result"))
        .ok_or_else(|| format!("Invalid response from the {} helper.", helper.name))
}
