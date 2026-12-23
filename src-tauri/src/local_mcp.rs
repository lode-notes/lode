mod attachments;
mod clients;
mod edit;
mod http;
mod index;
mod outline;
mod query;
mod retrieval;
mod semantic;
mod tasks;
mod vault;
mod workflows;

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
    owner: Option<String>,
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
#[serde(rename_all = "camelCase")]
pub(crate) struct Status {
    sharing: Option<http::Sharing>,
    activity: Vec<Activity>,
    #[serde(skip_serializing_if = "Option::is_none")]
    prepared_edit: Option<http::PreparedEdit>,
    #[serde(skip_serializing_if = "Option::is_none")]
    prepared_batch: Option<Vec<http::PreparedEdit>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    connection_test: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    client_token: Option<String>,
    remembered_clients: Vec<clients::Remembered>,
    attachment_search_available: bool,
}

impl Workspace {
    fn status(&self, client_file: &std::path::Path) -> Result<Status, String> {
        let sharing = self.server.as_ref().map(Server::sharing);
        let remembered_clients = match &self.server {
            Some(server) => server.remembered(),
            None => clients::Clients::load(client_file)?.public(),
        };
        Ok(Status {
            sharing,
            activity: self.activity.lock().unwrap().iter().cloned().collect(),
            prepared_edit: None,
            prepared_batch: None,
            connection_test: None,
            client_token: None,
            remembered_clients,
            attachment_search_available: true,
        })
    }
}

impl LocalMcp {
    pub(crate) fn close_window(&self, label: &str) {
        self.0.lock().unwrap().remove(label);
    }
}

#[cfg(desktop)]
pub(crate) fn open_citation(app: &tauri::AppHandle, url: &reqwest::Url) -> bool {
    use tauri::Emitter;
    if url.scheme() != "lode" || url.host_str() != Some("mcp-note") || url.as_str().len() > 8192
        || !url.username().is_empty() || url.password().is_some() || url.port().is_some() || url.fragment().is_some()
    { return false; }
    let Some(generation) = url.path().strip_prefix('/').and_then(|id| Uuid::parse_str(id).ok()) else { return false; };
    let (mut path, mut heading) = (None, None);
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "path" if path.is_none() => path = Some(value.into_owned()),
            "heading" if heading.is_none() => heading = Some(value.into_owned()),
            _ => return false,
        }
    }
    let Some(path) = path else { return false; };
    let state = app.state::<LocalMcp>();
    let target = state.0.lock().unwrap().iter().find_map(|(label, workspace)| {
        let project = workspace.project.as_ref()?;
        (workspace.generation == generation && workspace.server.as_ref().is_some_and(|server| server.can_open_citation(&path, heading.as_deref())))
            .then(|| (label.clone(), project.clone()))
    });
    let Some((label, project)) = target else { return false; };
    let Some(window) = app.get_webview_window(&label) else { return false; };
    crate::tray::restore(&window);
    let _ = window.emit_to(window.label(), "mcp-open-citation",
        serde_json::json!({"project":project,"path":path,"heading":heading.unwrap_or_default()}));
    true
}

