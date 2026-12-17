#![cfg_attr(mobile, allow(dead_code))]

#[cfg(desktop)]
pub(crate) mod ai;
pub(crate) mod catalog;
mod dependencies;
#[cfg(desktop)]
pub(crate) mod mounts;
pub(crate) mod runtime;
pub(crate) mod platform;
pub(crate) mod settings;
pub(crate) mod webview;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};
use tauri::{AppHandle, Manager, State};

type Result<T> = std::result::Result<T, String>;
const MAX_PACKAGE: usize = 2 * 1024 * 1024;
const MAX_PLUGINS: usize = 128;
const OFFICIAL_REPOSITORY: &str = "lode-notes/official-plugins";
const COMMUNITY_REPOSITORY: &str = "lode-notes/community-plugins";
const TERMINAL_PLUGIN: &str = "lode-tools.terminal";

pub struct Community {
    safe_mode: bool,
    enabled: AtomicBool,
    store: Mutex<()>,
    runtime: runtime::Runner,
    platform: platform::Sessions,
    #[cfg(desktop)]
    ai: ai::Service,
    #[cfg(desktop)]
    mounts: mounts::Sessions,
}

impl Community {
    pub fn new() -> Self {
        Self {
            safe_mode: std::env::args_os().skip(1).take_while(|arg| arg != "--").any(|arg| arg == "--safe-mode"),
            enabled: AtomicBool::new(false),
            store: Mutex::new(()),
            runtime: runtime::Runner::default(),
            platform: platform::Sessions::default(),
            #[cfg(desktop)]
            ai: ai::Service::default(),
            #[cfg(desktop)]
            mounts: mounts::Sessions::default(),
        }
    }

    fn is_enabled(&self, official: bool) -> bool {
        !self.safe_mode && (official || self.enabled.load(Ordering::Acquire))
    }

    pub(crate) fn close_window(&self, label: &str) {
        self.runtime.close_window(label);
        self.platform.close(label);
        #[cfg(desktop)]
        self.mounts.close(label);
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    enabled: bool,
    safe_mode: bool,
    default_repository: &'static str,
    official_repository: &'static str,
}

#[tauri::command]
pub fn community_settings(app: AppHandle, state: State<'_, Community>) -> Result<Settings> {
    let _guard = state.store.lock().map_err(error)?;
    let root = root(&app)?;
    dependencies::recover(&root)?;
    let enabled = !state.safe_mode && root.join("community-enabled").is_file();
    state.enabled.store(enabled, Ordering::Release);
    Ok(Settings {
        enabled,
        safe_mode: state.safe_mode,
        default_repository: option_env!("LODE_PLUGIN_CATALOG_REPO")
            .map(str::trim)
            .filter(|repo| !repo.is_empty() && !repo.eq_ignore_ascii_case(OFFICIAL_REPOSITORY))
            .unwrap_or(COMMUNITY_REPOSITORY),
        official_repository: OFFICIAL_REPOSITORY,
    })
}

#[tauri::command]
pub fn community_opt_in(app: AppHandle, state: State<'_, Community>, enabled: bool) -> Result<()> {
    if enabled && state.safe_mode {
        return Err("Community plugins are disabled in safe mode.".into());
    }
    let _guard = state.store.lock().map_err(error)?;
    let path = root(&app)?.join("community-enabled");
    if enabled {
        atomic_write(&path, b"enabled\n")?;
    } else {
        state.enabled.store(false, Ordering::Release);
        #[cfg(desktop)]
        state.ai.cancel_community();
        remove_if_present(&path)?;
    }
    state.enabled.store(enabled, Ordering::Release);
    Ok(())
}

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Permission {
    #[serde(rename = "vault:read")]
    Read,
    #[serde(rename = "vault:write")]
    Write,
    #[serde(rename = "ai:ask")]
    AskAi,
    #[serde(rename = "terminal:open")]
    OpenTerminal,
    #[serde(rename = "vault:modify")]
    Modify,
    #[serde(rename = "editor:read")]
    EditorRead,
    #[serde(rename = "editor:write")]
    EditorWrite,
    #[serde(rename = "storage:project")]
    ProjectStorage,
    #[serde(rename = "vault:background-write")]
    BackgroundWrite,
    #[serde(rename = "folders:write")]
    FolderWrite,
    #[serde(rename = "attachments:read")]
    AttachmentRead,
    #[serde(rename = "attachments:write")]
    AttachmentWrite,
    #[serde(rename = "editor:quick-fix")]
    QuickFix,
    #[serde(rename = "plugins:call")]
    PluginCall,
    #[serde(rename = "sync:events")]
    SyncEvents,
    #[serde(rename = "views:html")]
    HtmlViews,
    #[serde(rename = "editor:extensions")]
    EditorExtensions,
    #[serde(rename = "markdown:postprocess")]
    MarkdownPostprocess,
    #[serde(rename = "workspace:layout")]
    WorkspaceLayout,
    #[serde(rename = "process:run")]
    ProcessRun,
    #[serde(rename = "network:request")]
    NetworkRequest,
    #[serde(rename = "app:trusted")]
    TrustedApp,
    #[serde(rename = "jobs:os")]
    OsJobs,
    #[serde(rename = "folders:external")]
    ExternalFolders,
    #[serde(rename = "secrets:device")]
    DeviceSecrets,
    #[serde(rename = "cli:hook")]
    CliHook,
    #[serde(rename = "protocol:global")]
    GlobalProtocol,
}

impl Permission {
    fn v11(self) -> bool {
        matches!(self, Self::OsJobs | Self::ExternalFolders | Self::DeviceSecrets | Self::CliHook | Self::GlobalProtocol)
    }
    fn v5(self) -> bool {
        matches!(
            self,
            Self::HtmlViews
                | Self::EditorExtensions
                | Self::MarkdownPostprocess
                | Self::WorkspaceLayout
                | Self::ProcessRun
                | Self::NetworkRequest
        )
    }

    fn v1(self) -> bool {
        matches!(
            self,
            Self::Read | Self::Write | Self::AskAi | Self::OpenTerminal
        )
    }

    fn v4(self) -> bool {
        matches!(
            self,
            Self::BackgroundWrite
                | Self::FolderWrite
                | Self::AttachmentRead
                | Self::AttachmentWrite
                | Self::QuickFix
                | Self::PluginCall
                | Self::SyncEvents
        )
    }
}

const PLUGIN_API_VERSION: u32 = 15;

fn supported_api(version: u32) -> bool {
    (1..=PLUGIN_API_VERSION).contains(&version)
}

fn unsupported_api(version: u32) -> String {
    format!("This package declares Plugin API v{version}, which this release of Lode does not support.")
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "kebab-case")]
enum LifecycleType {
    ProjectOpen,
    NoteOpen,
    NoteSave,
    NoteRename,
    NoteTrash,
    ProjectClose,
    FileCreate,
    FileRestore,
    MetadataChange,
    LinkChange,
    ExternalEdit,
    Sync,
    QueryChange,
    FilesChanged,
    Timer,
    WorkspaceChange,
    IndexReady,
    Job,
    VaultChange,
    NoteCacheChange,
}

