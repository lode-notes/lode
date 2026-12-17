use super::*;
use rquickjs::{function::MutFn, Context, Ctx, Function, Promise, Runtime};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{atomic::AtomicU32, mpsc, Arc},
    time::{Duration, Instant},
};
use tauri::ipc::Channel;

const MAX_MESSAGE: usize = 1024 * 1024;
const MAX_CALLS: u32 = 64;
const MAX_OUTPUT: usize = 256 * 1024;
const MAX_PANEL_STATE: usize = 16 * 1024;
const MAX_PANEL_FIELD: usize = 1024;
const MAX_STORAGE_VALUE: usize = 16 * 1024;
const BOOTSTRAP: &str = include_str!("runtime.js");

#[derive(Default)]
pub(super) struct Runner {
    serial: AtomicU32,
    busy: AtomicBool,
    waiting: Mutex<Option<Waiting>>,
    guests: Mutex<HashMap<(String, String), Guest>>,
}

impl Runner {
    pub(super) fn close_window(&self, label: &str) {
        if let Ok(mut guests) = self.guests.lock() {
            guests.retain(|(window, _), _| window != label);
        }
    }
}

struct Guest {
    token: String,
    sha256: String,
    sandbox: Option<Sandbox>,
}

struct Waiting {
    run: u32,
    call: u32,
    reply: mpsc::SyncSender<String>,
}

struct Busy<'a>(&'a Runner);
impl Drop for Busy<'_> {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.0.waiting.lock() {
            *guard = None;
        }
        self.0.busy.store(false, Ordering::Release);
    }
}