#[tauri::command]
pub(crate) fn mcp_workspace(
    state: State<'_, LocalMcp>,
    window: WebviewWindow,
    project: Option<PathBuf>,
    owner: Option<String>,
) {
    let mut workspaces = state.0.lock().unwrap();
    if workspaces
        .get(window.label())
        .is_some_and(|entry| entry.project == project && entry.owner == owner)
    {
        return;
    }
    workspaces.insert(
        window.label().into(),
        Workspace {
            project,
            owner,
            generation: Uuid::new_v4(),
            server: None,
            activity: ActivityLog::default(),
        },
    );
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub(crate) enum Request {
    Status,
    Start {
        folder: String,
        #[serde(default)]
        allow_drafts: bool,
        #[serde(default)]
        allow_edits: bool,
        #[serde(default)]
        allow_attachments: bool,
        semantic_model: Option<String>,
        #[serde(default)]
        workflows: Vec<workflows::Workflow>,
    },
    Stop,
    TestConnection,
    RememberClient { id: String },
    RevokeClient { id: Uuid },
    Disconnect { id: String },
    PrepareEdit { id: Uuid },
    PrepareBatch { id: Uuid, selected: Vec<usize> },
    CheckDaily { id: Uuid, path: String },
    FinishDraft { id: Uuid, saved: bool },
}

#[tauri::command]
pub(crate) async fn mcp_settings(
    window: WebviewWindow,
    project: PathBuf,
    request: Request,
) -> Result<Status, String> {
    let state = window.state::<LocalMcp>();
    let label = window.label();
    let root = dunce::canonicalize(&project).map_err(|_| "The project folder is unavailable.")?;
    let directory = window.path().app_local_data_dir().map_err(|error| error.to_string())?;
    let client_file = clients::Clients::file(&directory, &root);
    if matches!(request, Request::TestConnection) {
        let (generation, sharing) = {
            let workspaces = state.0.lock().unwrap();
            let workspace = workspaces.get(label).filter(|entry| entry.project.as_deref() == Some(&project)).ok_or(PROJECT_CHANGED)?;
            let sharing = workspace.server.as_ref().ok_or("Start sharing before testing the connection.")?.sharing();
            (workspace.generation, sharing)
        };
        Server::test(sharing.url, sharing.token).await?;
        let workspaces = state.0.lock().unwrap();
        let workspace = workspaces.get(label).filter(|entry| entry.generation == generation).ok_or(PROJECT_CHANGED)?;
        let mut status = workspace.status(&client_file)?;
        status.connection_test = Some("Lode reached the local MCP endpoint and received a valid reply. Connect from your client and check Approved connections to verify its setup.".into());
        return Ok(status);
    }
    let generation = {
        let mut workspaces = state.0.lock().unwrap();
        if matches!(request, Request::Start { .. } | Request::RevokeClient { .. })
            && workspaces.iter().any(|(other, entry)| other != label &&
                entry.server.as_ref().is_some_and(|server| server.uses_client_file(&client_file)))
        {
            return Err("Manage MCP access in the window already sharing this project.".into());
        }
        let workspace = workspaces
            .get_mut(label)
            .filter(|entry| entry.project.as_deref() == Some(&project))
            .ok_or(PROJECT_CHANGED)?;
        match &request {
            Request::Status => return workspace.status(&client_file),
            Request::Stop => {
                workspace.server.take();
                workspace.generation = Uuid::new_v4();
                return workspace.status(&client_file);
            }
            Request::Disconnect { id } => {
                if let Some(server) = &workspace.server {
                    server.disconnect(id, "Disconnected");
                }
                return workspace.status(&client_file);
            }
            Request::RememberClient { id } => {
                let server = workspace.server.as_ref().ok_or("Start sharing before remembering a client.")?;
                let token = server.remember(id)?;
                let mut status = workspace.status(&client_file)?;
                status.client_token = Some(token);
                return Ok(status);
            }
            Request::RevokeClient { id } => {
                if let Some(server) = &workspace.server {
                    server.revoke(*id)?;
                } else {
                    let mut clients = clients::Clients::load(&client_file)?;
                    clients.entries.retain(|entry| entry.id != *id);
                    clients.save(&client_file)?;
                }
                return workspace.status(&client_file);
            }
            Request::FinishDraft { id, saved } => {
                if let Some(server) = &workspace.server {
                    server.finish_draft(*id, *saved);
                }
                return workspace.status(&client_file);
            }
            Request::PrepareEdit { id } => {
                let server = workspace.server.as_ref().ok_or("This edit is no longer available.")?;
                let edit = server.prepare_edit(*id)?;
                let mut status = workspace.status(&client_file)?;
                status.prepared_edit = Some(edit);
                return Ok(status);
            }
            Request::PrepareBatch { id, selected } => {
                let server = workspace.server.as_ref().ok_or("This batch is no longer available.")?;
                let updates = server.prepare_batch(*id, selected)?;
                let mut status = workspace.status(&client_file)?;
                status.prepared_batch = Some(updates);
                return Ok(status);
            }
            Request::CheckDaily { id, path } => {
                let server = workspace.server.as_ref().ok_or("This daily note proposal is no longer available.")?;
                server.check_daily(*id, path)?;
                return workspace.status(&client_file);
            }
            Request::TestConnection => unreachable!(),
            Request::Start { .. } if workspace.server.is_some() => return workspace.status(&client_file),
            Request::Start { .. } => workspace.generation,
        }
    };
    let Request::Start {
        folder,
        allow_drafts,
        allow_edits,
        allow_attachments,
        semantic_model,
        workflows,
    } = request else {
        unreachable!()
    };
    let scope = window.fs_scope();
    if !project.is_absolute() || !scope.is_allowed(&root) {
        return Err("Open a local project before sharing notes.".into());
    }
    let mut vault = Vault::open(&root, folder)?;
    vault.navigation = Some(generation);
    vault.allow_attachments = allow_attachments;
    let shared = root.join(&vault.folder);
    if !scope.is_allowed(&shared) {
        return Err("That folder is unavailable.".into());
    }
    let shared_label = shared.display().to_string();
    let allow_edits = allow_edits && allow_drafts;
    let semantic_model = semantic_model.map(|model| model.trim().to_owned()).filter(|model| !model.is_empty());
    if semantic_model.as_ref().is_some_and(|model| model.len() > 120) {
        return Err("Enter an installed local Ollama model name up to 120 bytes.".into());
    }
    workflows::validate(&workflows)?;
    let documents = if allow_attachments { "saved Markdown notes and text from PDF attachments" } else { "saved Markdown notes" };
    let proposals = if allow_edits {
        " and queue new notes and edits for your review"
    } else if allow_drafts {
        " and queue new drafts for your review"
    } else {
        ""
    };
    let access = format!("browse, search, and read {documents}{proposals}");
    let (send, answer) = oneshot::channel();
    confirm(&window, "Share project notes over MCP",
        format!("Allow local MCP clients you approve to {access} in this folder?\n\n{shared_label}"),
        "Start sharing", "Cancel", move |allowed| { let _ = send.send(allowed); });
    let allowed = answer.await.unwrap_or(false);
    let remembered = clients::Clients::load(&client_file)?;
    let port = if remembered.entries.is_empty() { 0 } else { remembered.port };
    let listener = if allowed {
        Some(
            TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port))
                .await
                .map_err(|error| format!("Could not start MCP sharing on loopback port {port}. Close another window sharing this project or free the port, then retry. {error}"))?,
        )
    } else {
        None
    };
    let mut workspaces = state.0.lock().unwrap();
    if workspaces.iter().any(|(other, entry)| other != label &&
        entry.server.as_ref().is_some_and(|server| server.uses_client_file(&client_file)))
    {
        return Err("This project is already shared in another window.".into());
    }
    let workspace = workspaces
        .get_mut(label)
        .filter(|entry| entry.generation == generation)
        .ok_or(PROJECT_CHANGED)?;
    if let Some(listener) = listener.filter(|_| workspace.server.is_none()) {
        let remembered = clients::Clients::load(&client_file)?;
        if !remembered.entries.is_empty() && listener.local_addr().map_err(|error| error.to_string())?.port() != remembered.port {
            return Err("Remembered MCP access changed. Start sharing again.".into());
        }
        let owner = window.clone();
        workspace.server = Some(Server::start(
            listener,
            vault,
            allow_drafts,
            allow_edits,
            workspace.activity.clone(),
            Some((client_file.clone(), remembered)),
            semantic_model,
            workflows,
            move |client, reply| {
                confirm(&owner, "Approve an MCP connection",
                format!("Allow the client identifying itself as “{client}” to {access} in this folder?\n\n{shared_label}"),
                "Allow", "Deny", reply);
            },
        )?);
    }
    workspace.status(&client_file)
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
