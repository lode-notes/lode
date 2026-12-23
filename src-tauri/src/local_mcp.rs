mod http;
mod vault;

use self::{http::Server, vault::Vault};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, VecDeque},
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{Manager, State, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_fs::FsExt;
use tokio::{net::TcpListener, sync::oneshot};
use uuid::Uuid;

const PROJECT_CHANGED: &str = "The open project changed. Open MCP settings again.";

#[derive(Default)]
pub(crate) struct LocalMcp(Mutex<HashMap<String, Workspace>>);

struct Workspace {
    project: Option<PathBuf>,
    generation: Uuid,
    server: Option<Server>,
    activity: ActivityLog,
}

type ActivityLog = Arc<Mutex<VecDeque<Activity>>>;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Activity {
    time: u64,
    client: String,
    action: &'static str,
    outcome: &'static str,
    path: Option<String>,
}

fn record(
    log: &ActivityLog,
    client: &str,
    action: &'static str,
    outcome: &'static str,
    path: Option<String>,
) {
    let mut entries = log.lock().unwrap();
    entries.push_front(Activity {
        time: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64,
        client: client.into(),
        action,
        outcome,
        path,
    });
    entries.truncate(100);
}

#[derive(Serialize)]
pub(crate) struct Status {
    sharing: Option<http::Sharing>,
    activity: Vec<Activity>,
}

impl Workspace {
    fn status(&self) -> Status {
        let sharing = self.server.as_ref().map(Server::sharing);
        Status {
            sharing,
            activity: self.activity.lock().unwrap().iter().cloned().collect(),
        }
    }
}

impl LocalMcp {
    pub(crate) fn close_window(&self, label: &str) {
        self.0.lock().unwrap().remove(label);
    }
}

#[tauri::command]
pub(crate) fn mcp_workspace(
    state: State<'_, LocalMcp>,
    window: WebviewWindow,
    project: Option<PathBuf>,
) {
    let mut workspaces = state.0.lock().unwrap();
    if workspaces
        .get(window.label())
        .is_some_and(|entry| entry.project == project)
    {
        return;
    }
    workspaces.insert(
        window.label().into(),
        Workspace {
            project,
            generation: Uuid::new_v4(),
            server: None,
            activity: ActivityLog::default(),
        },
    );
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub(crate) enum Request {
    Status,
    Start { folder: String },
    Stop,
    Disconnect { id: String },
}

#[tauri::command]
pub(crate) async fn mcp_settings(
    window: WebviewWindow,
    project: PathBuf,
    request: Request,
) -> Result<Status, String> {
    let state = window.state::<LocalMcp>();
    let label = window.label();
    let generation = {
        let mut workspaces = state.0.lock().unwrap();
        let workspace = workspaces
            .get_mut(label)
            .filter(|entry| entry.project.as_deref() == Some(&project))
            .ok_or(PROJECT_CHANGED)?;
        match &request {
            Request::Status => return Ok(workspace.status()),
            Request::Stop => {
                workspace.server.take();
                workspace.generation = Uuid::new_v4();
                return Ok(workspace.status());
            }
            Request::Disconnect { id } => {
                if let Some(server) = &workspace.server {
                    server.disconnect(id, "Revoked");
                }
                return Ok(workspace.status());
            }
            Request::Start { .. } if workspace.server.is_some() => return Ok(workspace.status()),
            Request::Start { .. } => workspace.generation,
        }
    };
    let Request::Start { folder } = request else {
        unreachable!()
    };
    let scope = window.fs_scope();
    let root = dunce::canonicalize(&project).map_err(|_| "The project folder is unavailable.")?;
    if !project.is_absolute() || !scope.is_allowed(&root) {
        return Err("Open a local project before sharing notes.".into());
    }
    let vault = Vault::open(&root, folder)?;
    let shared = root.join(&vault.folder);
    if !scope.is_allowed(&shared) {
        return Err("That folder is unavailable.".into());
    }
    let shared_label = shared.display().to_string();
    let (send, answer) = oneshot::channel();
    confirm(&window, "Share project notes over MCP",
        format!("Allow local MCP clients you approve to search and read saved Markdown notes in this folder?\n\n{shared_label}"),
        "Start sharing", "Cancel", move |allowed| { let _ = send.send(allowed); });
    let allowed = answer.await.unwrap_or(false);
    let listener = if allowed {
        Some(
            TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))
                .await
                .map_err(|error| format!("Could not start MCP sharing. {error}"))?,
        )
    } else {
        None
    };
    let mut workspaces = state.0.lock().unwrap();
    let workspace = workspaces
        .get_mut(label)
        .filter(|entry| entry.generation == generation)
        .ok_or(PROJECT_CHANGED)?;
    if let Some(listener) = listener.filter(|_| workspace.server.is_none()) {
        let owner = window.clone();
        workspace.server = Some(Server::start(
            listener,
            vault,
            workspace.activity.clone(),
            move |client, reply| {
                confirm(&owner, "Approve an MCP connection",
                format!("Allow the client identifying itself as “{client}” to search and read saved Markdown notes in this folder?\n\n{shared_label}"),
                "Allow", "Deny", reply);
            },
        )?);
    }
    Ok(workspace.status())
}

fn confirm(
    window: &WebviewWindow,
    title: &str,
    message: String,
    allow: &str,
    deny: &str,
    reply: impl FnOnce(bool) + Send + 'static,
) {
    let dialog = window.dialog().message(message).title(title).buttons(
        MessageDialogButtons::OkCancelCustom(allow.into(), deny.into()),
    );
    #[cfg(any(windows, target_os = "macos"))]
    let dialog = dialog.parent(window);
    dialog.show(reply);
}