#[derive(Serialize)]
pub struct Request {
    run: u32,
    call: u32,
    operation: String,
    args: Vec<Value>,
    permissions: Vec<Permission>,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Invocation {
    Command {
        command: String,
    },
    Paste {
        markdown: String,
        source: PasteSource,
    },
    Panel {
        panel: String,
        action: Option<String>,
        state: Option<String>,
        #[serde(default)]
        values: settings::Values,
    },
    Event {
        event: LifecycleEvent,
    },
    Analyze {
        path: String,
        markdown: String,
    },
    Complete {
        path: String,
        markdown: String,
        cursor: usize,
        prefix: String,
        explicit: bool,
    },
    Render {
        renderer: String,
        mode: RenderKind,
        path: String,
        text: String,
        #[serde(default)]
        interaction: Option<RenderAction>,
    },
    Service {
        endpoint: String,
        caller: String,
        data: Value,
    },
    Postprocess {
        path: String,
        html: String,
    },
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct RenderAction {
    action: String,
    state: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum FileKind {
    Note,
    Folder,
    Attachment,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ExternalChange {
    Created,
    Modified,
    Deleted,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum VaultChangeOrigin {
    Lode,
    Disk,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum FileOperation {
    Create,
    Modify,
    Move,
    Trash,
    Restore,
    Delete,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VaultChangeEntry {
    cursor: u64,
    operation: FileOperation,
    path: String,
    kind: FileKind,
    origin: VaultChangeOrigin,
    #[serde(skip_serializing_if = "Option::is_none")]
    previous_path: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SyncStatus {
    Complete,
    Error,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "kebab-case", deny_unknown_fields)]
pub enum LifecycleEvent {
    ProjectOpen,
    ProjectClose,
    FileCreate {
        path: String,
        kind: FileKind,
    },
    FileRestore {
        path: String,
        kind: FileKind,
    },
    MetadataChange {
        path: String,
    },
    LinkChange {
        path: String,
    },
    ExternalEdit {
        path: String,
        change: ExternalChange,
    },
    Sync {
        status: SyncStatus,
        #[serde(skip_serializing_if = "Option::is_none")]
        changed: Option<bool>,
    },
    QueryChange {
        id: String,
        page: Value,
    },
    NoteOpen {
        path: String,
    },
    NoteSave {
        path: String,
    },
    NoteRename {
        #[serde(rename = "previousPath")]
        previous_path: String,
        path: String,
    },
    NoteTrash {
        path: String,
    },
    FilesChanged,
    Timer {
        id: String,
    },
    WorkspaceChange {
        path: Option<String>,
        view: Option<String>,
        pane: usize,
        paths: Vec<String>,
    },
    IndexReady,
    VaultChange {
        changes: Vec<VaultChangeEntry>,
    },
    NoteCacheChange {
        path: String,
        origin: VaultChangeOrigin,
    },
    Job {
        key: String,
        task: String,
        data: Value,
        attempt: u8,
    },
}

impl LifecycleEvent {
    fn event_type(&self) -> LifecycleType {
        match self {
            Self::ProjectOpen => LifecycleType::ProjectOpen,
            Self::ProjectClose => LifecycleType::ProjectClose,
            Self::FileCreate { .. } => LifecycleType::FileCreate,
            Self::FileRestore { .. } => LifecycleType::FileRestore,
            Self::MetadataChange { .. } => LifecycleType::MetadataChange,
            Self::LinkChange { .. } => LifecycleType::LinkChange,
            Self::ExternalEdit { .. } => LifecycleType::ExternalEdit,
            Self::Sync { .. } => LifecycleType::Sync,
            Self::QueryChange { .. } => LifecycleType::QueryChange,
            Self::NoteOpen { .. } => LifecycleType::NoteOpen,
            Self::NoteSave { .. } => LifecycleType::NoteSave,
            Self::NoteRename { .. } => LifecycleType::NoteRename,
            Self::NoteTrash { .. } => LifecycleType::NoteTrash,
            Self::FilesChanged => LifecycleType::FilesChanged,
            Self::Timer { .. } => LifecycleType::Timer,
            Self::WorkspaceChange { .. } => LifecycleType::WorkspaceChange,
            Self::IndexReady => LifecycleType::IndexReady,
            Self::VaultChange { .. } => LifecycleType::VaultChange,
            Self::NoteCacheChange { .. } => LifecycleType::NoteCacheChange,
            Self::Job { .. } => LifecycleType::Job,
        }
    }
}

impl Invocation {
    fn pure(&self) -> bool {
        matches!(
            self,
            Self::Analyze { .. }
                | Self::Complete { .. }
                | Self::Render { .. }
                | Self::Service { .. }
                | Self::Postprocess { .. }
        )
    }

    fn no_output(&self) -> bool {
        matches!(self, Self::Command { .. } | Self::Event { .. })
    }

    fn declared(&self, manifest: &Manifest) -> bool {
        match self {
            Self::Command { command } => manifest.commands.iter().any(|entry| entry.id == *command),
            Self::Paste { markdown, .. } => {
                manifest.paste_transform && markdown.len() <= MAX_OUTPUT
            }
            Self::Panel {
                panel,
                action,
                state,
                values,
            } => {
                manifest.panels.iter().any(|entry| entry.id == *panel)
                    && action.as_deref().is_none_or(|id| slug(id, 48))
                    && state
                        .as_ref()
                        .is_none_or(|value| value.len() <= MAX_PANEL_STATE)
                    && (values.is_empty()
                        || (manifest.api_version >= 2
                            && action.is_some()
                            && values.len() <= 64
                            && values.iter().all(|(id, value)| {
                                slug(id, 48)
                                    && match value {
                                        settings::Value::Text(value) => {
                                            value.len() <= MAX_PANEL_FIELD
                                        }
                                        settings::Value::Toggle(_) => true,
                                    }
                            })))
            }
            Self::Event { event } => {
                manifest.api_version >= 3
                    && (matches!(
                        event,
                        LifecycleEvent::Timer { .. } | LifecycleEvent::Job { .. }
                    ) || manifest.permissions.contains(&Permission::Read))
                    && manifest.events.contains(&event.event_type())
                    && (!event.event_type().v4() || manifest.api_version >= 4)
                    && (!event.event_type().v14() || manifest.api_version >= 14)
                    && match event {
                        LifecycleEvent::QueryChange { id, page } => {
                            manifest.queries.contains(id) && page.to_string().len() <= MAX_OUTPUT
                        }
                        LifecycleEvent::Timer { id } => {
                            manifest.api_version >= 5 && manifest.timers.contains(id)
                        }
                        LifecycleEvent::FilesChanged => manifest.api_version >= 5,
                        LifecycleEvent::WorkspaceChange {
                            path,
                            view,
                            pane,
                            paths,
                        } => {
                            manifest.api_version >= 7
                                && path.as_ref().is_none_or(|path| path.len() <= 1024)
                                && matches!(
                                    view.as_deref(),
                                    None | Some("source" | "live" | "read" | "split")
                                )
                                && *pane < 8
                                && paths.len() <= 128
                                && paths.iter().all(|path| path.len() <= 1024)
                        }
                        LifecycleEvent::IndexReady => manifest.api_version >= 7,
                        LifecycleEvent::VaultChange { changes } => {
                            (1..=32).contains(&changes.len())
                                && changes.iter().all(|change| {
                                    (1..=9_007_199_254_740_991).contains(&change.cursor)
                                        && !change.path.is_empty()
                                        && change.path.len() <= 4096
                                        && change.previous_path.as_ref().is_none_or(|path| !path.is_empty() && path.len() <= 4096)
                                        && (matches!(change.operation, FileOperation::Move) == change.previous_path.is_some())
                                })
                                && changes.windows(2).all(|pair| pair[0].cursor < pair[1].cursor)
                        }
                        LifecycleEvent::NoteCacheChange { path, .. } => !path.is_empty() && path.len() <= 4096,
                        LifecycleEvent::Job {
                            key,
                            task,
                            data,
                            attempt,
                        } => {
                            manifest.api_version >= 7
                                && manifest.permissions.contains(&Permission::ProcessRun)
                                && manifest.jobs.contains(task)
                                && slug(key, 48)
                                && (1..=5).contains(attempt)
                                && data.to_string().len() <= 8192
                        }
                        _ => true,
                    }
            }
            Self::Analyze { path, markdown } | Self::Complete { path, markdown, .. } => {
                let hook = if matches!(self, Self::Analyze { .. }) {
                    EditorHook::Analyze
                } else {
                    EditorHook::Complete
                };
                manifest.api_version >= 3
                    && manifest.permissions.contains(&Permission::EditorRead)
                    && manifest.editor.contains(&hook)
                    && path.len() <= 1024
                    && markdown.len() <= MAX_OUTPUT
                    && match self {
                        Self::Complete { cursor, prefix, .. } => {
                            *cursor <= markdown.encode_utf16().count() && prefix.len() <= 256
                        }
                        _ => true,
                    }
            }
            Self::Render {
                renderer,
                mode,
                path,
                text,
                interaction,
            } => {
                manifest.api_version >= 3
                    && manifest.permissions.contains(&Permission::Read)
                    && manifest
                        .renderers
                        .iter()
                        .any(|entry| &entry.id == renderer && &entry.kind == mode)
                    && path.len() <= 1024
                    && text.len() <= 16 * 1024
                    && interaction.as_ref().is_none_or(|input| {
                        manifest.api_version >= 4
                            && slug(&input.action, 48)
                            && input
                                .state
                                .as_ref()
                                .is_none_or(|state| state.len() <= MAX_PANEL_STATE)
                    })
            }
            Self::Service {
                endpoint,
                caller,
                data,
            } => {
                manifest.api_version >= 4
                    && manifest.services.contains(endpoint)
                    && plugin_id(caller)
                    && data.to_string().len() <= 32 * 1024
            }
            Self::Postprocess { path, html } => {
                manifest.api_version >= 5
                    && manifest.postprocess
                    && manifest
                        .permissions
                        .contains(&Permission::MarkdownPostprocess)
                    && path.len() <= 1024
                    && html.len() <= MAX_OUTPUT
            }
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum Output {
    Paste(String),
    Panel(PanelView),
    Extension(Value),
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PanelView {
    blocks: Vec<PanelBlock>,
    #[serde(skip_serializing_if = "Option::is_none")]
    state: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    document: Option<PanelDocument>,
    #[serde(skip_serializing_if = "Option::is_none")]
    close: Option<bool>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct PanelDocument {
    html: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    css: Option<String>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "lowercase", deny_unknown_fields)]
enum PanelBlock {
    Heading {
        text: String,
    },
    Text {
        text: String,
    },
    Button {
        label: String,
        action: String,
    },
    List {
        items: Vec<String>,
    },
    Input {
        id: String,
        label: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        value: Option<String>,
    },
    Checkbox {
        id: String,
        label: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        value: Option<bool>,
    },
    Select {
        id: String,
        label: String,
        options: Vec<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        value: Option<String>,
    },
}

impl PanelView {
    fn parse(output: &str, api_version: u32) -> Result<Self> {
        let view: Self = serde_json::from_str(output)
            .map_err(|_| "The plugin returned an invalid panel view.")?;
        let mut ids = HashSet::new();
        let mut field = |id: &String, label: &str| {
            api_version >= 2 && slug(id, 48) && text(label, 100) && ids.insert(id.clone())
        };
        if (api_version < 7 && view.close.is_some())
            || view.document.as_ref().is_some_and(|document| {
                api_version < 5
                    || document.html.len() > 128 * 1024
                    || document
                        .css
                        .as_ref()
                        .is_some_and(|css| css.len() > 32 * 1024)
            })
            || view.blocks.len() > 64
            || !view.blocks.iter().all(|block| match block {
                PanelBlock::Heading { text: heading } => text(heading, 160),
                PanelBlock::Text { text } => text.len() <= 32 * 1024,
                PanelBlock::Button { label, action } => text(label, 100) && slug(action, 48),
                PanelBlock::List { items } => {
                    api_version >= 2
                        && items.len() <= 64
                        && items.iter().all(|item| item.len() <= MAX_PANEL_FIELD)
                }
                PanelBlock::Input { id, label, value } => {
                    field(id, label)
                        && value.as_ref().is_none_or(|value| {
                            value.len() <= MAX_PANEL_FIELD && !value.chars().any(char::is_control)
                        })
                }
                PanelBlock::Checkbox { id, label, .. } => field(id, label),
                PanelBlock::Select {
                    id,
                    label,
                    options,
                    value,
                } => {
                    field(id, label)
                        && !options.is_empty()
                        && options.len() <= 32
                        && options.iter().all(|option| text(option, 100))
                        && options.iter().collect::<HashSet<_>>().len() == options.len()
                        && value.as_ref().is_none_or(|value| options.contains(value))
                }
            })
            || view
                .state
                .as_ref()
                .is_some_and(|value| value.len() > MAX_PANEL_STATE)
        {
            return Err(
                "The plugin returned a panel view with invalid or oversized content.".into(),
            );
        }
        Ok(view)
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum PasteSource {
    Text,
    Html,
}

fn reject(message: impl Into<String>) -> String {
    json!({ "ok": false, "error": message.into() }).to_string()
}

#[tauri::command]
pub fn community_reply(
    state: State<'_, Community>,
    run: u32,
    call: u32,
    ok: bool,
    value: Value,
) -> Result<()> {
    let mut waiting = state.runtime.waiting.lock().map_err(error)?;
    if waiting
        .as_ref()
        .is_some_and(|request| request.run == run && request.call == call)
    {
        let payload = if ok {
            json!({ "ok": true, "value": value }).to_string()
        } else {
            reject(value.as_str().unwrap_or("Plugin request denied."))
        };
        let payload = if payload.len() <= MAX_MESSAGE {
            payload
        } else {
            reject("Plugin response exceeds Lode's limit.")
        };
        if let Some(request) = waiting.take() {
            let _ = request.reply.try_send(payload);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn community_run(
    app: AppHandle,
    window: tauri::Window,
    id: String,
    sha256: String,
    invocation: Invocation,
    requests: Channel<Request>,
    session: Option<String>,
) -> Result<Option<Output>> {
    let root = root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Community>();
        let runner = &state.runtime;
        let service = matches!(invocation, Invocation::Service { .. });
        if !service && runner.busy.swap(true, Ordering::AcqRel) {
            return Err("Another plugin is running.".into());
        }
        let _busy = (!service).then(|| Busy(runner));
        let (bundle, values, official) = {
            let _guard = state.store.lock().map_err(error)?;
            let folder = plugin_folder(&root, &id)?;
            let active = selection(&folder)?
                .ok_or("Plugin is not installed.")?
                .active;
            let official = active.official();
            if !state.is_enabled(official) {
                return Err("This plugin is off.".into());
            }
            if active.sha256 != sha256 || catalog::blocked(&root, &active) {
                return Err("This plugin release is not active or is blocked.".into());
            }
            let bundle = load_bundle(&folder, &active)?;
            for dependency in &bundle.manifest.dependencies {
                let dependency_folder = plugin_folder(&root, &dependency.id)?;
                let unavailable = || {
                    format!(
                        "Required plugin {} is unavailable or incompatible.",
                        dependency.id
                    )
                };
                let provider = selection(&dependency_folder)?
                    .ok_or_else(unavailable)?
                    .active;
                if !state.is_enabled(provider.official()) || catalog::blocked(&root, &provider) {
                    return Err(unavailable());
                }
                let manifest = load_bundle(&dependency_folder, &provider)?.manifest;
                if !manifest.runs_here() || !dependency.accepts(&manifest) {
                    return Err(unavailable());
                }
            }
            let values = settings::load(&folder, &bundle.manifest.settings);
            (bundle, values, official)
        };
        if bundle.manifest.id != id {
            return Err("Installed plugin ID does not match its manifest.".into());
        }
        if !bundle.manifest.runs_here() || !invocation.declared(&bundle.manifest) {
            return Err("Undeclared plugin entry point or invalid plugin input.".into());
        }
        let is_paste = matches!(invocation, Invocation::Paste { .. });
        let api_version = bundle.manifest.api_version;
        let is_panel = matches!(invocation, Invocation::Panel { .. });
        let is_event = matches!(invocation, Invocation::Event { .. });
        let read_only = matches!(
            invocation,
            Invocation::Event {
                event: LifecycleEvent::ProjectClose
                    | LifecycleEvent::QueryChange { .. }
                    | LifecycleEvent::FilesChanged
            }
        );
        let pure = invocation.pure();
        let run = runner.serial.fetch_add(1, Ordering::Relaxed);
        let mut call = 0;
        let deadline = Instant::now()
            + if is_paste || pure {
                Duration::from_millis(150)
            } else if is_event {
                Duration::from_secs(2)
            } else {
                Duration::from_secs(5)
            };
        let stop: Arc<dyn Fn() -> bool + Send + Sync> = {
            let app = app.clone();
            Arc::new(move || {
                Instant::now() >= deadline || !app.state::<Community>().is_enabled(official)
            })
        };
        let permissions = bundle.manifest.permissions.clone();
        let network_origins = bundle.manifest.network_origins.clone();
        let session = session.filter(|token| {
            api_version >= 5
                && !pure
                && !is_paste
                && slug(token, 48)
                && permissions.contains(&Permission::ProcessRun)
        });
        let request_app = app.clone();
        let request_stop = stop.clone();
        let bridge = move |operation: String, args: String| {
            let state = request_app.state::<Community>();
            let runner = &state.runtime;
            call += 1;
            if call > MAX_CALLS || Instant::now() >= deadline || args.len() > MAX_MESSAGE {
                return reject("The plugin exceeded its request limit.");
            }
            if !hook_allows(api_version, is_paste, is_panel, &operation)
                || pure
                || (is_event
                    && !event_allows(
                        &operation,
                        !read_only && permissions.contains(&Permission::BackgroundWrite),
                    ))
                || !state.is_enabled(official)
            {
                return reject(format!(
                    "{operation} is unavailable in this plugin hook or profile."
                ));
            }
            if !allowed_for_version(&permissions, api_version, &operation) {
                return reject(format!(
                    "{operation} requires {} in the plugin manifest.",
                    required_permission(api_version, &operation)
                        .unwrap_or("a supported permission")
                ));
            }
            let Ok(args) = serde_json::from_str::<Vec<Value>>(&args) else {
                return reject("Invalid plugin request.");
            };
            if !valid_args(&operation, &args) {
                return reject("Invalid arguments to the Lode API.");
            }
            if operation == "network.request"
                && !parse_plugin_url(args[0].as_str().unwrap())
                    .is_ok_and(|url| network_origins.contains(&url.origin().ascii_serialization()))
            {
                return reject("The request URL is outside the plugin's declared HTTPS origins.");
            }
            let network = (operation == "network.request").then(|| args.clone());
            let mut grants = required_grant(api_version, &operation)
                .into_iter()
                .collect::<Vec<_>>();
            if is_event && !event_allows(&operation, false) {
                grants.push(Permission::BackgroundWrite);
            }
            let (reply, response) = mpsc::sync_channel(1);
            if let Ok(mut waiting) = runner.waiting.lock() {
                *waiting = Some(Waiting { run, call, reply });
            } else {
                return reject("Plugin request unavailable.");
            }
            if requests
                .send(Request {
                    run,
                    call,
                    operation,
                    args,
                    permissions: grants,
                })
                .is_err()
            {
                return reject("Lode is no longer receiving plugin requests.");
            }
            loop {
                let remaining = deadline.saturating_duration_since(Instant::now());
                if remaining.is_zero() || !state.is_enabled(official) {
                    return reject("The plugin stopped or timed out.");
                }
                match response.recv_timeout(remaining.min(Duration::from_millis(50))) {
                    Ok(response) => {
                        if let Some(args) = network.filter(|_| {
                            serde_json::from_str::<Value>(&response)
                                .is_ok_and(|value| value["ok"].as_bool() == Some(true))
                        }) {
                            if request_stop() {
                                return reject("The plugin stopped or timed out.");
                            }
                            return match tauri::async_runtime::block_on(plugin_request(
                                args, remaining,
                            )) {
                                Ok(value) => json!({ "ok": true, "value": value }).to_string(),
                                Err(reason) => reject(reason),
                            };
                        }
                        return response;
                    }
                    Err(mpsc::RecvTimeoutError::Timeout) => {}
                    Err(mpsc::RecvTimeoutError::Disconnected) => {
                        return reject("The plugin request was cancelled.")
                    }
                }
            }
        };
        let result = if let Some(token) = session {
            let key = (window.label().to_owned(), id.clone());
            // Leave the lease in the pool while running, so IPC can revoke it.
            let mut guests = runner.guests.lock().map_err(error)?;
            guests.retain(|(label, plugin), guest| {
                label != window.label()
                    || plugin != &id
                    || (guest.token == token && guest.sha256 == sha256)
            });
            if !guests.contains_key(&key) && guests.len() >= 16 {
                return Err("Too many plugin processes are running.".into());
            }
            let guest = guests.entry(key.clone()).or_insert_with(|| Guest {
                token: token.clone(),
                sha256,
                sandbox: None,
            });
            let cached = guest.sandbox.take();
            drop(guests);
            let mut sandbox = match cached {
                Some(sandbox) => sandbox,
                None => Sandbox::new()?,
            };
            let result = sandbox.run(
                &bundle.code,
                &invocation,
                api_version,
                &values,
                stop,
                bridge,
            );
            let mut guests = runner.guests.lock().map_err(error)?;
            if let Some(guest) = guests.get_mut(&key).filter(|guest| guest.token == token) {
                if result.is_ok()
                    && !matches!(
                        invocation,
                        Invocation::Event {
                            event: LifecycleEvent::ProjectClose
                        }
                    )
                {
                    guest.sandbox = Some(sandbox);
                } else {
                    guests.remove(&key);
                }
            }
            result
        } else {
            execute(
                &bundle.code,
                &invocation,
                api_version,
                &values,
                stop,
                bridge,
            )
        }?;
        if let (Some(Output::Panel(view)), Invocation::Panel { panel, .. }) = (&result, &invocation)
        {
            if view.document.is_some()
                && !bundle
                    .manifest
                    .panels
                    .iter()
                    .any(|entry| &entry.id == panel && entry.html)
            {
                return Err("Declare HTML support for this panel in the plugin manifest.".into());
            }
        }
        Ok(result)
    })
    .await
    .map_err(error)?
}

#[tauri::command]
pub fn community_stop_session(
    window: tauri::Window,
    state: State<'_, Community>,
    id: String,
    session: String,
) -> Result<()> {
    let runner = &state.runtime;
    let key = (window.label().to_owned(), id);
    let mut guests = runner.guests.lock().map_err(error)?;
    if guests.get(&key).is_some_and(|guest| guest.token == session) {
        guests.remove(&key);
    }
    Ok(())
}

async fn plugin_request(args: Vec<Value>, remaining: Duration) -> Result<Value> {
    use reqwest::{header::CONTENT_TYPE, redirect::Policy, Method};
    let url = parse_plugin_url(args[0].as_str().unwrap())?;
    let options = &args[1];
    let method = options["method"].as_str().unwrap_or("GET");
    let client = crate::http::client_builder()
        .https_only(true)
        .no_proxy()
        .redirect(Policy::none())
        .timeout(remaining.min(Duration::from_secs(4)))
        .build()
        .map_err(error)?;
    let mut request = client.request(Method::from_bytes(method.as_bytes()).map_err(error)?, url);
    if let Some(headers) = options["headers"].as_object() {
        for (name, value) in headers {
            request = request.header(name.as_str(), value.as_str().unwrap());
        }
    }
    if let Some(body) = options["body"].as_str() {
        request = request
            .header(
                CONTENT_TYPE,
                options["contentType"].as_str().unwrap_or("text/plain"),
            )
            .body(body.to_owned());
    }
    let mut response = request
        .send()
        .await
        .map_err(|_| "The HTTPS request failed or timed out.")?;
    let status = response.status().as_u16();
    let content_type = response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .filter(|value| value.len() <= 512)
        .map(str::to_owned);
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(error)? {
        if body.len() + chunk.len() > 128 * 1024 {
            return Err("The HTTPS response exceeds 128 KiB.".into());
        }
        body.extend_from_slice(&chunk);
    }
    let body = String::from_utf8(body).map_err(|_| "The HTTPS response is not UTF-8 text.")?;
    Ok(json!({ "status": status, "contentType": content_type, "body": body }))
}

fn hook_allows(api_version: u32, is_paste: bool, is_panel: bool, operation: &str) -> bool {
    if is_paste {
        return false;
    }
    if api_version == 1 {
        return matches!(
            operation,
            "notes.list" | "notes.read" | "notes.open" | "notes.create"
        ) || (!is_panel && matches!(operation, "notice" | "ai.open"));
    }
    (!is_panel || operation != "ai.open")
        && (api_version >= 3 || !v3_operation(operation))
        && (api_version >= 4 || !v4_operation(operation))
        && (api_version >= 5 || !v5_operation(operation))
        && (api_version >= 12 || !matches!(operation, "editor.snapshot" | "editor.applyTransaction"))
        && (api_version >= 14
            || !matches!(operation, "notes.metadataWithPositions" | "notes.resolveLink" | "notes.readFrontmatter" | "notes.updateFrontmatter"))
        && (api_version >= 7
            || !matches!(
                operation,
                "workspace.openModal"
                    | "files.restoreTo"
                    | "bases.query"
                    | "graph.page"
                    | "jobs.schedule"
                    | "jobs.list"
                    | "jobs.cancel"
            ))
}

fn v5_operation(operation: &str) -> bool {
    ["files.", "transfers.", "process.", "network."]
        .iter()
        .any(|prefix| operation.starts_with(prefix))
        || matches!(
            operation,
            "workspace.layout" | "workspace.apply" | "plugins.resolve"
        )
}

fn v4_operation(operation: &str) -> bool {
    matches!(
        operation,
        "editor.selections"
            | "editor.transact"
            | "workspace.openView"
            | "workspace.openDialog"
            | "workspace.openModal"
            | "plugins.call"
            | "attachments.readChunk"
            | "attachments.beginWrite"
            | "attachments.writeChunk"
            | "attachments.finishWrite"
            | "attachments.move"
    ) || ["folders.", "search.", "history."]
        .iter()
        .any(|prefix| operation.starts_with(prefix))
}

fn v3_operation(operation: &str) -> bool {
    matches!(
        operation,
        "notes.searchPage" | "notes.editBatch" | "attachments.page" | "attachments.read" | "log"
    )
}

fn event_allows(operation: &str, background: bool) -> bool {
    !matches!(
        operation,
        "notes.open"
            | "editor.selection"
            | "editor.replaceSelection"
            | "editor.selections"
            | "editor.transact"
            | "editor.snapshot"
            | "editor.applyTransaction"
            | "workspace.openView"
            | "workspace.openDialog"
            | "workspace.openModal"
            | "workspace.layout"
            | "workspace.apply"
            | "plugins.resolve"
            | "plugins.call"
            | "history.undo"
            | "history.redo"
            | "attachments.beginWrite"
            | "attachments.writeChunk"
            | "attachments.finishWrite"
            | "ai.open"
    ) && (background
        || !matches!(
            operation,
            "notes.create"
                | "notes.update"
                | "notes.editBatch"
                | "notes.updateFrontmatter"
                | "folders.create"
                | "folders.move"
                | "attachments.move"
                | "files.move"
                | "files.trash"
                | "files.restore"
                | "files.restoreTo"
                | "transfers.begin"
                | "transfers.write"
                | "transfers.finish"
        ))
}

fn required_grant(api_version: u32, operation: &str) -> Option<Permission> {
    if allowed_for_version(&[], api_version, operation) {
        return None;
    }
    [
        Permission::Read,
        Permission::Write,
        Permission::Modify,
        Permission::EditorRead,
        Permission::EditorWrite,
        Permission::ProjectStorage,
        Permission::AskAi,
        Permission::FolderWrite,
        Permission::AttachmentRead,
        Permission::AttachmentWrite,
        Permission::PluginCall,
        Permission::WorkspaceLayout,
        Permission::ProcessRun,
        Permission::NetworkRequest,
    ]
    .into_iter()
    .find(|permission| allowed_for_version(&[*permission], api_version, operation))
}

fn required_permission(api_version: u32, operation: &str) -> Option<&'static str> {
    required_grant(api_version, operation).and_then(|permission| match permission {
        Permission::Read => Some("vault:read"),
        Permission::Write => Some("vault:write"),
        Permission::Modify => Some("vault:modify"),
        Permission::EditorRead => Some("editor:read"),
        Permission::EditorWrite => Some("editor:write"),
        Permission::ProjectStorage => Some("storage:project"),
        Permission::AskAi => Some("ai:ask"),
        Permission::FolderWrite => Some("folders:write"),
        Permission::AttachmentRead => Some("attachments:read"),
        Permission::AttachmentWrite => Some("attachments:write"),
        Permission::PluginCall => Some("plugins:call"),
        Permission::WorkspaceLayout => Some("workspace:layout"),
        Permission::ProcessRun => Some("process:run"),
        Permission::NetworkRequest => Some("network:request"),
        _ => None,
    })
}

#[cfg(test)]
fn allowed(permissions: &[Permission], operation: &str) -> bool {
    allowed_for_version(permissions, 3, operation)
}

fn allowed_for_version(permissions: &[Permission], api_version: u32, operation: &str) -> bool {
    match operation {
        "notes.list"
        | "notes.read"
        | "notes.open"
        | "notes.page"
        | "notes.search"
        | "notes.searchPage"
        | "folders.page"
        | "search.page"
        | "search.subscribe"
        | "search.unsubscribe"
        | "files.stat"
        | "files.list"
        | "files.changes"
        | "notes.metadata"
        | "notes.metadataWithPositions"
        | "notes.resolveLink"
        | "notes.readFrontmatter"
        | "notes.graph"
        | "graph.page"
        | "bases.query"
        | "workspace.getContext" => permissions.contains(&Permission::Read),
        "attachments.page" | "attachments.read" | "attachments.readChunk" => permissions.contains(
            &(if api_version >= 4 {
                Permission::AttachmentRead
            } else {
                Permission::Read
            }),
        ),
        "attachments.beginWrite"
        | "attachments.writeChunk"
        | "attachments.finishWrite"
        | "attachments.move"
        | "transfers.begin"
        | "transfers.write"
        | "transfers.finish"
        | "transfers.cancel" => permissions.contains(&Permission::AttachmentWrite),
        "files.move" | "files.trash" | "files.restore" | "files.restoreTo" => {
            permissions.contains(&Permission::Modify)
        }
        "workspace.layout" | "workspace.apply" => {
            permissions.contains(&Permission::WorkspaceLayout)
        }
        "process.schedule" | "process.cancel" | "jobs.schedule" | "jobs.list" | "jobs.cancel" => {
            permissions.contains(&Permission::ProcessRun)
        }
        "network.request" => permissions.contains(&Permission::NetworkRequest),
        "folders.create" | "folders.move" => permissions.contains(&Permission::FolderWrite),
        "notes.create" => permissions.contains(&Permission::Write),
        "notes.update" | "notes.editBatch" | "notes.updateFrontmatter" | "history.undo" | "history.redo" => {
            permissions.contains(&Permission::Modify)
        }
        "editor.selection" | "editor.selections" | "editor.snapshot" => permissions.contains(&Permission::EditorRead),
        "editor.replaceSelection" | "editor.transact" | "editor.applyTransaction" => {
            permissions.contains(&Permission::EditorWrite)
        }
        "plugins.call" | "plugins.resolve" => permissions.contains(&Permission::PluginCall),
        "storage.keys" | "storage.get" | "storage.set" | "storage.delete" => {
            permissions.contains(&Permission::ProjectStorage)
        }
        "ai.open" => permissions.contains(&Permission::AskAi),
        "notice"
        | "log"
        | "workspace.openView"
        | "workspace.openDialog"
        | "workspace.openModal" => true,
        _ => false,
    }
}

fn valid_args(operation: &str, args: &[Value]) -> bool {
    let string = |index: usize, limit: usize| {
        args.get(index)
            .and_then(Value::as_str)
            .is_some_and(|value| value.len() <= limit)
    };
    let storage_key =
        matches!(args.first().and_then(Value::as_str), Some(value) if slug(value, 48));
    match operation {
        "notes.list" | "workspace.getContext" | "editor.selection" | "storage.keys" => {
            args.is_empty()
        }
        "editor.selections" | "editor.snapshot" | "history.undo" | "history.redo" | "attachments.finishWrite" => {
            args.is_empty()
        }
        "workspace.layout" => args.is_empty(),
        "workspace.openModal" => {
            matches!(args, [_, state] if storage_key && (state.is_null() || string(1, MAX_PANEL_STATE)))
        }
        "workspace.apply" => {
            matches!(args, [action] if action.is_object() && action.to_string().len() <= 2048)
        }
        "files.stat" | "files.trash" => args.len() == 1 && string(0, 1024),
        "notes.metadataWithPositions" | "notes.readFrontmatter" => args.len() == 1 && string(0, 1024),
        "notes.resolveLink" => matches!(args, [_, _, wiki] if string(0, 1024) && string(1, 4096) && wiki.is_boolean()),
        "notes.updateFrontmatter" => matches!(args, [_, _, data] if string(0, 1024) && string(1, MAX_OUTPUT)
            && data.is_object() && data.to_string().len() <= MAX_OUTPUT),
        "files.list" => matches!(args, [_, offset, limit] if string(0, 1024)
            && offset.as_u64().is_some_and(|value| value <= u64::from(u32::MAX))
            && matches!(limit.as_u64(), Some(1..=200))),
        "files.changes" => {
            matches!(args, [after] if after.is_null() || after.as_u64().is_some_and(|value| value <= 9_007_199_254_740_991))
        }
        "files.move" => args.len() == 2 && string(0, 1024) && string(1, 1024),
        "files.restoreTo" => args.len() == 2 && storage_key && string(1, 1024),
        "graph.page" => {
            matches!(args, [offset, limit] if offset.as_u64().is_some_and(|value| value <= u64::from(u32::MAX))
            && matches!(limit.as_u64(), Some(1..=50)))
        }
        "bases.query" => {
            matches!(args, [_, view, offset, limit] if string(0, 1024) && (view.is_null() || string(1, 100))
            && offset.as_u64().is_some_and(|value| value <= u64::from(u32::MAX)) && matches!(limit.as_u64(), Some(1..=50)))
        }
        "jobs.schedule" => {
            matches!(args, [_, data, delay] if storage_key && data.to_string().len() <= 8192
            && matches!(delay.as_u64(), Some(0..=2_592_000_000)))
        }
        "jobs.list" => args.is_empty(),
        "jobs.cancel" => args.len() == 1 && storage_key,
        "files.restore" | "transfers.finish" | "transfers.cancel" | "process.cancel" => {
            args.len() == 1 && storage_key
        }
        "transfers.begin" => {
            matches!(args, [_, version] if string(0, 1024) && (version.is_null() || string(1, 128)))
        }
        "transfers.write" => {
            matches!(args, [_, offset, _] if storage_key && offset.as_u64().is_some() && string(2, 699_052))
        }
        "process.schedule" => {
            matches!(args, [_, delay, repeat] if storage_key && matches!(delay.as_u64(), Some(250..=86_400_000)) && repeat.is_boolean())
        }
        "plugins.resolve" => matches!(args, [id] if id.as_str().is_some_and(plugin_id)),
        "network.request" => {
            matches!(args, [_, options] if string(0, 2048) && options.as_object().is_some_and(|options|
            options.iter().all(|(key, value)| match key.as_str() {
                "method" => matches!(value.as_str(), Some("GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD")),
                "contentType" => matches!(value.as_str(), Some("application/json" | "text/plain")),
                "body" => value.as_str().is_some_and(|body| body.len() <= 128 * 1024),
                "headers" => value.as_object().is_some_and(|headers| headers.iter().all(|(name, value)|
                    matches!(name.as_str(), "authorization" | "accept" | "if-match" | "if-none-match")
                        && value.as_str().is_some_and(|value| value.len() <= 4096
                            && reqwest::header::HeaderValue::from_str(value).is_ok()))),
                _ => false,
            })))
        }
        "folders.create" => args.len() == 1 && string(0, 1024),
        "attachments.beginWrite" => {
            matches!(args, [_, version] if string(0, 1024) && (version.is_null() || string(1, 128)))
        }
        "folders.move" | "attachments.move" => {
            args.len() == 2 && string(0, 1024) && string(1, 1024)
        }
        "attachments.readChunk" => matches!(args, [_, offset, length, version] if string(0, 1024)
            && offset.as_u64().is_some_and(|value| value <= 9_007_199_254_740_991)
            && matches!(length.as_u64(), Some(1..=524288)) && (version.is_null() || string(3, 128))),
        "attachments.writeChunk" => args.len() == 1 && string(0, 699_052),
        "workspace.openView" | "workspace.openDialog" | "search.unsubscribe" => {
            args.len() == 1 && storage_key
        }
        "search.subscribe" => matches!(args, [_, options] if storage_key && options.is_object()),
        "plugins.call" => matches!(args, [id, endpoint, data] if id.as_str().is_some_and(plugin_id)
            && endpoint.as_str().is_some_and(|value| slug(value, 48)) && data.to_string().len() <= 32 * 1024),
        "notes.read" | "notes.open" | "notes.graph" | "notes.metadata" | "notes.search"
        | "attachments.read" => args.len() == 1 && string(0, 1024),
        "notes.page" | "attachments.page" | "folders.page" => {
            matches!(args, [offset, limit] if offset.as_u64().is_some_and(|value| value <= u64::from(u32::MAX))
            && matches!(limit.as_u64(), Some(1..=200)))
        }
        "notes.create" => args.len() == 2 && string(0, 1024) && string(1, MAX_OUTPUT),
        "notes.update" => {
            args.len() == 3 && string(0, 1024) && string(1, MAX_OUTPUT) && string(2, MAX_OUTPUT)
        }
        "notes.searchPage" | "search.page" => matches!(args, [options] if options.is_object()),
        "notes.editBatch" => {
            matches!(args, [edits] if edits.as_array().is_some_and(|items| !items.is_empty() && items.len() <= 32))
        }
        "log" => {
            matches!(args, [level, _] if matches!(level.as_str(), Some("debug" | "info" | "warn" | "error")) && string(1, 1024))
        }
        "editor.replaceSelection" => args.len() == 1 && string(0, MAX_OUTPUT),
        "editor.transact" => {
            matches!(args, [changes] if changes.as_array().is_some_and(|changes| (1..=64).contains(&changes.len())))
        }
        "editor.applyTransaction" => {
            let [changes, selection] = args else {
                return false;
            };
            let Some(changes) = changes.as_array() else {
                return false;
            };
            let has_selection = selection.is_object() && selection.to_string().len() <= 4096;
            changes.len() <= 64 && (has_selection || (!changes.is_empty() && selection.is_null()))
        }
        "storage.get" | "storage.delete" => args.len() == 1 && storage_key,
        "storage.set" => args.len() == 2 && storage_key && string(1, MAX_STORAGE_VALUE),
        "notice" => args.len() == 1 && string(0, 300),
        "ai.open" => matches!(args, [scope] if matches!(scope.as_str(),
            Some("auto" | "selection" | "note" | "selected-notes" | "project-search"))),
        _ => false,
    }
}

fn execute(
    code: &str,
    invocation: &Invocation,
    api_version: u32,
    values: &settings::Values,
    stop: Arc<dyn Fn() -> bool + Send + Sync>,
    bridge: impl FnMut(String, String) -> String + 'static,
) -> Result<Option<Output>> {
    Sandbox::new()?.run(code, invocation, api_version, values, stop, bridge)
}

struct Sandbox {
    context: Context,
    runtime: Runtime,
    loaded: bool,
}

impl Sandbox {
    fn new() -> Result<Self> {
        let runtime = Runtime::new().map_err(error)?;
        runtime.set_memory_limit(16 * 1024 * 1024);
        runtime.set_max_stack_size(256 * 1024);
        let context = Context::full(&runtime).map_err(error)?;
        Ok(Self {
            context,
            runtime,
            loaded: false,
        })
    }

    fn run(
        &mut self,
        code: &str,
        invocation: &Invocation,
        api_version: u32,
        values: &settings::Values,
        stop: Arc<dyn Fn() -> bool + Send + Sync>,
        bridge: impl FnMut(String, String) -> String + 'static,
    ) -> Result<Option<Output>> {
        // A persistent guest can retain a previous hook context. Revoke its native
        // closure even if a job throws or returns before awaiting all its work.
        let bridge = std::rc::Rc::new(std::cell::RefCell::new(Some(bridge)));
        let request = bridge.clone();
        let should_stop = stop.clone();
        self.runtime
            .set_interrupt_handler(Some(Box::new(move || should_stop())));
        let result = self.evaluate(
            code,
            invocation,
            api_version,
            values,
            stop,
            move |operation, args| {
                request.borrow_mut().as_mut().map_or_else(
                    || reject("This plugin hook has ended."),
                    |call| call(operation, args),
                )
            },
        );
        bridge.borrow_mut().take();
        self.runtime.set_interrupt_handler(None);
        if result.is_ok() {
            self.loaded = true;
        }
        result
    }

    fn evaluate(
        &self,
        code: &str,
        invocation: &Invocation,
        api_version: u32,
        values: &settings::Values,
        stop: Arc<dyn Fn() -> bool + Send + Sync>,
        bridge: impl FnMut(String, String) -> String + 'static,
    ) -> Result<Option<Output>> {
        self.context.with(|ctx| {
            #[derive(Serialize)]
            struct Input<'a> {
                #[serde(flatten)]
                invocation: &'a Invocation,
                settings: &'a settings::Values,
                #[serde(rename = "apiVersion")]
                api_version: u32,
            }
            let invocation_json = serde_json::to_string(&Input {
                invocation,
                settings: values,
                api_version,
            })
            .map_err(error)?;
            let run = (|| -> rquickjs::Result<Option<String>> {
                // Keep the original intrinsics inside the bootstrap before installing the bundle.
                let prepare: Function = if self.loaded {
                    ctx.globals().get("__lodePrepare")?
                } else {
                    let prepare: Function = ctx.eval(BOOTSTRAP)?;
                    ctx.globals().prop("__lodePrepare", prepare.clone())?;
                    prepare
                };
                let bridge = Function::new(ctx.clone(), MutFn::new(bridge))?;
                let execute: Function = prepare.call((bridge, invocation_json))?;
                if !self.loaded {
                    ctx.eval::<(), _>(code)?;
                }
                let job: Promise = execute.call(())?;
                if invocation.no_output() {
                    job.finish::<()>()?;
                    Ok(None)
                } else {
                    job.finish::<String>().map(Some)
                }
            })();
            if stop() {
                return Err("The plugin stopped or timed out.".into());
            }
            let Some(output) = run.map_err(|err| describe(&ctx, err))? else {
                return Ok(None);
            };
            if output.len() > MAX_OUTPUT {
                return Err("The plugin returned too much text.".into());
            }
            if matches!(invocation, Invocation::Panel { .. }) {
                return PanelView::parse(&output, api_version)
                    .map(Output::Panel)
                    .map(Some);
            }
            if invocation.pure() {
                let invalid = || "The plugin returned invalid extension data.".to_string();
                let value: Value = serde_json::from_str(&output).map_err(|_| invalid())?;
                let valid = match invocation {
                    Invocation::Analyze { .. } => value.as_object().is_some_and(|fields| {
                        fields.iter().all(|(key, value)| {
                            matches!(key.as_str(), "diagnostics" | "decorations")
                                && value.as_array().is_some_and(|entries| entries.len() <= 100)
                        })
                    }),
                    Invocation::Complete { .. } => {
                        value.as_array().is_some_and(|entries| entries.len() <= 30)
                    }
                    Invocation::Render { .. } => {
                        value.is_null()
                            || value.as_object().is_some_and(|fields| {
                                (api_version >= 4 || fields.len() == 1)
                                    && fields.iter().all(|(key, value)| match key.as_str() {
                                        "text" => true,
                                        "state" => value
                                            .as_str()
                                            .is_some_and(|text| text.len() <= MAX_PANEL_STATE),
                                        "buttons" => value.as_array().is_some_and(|buttons| {
                                            buttons.len() <= 8
                                                && buttons.iter().all(|button| {
                                                    button
                                                        .get("action")
                                                        .and_then(Value::as_str)
                                                        .is_some_and(|id| slug(id, 48))
                                                        && button
                                                            .get("label")
                                                            .and_then(Value::as_str)
                                                            .is_some_and(|label| text(label, 100))
                                                })
                                        }),
                                        _ => false,
                                    })
                                    && fields
                                        .get("text")
                                        .and_then(Value::as_str)
                                        .is_some_and(|text| text.len() <= 16 * 1024)
                            })
                    }
                    Invocation::Service { .. } => output.len() <= 32 * 1024,
                    Invocation::Postprocess { .. } => value.is_null() || value.is_string(),
                    _ => unreachable!(),
                };
                return if valid {
                    Ok(Some(Output::Extension(value)))
                } else {
                    Err(invalid())
                };
            }
            Ok(Some(Output::Paste(output)))
        })
    }
}

fn describe(ctx: &Ctx<'_>, err: rquickjs::Error) -> String {
    if err.is_exception() {
        // Do not read attacker-defined getters or stringify arbitrary exceptions after execution.
        if let Some(text) = ctx
            .catch()
            .as_string()
            .and_then(|value| value.to_string().ok())
        {
            return text.chars().take(240).collect();
        }
        "Plugin JavaScript failed. Check the entry point and the documented API.".into()
    } else {
        format!("Plugin JavaScript failed: {err}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{cell::RefCell, collections::VecDeque, rc::Rc};

    fn paste() -> Invocation {
        Invocation::Paste {
            markdown: "  hello  ".into(),
            source: PasteSource::Text,
        }
    }

    #[test]
    fn v12_editor_transactions_are_scoped_to_user_hooks_and_editor_grants() {
        for (operation, permission) in [
            ("editor.snapshot", Permission::EditorRead),
            ("editor.applyTransaction", Permission::EditorWrite),
        ] {
            assert!(!hook_allows(11, false, false, operation));
            assert!(hook_allows(12, false, false, operation));
            assert!(hook_allows(12, false, true, operation));
            assert!(!event_allows(operation, true));
            assert!(!allowed_for_version(&[Permission::Read], 12, operation));
            assert!(allowed_for_version(&[permission], 12, operation));
        }

        let selection = json!({"ranges": [{"anchor": 2, "head": 0}], "mainIndex": 0});
        assert!(valid_args(
            "editor.applyTransaction",
            &[json!([]), selection.clone()]
        ));
        assert!(!valid_args(
            "editor.applyTransaction",
            &[json!([]), Value::Null]
        ));
        assert!(!valid_args(
            "editor.applyTransaction",
            &[json!([]), json!("selection")]
        ));
        assert!(!valid_args(
            "editor.applyTransaction",
            &[json!(null), selection]
        ));
        assert!(!valid_args("editor.transact", &[json!([])]));
    }

    #[test]
    fn v14_vault_api_checks_versions_grants_and_background_writes() {
        for (operation, permission) in [
            ("notes.metadataWithPositions", Permission::Read),
            ("notes.resolveLink", Permission::Read),
            ("notes.readFrontmatter", Permission::Read),
            ("notes.updateFrontmatter", Permission::Modify),
        ] {
            assert!(!hook_allows(13, false, false, operation));
            assert!(hook_allows(14, false, false, operation));
            assert!(hook_allows(14, false, true, operation));
            assert!(!hook_allows(14, true, false, operation));
            assert!(required_grant(14, operation) == Some(permission));
            assert_eq!(event_allows(operation, false), permission == Permission::Read);
            assert!(event_allows(operation, true));
        }
        assert!(!valid_args("notes.resolveLink", &[json!("A.md"), json!("B"), json!("true")]));
        assert!(!valid_args("notes.updateFrontmatter", &[json!("A.md"), json!(""), json!([])]));
        let mut manifest: Manifest = serde_json::from_value(json!({
            "id": "test.vault", "name": "Vault", "author": "Lode", "description": "Hooks",
            "version": "1.0.0", "apiVersion": 14, "platforms": ["desktop", "mobile"],
            "permissions": ["vault:read"], "events": ["vault-change", "note-cache-change"],
        })).unwrap();
        manifest.validate().unwrap();
        let event: Invocation = serde_json::from_value(json!({
            "kind": "event", "event": { "type": "vault-change", "changes": [{
                "cursor": 1, "operation": "move", "path": "B.md", "previousPath": "A.md", "kind": "note", "origin": "lode"
            }] }
        })).unwrap();
        assert!(event.declared(&manifest));
        let code = r#"
            globalThis.LodePlugin = { default: { events: { 'vault-change': async ({ event, notes }) => {
                if (event.changes[0].previousPath !== 'A.md') throw 'missing move source';
                const link = await notes.resolveLink(event.changes[0].path, 'B');
                if (link.path !== 'B.md') throw 'missing link';
            } } } };
        "#;
        execute(code, &event, 14, &Default::default(), Arc::new(|| false), |operation, args| {
            assert_eq!(operation, "notes.resolveLink");
            assert_eq!(serde_json::from_str::<Value>(&args).unwrap(), json!(["B.md", "B", true]));
            serde_json::to_string(&json!({ "ok": true, "value": { "path": "B.md", "kind": "note", "fragment": "" } })).unwrap()
        }).unwrap();
        manifest.api_version = 13;
        assert!(manifest.validate().is_err());
        assert!(!event.declared(&manifest));
    }

    #[test]
    fn v5_manifest_gates_each_new_contribution() {
        let manifest: Manifest = serde_json::from_value(json!({
            "id": "test.extensions", "name": "Extensions", "author": "Lode", "description": "Hooks",
            "version": "1.0.0", "apiVersion": 5, "platforms": ["desktop", "mobile"],
            "permissions": ["process:run", "views:html", "storage:project", "editor:extensions", "markdown:postprocess", "network:request"],
            "networkOrigins": ["https://example.com"], "timers": ["tick"], "events": ["timer"],
            "postprocess": true, "commands": [{"id": "run", "title": "Run"}],
            "panels": [{"id": "main", "title": "Main", "dock": "tab", "html": true, "persistent": true}],
            "toolbar": [{"kind": "panel", "id": "main", "location": "status"}],
            "dependencies": [{"id": "test.provider", "minVersion": "1.2.0", "maxVersion": "2.0.0", "minApiVersion": 4}],
            "keybindings": [{"key": "Mod-Shift-Q", "command": "run"}],
            "editorMarks": [{"text": "fixture", "style": "underline"}],
        })).unwrap();
        manifest.validate().unwrap();
        assert!(!hook_allows(4, false, false, "network.request"));
        assert!(required_grant(5, "network.request")
            .is_some_and(|grant| grant == Permission::NetworkRequest));
        assert!(!event_allows("workspace.apply", true));
        assert!(!event_allows("transfers.begin", false));
        assert!(event_allows("transfers.begin", true));
        assert!(!valid_args(
            "network.request",
            &[
                json!("https://example.com"),
                json!({ "headers": { "cookie": "a" } })
            ]
        ));
        let mut invalid = manifest.clone();
        invalid.api_version = 4;
        assert!(invalid.validate().is_err());
        invalid = manifest.clone();
        invalid.dependencies[0].max_version = Some("1.1.0".into());
        assert!(invalid.validate().is_err());
        invalid = manifest;
        invalid.network_origins = vec!["https://example.com/path".into()];
        assert!(invalid.validate().is_err());
    }

    #[test]
    fn v7_manifest_and_bridge_gate_mobile_contributions_and_jobs() {
        let mut manifest: Manifest = serde_json::from_value(json!({
            "id": "example.mobile", "name": "Mobile", "author": "Example", "description": "Fixture",
            "version": "1.0.0", "apiVersion": 7, "platforms": ["desktop", "mobile"],
            "permissions": ["vault:read", "attachments:read", "process:run"],
            "events": ["job", "index-ready", "workspace-change"], "jobs": ["index"],
            "panels": [{ "id": "view", "title": "View" }], "settingsPages": ["view"],
            "fileViews": [{ "extension": "log", "panel": "view" }], "baseViews": ["view"], "graphPanels": ["view"]
        })).unwrap();
        assert!(manifest.validate().is_ok());
        let job = Invocation::Event {
            event: LifecycleEvent::Job {
                key: "job-1".into(),
                task: "index".into(),
                data: Value::Null,
                attempt: 1,
            },
        };
        assert!(job.declared(&manifest));
        assert!(hook_allows(7, false, false, "files.restoreTo"));
        assert!(!hook_allows(6, false, false, "files.restoreTo"));
        assert!(valid_args(
            "files.restoreTo",
            &[json!("entry-1"), json!("Inbox/Renamed.md")]
        ));
        assert!(!event_allows("files.restoreTo", false));
        assert!(!event_allows("workspace.openModal", true));
        assert!(PanelView::parse(r#"{"blocks":[],"close":true}"#, 7).is_ok());
        assert!(PanelView::parse(r#"{"blocks":[],"close":true}"#, 6).is_err());
        manifest.api_version = 6;
        assert!(manifest.validate().is_err());
        assert!(!job.declared(&manifest));
    }

    #[test]
    fn v5_process_retains_state_and_revokes_previous_hook_contexts() {
        let mut guest = Sandbox::new().unwrap();
        let code = r#"globalThis.LodePlugin = { default: (() => {
          let count = 0, previous;
          return {
            commands: { run(context) { previous = context; count++; } },
            events: { async timer(context) {
              let revoked = false;
              try { await previous.notice("expired"); } catch { revoked = true; }
              if (!revoked || count !== 1 || context.event.id !== "tick") throw "lost state or retained access";
              await context.log("info", "tick");
            } },
          };
        })() };"#;
        let settings = settings::Values::new();
        guest
            .run(
                code,
                &Invocation::Command {
                    command: "run".into(),
                },
                5,
                &settings,
                Arc::new(|| false),
                |_, _| panic!("unexpected bridge call"),
            )
            .unwrap();
        guest
            .run(
                code,
                &Invocation::Event {
                    event: LifecycleEvent::Timer { id: "tick".into() },
                },
                5,
                &settings,
                Arc::new(|| false),
                |operation, args| {
                    assert_eq!(operation, "log");
                    assert_eq!(args, r#"["info","tick"]"#);
                    json!({"ok": true}).to_string()
                },
            )
            .unwrap();
    }

    #[test]
    fn v5_postprocess_is_pure_and_panel_document_requires_v5() {
        let output = execute(r#"globalThis.LodePlugin = { default: { postprocess: ({ html }) => html + "<p>Extra</p>" } };"#,
            &Invocation::Postprocess { path: "Fixture.md".into(), html: "<p>Note</p>".into() }, 5,
            &settings::Values::new(), Arc::new(|| false), |_, _| panic!("unexpected bridge call")).unwrap();
        assert!(
            matches!(output, Some(Output::Extension(value)) if value == json!("<p>Note</p><p>Extra</p>"))
        );
        let panel =
            r#"{"blocks":[],"document":{"html":"<p>Fixture</p>","css":"p { color: red; }"}}"#;
        assert!(PanelView::parse(panel, 5).is_ok());
        assert!(PanelView::parse(panel, 4).is_err());
    }

    #[test]
    fn v3_contributions_run_with_scoped_contexts() {
        let manifest: Manifest = serde_json::from_value(json!({
            "id": "test.extensions", "name": "Extensions", "author": "Lode", "description": "Hooks",
            "version": "1.0.0", "apiVersion": 3, "permissions": ["vault:read", "editor:read"],
            "events": ["note-rename"], "editor": ["analyze", "complete"],
            "panels": [{"id": "main", "title": "Main", "dock": "left"}],
            "toolbar": [{"kind": "panel", "id": "main"}],
            "renderers": [{"id": "card", "kind": "embed"}]
        }))
        .unwrap();
        assert!(manifest.validate().is_ok());
        let mut incompatible = manifest.clone();
        incompatible.api_version = 2;
        assert!(incompatible.validate().is_err());
        incompatible.api_version = 3;
        incompatible.permissions.clear();
        assert!(incompatible.validate().is_err());

        let code = r#"globalThis.LodePlugin = { default: {
          events: { 'note-rename': async ({ event, notes, log, editor }) => {
            if (!Object.isFrozen(event) || event.previousPath !== 'Old.md' || notes.open || notes.editBatch || editor) throw 'bad event context';
            await log('info', event.path);
          } },
          editor: {
            analyze: ({ markdown }) => ({ decorations: [{ from: 0, to: markdown.length, style: 'muted' }] }),
            complete: ({ prefix }) => [{ label: prefix + ' tag' }],
          },
          render: { card: ({ text, kind }) => ({ text: kind + ': ' + text }) },
        } };"#;
        let event: Invocation = serde_json::from_value(json!({
            "kind": "event", "event": { "type": "note-rename", "previousPath": "Old.md", "path": "New.md" }
        })).unwrap();
        assert!(event.declared(&manifest));
        assert!(execute(
            code,
            &event,
            3,
            &settings::Values::new(),
            Arc::new(|| false),
            |operation, args| {
                assert_eq!(operation, "log");
                assert_eq!(args, r#"["info","New.md"]"#);
                json!({ "ok": true, "value": null }).to_string()
            }
        )
        .unwrap()
        .is_none());
        assert!(!event_allows("notes.editBatch", false));
        assert!(allowed(&[Permission::Modify], "notes.editBatch"));
        assert!(!hook_allows(2, false, false, "notes.editBatch"));
        assert!(!allowed(&[], "attachments.read"));

        for (input, expected) in [
            (
                json!({"kind": "analyze", "path": "New.md", "markdown": "abc"}),
                json!({"decorations": [{"from": 0, "to": 3, "style": "muted"}]}),
            ),
            (
                json!({"kind": "complete", "path": "New.md", "markdown": "😀 ta", "cursor": 5, "prefix": "ta", "explicit": true}),
                json!([{"label": "ta tag"}]),
            ),
            (
                json!({"kind": "render", "renderer": "card", "mode": "embed", "path": "New.md", "text": "x"}),
                json!({"text": "embed: x"}),
            ),
        ] {
            let invocation: Invocation = serde_json::from_value(input).unwrap();
            assert!(invocation.declared(&manifest));
            let output = execute(
                code,
                &invocation,
                3,
                &settings::Values::new(),
                Arc::new(|| false),
                |_, _| panic!("Pure hooks must not get host calls"),
            )
            .unwrap();
            assert!(matches!(output, Some(Output::Extension(value)) if value == expected));
        }
    }

    #[derive(Deserialize)]
    #[serde(untagged)]
    enum CompatibilityJob {
        Scenario {
            invocation: Invocation,
            calls: VecDeque<CompatibilityCall>,
            #[serde(default)]
            without: Vec<Permission>,
            error: Option<String>,
        },
        Smoke(Invocation),
    }

    #[derive(Clone, Debug, Deserialize)]
    struct CompatibilityCall {
        operation: String,
        args: Vec<Value>,
        reply: Value,
    }

    #[test]
    fn package_compatibility_harness() {
        let Some(path) = std::env::var_os("LODE_TEST_PLUGIN_PACKAGE") else {
            return;
        };
        let bytes = fs::read(path).expect("read plugin package");
        assert!(bytes.len() <= MAX_PACKAGE, "package exceeds 2 MiB");
        let bundle = Bundle::decode(&bytes).expect("validate plugin manifest and package");
        let manifest = &bundle.manifest;
        let values = settings::resolve(&manifest.settings, &settings::Values::new());
        let mut jobs = Vec::new();
        let path = "Fixture.md".to_string();
        let markdown = "# Fixture\n\nAn example note.\n".to_string();
        for command in &manifest.commands {
            if !manifest.permissions.contains(&Permission::OpenTerminal) {
                jobs.push(Invocation::Command {
                    command: command.id.clone(),
                });
            }
        }
        for panel in &manifest.panels {
            jobs.push(Invocation::Panel {
                panel: panel.id.clone(),
                action: None,
                state: None,
                values: settings::Values::new(),
            });
        }
        if manifest.paste_transform {
            jobs.push(paste());
        }
        if manifest.postprocess {
            jobs.push(Invocation::Postprocess {
                path: path.clone(),
                html: "<h1>Fixture</h1><p>An example note.</p>".into(),
            });
        }
        for event in &manifest.events {
            if *event == LifecycleType::Timer {
                jobs.extend(manifest.timers.iter().map(|id| Invocation::Event {
                    event: LifecycleEvent::Timer { id: id.clone() },
                }));
                continue;
            }
            if *event == LifecycleType::QueryChange {
                for id in &manifest.queries {
                    jobs.push(Invocation::Event { event: LifecycleEvent::QueryChange { id: id.clone(), page: json!({
                        "total": 0, "nextOffset": null, "indexing": false, "skipped": 0, "results": []
                    }) } });
                }
                continue;
            }
            if *event == LifecycleType::Job {
                jobs.extend(manifest.jobs.iter().map(|task| Invocation::Event {
                    event: LifecycleEvent::Job {
                        key: "fixture-job".into(),
                        task: task.clone(),
                        data: Value::Null,
                        attempt: 1,
                    },
                }));
                continue;
            }
            jobs.push(Invocation::Event {
                event: match event {
                    LifecycleType::ProjectOpen => LifecycleEvent::ProjectOpen,
                    LifecycleType::NoteOpen => LifecycleEvent::NoteOpen { path: path.clone() },
                    LifecycleType::NoteSave => LifecycleEvent::NoteSave { path: path.clone() },
                    LifecycleType::NoteRename => LifecycleEvent::NoteRename {
                        previous_path: "Previous.md".into(),
                        path: path.clone(),
                    },
                    LifecycleType::NoteTrash => LifecycleEvent::NoteTrash { path: path.clone() },
                    LifecycleType::ProjectClose => LifecycleEvent::ProjectClose,
                    LifecycleType::FileCreate => LifecycleEvent::FileCreate {
                        path: path.clone(),
                        kind: FileKind::Note,
                    },
                    LifecycleType::FileRestore => LifecycleEvent::FileRestore {
                        path: path.clone(),
                        kind: FileKind::Note,
                    },
                    LifecycleType::MetadataChange => {
                        LifecycleEvent::MetadataChange { path: path.clone() }
                    }
                    LifecycleType::LinkChange => LifecycleEvent::LinkChange { path: path.clone() },
                    LifecycleType::ExternalEdit => LifecycleEvent::ExternalEdit {
                        path: path.clone(),
                        change: ExternalChange::Modified,
                    },
                    LifecycleType::Sync => LifecycleEvent::Sync {
                        status: SyncStatus::Complete,
                        changed: Some(true),
                    },
                    LifecycleType::FilesChanged => LifecycleEvent::FilesChanged,
                    LifecycleType::WorkspaceChange => LifecycleEvent::WorkspaceChange {
                        path: Some(path.clone()),
                        pane: 0,
                        view: Some("live".into()),
                        paths: vec![path.clone()],
                    },
                    LifecycleType::IndexReady => LifecycleEvent::IndexReady,
                    LifecycleType::VaultChange => LifecycleEvent::VaultChange {
                        changes: vec![VaultChangeEntry {
                            cursor: 1,
                            operation: FileOperation::Move,
                            path: path.clone(),
                            kind: FileKind::Note,
                            origin: VaultChangeOrigin::Lode,
                            previous_path: Some("Previous.md".into()),
                        }],
                    },
                    LifecycleType::NoteCacheChange => LifecycleEvent::NoteCacheChange {
                        path: path.clone(),
                        origin: VaultChangeOrigin::Disk,
                    },
                    LifecycleType::QueryChange | LifecycleType::Timer | LifecycleType::Job => {
                        unreachable!()
                    }
                },
            });
        }
        for editor in &manifest.editor {
            jobs.push(match editor {
                EditorHook::Analyze => Invocation::Analyze {
                    path: path.clone(),
                    markdown: markdown.clone(),
                },
                EditorHook::Complete => Invocation::Complete {
                    path: path.clone(),
                    markdown: markdown.clone(),
                    cursor: 5,
                    prefix: "Fix".into(),
                    explicit: true,
                },
            });
        }
        for renderer in &manifest.renderers {
            jobs.push(Invocation::Render {
                renderer: renderer.id.clone(),
                mode: renderer.kind,
                path: path.clone(),
                text: "Example".into(),
                interaction: None,
            });
        }
        for endpoint in &manifest.services {
            jobs.push(Invocation::Service {
                endpoint: endpoint.clone(),
                caller: "test.compatibility".into(),
                data: Value::Null,
            });
        }
        let jobs: Vec<CompatibilityJob> = if let Some(fixture) = std::env::var_os("LODE_TEST_PLUGIN_INVOCATIONS") {
            serde_json::from_slice(&fs::read(fixture).expect("read invocation fixture"))
                .expect("parse invocation fixture")
        } else {
            jobs.into_iter().map(CompatibilityJob::Smoke).collect()
        };
        for job in &jobs {
            let (invocation, expected, without, error) = match job {
                CompatibilityJob::Scenario { invocation, calls, without, error } =>
                    (invocation, Some(calls.clone()), without.as_slice(), error.as_deref()),
                CompatibilityJob::Smoke(invocation) => (invocation, None, &[][..], None),
            };
            let expected = Rc::new(RefCell::new(expected));
            let bridge_expected = Rc::clone(&expected);
            let mismatch = Rc::new(RefCell::new(None));
            let bridge_mismatch = Rc::clone(&mismatch);
            let label = serde_json::to_string(invocation).unwrap();
            assert!(
                invocation.declared(manifest),
                "undeclared or invalid invocation: {label}"
            );
            let start = Instant::now();
            let is_paste = matches!(invocation, Invocation::Paste { .. });
            let is_panel = matches!(invocation, Invocation::Panel { .. });
            let is_event = matches!(invocation, Invocation::Event { .. });
            let read_only = matches!(
                invocation,
                Invocation::Event {
                    event: LifecycleEvent::ProjectClose
                        | LifecycleEvent::QueryChange { .. }
                        | LifecycleEvent::FilesChanged
                }
            );
            let pure = invocation.pure();
            let budget = if is_paste || pure {
                150
            } else if is_event {
                2_000
            } else {
                5_000
            };
            let permissions: Vec<_> = manifest.permissions.iter().copied().filter(|permission| !without.contains(permission)).collect();
            let api_version = manifest.api_version;
            let mut calls = 0;
            let output = execute(&bundle.code, invocation, api_version, &values, Arc::new(move || start.elapsed() >= Duration::from_millis(budget)),
                move |operation, encoded| {
                    calls += 1;
                    if calls > MAX_CALLS || encoded.len() > MAX_MESSAGE { return reject("Request limit exceeded."); }
                    if pure || !hook_allows(api_version, is_paste, is_panel, &operation)
                         || (is_event && !event_allows(&operation, !read_only && permissions.contains(&Permission::BackgroundWrite)))
                         || !allowed_for_version(&permissions, api_version, &operation) {
                        return reject(format!("Permission denied for {operation}"));
                    }
                    let args: Vec<Value> = serde_json::from_str(&encoded).unwrap();
                    if !valid_args(&operation, &args) { return reject(format!("Invalid arguments for {operation}")); }
                    if let Some(calls) = bridge_expected.borrow_mut().as_mut() {
                        return match calls.pop_front() {
                            Some(call) if call.operation == operation && call.args == args => call.reply.to_string(),
                            next => {
                                let message = format!("Unexpected {operation} {args:?}. Expected {next:?}.");
                                bridge_mismatch.borrow_mut().get_or_insert_with(|| message.clone());
                                reject(message)
                            }
                        };
                    }
                    let value = match operation.as_str() {
                        "notes.list" | "notes.page" | "notes.search" => json!([{ "path": "Fixture.md", "title": "Fixture" }]),
                        "notes.read" => json!("# Fixture\n\nAn example note.\n"),
                        "notes.create" => json!({ "path": args[0], "title": "Created note" }),
                         "notes.searchPage" => json!({ "total": 0, "nextOffset": null, "indexing": false, "skipped": 0, "results": [] }),
                         "search.page" => json!({ "total": 0, "nextOffset": null, "indexing": false, "skipped": 0, "results": [] }),
                        "notes.metadata" => json!({ "tags": [], "aliases": [], "headings": ["Fixture"], "properties": [] }),
                        "notes.metadataWithPositions" => json!({ "tags": [], "aliases": [], "headings": ["Fixture"], "properties": [],
                            "positions": { "frontmatter": null, "headings": [{ "from": 0, "to": 9, "title": "Fixture", "level": 1 }], "blocks": [], "links": [], "embeds": [] } }),
                        "notes.resolveLink" => json!({ "path": "Example.md", "kind": "note", "fragment": "" }),
                        "notes.readFrontmatter" => json!({ "expected": "# Fixture\n\nAn example note.\n", "data": {} }),
                        "notes.graph" => json!({ "neighbors": [], "truncated": false, "skipped": 0 }),
                        "workspace.getContext" => json!({ "source": if is_event { "lifecycle" } else if is_panel { "panel" } else { "command" },
                             "activeNote": "Fixture.md", "targetNote": "Fixture.md", "targetPath": "Fixture.md", "menu": null,
                             "openNotes": ["Fixture.md"], "view": "source", "indexing": false }),
                         "attachments.read" => json!("ZXhhbXBsZQ=="),
                         "attachments.readChunk" => json!({ "data": "ZXhhbXBsZQ==", "size": 7, "nextOffset": null, "version": "fixture" }),
                         "attachments.page" | "folders.page" | "storage.keys" => json!([]),
                         "files.list" => json!([{ "path": "Fixture.md", "kind": "note" }]),
                         "files.stat" => json!({ "path": args[0], "kind": "note" }),
                         "files.changes" => json!({ "changes": [], "cursor": 0, "more": false, "reset": false }),
                         "network.request" => json!({ "status": 200, "contentType": "text/plain", "body": "Fixture response" }),
                        "log" => { eprintln!("{}: {}", args[0], args[1]); Value::Null }
                        _ => Value::Null,
                    };
                    json!({ "ok": true, "value": value }).to_string()
                });
            assert!(mismatch.borrow().is_none(), "{label}: {:?}", mismatch.borrow());
            if let Some(error) = error {
                assert!(matches!(output, Err(ref actual) if actual.to_string().contains(error)), "{label}: expected {error}, got {:?}", output.err());
            } else {
                output.unwrap_or_else(|error| panic!("{label}: {error}"));
            }
            assert!(expected.borrow().as_ref().is_none_or(VecDeque::is_empty), "{label}: missing host calls {:?}", expected.borrow());
        }
        eprintln!("{}: {} hook invocations passed", manifest.id, jobs.len());
    }

    #[test]
    fn v4_automation_permissions_and_pure_services_are_scoped() {
        let manifest: Manifest = serde_json::from_value(json!({
            "id": "test.automation", "name": "Automation", "author": "Lode", "description": "Hooks",
            "version": "1.0.0", "apiVersion": 4, "platforms": ["desktop", "mobile"],
            "permissions": ["vault:read", "vault:write", "vault:background-write", "attachments:read", "sync:events"],
            "events": ["file-create", "sync", "query-change"], "queries": ["recent"], "services": ["echo"],
            "panels": [{"id": "view", "title": "View", "dock": "tab"}]
        })).unwrap();
        assert!(manifest.validate().is_ok());
        assert!(manifest.runs_here());
        let mut older = manifest.clone();
        older.api_version = 3;
        assert!(older.validate().is_err());
        assert!(!hook_allows(3, false, false, "attachments.readChunk"));
        assert!(!event_allows("notes.create", false));
        assert!(event_allows("notes.create", true));
        assert!(!event_allows("workspace.openView", true));
        assert_eq!(
            required_permission(4, "attachments.read"),
            Some("attachments:read")
        );
        assert_eq!(
            required_permission(3, "attachments.read"),
            Some("vault:read")
        );
        assert!(!allowed_for_version(
            &[Permission::BackgroundWrite],
            4,
            "notes.create"
        ));
        assert!(valid_args(
            "attachments.readChunk",
            &[
                json!("media/a.pdf"),
                json!(900_000),
                json!(524_288),
                Value::Null
            ]
        ));
        assert!(!valid_args(
            "attachments.readChunk",
            &[json!("media/a.pdf"), json!(0), json!(524_289), Value::Null]
        ));

        let code = r#"globalThis.LodePlugin = { default: {
            events: { 'file-create': async ({ event, notes }) => {
                if (notes.open) throw 'event can open files';
                await notes.create('Output.md', event.path);
            }},
            services: { echo: ({ caller, data }) => ({ caller, data }) }
        } };"#;
        let event = Invocation::Event {
            event: LifecycleEvent::FileCreate {
                path: "Input.md".into(),
                kind: FileKind::Note,
            },
        };
        assert!(event.declared(&manifest));
        let values = settings::Values::new();
        execute(
            code,
            &event,
            4,
            &values,
            Arc::new(|| false),
            |operation, args| {
                assert_eq!(operation, "notes.create");
                assert_eq!(args, r#"["Output.md","Input.md"]"#);
                json!({"ok": true, "value": {"path": "Output.md", "title": "Output"}}).to_string()
            },
        )
        .unwrap();
        let service = Invocation::Service {
            endpoint: "echo".into(),
            caller: "test.caller".into(),
            data: json!([1, "test"]),
        };
        assert!(service.pure() && service.declared(&manifest));
        let output = execute(code, &service, 4, &values, Arc::new(|| false), |_, _| {
            panic!("Service cannot call the host")
        })
        .unwrap();
        assert!(
            matches!(output, Some(Output::Extension(value)) if value == json!({"caller": "test.caller", "data": [1, "test"]}))
        );
    }

    #[test]
    fn paste_harness_has_no_ambient_host_access() {
        let code = r#"var LodePlugin = { default: { async paste({ markdown }) {
          if (typeof fetch !== 'undefined' || typeof window !== 'undefined' || typeof process !== 'undefined'
            || typeof require !== 'undefined' || typeof __TAURI_INTERNALS__ !== 'undefined' || typeof Atomics !== 'undefined') {
            throw 'unexpected host global';
          }
          return (await Promise.resolve(markdown)).trim();
        } } };"#;
        let value = execute(
            code,
            &paste(),
            1,
            &settings::Values::new(),
            Arc::new(|| false),
            |_, _| panic!("A paste hook must not call the bridge"),
        );
        assert!(matches!(value.unwrap(), Some(Output::Paste(text)) if text == "hello"));
    }

    #[test]
    fn legacy_command_runs_with_v15_context_and_checks_capabilities() {
        let code = r#"var LodePlugin = { default: { commands: { async test({ notes, editor, notice, settings }) {
          if (!Object.isFrozen(settings) || settings.greeting !== 'Hello') throw 'wrong command settings';
          if (typeof editor.snapshot !== 'function' || typeof notes.resolveLink !== 'function') throw 'missing v15 host API';
          const text = await notes.read('Note.md');
          try { await notes.create('Disallowed.md', 'test'); } catch (_) { await notice(text); return; }
          throw 'write should not be allowed';
        } } } };"#;
        let mut calls = 0;
        let job = Invocation::Command {
            command: "test".into(),
        };
        let settings = serde_json::from_value(json!({ "greeting": "Hello" })).unwrap();
        let package = json!({
            "format": 1,
            "manifest": {
                "id": "test.legacy", "name": "Legacy plugin", "author": "Test", "description": "Fixture",
                "version": "1.0.0", "apiVersion": 1, "permissions": ["vault:read"],
                "commands": [{ "id": "test", "title": "Test" }]
            },
            "code": code
        });
        let bundle = Bundle::decode(package.to_string().as_bytes()).unwrap();
        assert!(job.declared(&bundle.manifest));
        let result = execute(
            &bundle.code,
            &job,
            bundle.manifest.api_version,
            &settings,
            Arc::new(|| false),
            move |operation, args| {
                calls += 1;
                let args: Vec<Value> = serde_json::from_str(&args).unwrap();
                assert!(valid_args(&operation, &args));
                match (
                    calls,
                    operation.as_str(),
                    allowed(&bundle.manifest.permissions, &operation),
                ) {
                    (1, "notes.read", true) => {
                        assert_eq!(args[0], "Note.md");
                        json!({ "ok": true, "value": "hello" }).to_string()
                    }
                    (2, "notes.create", false) => reject("Not allowed"),
                    (3, "notice", true) => {
                        assert_eq!(args[0], "hello");
                        json!({ "ok": true, "value": null }).to_string()
                    }
                    unexpected => panic!("Unexpected request: {unexpected:?}"),
                }
            },
        );
        assert!(matches!(result, Ok(None)), "{result:?}");
    }

    #[test]
    fn ai_command_opens_the_dialog_without_getting_project_data() {
        let encoded = json!({
            "format": 1,
            "manifest": {
                "id": "test.ai-dialog",
                "name": "AI dialog test",
                "author": "Lode",
                "description": "Exercises the host AI command bridge.",
                "version": "1.0.0",
                "apiVersion": 15,
                "permissions": ["ai:ask"],
                "platforms": ["desktop"],
                "commands": [{ "id": "ask-note", "title": "Ask about note", "noteMenu": true }]
            },
            "code": r#"globalThis.LodePlugin = {
                default: { commands: { 'ask-note': ({ ai }) => ai.open('note') } }
            };"#,
        })
        .to_string();
        let bundle = Bundle::decode(encoded.as_bytes()).unwrap();
        let permissions = bundle.manifest.permissions;
        assert!(allowed(&permissions, "ai.open"));
        assert!(!allowed(&permissions, "notes.list"));
        assert!(!allowed(&[Permission::Read], "ai.open"));
        assert!(!valid_args("ai.open", &[json!("note"), json!("other.md")]));
        let result = execute(
            &bundle.code,
            &Invocation::Command {
                command: "ask-note".into(),
            },
            bundle.manifest.api_version,
            &settings::Values::new(),
            Arc::new(|| false),
            |operation, args| {
                assert_eq!(operation, "ai.open");
                let args: Vec<Value> = serde_json::from_str(&args).unwrap();
                assert!(valid_args(&operation, &args));
                assert_eq!(args, vec![json!("note")]);
                json!({ "ok": true, "value": null }).to_string()
            },
        );
        assert!(matches!(result, Ok(None)), "{result:?}");
    }

    #[test]
    fn paste_can_read_settings_without_host_calls() {
        let code = r#"var LodePlugin = { default: { paste({ markdown, settings }) {
          if (!Object.isFrozen(settings)) throw 'mutable settings';
          return settings.trim ? markdown.trim() : markdown;
        } } };"#;
        let settings = serde_json::from_value(json!({ "trim": false })).unwrap();
        let result = execute(
            code,
            &paste(),
            1,
            &settings,
            Arc::new(|| false),
            |_, _| unreachable!(),
        );
        assert!(matches!(result.unwrap(), Some(Output::Paste(text)) if text == "  hello  "));
    }

    #[test]
    fn plugin_panel_round_trips_actions_and_state() {
        let code = r#"var LodePlugin = { default: { panels: { review: async ({ action, state, notes, settings }) => {
          if (typeof window !== 'undefined' || typeof fetch !== 'undefined') throw 'unexpected host global';
          if (!Object.isFrozen(settings) || settings.deck !== 'General') throw 'wrong panel settings';
          if (action === null && state === null) {
            const question = await notes.read('Deck.md');
            return { state: 'card-1', blocks: [{ type: 'text', text: question }, { type: 'button', label: 'Reveal', action: 'reveal' }] };
          }
          if (action !== 'reveal' || state !== 'card-1') throw 'wrong action or state';
          return { blocks: [{ type: 'heading', text: 'Answer' }] };
        } } } };"#;
        let settings = serde_json::from_value(json!({ "deck": "General" })).unwrap();
        let run = |action, state| {
            execute(
                code,
                &Invocation::Panel {
                    panel: "review".into(),
                    action,
                    state,
                    values: settings::Values::new(),
                },
                1,
                &settings,
                Arc::new(|| false),
                |operation, args| {
                    assert_eq!(operation, "notes.read");
                    assert_eq!(args, r#"["Deck.md"]"#);
                    json!({ "ok": true, "value": "Question" }).to_string()
                },
            )
            .unwrap()
            .unwrap()
        };
        let Output::Panel(view) = run(None, None) else {
            panic!("expected a panel view")
        };
        assert!(matches!(&view.blocks[0], PanelBlock::Text { text } if text == "Question"));
        assert!(matches!(&view.blocks[1], PanelBlock::Button { action, .. } if action == "reveal"));
        assert_eq!(view.state.as_deref(), Some("card-1"));
        assert_eq!(
            serde_json::to_value(run(Some("reveal".into()), view.state)).unwrap(),
            json!({
                "blocks": [{ "type": "heading", "text": "Answer" }]
            })
        );
    }

