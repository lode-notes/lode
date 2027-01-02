use super::*;
use serde_json::Value;
use std::{
    io::Seek,
    process::{Child, Command, Stdio},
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
    if (identity.id != id && !(id == MEETINGS && identity.id == PLANNER)) || mounts::scoped_project(app, &identity.project)? != identity.project {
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
    // Calendar requests contain credentials. Pass them through an anonymous handle.
    let stdin = if matches!(identity.id.as_str(), MEETINGS | PLANNER) {
        let mut data = tempfile::tempfile().map_err(error)?;
        serde_json::to_writer(&mut data, request).map_err(error)?;
        data.rewind().map_err(error)?;
        Stdio::from(data)
    } else {
        serde_json::to_writer(File::create(&input).map_err(error)?, request).map_err(error)?;
        Stdio::null()
    };
    let mut output = tempfile::tempfile().map_err(error)?;
    let mut command = Command::new(executable);
    command
        .current_dir(stage.path())
        .arg(scope)
        .arg(input)
        .stdin(stdin)
        .stdout(output.try_clone().map_err(error)?)
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    wait_for_helper(
        &mut command.spawn().map_err(error)?,
        helper.name,
        helper.timeout,
    )?;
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

pub(super) fn wait_for_helper(child: &mut Child, name: &str, timeout: Duration) -> Result<()> {
    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => return Ok(()),
            Ok(Some(status)) => return Err(format!("The {name} helper failed ({status}).")),
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(50)),
            result => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(result.err().map_or_else(
                    || format!("The {name} helper timed out. Refresh to check the result."),
                    error,
                ));
            }
        }
    }
}

#[tauri::command]
pub async fn community_calendar(window: WebviewWindow, token: String, action: Value) -> Result<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let identity = official_session(&window, &token, MEETINGS)?;
        if ![Permission::DeviceSecrets, Permission::NetworkRequest]
            .iter().all(|grant| identity.project_grants.contains(grant))
            || serde_json::to_vec(&action).map_err(error)?.len() > 32768
        {
            return Err("Check calendar permissions and request size.".into());
        }
        if crate::offline::enabled() {
            return Err(crate::offline::PAUSED.into());
        }
        run(window.app_handle(), &identity, Helper {
            executable: "lode-meeting-notes",
            name: "Meeting Notes",
            timeout: Duration::from_secs(180),
            response_limit: 4096 * 1024,
        }, Path::new("."), &action)
    }).await.map_err(error)?
}