impl LifecycleType {
    fn v14(self) -> bool {
        matches!(self, Self::VaultChange | Self::NoteCacheChange)
    }

    fn v4(self) -> bool {
        !matches!(
            self,
            Self::ProjectOpen
                | Self::NoteOpen
                | Self::NoteSave
                | Self::NoteRename
                | Self::NoteTrash
        )
    }
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
enum EditorHook {
    Analyze,
    Complete,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub(crate) enum RenderKind {
    Block,
    Embed,
}

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Dock {
    Left,
    Right,
    Tab,
}

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
enum PluginPlatform {
    Desktop,
    Mobile,
}

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
enum MenuSurface {
    Note,
    Editor,
    Preview,
    Folder,
    Attachment,
    #[serde(rename = "file-tree")]
    FileTree,
    #[serde(rename = "file-tree-root")]
    FileTreeRoot,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Menu {
    command: String,
    surface: MenuSurface,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Manifest {
    id: String,
    name: String,
    author: String,
    description: String,
    version: String,
    api_version: u32,
    permissions: Vec<Permission>,
    #[serde(default)]
    commands: Vec<Command>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    panels: Vec<Panel>,
    #[serde(default)]
    paste_transform: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    settings: Vec<settings::Field>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    events: Vec<LifecycleType>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    editor: Vec<EditorHook>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    renderers: Vec<Renderer>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    toolbar: Vec<ToolbarAction>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    menus: Vec<Menu>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    queries: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    services: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    platforms: Vec<PluginPlatform>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    dependencies: Vec<Dependency>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    network_origins: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    timers: Vec<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    postprocess: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    keybindings: Vec<PluginKeybinding>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    editor_marks: Vec<PluginEditorMark>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    settings_pages: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    base_views: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    graph_panels: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    file_views: Vec<PluginFileView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    markdown_syntax: Vec<PluginMarkdownSyntax>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    markdown_blocks: Vec<PluginMarkdownBlockGrammar>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    jobs: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    background_tasks: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    cli_hooks: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    protocol_handlers: Option<Vec<String>>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct PluginMarkdownSyntax {
    id: String,
    style: EditorMarkStyle,
    #[serde(
        default,
        deserialize_with = "deserialize_markdown_body",
        skip_serializing_if = "Option::is_none"
    )]
    body: Option<MarkdownBlockBody>,
}

fn deserialize_markdown_body<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> std::result::Result<Option<MarkdownBlockBody>, D::Error> {
    MarkdownBlockBody::deserialize(deserializer).map(Some)
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct PluginMarkdownBlockGrammar {
    id: String,
    body: MarkdownBlockBody,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum MarkdownBlockBody {
    Markdown,
    Literal,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct PluginFileView {
    extension: String,
    panel: String,
}

fn is_false(value: &bool) -> bool {
    !*value
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Dependency {
    id: String,
    min_version: String,
    max_version: Option<String>,
    min_api_version: Option<u32>,
}

impl Dependency {
    fn accepts(&self, manifest: &Manifest) -> bool {
        manifest.id == self.id
            && self.accepts_release(&manifest.version, manifest.api_version)
    }

    fn accepts_release(&self, version: &str, declared_api: u32) -> bool {
        supported_api(declared_api)
            && PLUGIN_API_VERSION >= self.min_api_version.unwrap_or(1)
            && version_parts(version) >= version_parts(&self.min_version)
            && self
                .max_version
                .as_ref()
                .is_none_or(|max| version_parts(version) < version_parts(max))
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct PluginKeybinding {
    key: String,
    command: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PluginEditorMark {
    text: String,
    style: EditorMarkStyle,
    #[serde(skip_serializing_if = "Option::is_none")]
    case_sensitive: Option<bool>,
}

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum EditorMarkStyle {
    Highlight,
    Underline,
    Muted,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Command {
    id: String,
    title: String,
    #[serde(
        default,
        rename = "noteMenu",
        skip_serializing_if = "std::ops::Not::not"
    )]
    note_menu: bool,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Panel {
    id: String,
    title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    dock: Option<Dock>,
    #[serde(default, skip_serializing_if = "is_false")]
    html: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    persistent: bool,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Renderer {
    id: String,
    kind: RenderKind,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
enum ToolbarAction {
    Command {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        location: Option<ToolbarLocation>,
    },
    Panel {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        location: Option<ToolbarLocation>,
    },
}

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
enum ToolbarLocation {
    Workspace,
    Note,
    Status,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Bundle {
    format: u32,
    manifest: Manifest,
    #[serde(skip)]
    declared_api_version: u32,
    code: String,
    #[serde(default)]
    webview: Option<String>,
    #[serde(default, rename = "terminalEngine")]
    terminal_engine: Option<TerminalEngine>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct TerminalEngine {
    helpers: std::collections::HashMap<String, String>,
    #[serde(rename = "licenses")]
    _licenses: String,
}

impl Bundle {
    fn decode(bytes: &[u8]) -> Result<Self> {
        let bundle = Self::parse(bytes)?;
        if !supported_api(bundle.manifest.api_version) {
            return Err(unsupported_api(bundle.manifest.api_version));
        }
        bundle.validate()
    }

    fn validate(mut self) -> Result<Self> {
        // Use a single host API while preserving the version declared in the package bytes.
        self.manifest.api_version = PLUGIN_API_VERSION;
        self.manifest.validate()?;
        if self
            .manifest
            .permissions
            .contains(&Permission::TrustedApp)
            != self
                .webview
                .as_ref()
                .is_some_and(|source| !source.trim().is_empty())
            || self
                .webview
                .as_ref()
                .is_some_and(|source| source.trim().is_empty())
        {
            return Err("Trusted app access requires a bundled WebView entry point.".into());
        }
        if self.code.trim().is_empty() {
            return Err("The plugin package contains no JavaScript.".into());
        }
        let terminal_permission = self
            .manifest
            .permissions
            .contains(&Permission::OpenTerminal);
        if terminal_permission != self.terminal_engine.is_some()
            || terminal_permission && self.manifest.id != TERMINAL_PLUGIN
        {
            return Err("Only the Project Terminal package can provide a terminal engine.".into());
        }
        self.manifest.permissions.sort_unstable();
        Ok(self)
    }

    fn parse(bytes: &[u8]) -> Result<Self> {
        let mut bundle: Self = serde_json::from_slice(bytes)
            .map_err(|err| format!("Invalid plugin package: {err}"))?;
        if bundle.format != 1 {
            return Err("This package uses an unsupported package format.".into());
        }
        bundle.declared_api_version = bundle.manifest.api_version;
        Ok(bundle)
    }
}

impl Manifest {
    fn runs_here(&self) -> bool {
        if self.platforms.is_empty() {
            return cfg!(desktop);
        }
        self.platforms.contains(&if cfg!(mobile) {
            PluginPlatform::Mobile
        } else {
            PluginPlatform::Desktop
        })
    }

    fn validate(&self) -> Result<()> {
        let unique =
            |values: &[Permission]| values.iter().collect::<HashSet<_>>().len() == values.len();
        if !plugin_id(&self.id)
            || !valid_version(&self.version)
            || !text(&self.name, 80)
            || !text(&self.author, 80)
            || !text(&self.description, 360)
            || !unique(&self.permissions)
            || (self.permissions.contains(&Permission::TrustedApp)
                && (self.api_version < 6
                    || (self.api_version < 9 && self.platforms.contains(&PluginPlatform::Mobile))))
            || (self.api_version == 1 && !self.permissions.iter().all(|permission| permission.v1()))
            || self.commands.len() > 32
            || (self.commands.is_empty()
                && self.panels.is_empty()
                && self.events.is_empty()
                && self.editor.is_empty()
                && self.renderers.is_empty()
                && self.services.is_empty()
                && self.markdown_syntax.is_empty()
                && self.markdown_blocks.is_empty()
                && !self.postprocess
                && !self.permissions.contains(&Permission::TrustedApp)
                && (!self.paste_transform || !self.permissions.is_empty()))
        {
            return Err(
                "Invalid plugin ID, version, metadata, permissions, or entry points.".into(),
            );
        }
        let mut ids = HashSet::new();
        if !self.markdown_blocks.is_empty()
            && (self.api_version < 9
                || !self.permissions.contains(&Permission::EditorExtensions)
                || self.markdown_blocks.len() > 16
                || !self.markdown_blocks.iter().all(|rule| slug(&rule.id, 48) && ids.insert(&rule.id)))
        {
            return Err("Markdown blocks require editor extensions access and unique block IDs.".into());
        }
        ids.clear();
        if !self.commands.iter().all(|command| {
            slug(&command.id, 48)
                && text(&command.title, 100)
                && ids.insert(&command.id)
                && (!command.note_menu
                    || self.api_version >= 2
                    || self.permissions.contains(&Permission::AskAi))
        }) {
            return Err("Invalid or duplicate plugin command ID or title.".into());
        }
        let mut ids = HashSet::new();
        if self.panels.len() > 16
            || !self.panels.iter().all(|panel| {
                slug(&panel.id, 48) && text(&panel.title, 100) && ids.insert(&panel.id)
            })
        {
            return Err("Invalid or duplicate plugin panel ID or title.".into());
        }
        if self.api_version < 3
            && (!self.events.is_empty()
                || !self.editor.is_empty()
                || !self.renderers.is_empty()
                || !self.toolbar.is_empty()
                || self.panels.iter().any(|panel| panel.dock.is_some()))
        {
            return Err(
                "Lifecycle, editor, rendering, and docking contributions require Plugin API v3."
                    .into(),
            );
        }
        let mut renderer_ids = HashSet::new();
        let mut toolbar_ids = HashSet::new();
        let mut menus = HashSet::new();
        let valid_ids = |entries: &[String]| {
            entries.len() <= 16
                && entries.iter().all(|entry| slug(entry, 48))
                && entries.iter().collect::<HashSet<_>>().len() == entries.len()
        };
        if (self.permissions.iter().any(|permission| permission.v11())
            && (self.api_version < 11 || !self.permissions.contains(&Permission::TrustedApp)))
            || [
                (&self.background_tasks, Permission::OsJobs),
                (&self.cli_hooks, Permission::CliHook),
                (&self.protocol_handlers, Permission::GlobalProtocol),
            ].into_iter().any(|(declared, permission)| {
                let ids = declared.as_deref().unwrap_or_default();
                (declared.is_some() && self.api_version < 11)
                    || !valid_ids(ids) || ids.is_empty() == self.permissions.contains(&permission)
            })
        {
            return Err("Platform capabilities require trusted access and matching hook declarations.".into());
        }
        let project_events = self
            .events
            .iter()
            .any(|event| !matches!(event, LifecycleType::Timer | LifecycleType::Job));
        let job_event = self.events.contains(&LifecycleType::Job);
        if self.api_version < 14 && self.events.iter().any(|event| event.v14()) {
            return Err("The vault-change and note-cache-change events require Plugin API v14.".into());
        }
        let custom_panels = [&self.settings_pages, &self.base_views, &self.graph_panels];
        let v7_events = self.events.iter().any(|event| {
            matches!(
                event,
                LifecycleType::WorkspaceChange | LifecycleType::IndexReady | LifecycleType::Job
            )
        });
        if (self.api_version < 7
            && (v7_events
                || custom_panels.iter().any(|list| !list.is_empty())
                || !self.markdown_syntax.is_empty()
                || !self.jobs.is_empty()
                || !self.file_views.is_empty()
                || self.menus.iter().any(|menu| {
                    matches!(
                        menu.surface,
                        MenuSurface::FileTree | MenuSurface::FileTreeRoot
                    )
                })))
            || custom_panels.iter().any(|list| {
                !valid_ids(list)
                    || list
                        .iter()
                        .any(|id| !self.panels.iter().any(|panel| panel.id == *id))
            })
            || !valid_ids(
                &self
                    .markdown_syntax
                    .iter()
                    .map(|item| item.id.clone())
                    .collect::<Vec<_>>(),
            )
            || (!self.markdown_syntax.is_empty()
                && !self.permissions.contains(&Permission::EditorExtensions))
            || (self.api_version < 15 && self.markdown_syntax.iter().any(|rule| rule.body.is_some()))
            || ((!self.base_views.is_empty() || !self.graph_panels.is_empty())
                && !self.permissions.contains(&Permission::Read))
            || self.file_views.len() > 16
            || self
                .file_views
                .iter()
                .map(|view| &view.extension)
                .collect::<HashSet<_>>()
                .len()
                != self.file_views.len()
            || self.file_views.iter().any(|view| {
                !slug(&view.extension, 24)
                    || matches!(
                        view.extension.as_str(),
                        "md" | "markdown" | "base" | "canvas"
                    )
                    || !self.panels.iter().any(|panel| panel.id == view.panel)
            })
            || (!self.file_views.is_empty()
                && (!self.permissions.contains(&Permission::AttachmentRead)
                    || !self.permissions.contains(&Permission::Read)))
            || !valid_ids(&self.jobs)
            || job_event == self.jobs.is_empty()
            || (job_event && !self.permissions.contains(&Permission::ProcessRun))
        {
            return Err("Invalid panel, Markdown syntax, file viewer, or project job declarations or permissions.".into());
        }
        let timer_event = self.events.contains(&LifecycleType::Timer);
        if (self.api_version < 5
            && (timer_event
                || self.events.contains(&LifecycleType::FilesChanged)
                || self.permissions.iter().any(|permission| permission.v5())
                || !self.dependencies.is_empty()
                || !self.network_origins.is_empty()
                || !self.timers.is_empty()
                || self.postprocess
                || !self.keybindings.is_empty()
                || !self.editor_marks.is_empty()
                || self
                    .panels
                    .iter()
                    .any(|panel| panel.html || panel.persistent)
                || self.toolbar.iter().any(|item| match item {
                    ToolbarAction::Command { location, .. }
                    | ToolbarAction::Panel { location, .. } => location.is_some(),
                })))
            || self.dependencies.len() > 16
            || self
                .dependencies
                .iter()
                .map(|item| &item.id)
                .collect::<HashSet<_>>()
                .len()
                != self.dependencies.len()
            || !self.dependencies.iter().all(|item| {
                plugin_id(&item.id)
                    && item.id != self.id
                    && valid_version(&item.min_version)
                    && item.max_version.as_ref().is_none_or(|max| {
                        valid_version(max) && version_parts(max) > version_parts(&item.min_version)
                    })
                    && item.min_api_version.is_none_or(|minimum| (1..=PLUGIN_API_VERSION).contains(&minimum))
            })
            || self.network_origins.len() > 16
            || self.network_origins.iter().collect::<HashSet<_>>().len()
                != self.network_origins.len()
            || !self.network_origins.iter().all(|origin| {
                parse_plugin_url(origin)
                    .is_ok_and(|url| url.origin().ascii_serialization() == *origin)
            })
            || (!self.network_origins.is_empty()
                && !self.permissions.contains(&Permission::NetworkRequest))
            || !valid_ids(&self.timers)
            || timer_event == self.timers.is_empty()
            || (timer_event && !self.permissions.contains(&Permission::ProcessRun))
            || (self.postprocess && !self.permissions.contains(&Permission::MarkdownPostprocess))
            || self.panels.iter().any(|panel| {
                (panel.html && !self.permissions.contains(&Permission::HtmlViews))
                    || (panel.persistent && !matches!(panel.dock, Some(Dock::Tab)))
            })
            || self.keybindings.len() > 16
            || self.editor_marks.len() > 16
            || ((!self.keybindings.is_empty() || !self.editor_marks.is_empty())
                && !self.permissions.contains(&Permission::EditorExtensions))
            || !self.editor_marks.iter().all(|mark| text(&mark.text, 64))
            || self
                .keybindings
                .iter()
                .map(|item| &item.key)
                .collect::<HashSet<_>>()
                .len()
                != self.keybindings.len()
            || !self.keybindings.iter().all(|item| {
                valid_keybinding(&item.key)
                    && self
                        .commands
                        .iter()
                        .any(|command| command.id == item.command)
            })
        {
            return Err("Invalid dependencies, timers, network origins, panel options, or editor or Markdown contributions.".into());
        }
        if (self.api_version < 4
            && (self.permissions.iter().any(|permission| permission.v4())
                || self.events.iter().any(|event| event.v4())
                || !self.menus.is_empty()
                || !self.queries.is_empty()
                || !self.services.is_empty()
                || !self.platforms.is_empty()
                || self
                    .panels
                    .iter()
                    .any(|panel| matches!(panel.dock, Some(Dock::Tab)))))
            || self.menus.len() > 32
            || !self.menus.iter().all(|menu| {
                menus.insert((&menu.command, menu.surface))
                    && self
                        .commands
                        .iter()
                        .any(|command| command.id == menu.command)
            })
            || !valid_ids(&self.queries)
            || !valid_ids(&self.services)
            || (!self.queries.is_empty() && !self.events.contains(&LifecycleType::QueryChange))
            || (self.events.contains(&LifecycleType::Sync)
                && !self.permissions.contains(&Permission::SyncEvents))
            || self.platforms.iter().collect::<HashSet<_>>().len() != self.platforms.len()
            || (self.platforms.contains(&PluginPlatform::Mobile)
                && self.permissions.iter().any(|permission| {
                    matches!(permission, Permission::OpenTerminal | Permission::AskAi)
                }))
        {
            return Err("Invalid menu, query, service, platform, or permission declarations.".into());
        }
        if self.events.iter().collect::<HashSet<_>>().len() != self.events.len()
            || (project_events && !self.permissions.contains(&Permission::Read))
            || self.editor.iter().collect::<HashSet<_>>().len() != self.editor.len()
            || (!self.editor.is_empty() && !self.permissions.contains(&Permission::EditorRead))
            || self.renderers.len() > 16
            || (!self.renderers.is_empty() && !self.permissions.contains(&Permission::Read))
            || !self
                .renderers
                .iter()
                .all(|entry| slug(&entry.id, 48) && renderer_ids.insert(&entry.id))
            || self.toolbar.len() > 8
            || !self.toolbar.iter().all(|entry| match entry {
                ToolbarAction::Command { id, location } => {
                    toolbar_ids.insert((false, id, location.unwrap_or(ToolbarLocation::Workspace)))
                        && self.commands.iter().any(|command| command.id == *id)
                }
                ToolbarAction::Panel { id, location } => {
                    toolbar_ids.insert((true, id, location.unwrap_or(ToolbarLocation::Workspace)))
                        && ids.contains(id)
                }
            })
        {
            return Err("Invalid or duplicate plugin contributions, missing entry points, or missing read permissions.".into());
        }
        settings::validate(&self.settings)
    }
}

fn valid_keybinding(key: &str) -> bool {
    let Some((prefix, name)) = key.rsplit_once('-') else {
        return false;
    };
    let modifiers = prefix.split('-').collect::<Vec<_>>();
    key.len() <= 48
        && !name.is_empty()
        && name.bytes().all(|byte| byte.is_ascii_alphanumeric())
        && modifiers
            .iter()
            .all(|part| matches!(*part, "Mod" | "Ctrl" | "Alt" | "Meta" | "Shift"))
        && modifiers.iter().any(|part| *part != "Shift")
}

fn version_parts(value: &str) -> Vec<u32> {
    value
        .split('.')
        .filter_map(|part| part.parse().ok())
        .collect()
}

fn parse_plugin_url(value: &str) -> Result<reqwest::Url> {
    let url = reqwest::Url::parse(value).map_err(|_| "Use a valid HTTPS URL.")?;
    if url.scheme() != "https"
        || url.username() != ""
        || url.password().is_some()
        || url.fragment().is_some()
        || url.host_str().is_none()
    {
        return Err("Use an HTTPS URL without credentials or a fragment.".into());
    }
    Ok(url)
}

fn text(value: &str, length: usize) -> bool {
    !value.trim().is_empty()
        && value.chars().count() <= length
        && !value.chars().any(char::is_control)
}

pub(crate) fn slug(value: &str, length: usize) -> bool {
    !value.is_empty()
        && value.len() <= length
        && value
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
        && value.as_bytes()[0].is_ascii_alphanumeric()
        && value.as_bytes()[value.len() - 1].is_ascii_alphanumeric()
}

pub(crate) fn plugin_id(value: &str) -> bool {
    value.len() <= 96
        && !value.starts_with("lode.")
        && value.contains('.')
        && value.split('.').all(|part| slug(part, 48))
}

fn valid_version(value: &str) -> bool {
    let parts: Vec<_> = value.split('.').collect();
    parts.len() == 3
        && parts.iter().all(|part| {
            !part.is_empty()
                && part.bytes().all(|c| c.is_ascii_digit())
                && (*part == "0" || !part.starts_with('0'))
                && part.parse::<u32>().is_ok()
        })
}

fn checksum(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}

fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn root(app: &AppHandle) -> Result<PathBuf> {
    #[cfg(windows)]
    if let Some(profile) = crate::capture::portable_profile() {
        return Ok(profile.join("plugins"));
    }
    Ok(app.path().app_data_dir().map_err(error)?.join("plugins"))
}

fn error(err: impl std::fmt::Display) -> String {
    err.to_string()
}

fn read_limited(reader: impl Read, limit: usize) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    reader
        .take(limit as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(error)?;
    if bytes.len() > limit {
        return Err("The plugin file is too large.".into());
    }
    Ok(bytes)
}

fn atomic_write(path: &Path, bytes: &[u8]) -> Result<()> {
    let parent = path.parent().ok_or("Missing plugin folder")?;
    fs::create_dir_all(parent).map_err(error)?;
    let mut stage = tempfile::NamedTempFile::new_in(parent).map_err(error)?;
    stage.write_all(bytes).map_err(error)?;
    stage.as_file().sync_all().map_err(error)?;
    stage.persist(path).map_err(error)?;
    Ok(())
}

fn remove_if_present(path: &Path) -> Result<()> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(error(err)),
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Release {
    sha256: String,
    repository: Option<String>,
    catalog: Option<String>,
}

impl Release {
    fn official(&self) -> bool {
        self.repository.as_deref() == Some(OFFICIAL_REPOSITORY)
            && self.catalog.as_deref() == Some(OFFICIAL_REPOSITORY)
    }
}

#[derive(Clone, Serialize, Deserialize)]
struct Selection {
    active: Release,
    previous: Option<Release>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Installed {
    manifest: Manifest,
    #[serde(skip_serializing_if = "Option::is_none")]
    promoted_from_api: Option<u32>,
    #[serde(flatten)]
    release: Release,
    previous_version: Option<String>,
    blocked: bool,
    official: bool,
    settings: settings::Values,
}

fn plugin_folder(root: &Path, id: &str) -> Result<PathBuf> {
    if !plugin_id(id) {
        return Err("Invalid plugin ID.".into());
    }
    Ok(root.join(format!("plugin-{id}")))
}

fn selection(folder: &Path) -> Result<Option<Selection>> {
    match File::open(folder.join("selection.json")) {
        Ok(file) => serde_json::from_slice(&read_limited(file, 8192)?)
            .map(Some)
            .map_err(error),
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(error(err)),
    }
}

fn package_path(folder: &Path, sha256: &str) -> Result<PathBuf> {
    if !checksum(sha256) {
        return Err("Invalid plugin checksum.".into());
    }
    Ok(folder.join(format!("{sha256}.lode-plugin")))
}

fn read_package(folder: &Path, release: &Release) -> Result<Vec<u8>> {
    let bytes = read_limited(
        File::open(package_path(folder, &release.sha256)?).map_err(error)?,
        MAX_PACKAGE,
    )?;
    if digest(&bytes) != release.sha256 {
        return Err("The installed plugin file no longer matches its checksum.".into());
    }
    Ok(bytes)
}

fn load_bundle(folder: &Path, release: &Release) -> Result<Bundle> {
    Bundle::decode(&read_package(folder, release)?)
}

#[cfg(desktop)]
fn terminal_binary(
    root: &Path,
    state: &Community,
    sha256: &str,
    filename: &str,
) -> Result<Vec<u8>> {
    use base64::{engine::general_purpose::STANDARD, Engine};

    let _guard = state.store.lock().map_err(error)?;
    let folder = plugin_folder(root, TERMINAL_PLUGIN)?;
    let release = selection(&folder)?
        .ok_or("Install Project Terminal first.")?
        .active;
    if !release.official()
        || !state.is_enabled(true)
        || release.sha256 != sha256
        || catalog::blocked(root, &release)
    {
        return Err("This Project Terminal release is inactive or blocked.".into());
    }
    let bundle = load_bundle(&folder, &release)?;
    if bundle.manifest.id != TERMINAL_PLUGIN {
        return Err("The installed plugin is not Project Terminal.".into());
    }
    let mut engine = bundle
        .terminal_engine
        .ok_or("The Project Terminal engine is missing.")?;
    let encoded = engine
        .helpers
        .remove(filename)
        .ok_or("This Project Terminal release does not support your platform.")?;
    let compressed = STANDARD.decode(encoded).map_err(error)?;
    read_limited(
        brotli::Decompressor::new(compressed.as_slice(), 4096),
        4 * 1024 * 1024,
    )
}

#[cfg(desktop)]
pub(crate) fn terminal_engine(
    app: &AppHandle,
    sha256: &str,
) -> Result<(tempfile::TempDir, PathBuf)> {
    let filename = format!(
        "lode-terminal-{}-{}{}",
        std::env::consts::OS,
        std::env::consts::ARCH,
        std::env::consts::EXE_SUFFIX
    );
    let executable = terminal_binary(&root(app)?, &app.state::<Community>(), sha256, &filename)?;

    let cache = app.path().app_cache_dir().map_err(error)?;
    fs::create_dir_all(&cache).map_err(error)?;
    let stage = tempfile::Builder::new()
        .prefix("lode-terminal-")
        .tempdir_in(cache)
        .map_err(error)?;
    let path = stage.path().join(&filename);
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o700);
    }
    options
        .open(&path)
        .and_then(|mut file| file.write_all(&executable))
        .map_err(error)?;
    Ok((stage, path))
}

fn installed(root: &Path, folder: &Path, selected: Selection) -> Result<Installed> {
    // Keep unsupported installs visible for catalog updates and uninstall. Execution uses load_bundle.
    let bundle = Bundle::parse(&read_package(folder, &selected.active)?)?;
    let declared_api = bundle.declared_api_version;
    let manifest = if supported_api(declared_api) {
        bundle.validate()?.manifest
    } else {
        bundle.manifest
    };
    Ok(Installed {
        settings: settings::load(folder, &manifest.settings),
        promoted_from_api: (manifest.api_version != declared_api).then_some(declared_api),
        manifest,
        blocked: catalog::blocked(root, &selected.active),
        official: selected.active.official(),
        release: selected.active,
        previous_version: selected
            .previous
            .and_then(|release| load_bundle(folder, &release).ok())
            .map(|bundle| bundle.manifest.version),
    })
}

#[tauri::command]
pub async fn community_plugins(app: AppHandle) -> Result<Vec<Installed>> {
    tauri::async_runtime::spawn_blocking(move || list_plugins(&app))
        .await
        .map_err(error)?
}

fn list_plugins(app: &AppHandle) -> Result<Vec<Installed>> {
    let state = app.state::<Community>();
    let _guard = state.store.lock().map_err(error)?;
    let root = root(app)?;
    list_plugins_at(&root)
}

fn list_plugins_at(root: &Path) -> Result<Vec<Installed>> {
    dependencies::recover(root)?;
    if !root.exists() {
        return Ok(Vec::new());
    }
    let mut items = Vec::new();
    for entry in fs::read_dir(root)
        .map_err(error)?
        .filter_map(std::result::Result::ok)
    {
        let name = entry.file_name();
        let Some(id) = name
            .to_str()
            .and_then(|value| value.strip_prefix("plugin-"))
        else {
            continue;
        };
        if !plugin_id(id) || !entry.file_type().is_ok_and(|kind| kind.is_dir()) {
            continue;
        }
        if let Ok(Some(selected)) = selection(&entry.path()) {
            if let Ok(plugin) = installed(root, &entry.path(), selected) {
                if plugin.manifest.id == id {
                    items.push(plugin);
                }
            }
        }
    }
    items.sort_by(|a, b| {
        a.manifest
            .name
            .to_lowercase()
            .cmp(&b.manifest.name.to_lowercase())
            .then(a.manifest.id.cmp(&b.manifest.id))
    });
    Ok(items)
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum InstallSource {
    File {
        package: String,
    },
    Catalog {
        repository: String,
        id: String,
        sha256: String,
    },
    CatalogBatch {
        releases: Vec<CatalogRelease>,
    },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CatalogRelease {
    repository: String,
    id: String,
    sha256: String,
}

#[tauri::command]
pub async fn community_install(
    app: AppHandle,
    state: State<'_, Community>,
    source: InstallSource,
) -> Result<Installed> {
    let root = root(&app)?;
    let bytes = match source {
        InstallSource::File { package } => {
            check_install_enabled(&state, false)?;
            package.into_bytes()
        }
        InstallSource::Catalog {
            repository,
            id,
            sha256,
        } => {
            return dependencies::install_catalog(
                &root,
                &state,
                vec![CatalogRelease {
                    repository,
                    id,
                    sha256,
                }],
                false,
            )
            .await;
        }
        InstallSource::CatalogBatch { releases } => {
            return dependencies::install_catalog(&root, &state, releases, true).await;
        }
    };
    let _guard = state.store.lock().map_err(error)?;
    check_install_enabled(&state, false)?;
    install(&root, &bytes, None)
}

fn check_install_enabled(state: &Community, official: bool) -> Result<()> {
    if state.safe_mode {
        return Err("Downloaded plugins cannot be installed in safe mode.".into());
    }
    if !state.is_enabled(official) {
        return Err("Turn on community plugins before installing a package.".into());
    }
    Ok(())
}

fn install(
    root: &Path,
    bytes: &[u8],
    listing: Option<(String, catalog::Entry)>,
) -> Result<Installed> {
    let prepared = prepare_install(root, bytes, listing)?;
    if prepared.changed() {
        write_selection(&prepared.folder, &prepared.next)?;
    }
    installed(root, &prepared.folder, prepared.next)
}

struct PreparedInstall {
    folder: PathBuf,
    prior: Option<Selection>,
    next: Selection,
}

impl PreparedInstall {
    fn changed(&self) -> bool {
        self.prior.as_ref().is_none_or(|old| {
            old.active.sha256 != self.next.active.sha256
                || old.active.catalog != self.next.active.catalog
        })
    }
}

fn prepare_install(
    root: &Path,
    bytes: &[u8],
    listing: Option<(String, catalog::Entry)>,
) -> Result<PreparedInstall> {
    if bytes.len() > MAX_PACKAGE {
        return Err("The plugin package exceeds 2 MiB.".into());
    }
    let bundle = Bundle::decode(bytes)?;
    if !bundle.manifest.runs_here() {
        return Err("This package does not support this platform.".into());
    }
    let sha256 = digest(bytes);
    if let Some((_, item)) = &listing {
        if item.id != bundle.manifest.id
            || item.version != bundle.manifest.version
            || item.api_version != bundle.declared_api_version
            || item.sha256 != sha256
        {
            return Err(
                "The package does not match the catalog's ID, version, API version, or checksum."
                    .into(),
            );
        }
    }
    let release = Release {
        sha256,
        repository: listing.as_ref().map(|(_, item)| item.repository.clone()),
        catalog: listing.map(|(repository, _)| repository),
    };
    if catalog::blocked(root, &release) {
        return Err("The catalog blocks this release.".into());
    }
    if bundle.terminal_engine.is_some() && !release.official() {
        return Err("Install Project Terminal from the official Lode catalog.".into());
    }
    let folder = plugin_folder(root, &bundle.manifest.id)?;
    let selected = selection(&folder)?;
    if let Some(old) = &selected {
        if old.active.repository != release.repository
            || old.active.official() != release.official()
        {
            return Err("This ID is installed from a different source. Uninstall it before switching sources.".into());
        }
        if old.active.sha256 == release.sha256 && old.active.catalog == release.catalog {
            return Ok(PreparedInstall {
                folder,
                next: old.clone(),
                prior: selected,
            });
        }
    } else if fs::read_dir(root)
        .ok()
        .into_iter()
        .flatten()
        .filter_map(std::result::Result::ok)
        .filter(|entry| {
            entry
                .file_name()
                .to_str()
                .is_some_and(|name| name.starts_with("plugin-"))
                && entry.path().join("selection.json").is_file()
        })
        .count()
        >= MAX_PLUGINS
    {
        return Err("This profile already has the maximum of 128 downloaded plugins.".into());
    }
    atomic_write(&package_path(&folder, &release.sha256)?, bytes)?;
    let next = Selection {
        active: release,
        previous: selected.as_ref().map(|old| old.active.clone()),
    };
    Ok(PreparedInstall {
        folder,
        prior: selected,
        next,
    })
}

fn write_selection(folder: &Path, selected: &Selection) -> Result<()> {
    persist_selection(folder, selected)?;
    prune_packages(folder, selected);
    Ok(())
}

fn persist_selection(folder: &Path, selected: &Selection) -> Result<()> {
    atomic_write(
        &folder.join("selection.json"),
        &serde_json::to_vec(selected).map_err(error)?,
    )
}

fn prune_packages(folder: &Path, selected: &Selection) {
    if let Ok(entries) = fs::read_dir(folder) {
        for entry in entries.filter_map(std::result::Result::ok) {
            let name = entry.file_name();
            let Some(hash) = name
                .to_str()
                .and_then(|value| value.strip_suffix(".lode-plugin"))
            else {
                continue;
            };
            if checksum(hash)
                && hash != selected.active.sha256
                && selected
                    .previous
                    .as_ref()
                    .is_none_or(|old| old.sha256 != hash)
            {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Manage {
    Remove,
    Rollback,
}

#[tauri::command]
pub fn community_manage(
    app: AppHandle,
    state: State<'_, Community>,
    id: String,
    action: Manage,
) -> Result<()> {
    let _guard = state.store.lock().map_err(error)?;
    let root = root(&app)?;
    let folder = plugin_folder(&root, &id)?;
    match action {
        Manage::Remove => {
            #[cfg(desktop)]
            state.ai.cancel(&id);
            if folder.exists() {
                fs::remove_dir_all(folder).map_err(error)?;
            }
        }
        Manage::Rollback => {
            #[cfg(desktop)]
            state.ai.cancel(&id);
            let Selection { active, previous } =
                selection(&folder)?.ok_or("Plugin is not installed.")?;
            let previous = previous.ok_or("No previous version is stored.")?;
            if catalog::blocked(&root, &previous) {
                return Err("The previous version is blocked by the catalog.".into());
            }
            load_bundle(&folder, &previous)?;
            write_selection(
                &folder,
                &Selection {
                    active: previous,
                    previous: Some(active),
                },
            )?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn v11_platform_capabilities_require_trusted_access_and_matching_hooks() {
        let mut fixture = serde_json::json!({
            "format": 1,
            "manifest": {
                "id": "example.platform", "name": "Platform example", "author": "Example",
                "description": "Fixture", "version": "1.0.0", "apiVersion": 15,
                "platforms": ["desktop", "mobile"], "permissions": [
                    "app:trusted", "jobs:os", "secrets:device", "folders:external", "cli:hook", "protocol:global"
                ],
                "backgroundTasks": ["refresh"], "cliHooks": ["import"], "protocolHandlers": ["open"]
            },
            "code": "var LodePlugin = {};",
            "webview": "var LodeWebviewPlugin = { activate() {} };"
        });
        let valid = |value: &serde_json::Value| Bundle::decode(&serde_json::to_vec(value).unwrap()).is_ok();
        assert!(valid(&fixture));
        fixture["manifest"]["cliHooks"] = serde_json::json!(["import", "import"]);
        assert!(!valid(&fixture));
        fixture["manifest"]["cliHooks"] = serde_json::json!([]);
        assert!(!valid(&fixture));
        fixture["manifest"]["cliHooks"] = serde_json::json!(["import"]);
        fixture["manifest"]["permissions"].as_array_mut().unwrap().remove(0);
        assert!(!valid(&fixture));
    }

    #[test]
    fn trusted_entry_requires_a_supported_version_platform_and_permission() {
        let mut fixture = serde_json::json!({
            "format": 1,
            "manifest": {
                "id": "example.trusted", "name": "Trusted example", "author": "Example",
                "description": "Fixture", "version": "1.0.0", "apiVersion": 15,
                "platforms": ["desktop"], "permissions": ["app:trusted"]
            },
            "code": "var LodePlugin = {};",
            "webview": "var LodeWebviewPlugin = { activate() {} };"
        });
        let decode =
            |value: &serde_json::Value| Bundle::decode(&serde_json::to_vec(value).unwrap());
        for version in 1..=PLUGIN_API_VERSION {
            fixture["manifest"]["apiVersion"] = version.into();
            let bundle = decode(&fixture).unwrap();
            assert_eq!(bundle.declared_api_version, version);
            assert_eq!(bundle.manifest.api_version, PLUGIN_API_VERSION);
        }
        for version in [0, PLUGIN_API_VERSION + 1] {
            fixture["manifest"]["apiVersion"] = version.into();
            assert!(matches!(decode(&fixture), Err(err) if err == unsupported_api(version)));
        }
        fixture["manifest"]["apiVersion"] = 15.into();
        fixture["manifest"]["platforms"] = serde_json::json!(["desktop", "mobile"]);
        assert!(decode(&fixture).is_ok());
        fixture["manifest"]["permissions"] = serde_json::json!([]);
        fixture["manifest"]["commands"] = serde_json::json!([{ "id": "run", "title": "Run" }]);
        assert!(decode(&fixture).is_err());
        fixture["manifest"]["permissions"] = serde_json::json!(["app:trusted"]);
        fixture.as_object_mut().unwrap().remove("webview");
        assert!(decode(&fixture).is_err());
    }
    use serde_json::json;

    #[test]
    fn v9_markdown_blocks_require_editor_permission_and_unique_ids() {
        let mut fixture = json!({
            "format": 1, "code": "var LodePlugin = {};",
            "manifest": {
                "id": "example.blocks", "name": "Blocks", "author": "Example",
                "description": "Fixture", "version": "1.0.0", "apiVersion": 15,
                "platforms": ["desktop", "mobile"], "permissions": ["editor:extensions"],
                "markdownBlocks": [{ "id": "card", "body": "markdown" }, { "id": "query", "body": "literal" }]
            }
        });
        let decode = |value: &serde_json::Value| Bundle::decode(&serde_json::to_vec(value).unwrap());
        assert!(decode(&fixture).is_ok());
        fixture["manifest"]["permissions"] = json!([]);
        assert!(decode(&fixture).is_err());
        fixture["manifest"]["permissions"] = json!(["editor:extensions"]);
        fixture["manifest"]["markdownBlocks"][1]["id"] = "card".into();
        assert!(decode(&fixture).is_err());
    }

    #[test]
    fn v15_markdown_inline_bodies_require_matching_version_and_permission() {
        let mut fixture = json!({
            "format": 1, "code": "var LodePlugin = {};",
            "manifest": {
                "id": "example.inline", "name": "Inline", "author": "Example",
                "description": "Fixture", "version": "1.0.0", "apiVersion": 15,
                "platforms": ["desktop", "mobile"], "permissions": ["editor:extensions"],
                "markdownSyntax": [{ "id": "label", "style": "muted", "body": "markdown" }]
            }
        });
        let decode = |value: &serde_json::Value| Bundle::decode(&serde_json::to_vec(value).unwrap());
        assert!(decode(&fixture).is_ok());
        fixture["manifest"]["markdownSyntax"][0]
            .as_object_mut()
            .unwrap()
            .remove("body");
        assert!(decode(&fixture).is_ok());
        fixture["manifest"]["markdownSyntax"][0]["body"] = serde_json::Value::Null;
        assert!(decode(&fixture).is_err());
        fixture["manifest"]["markdownSyntax"][0]["body"] = "markdown".into();
        fixture["manifest"]["permissions"] = json!([]);
        assert!(decode(&fixture).is_err());
    }

    #[cfg(desktop)]
    #[test]
    fn terminal_engine_requires_official_provenance_and_an_intact_package() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path();
        let mut state = Community::new();
        state.safe_mode = false;
        let mut terminal: serde_json::Value = serde_json::from_slice(&package("0.1.0")).unwrap();
        terminal["manifest"]["id"] = json!(TERMINAL_PLUGIN);
        terminal["manifest"]["apiVersion"] = json!(15);
        terminal["manifest"]["platforms"] = json!(["desktop"]);
        terminal["manifest"]["permissions"] = json!(["terminal:open"]);
        terminal["terminalEngine"] =
            json!({"helpers": {"fixture": "GwcA+CUAwpD45QA="}, "licenses": "MIT"});
        let data = serde_json::to_vec(&terminal).unwrap();
        let sha256 = digest(&data);
        let listing: catalog::Entry = serde_json::from_value(json!({
            "id": TERMINAL_PLUGIN, "name": "Terminal", "author": "Lode", "description": "Terminal fixture",
            "apiVersion": 15, "repository": OFFICIAL_REPOSITORY, "version": "0.1.0",
            "tag": "lode-terminal-v0.1.0", "asset": "terminal.lode-plugin", "sha256": sha256,
        })).unwrap();

        assert!(install(root, &data, None).is_err());
        assert!(install(
            root,
            &data,
            Some((COMMUNITY_REPOSITORY.into(), listing.clone()))
        )
        .is_err());
        assert!(install(root, &data, Some((OFFICIAL_REPOSITORY.into(), listing))).is_ok());
        assert_eq!(
            terminal_binary(root, &state, &sha256, "fixture").unwrap(),
            b"terminal"
        );
        assert!(terminal_binary(root, &state, &sha256, "unsupported").is_err());
        assert!(terminal_binary(root, &state, &digest(b"old release"), "fixture").is_err());

        state.safe_mode = true;
        assert!(terminal_binary(root, &state, &sha256, "fixture").is_err());
        state.safe_mode = false;
        let folder = plugin_folder(root, TERMINAL_PLUGIN).unwrap();
        fs::write(package_path(&folder, &sha256).unwrap(), b"changed").unwrap();
        assert!(terminal_binary(root, &state, &sha256, "fixture").is_err());
    }

    fn package(version: &str) -> Vec<u8> {
        serde_json::to_vec(&json!({ "format": 1, "code": "var LodePlugin = {};", "manifest": {
            "id": "maker.test", "name": "Test", "author": "Maker", "description": "Example package", "version": version,
            "apiVersion": 15, "permissions": [], "commands": [{ "id": "hello", "title": "Hello" }],
        }})).unwrap()
    }

    #[test]
    fn only_the_official_catalog_and_publisher_bypass_community_opt_in() {
        let mut state = Community::new();
        state.safe_mode = false;
        for (catalog, publisher, official) in [
            (Some(OFFICIAL_REPOSITORY), Some(OFFICIAL_REPOSITORY), true),
            (Some(COMMUNITY_REPOSITORY), Some(OFFICIAL_REPOSITORY), false),
            (Some(OFFICIAL_REPOSITORY), Some("example/plugin"), false),
            (None, None, false),
        ] {
            let release = Release {
                sha256: digest(b"plugin"),
                repository: publisher.map(str::to_owned),
                catalog: catalog.map(str::to_owned),
            };
            assert_eq!(release.official(), official);
            assert_eq!(state.is_enabled(official), official);
        }
        state.enabled.store(true, Ordering::Release);
        assert!(state.is_enabled(false));
        state.safe_mode = true;
        assert!(!state.is_enabled(false));
        assert!(!state.is_enabled(true));
    }

    #[test]
    fn bad_update_leaves_active_and_previous_packages_usable() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let first = install(root, &package("1.0.0"), None).unwrap();
        let second = install(root, &package("1.0.1"), None).unwrap();
        assert_ne!(first.release.sha256, second.release.sha256);
        assert_eq!(second.previous_version.as_deref(), Some("1.0.0"));
        assert!(install(root, &package("1.0.01"), None).is_err());

        let folder = plugin_folder(root, "maker.test").unwrap();
        let selected = selection(&folder).unwrap().unwrap();
        assert_eq!(
            load_bundle(&folder, &selected.active)
                .unwrap()
                .manifest
                .version,
            "1.0.1"
        );
        let previous = selected.previous.unwrap();
        assert_eq!(
            load_bundle(&folder, &previous).unwrap().manifest.version,
            "1.0.0"
        );
        atomic_write(
            &package_path(&folder, &previous.sha256).unwrap(),
            &package("2.0.0"),
        )
        .unwrap();
        assert!(matches!(load_bundle(&folder, &previous), Err(err) if err.contains("checksum")));
    }

    #[test]
    fn legacy_packages_use_v15_without_rewriting_the_release() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let mut bundle: serde_json::Value = serde_json::from_slice(&package("1.0.0")).unwrap();
        bundle["manifest"]["apiVersion"] = json!(1);
        let bytes = serde_json::to_vec(&bundle).unwrap();
        let release = Release { sha256: digest(&bytes), repository: None, catalog: None };
        let listing = |version| {
            serde_json::from_value::<catalog::Entry>(json!({
                "id": "maker.test", "name": "Test", "author": "Maker", "description": "Example package",
                "version": "1.0.0", "apiVersion": version, "sha256": release.sha256,
                "repository": "maker/test", "tag": "v1.0.0", "asset": "test.lode-plugin"
            })).unwrap()
        };
        let catalog_dir = tempfile::tempdir().unwrap();
        let downloaded = install(catalog_dir.path(), &bytes, Some(("maker/test".into(), listing(1)))).unwrap();
        assert_eq!(downloaded.manifest.api_version, PLUGIN_API_VERSION);
        assert_eq!(downloaded.release.sha256, release.sha256);
        assert!(matches!(
            prepare_install(catalog_dir.path(), &bytes, Some(("maker/test".into(), listing(15)))),
            Err(err) if err.contains("does not match the catalog")
        ));

        let folder = plugin_folder(root, "maker.test").unwrap();
        // Simulate an install created before Lode promoted legacy packages.
        fs::create_dir_all(&folder).unwrap();
        fs::write(package_path(&folder, &release.sha256).unwrap(), &bytes).unwrap();
        let selected = Selection { active: release.clone(), previous: None };
        fs::write(folder.join("selection.json"), serde_json::to_vec(&selected).unwrap()).unwrap();

        let plugins = list_plugins_at(root).unwrap();
        assert_eq!(plugins[0].manifest.api_version, PLUGIN_API_VERSION);
        assert_eq!(plugins[0].promoted_from_api, Some(1));
        assert_eq!(load_bundle(&folder, &release).unwrap().manifest.api_version, PLUGIN_API_VERSION);
        assert_eq!(read_package(&folder, &release).unwrap(), bytes);
        let updated = install(root, &package("2.0.0"), None).unwrap();
        assert_eq!(updated.manifest.api_version, PLUGIN_API_VERSION);
        assert_eq!(updated.promoted_from_api, None);
        assert_eq!(updated.previous_version.as_deref(), Some("1.0.0"));
    }

    #[test]
    fn package_cannot_escape_storage_or_claim_builtin_ids() {
        let original: serde_json::Value = serde_json::from_slice(&package("1.0.0")).unwrap();
        for id in [
            "../../outside",
            "lode.daily-note",
            "maker..test",
            "Maker.test",
            "maker/test",
        ] {
            let mut value = original.clone();
            value["manifest"]["id"] = json!(id);
            assert!(
                Bundle::decode(&serde_json::to_vec(&value).unwrap()).is_err(),
                "{id}"
            );
        }
        let mut value = original;
        value["manifest"]["permissions"] = json!(["network"]);
        assert!(Bundle::decode(&serde_json::to_vec(&value).unwrap()).is_err());
    }
}