    #[test]
    fn plugin_panel_rejects_undeclared_hooks_and_invalid_views() {
        let manifest: Manifest = serde_json::from_value(json!({
            "id": "test.review", "name": "Review", "author": "Lode", "description": "Review cards",
            "version": "1.0.0", "apiVersion": 1, "permissions": ["vault:read"],
            "panels": [{ "id": "review", "title": "Review cards" }]
        }))
        .unwrap();
        assert!(manifest.validate().is_ok());
        let mut duplicate = manifest.clone();
        duplicate.panels.push(manifest.panels[0].clone());
        assert!(duplicate.validate().is_err());
        let invocation = |panel: &str, action: Option<String>, state| Invocation::Panel {
            panel: panel.into(),
            action,
            state,
            values: settings::Values::new(),
        };
        assert!(invocation("review", None, None).declared(&manifest));
        assert!(!invocation("missing", None, None).declared(&manifest));
        assert!(!invocation("review", Some("Bad action".into()), None).declared(&manifest));
        assert!(
            !invocation("review", None, Some("x".repeat(MAX_PANEL_STATE + 1))).declared(&manifest)
        );
        for output in [
            json!({ "blocks": [{ "type": "html", "text": "<p>hi</p>" }] }),
            json!({ "blocks": [{ "type": "button", "label": "Click", "action": "..." }] }),
            json!({ "blocks": [], "state": "x".repeat(MAX_PANEL_STATE + 1) }),
            json!({ "blocks": vec![json!({ "type": "text", "text": "hi" }); 65] }),
        ] {
            assert!(PanelView::parse(&output.to_string(), 1).is_err());
        }
    }

    #[test]
    fn v2_capabilities_are_checked_in_their_own_scope() {
        let mut manifest: Manifest = serde_json::from_value(json!({
            "id": "test.edit", "name": "Edit", "author": "Lode", "description": "Edit a note",
            "version": "1.0.0", "apiVersion": 2, "permissions": ["vault:modify", "editor:write"],
            "commands": [{ "id": "edit", "title": "Edit note", "noteMenu": true }]
        }))
        .unwrap();
        assert!(manifest.validate().is_ok());
        manifest.api_version = 1;
        assert!(manifest.validate().is_err());
        manifest.permissions.clear();
        assert!(manifest.validate().is_err()); // v1 note menus still require AI permission.
        manifest.api_version = 2;
        assert!(manifest.validate().is_ok());

        for (operation, permission, args) in [
            (
                "notes.update",
                Permission::Modify,
                vec![json!("Note.md"), json!("before"), json!("after")],
            ),
            ("notes.page", Permission::Read, vec![json!(0), json!(100)]),
            ("editor.selection", Permission::EditorRead, vec![]),
            (
                "editor.replaceSelection",
                Permission::EditorWrite,
                vec![json!("replacement")],
            ),
            (
                "storage.set",
                Permission::ProjectStorage,
                vec![json!("name"), json!("value")],
            ),
        ] {
            assert!(valid_args(operation, &args));
            assert!(allowed(&[permission], operation));
            assert!(!allowed(&[], operation));
            assert!(!hook_allows(1, false, false, operation));
            assert!(!hook_allows(2, true, false, operation));
            assert!(hook_allows(2, false, true, operation));
        }
        assert!(!allowed(&[Permission::Write], "notes.update"));
        assert!(!allowed(&[Permission::EditorWrite], "editor.selection"));
        assert!(!hook_allows(2, false, true, "ai.open"));
        assert!(!valid_args("notes.page", &[json!(-1), json!(100)]));
        assert!(!valid_args("notes.page", &[json!(0), json!(201)]));
        assert!(!valid_args("storage.set", &[json!("bad/key"), json!("x")]));
        assert!(!valid_args(
            "storage.set",
            &[json!("key"), json!("x".repeat(MAX_STORAGE_VALUE + 1))]
        ));
    }

    #[test]
    fn v2_form_values_and_workspace_calls_round_trip() {
        let code = r#"globalThis.LodePlugin = { default: { panels: { async check({ values, workspace, storage, action, state }) {
          if (!Object.isFrozen(values) || action !== 'save' || state !== 'prior' || values.remember !== true) throw 'missing form data';
          const context = await workspace.getContext();
          await storage.set('query', values.query);
          return { blocks: [{ type: 'list', items: [context.targetNote, values.query] }] };
        } } } };"#;
        let output = execute(
            code,
            &Invocation::Panel {
                panel: "check".into(),
                action: Some("save".into()),
                state: Some("prior".into()),
                values: serde_json::from_value(json!({ "remember": true, "query": "Test" }))
                    .unwrap(),
            },
            2,
            &settings::Values::new(),
            Arc::new(|| false),
            |operation, args| match operation.as_str() {
                "workspace.getContext" => {
                    json!({ "ok": true, "value": { "targetNote": "Note.md" } }).to_string()
                }
                "storage.set" => {
                    assert_eq!(args, r#"["query","Test"]"#);
                    json!({ "ok": true, "value": null }).to_string()
                }
                _ => panic!("unexpected API call: {operation}"),
            },
        )
        .unwrap()
        .unwrap();
        let view = serde_json::to_string(&output).unwrap();
        assert_eq!(
            serde_json::to_value(output).unwrap(),
            json!({
                "blocks": [{ "type": "list", "items": ["Note.md", "Test"] }]
            })
        );
        assert!(PanelView::parse(&view, 1).is_err());
        for blocks in [
            json!([{ "type": "select", "id": "a", "label": "A", "options": ["one"], "value": "two" }]),
            json!([{ "type": "input", "id": "a", "label": "A" }, { "type": "checkbox", "id": "a", "label": "B" }]),
        ] {
            assert!(PanelView::parse(&json!({ "blocks": blocks }).to_string(), 2).is_err());
        }
    }

    #[test]
    fn an_infinite_hook_does_not_hang_lode() {
        let code = "var LodePlugin = { default: { async paste() { await 0; while (true) {} } } };";
        let start = Instant::now();
        let result = execute(
            code,
            &paste(),
            1,
            &settings::Values::new(),
            Arc::new(move || start.elapsed() > Duration::from_millis(50)),
            |_, _| unreachable!(),
        );
        assert!(result.unwrap_err().contains("timed out"));
        assert!(start.elapsed() < Duration::from_secs(2));
    }
}
