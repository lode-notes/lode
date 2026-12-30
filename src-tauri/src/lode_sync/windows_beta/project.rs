use super::{attachment, configured, credentials, crypto, project_backup as backup, record, Api, RemoteProject, Session, STATE};
use crate::lode_sync::ProjectAction;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashSet},
    fs,
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use tauri::{async_runtime, Manager, WebviewWindow};
use tauri_plugin_fs::FsExt;
use uuid::Uuid;
use zeroize::Zeroizing;

mod consent;
mod exclusions;
mod link_preview;
#[cfg(target_os = "macos")]
mod macos;
mod repair;
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub(super) mod unix;
mod worker;

#[cfg(windows)]
use std::os::windows::fs::MetadataExt;

type Result<T> = std::result::Result<T, String>;
const MAX_ENTRIES: usize = 20_000;
#[cfg(windows)]
const REPARSE_POINT: u32 = 0x400;
#[cfg(windows)]
const HIDDEN_OR_SYSTEM: u32 = 0x2 | 0x4;
const GIT_PROJECT: &str =
    "Choose a project without Git. Lode Sync cannot share a project with another sync service.";
const ONEDRIVE_PROJECT: &str = "Choose a project outside OneDrive or other cloud-synced folders.";
const PREVIEW_FAILED: &str =
    "Could not inspect the project for the upload preview. Check its permissions and try again.";
static DRAFTS: async_runtime::Mutex<BTreeMap<PathBuf, Draft>> =
    async_runtime::Mutex::const_new(BTreeMap::new());

pub(super) async fn clear_draft() {
    DRAFTS.lock().await.clear();
    consent::clear(None).await;
    link_preview::clear().await;
}

#[derive(Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Entry {
    path: String,
    kind: Kind,
    bytes: u64,
    // Used for freshness checks, not exposed to the UI. For folders, ignore
    // directory timestamps so changes to excluded children don't affect review.
    #[serde(skip)]
    modified: u64,
    #[serde(skip)]
    created: u64,
}

impl Entry {
    fn size_block(&self) -> Option<&'static str> {
        match self.kind {
            Kind::Note if self.bytes > record::MAX_NOTE as u64 => Some(record::NOTE_SIZE_LIMIT),
            Kind::Attachment if self.bytes > attachment::PLAINTEXT_LIMIT as u64 => {
                Some(attachment::SIZE_LIMIT)
            }
            _ => None,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum Kind {
    Folder,
    Note,
    Attachment,
}

#[derive(Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Selection {
    // A literal '.' means the whole project. Other paths are exact, '/'-separated
    // names from the catalog. Do not normalize unknown/external paths into scope.
    folders: Vec<String>,
    excluded_notes: Vec<String>,
    attachments: bool,
    #[serde(default)]
    automatic_attachments: bool,
    #[serde(default)]
    follow_attachment_changes: bool,
}

#[derive(Clone, PartialEq, Eq, Deserialize, Serialize)]
struct Binding {
    version: u8,
    origin: String,
    account: Uuid,
    project: Uuid,
    envelope: String,
    selection: Selection,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    excluded_note_ids: BTreeMap<String, worker::vault::Identity>,
    confirmed: bool,
    #[serde(default)]
    linked: bool,
    #[serde(default)]
    consent: consent::Consent,
    #[serde(default)]
    local: repair::LocalBinding,
}

impl Binding {
    fn matches(&self, api: &Api, session: &Session) -> bool {
        self.origin == origin(api) && self.account == session.id
    }

    fn view(&self, api: &Api, session: &Session) -> Value {
        if !self.matches(api, session) {
            return json!({"state": "other_account"});
        }
        let state = match (self.confirmed, self.linked) {
            (false, _) => "pending",
            (true, false) => "enrolled",
            (true, true) => "linked",
        };
        json!({
            "state": state, "projectId": self.project,
            "paused": self.consent.paused(), "uploadApproved": self.consent.approved(),
            "recoveryCopy": self.local.recovery_copy,
        })
    }
}

struct Draft {
    id: Uuid,
    expires: Instant,
    binding: Binding,
    preview: Vec<consent::ReviewedEntry>,
    key: crypto::Key,
}

fn origin(api: &Api) -> String {
    api.url.origin().ascii_serialization()
}

fn load(path: &Path) -> Result<Option<Binding>> {
    match fs::read(path) {
        Ok(data) => {
            let binding: Binding =
                serde_json::from_slice(&data).map_err(|_| "The saved enrollment is unreadable.")?;
            if binding.version != 1 {
                return Err(
                    "The saved Lode Sync enrollment is from an unsupported version.".into(),
                );
            }
            binding.local.validate()?;
            Ok(Some(binding))
        }
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(_) => Err("Could not read the Lode Sync enrollment on this device.".into()),
    }
}

fn save(path: &Path, binding: &Binding, new: bool) -> Result<()> {
    let write = || -> std::io::Result<()> {
        let parent = path.parent().expect("binding has a parent directory");
        fs::create_dir_all(parent)?;
        let mut temp = tempfile::NamedTempFile::new_in(parent)?;
        serde_json::to_writer(&mut temp, binding)?;
        temp.flush()?;
        temp.as_file().sync_all()?;
        if new {
            temp.persist_noclobber(path)?;
        } else {
            temp.persist(path)?;
        }
        Ok(())
    };
    write().map_err(|_| "Could not save the Lode Sync enrollment on this device.".into())
}

fn stage(
    path: &Path,
    binding: &Binding,
    target: &credentials::Target,
    key: &crypto::Key,
) -> Result<()> {
    // Persist the key and exact request before starting a network write. A lost response must
    // never create a new project. A crash between these two writes can only orphan a local key.
    credentials::write_project(target, Some(key))?;
    if let Err(error) = save(path, binding, true) {
        let _ = credentials::write_project(target, None);
        return Err(error);
    }
    Ok(())
}

fn project_paths(window: &WebviewWindow, path: &str) -> Result<(PathBuf, PathBuf)> {
    let scope = window.fs_scope();
    let requested = Path::new(path);
    let outside = "Open the project folder in Lode before setting up sync.";
    if !requested.is_absolute() || !scope.is_allowed(requested) {
        return Err(outside.into());
    }
    let root = dunce::canonicalize(requested).map_err(|_| outside)?;
    if !root.is_dir() || !scope.is_allowed(&root) || root.to_str().is_none() {
        return Err(outside.into());
    }
    #[cfg(target_os = "macos")]
    let (root, _) = macos::binding_root(&root).map_err(|_| outside)?;
    #[cfg(target_os = "macos")]
    if !scope.is_allowed(&root) {
        return Err(outside.into());
    }
    let binding = binding_path(&state_dir(window)?, &root)?;
    Ok((root, binding))
}

fn state_dir(window: &WebviewWindow) -> Result<PathBuf> {
    state_dir_for_app(window.app_handle())
}

fn state_dir_for_app(app: &tauri::AppHandle) -> Result<PathBuf> {
    let profile = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "Could not find Lode's local data folder.")?;
    #[cfg(windows)]
    let state_dir =
        sync_state_dir(&profile).map_err(|_| "Could not open Lode Sync's local data folder.")?;
    #[cfg(not(windows))]
    let state_dir = profile.join("lode-sync");
    Ok(state_dir)
}

fn binding_path(state_dir: &Path, root: &Path) -> Result<PathBuf> {
    #[cfg(windows)]
    let key = root.to_string_lossy().to_lowercase();
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    let key = root.to_str().ok_or(PREVIEW_FAILED)?;
    Ok(state_dir.join(format!("{:x}.json", Sha256::digest(key.as_bytes()))))
}

pub(crate) fn has_project_binding(window: &WebviewWindow, path: &Path) -> Result<bool> {
    let (_, binding) = project_paths(window, path.to_str().ok_or(PREVIEW_FAILED)?)?;
    Ok(load(&binding)?.is_some())
}

#[cfg(windows)]
fn sync_state_dir(profile: &Path) -> std::io::Result<PathBuf> {
    let dir = profile.join("lode-sync");
    fs::create_dir_all(&dir)?;
    // Keep the Windows verbatim prefix. tempfile persists through Win32 APIs
    // that otherwise reject deep portable profile paths.
    fs::canonicalize(dir)
}

fn folder_service_check(root: &Path) -> Result<()> {
    for ancestor in root.ancestors() {
        match fs::symlink_metadata(ancestor.join(".git")) {
            Ok(_) => return Err(GIT_PROJECT.into()),
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => return Err(scan_failure(ancestor, error)),
        }
    }
    let one_drive_roots = ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"]
        .into_iter()
        .filter_map(std::env::var_os);
    check_one_drive_roots(root, one_drive_roots)?;
    #[cfg(target_os = "macos")]
    macos::check_cloud_folders(root)?;
    Ok(())
}

fn check_one_drive_roots(
    root: &Path,
    one_drive_roots: impl IntoIterator<Item = impl AsRef<Path>>,
) -> Result<()> {
    let root = root.to_string_lossy().to_lowercase();
    if one_drive_roots
        .into_iter()
        .filter_map(|path| dunce::canonicalize(path).ok())
        .any(|path| Path::new(&root).starts_with(path.to_string_lossy().to_lowercase()))
    {
        return Err(ONEDRIVE_PROJECT.into());
    }
    Ok(())
}

fn excluded_metadata(info: &fs::Metadata) -> bool {
    #[cfg(windows)]
    return info.file_attributes() & (REPARSE_POINT | HIDDEN_OR_SYSTEM) != 0;
    #[cfg(target_os = "macos")]
    return macos::excluded_metadata(info);
    #[cfg(target_os = "linux")]
    return info.file_type().is_symlink();
}

fn file_times(info: &fs::Metadata) -> (u64, u64) {
    #[cfg(windows)]
    return (info.last_write_time(), info.creation_time());
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    return unix::file_times(info);
}

// An automatically writable link still requires an empty vault. Finder
// metadata alone does not make a new macOS vault nonempty.
fn check_link_destination(root: &Path) -> Result<()> {
    folder_service_check(root)?;
    let root_info = fs::symlink_metadata(root).map_err(|_| PREVIEW_FAILED)?;
    if !root_info.is_dir() || excluded_metadata(&root_info) {
        return Err(PREVIEW_FAILED.into());
    }
    #[cfg(target_os = "linux")]
    let opened = unix::open_root(root).map_err(|_| PREVIEW_FAILED)?;
    #[cfg(target_os = "linux")]
    let root = unix::catalog_path(&opened);
    let content = fs::read_dir(root)
        .map_err(|_| PREVIEW_FAILED)?
        .find(|child| {
            !(cfg!(target_os = "macos")
                && child.as_ref().is_ok_and(|child| {
                    child.file_name() == ".DS_Store"
                        && child.file_type().is_ok_and(|ty| ty.is_file())
                }))
        })
        .transpose()
        .map_err(|_| PREVIEW_FAILED)?;
    if content.is_some() {
        return Err("Open a new, empty local project to link this cloud project.".into());
    }
    Ok(())
}

fn scan_failure(folder: &Path, reason: impl std::fmt::Display) -> String {
    format!("Could not scan folder “{}”. {reason}", folder.display())
}

pub(crate) fn known_cloud_attachments(app: &tauri::AppHandle, root: &Path) -> Result<Vec<String>> {
    #[cfg(target_os = "macos")]
    let (canonical, _) = macos::binding_root(root).map_err(|error| error.to_string())?;
    #[cfg(target_os = "macos")]
    let root = canonical.as_path();
    let path = binding_path(&state_dir_for_app(app)?, root)?;
    let Some(binding) = load(&path)? else {
        return Ok(Vec::new());
    };
    let api = configured()
        .filter(|api| binding.origin == origin(api))
        .ok_or("The saved Lode Sync service is unavailable in this build.")?;
    let target = credentials::project_target(
        &app.config().identifier,
        &api.url,
        binding.account,
        binding.project,
    );
    let key = credentials::read_project(&target)?
        .ok_or("Unlock this project's Lode Sync key on this device.")?;
    worker::known_cloud_attachments(root, &path, &binding, &key)
}

fn check_scan_limit<'a>(root: &Path, mut selected: impl Iterator<Item = &'a Entry>) -> Result<()> {
    if let Some(entry) = selected.nth(MAX_ENTRIES) {
        let parent = Path::new(&entry.path)
            .parent()
            .expect("a catalog entry has a parent");
        return Err(scan_failure(
            &root.join(parent),
            "The sync selection exceeds 20,000 entries. Select fewer folders.",
        ));
    }
    Ok(())
}

// The catalog uses metadata across the project to offer folder choices and
// find moves. Apply the entry limit to the selection before reading contents.
fn scan(root: &Path) -> Result<Vec<Entry>> {
    folder_service_check(root)?;
    let root_info = fs::symlink_metadata(root).map_err(|error| scan_failure(root, error))?;
    if !root_info.is_dir() || excluded_metadata(&root_info) {
        return Err(scan_failure(root, "Choose a regular project folder."));
    }
    #[cfg(target_os = "linux")]
    let opened_root = unix::open_root(root).map_err(|error| scan_failure(root, error))?;
    let mut entries = Vec::new();
    let mut pending = vec![String::new()];
    while let Some(relative) = pending.pop() {
        let folder = || root.join(&relative);
        #[cfg(not(target_os = "linux"))]
        let dir = folder();
        #[cfg(target_os = "linux")]
        let opened = unix::open_catalog_dir(&opened_root, &relative).map_err(|error| {
            if error.raw_os_error() == Some(rustix::io::Errno::XDEV.raw_os_error()) {
                scan_failure(
                    &folder(),
                    "Choose a project without nested mounts for Lode Sync.",
                )
            } else {
                scan_failure(&folder(), error)
            }
        })?;
        #[cfg(target_os = "linux")]
        let dir = unix::catalog_path(&opened);
        for child in fs::read_dir(dir).map_err(|error| scan_failure(&folder(), error))? {
            let child = child.map_err(|error| scan_failure(&folder(), error))?;
            let name = child.file_name().into_string().map_err(|_| {
                scan_failure(&folder(), "A project path cannot be represented as UTF-8.")
            })?;
            if name.eq_ignore_ascii_case(".git") {
                return Err(scan_failure(&folder(), GIT_PROJECT));
            }
            let project_settings = relative.is_empty() && name == super::record::PROJECT_SETTINGS_PATH;
            if (name.starts_with('.') && !project_settings) || name.eq_ignore_ascii_case("Lode Trash") {
                continue;
            }
            let info = fs::symlink_metadata(child.path())
                .map_err(|error| scan_failure(&folder(), error))?;
            if excluded_metadata(&info) || (project_settings && !info.is_file()) {
                continue;
            }
            let relative = if relative.is_empty() {
                name
            } else {
                format!("{relative}/{name}")
            };
            let kind = if info.is_dir() {
                pending.push(relative.clone());
                Kind::Folder
            } else if !info.is_file() {
                continue;
            } else {
                let Some(kind) = file_kind(&relative) else {
                    continue;
                };
                kind
            };
            let (modified, created) = if kind == Kind::Folder {
                (0, 0)
            } else {
                file_times(&info)
            };
            entries.push(Entry {
                path: relative,
                kind,
                bytes: if kind == Kind::Folder { 0 } else { info.len() },
                modified,
                created,
            });
        }
    }
    entries.sort_unstable_by(|a, b| a.path.cmp(&b.path));
    Ok(entries)
}

fn file_kind(path: &str) -> Option<Kind> {
    if path == super::record::PROJECT_SETTINGS_PATH {
        return Some(Kind::Note);
    }
    match Path::new(path)
        .extension()?
        .to_str()?
        .to_ascii_lowercase()
        .as_str()
    {
        "md" => Some(Kind::Note),
        _ if super::attachment::has_supported_extension(path) => Some(Kind::Attachment),
        _ => None,
    }
}

fn preview(entries: Vec<Entry>, selection: &Selection) -> Result<Vec<Entry>> {
    let missing = consent::missing_choices(&entries, selection);
    if selection.folders.is_empty() || missing.iter().any(|(_, kind)| *kind == Kind::Folder) {
        return Err("Select at least one folder from the current project preview.".into());
    }
    if !missing.is_empty() {
        return Err("An excluded note changed or moved. Refresh the project preview.".into());
    }
    Ok(scoped_entries(entries, selection))
}

fn scoped_entries(entries: Vec<Entry>, selection: &Selection) -> Vec<Entry> {
    let folders: HashSet<_> = selection.folders.iter().map(String::as_str).collect();
    let excluded: HashSet<_> = selection.excluded_notes.iter().map(String::as_str).collect();
    let selected = |path: &str| {
        folders.contains(".")
            || folders.contains(path)
            || path
                .match_indices('/')
                .any(|(index, _)| folders.contains(&path[..index]))
    };
    // Include the ancestors needed to reconstruct selected folders, but never their unrelated files.
    let parents: HashSet<String> = selection
        .folders
        .iter()
        .flat_map(|path| {
            path.match_indices('/')
                .map(|(index, _)| path[..index].to_owned())
        })
        .collect();
    entries
        .into_iter()
        .filter(|entry| match entry.kind {
            Kind::Folder => selected(&entry.path) || parents.contains(&entry.path),
            Kind::Note => selected(&entry.path) && !excluded.contains(entry.path.as_str()),
            Kind::Attachment => selected(&entry.path) && selection.attachments,
        })
        .collect()
}

pub(super) async fn local<T: Send + 'static>(task: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    async_runtime::spawn_blocking(task)
        .await
        .map_err(|_| "Could not complete the local Lode Sync action.")?
}

async fn list(api: &Api, session: &Session) -> Result<Vec<RemoteProject>> {
    api.list_projects(session).await
}

async fn delete_cloud_project(
    api: &Api,
    session: &Session,
    project_id: &str,
    confirmation: &str,
) -> Result<()> {
    let id = Uuid::parse_str(project_id).map_err(|_| "Invalid Lode Sync project ID.")?;
    if confirmation.trim() != id.to_string() {
        return Err("Enter the exact cloud project ID to confirm deletion.".into());
    }
    // This owner-scoped RPC is idempotent, including when the first response was lost.
    api.post::<()>(
        "rest/v1/rpc/lode_sync_delete_project",
        Some(&session.access),
        json!({"p_project_id": id}),
    )
    .await
    .map_err(|err| err.message())
}

async fn disconnect_missing_project(
    api: &Api,
    session: &Session,
    path: &Path,
    expected: Uuid,
) -> Result<()> {
    let binding = consent::load_bound(path, api, session)?;
    if binding.project != expected {
        return Err(
            "This local project's Lode Sync link changed. Refresh settings and try again.".into(),
        );
    }
    if list(api, session)
        .await?
        .iter()
        .any(|p| p.project_id == expected)
    {
        return Err(
            "This project is still available in the cloud. Its local link was kept.".into(),
        );
    }
    // Remove only the app-private association. Preserve the vault, key and recovery journal.
    fs::remove_file(path).map_err(|_| "Could not disconnect this local project.".into())
}

async fn create(api: &Api, session: &Session, path: &Path, mut binding: Binding) -> Result<Value> {
    if !binding.matches(api, session) {
        return Err(
            "This project is enrolled with a different Lode Sync account or service.".into(),
        );
    }
    if binding.confirmed {
        return Ok(binding.view(api, session));
    }
    let remote: RemoteProject = api
        .post(
            "rest/v1/rpc/lode_sync_create_project",
            Some(&session.access),
            json!({"p_project_id": binding.project, "p_key_envelope": binding.envelope}),
        )
        .await
        .map_err(|err| err.message())?;
    if remote.project_id != binding.project || remote.key_envelope != binding.envelope {
        return Err("The server returned a different project key. No files were uploaded.".into());
    }
    binding.confirmed = true;
    save(path, &binding, false)?;
    Ok(binding.view(api, session))
}

fn unlock_remote(
    remote: RemoteProject,
    via: crypto::Unlock<'_>,
    target: &credentials::Target,
) -> Result<Value> {
    let key = remote.unlock(via)?;
    if credentials::read_project(target)?.is_some_and(|saved| *saved != *key) {
        return Err(
            "The unlocked key does not match this device's saved key. No key was replaced.".into(),
        );
    }
    credentials::write_project(target, Some(&key))?;
    Ok(json!({"projectId": remote.project_id, "unlocked": true, "name": remote.name(&key).ok().flatten()}))
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum LinkMode {
    ExistingFolder,
    NewFolder,
    RecoveryCopy,
}

fn existing_folder_catalog(root: &Path, path: &Path) -> Result<Vec<Entry>> {
    let profile = path.parent().expect("binding has a parent directory");
    for ancestor in root.ancestors().skip(1) {
        if load(&binding_path(profile, ancestor)?)?.is_some() {
            return Err("Choose a folder outside an existing Lode Sync project.".into());
        }
    }
    let entries = scan(root)?;
    for entry in entries.iter().filter(|entry| entry.kind == Kind::Folder) {
        if load(&binding_path(profile, &root.join(&entry.path))?)?.is_some() {
            return Err("This folder contains a linked Lode Sync project. Choose a separate folder.".into());
        }
    }
    Ok(entries)
}

fn upload_catalog_view(entries: Vec<Entry>, binding: &Binding) -> Value {
    json!({
        "entries": entries,
        "selection": binding.selection,
        "exclusionReviewNeeded": binding.consent.exclusion_review_needed(),
    })
}

fn stale_enrollment(entries: Vec<Entry>, changes: consent::Changes) -> Value {
    consent::stale_view(changes, json!({"state": "available", "entries": entries}))
}

// Runs under the same setup lock as enrollment and sign-out. This only writes
// app-private binding data, never the destination or any cloud project data.
fn link(
    root: &Path,
    path: &Path,
    api: &Api,
    session: &Session,
    remote: RemoteProject,
    target: &credentials::Target,
    mode: LinkMode,
) -> Result<Value> {
    let recovery_copy = mode == LinkMode::RecoveryCopy;
    let editable = mode == LinkMode::NewFolder;
    if let Some(binding) = load(path)? {
        if binding.linked && binding.project == remote.project_id && binding.matches(api, session)
            && binding.local.recovery_copy == recovery_copy
        {
            let mut binding = binding;
            if repair::identify(root, &mut binding)? {
                save(path, &binding, false)?;
            }
            return Ok(binding.view(api, session));
        }
        return Err("This folder already has a Lode Sync enrollment.".into());
    }
    if credentials::read_project(target)?.is_none() {
        return Err("Unlock the cloud project key on this device before linking it.".into());
    }
    let profile = path.parent().expect("binding has a parent directory");
    if !recovery_copy {
        match fs::read_dir(profile) {
            Ok(entries) => {
                for entry in entries {
                    let other = entry.map_err(|_| PREVIEW_FAILED)?.path();
                    if other.extension().is_some_and(|extension| extension == "json")
                        && load(&other)?.is_some_and(|binding| {
                            binding.project == remote.project_id && binding.matches(api, session)
                                && !binding.local.recovery_copy
                        })
                    {
                        return Err("This cloud project is already linked to another local project on this device.".into());
                    }
                }
            }
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(_) => return Err(PREVIEW_FAILED.into()),
        }
    }
    if mode != LinkMode::ExistingFolder {
        check_link_destination(root)?;
    } else {
        existing_folder_catalog(root, path)?;
    }
    let mut binding = Binding {
        version: 1,
        origin: origin(api),
        account: session.id,
        project: remote.project_id,
        envelope: remote.key_envelope,
        selection: Selection {
            folders: if editable {
                vec![".".into()]
            } else {
                vec![]
            },
            excluded_notes: vec![],
            attachments: editable || recovery_copy,
            automatic_attachments: false,
            follow_attachment_changes: false,
        },
        excluded_note_ids: BTreeMap::new(),
        confirmed: true,
        linked: true,
        consent: if editable {
            consent::Consent::allow_empty_link()
        } else {
            Default::default()
        },
        local: if recovery_copy {
            repair::LocalBinding::recovery_copy()
        } else {
            Default::default()
        },
    };
    repair::identify(root, &mut binding)?;
    save(path, &binding, true)?;
    Ok(binding.view(api, session))
}

pub(super) fn recovery_parent(window: &WebviewWindow, parent: &str) -> Result<PathBuf> {
    let (parent, _) = project_paths(window, parent)?;
    let directory = state_dir(window)?;
    for ancestor in parent.ancestors() {
        if load(&binding_path(&directory, ancestor)?)?.is_some() {
            return Err("Choose a location outside an existing Lode Sync project.".into());
        }
    }
    Ok(parent)
}

fn open_cloud_project(
    window: &WebviewWindow,
    parent: &str,
    name: &str,
    api: &Api,
    session: &Session,
    remote: RemoteProject,
    target: &credentials::Target,
    mode: LinkMode,
) -> Result<Value> {
    if name.contains('/') || !super::record::relative_path_ok(name) {
        return Err("Choose a valid project folder name.".into());
    }
    if credentials::read_project(target)?.is_none() {
        return Err("Unlock the cloud project before opening it.".into());
    }
    let parent = recovery_parent(window, parent)?;
    folder_service_check(&parent)?;
    let requested = parent.join(name);
    let created = match fs::create_dir(&requested) {
        Ok(()) => true,
        Err(err) if err.kind() == ErrorKind::AlreadyExists => false,
        Err(_) => return Err("Could not create the project folder.".into()),
    };
    let result = (|| {
        let metadata = fs::symlink_metadata(&requested).map_err(|_| PREVIEW_FAILED)?;
        if !metadata.is_dir() || excluded_metadata(&metadata) {
            return Err("Choose a new project folder inside the selected location.".into());
        }
        let (root, binding_path) =
            project_paths(window, requested.to_str().ok_or(PREVIEW_FAILED)?)?;
        if root.parent() != Some(parent.as_path()) {
            return Err("Choose a new project folder inside the selected location.".into());
        }
        if !created && !load(&binding_path)?.is_some_and(|binding| {
            binding.linked && binding.project == remote.project_id && binding.matches(api, session)
                && binding.local.recovery_copy == (mode == LinkMode::RecoveryCopy)
        }) {
            return Err("A folder with that name already exists. Choose a different name.".into());
        }
        link(&root, &binding_path, api, session, remote, target, mode)?;
        Ok(json!({"root": root}))
    })();
    if created && result.is_err() {
        // Only remove the directory we made, and only while it is still empty.
        let _ = fs::remove_dir(&requested);
    }
    result
}

pub(in crate::lode_sync) async fn dispatch(
    window: WebviewWindow,
    action: ProjectAction,
) -> Result<Value> {
    let api = configured().ok_or("Lode Sync project setup is not enabled in this build.")?;
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    unix::lock_profile(window.app_handle())?;
    if let ProjectAction::Tick { root } = action {
        return worker::tick(window, root, api).await;
    }
    if let ProjectAction::TrackNoteMove { root, from, to } = action {
        let (root, path) = project_paths(&window, &root)?;
        if let Some(binding) = load(&path)?.filter(|b| b.confirmed && b.origin == origin(api)) {
            local(move || {
                exclusions::track_move(&root, &path, &binding, &from, &to)?;
                worker::track_note_move(root, &path, &binding, &from, &to)
            }).await?;
        }
        return Ok(Value::Null);
    }
    if let ProjectAction::TrackAttachmentTrash { root, path: attachment } = action {
        let _state = STATE.lock().await;
        let (root, path) = project_paths(&window, &root)?;
        if let Some(binding) = load(&path)?.filter(|b| b.confirmed && b.origin == origin(api)) {
            local(move || worker::track_attachment_trash(root, &path, &binding, &attachment)).await?;
        }
        return Ok(Value::Null);
    }
    if let ProjectAction::Discard { draft_id } = &action {
        let Ok(id) = Uuid::parse_str(draft_id) else {
            return Ok(Value::Null);
        };
        DRAFTS.lock().await.retain(|_, draft| draft.id != id);
        consent::clear(Some(id)).await;
        return Ok(Value::Null);
    }
    let app_id = &window.config().identifier;
    if let ProjectAction::ExportCloudProject { project_id, name } = action {
        return backup::export(&window, api, project_id, name).await;
    }
    if let ProjectAction::CloudExportStatus { project_id } = action {
        return backup::status(window.app_handle(), api, project_id).await;
    }
    if let ProjectAction::CancelCloudExport { project_id } = action {
        return Ok(backup::cancel(project_id));
    }
    let account = credentials::target(app_id, &api.url);
    // Serialize setup with sign-out and account changes so keys are saved only to the intended account.
    let mut state = STATE.lock().await;
    let local_policy = matches!(
        &action,
        ProjectAction::Catalog { .. }
            | ProjectAction::UploadCatalog { .. }
            | ProjectAction::PreviewUpload { .. }
            | ProjectAction::ConfirmUpload { .. }
            | ProjectAction::SetPaused { .. }
            | ProjectAction::ListAttachments { .. }
            | ProjectAction::AttachmentUploadCatalog { .. }
            | ProjectAction::AttachmentReviews { .. }
            | ProjectAction::ResolveAttachmentReview { .. }
            | ProjectAction::ResumeAttachmentUpload { .. }
            | ProjectAction::CancelAttachmentUpload { .. }
            | ProjectAction::HistoryItems { .. }
            | ProjectAction::Activity { .. }
            | ProjectAction::NoteReview { .. }
            | ProjectAction::NoteConflicts { .. }
            | ProjectAction::LocateMovedProject { .. }
            | ProjectAction::RebuildSync { .. }
    );
    // Settings for an already identified account must still work offline when
    // its token has expired. Network operations always refresh as usual.
    if !(local_policy && state.session.is_some()) && !state.restore(api, &account).await? {
        return Err("Sign in to Lode Sync to continue.".into());
    }
    let session = state.session.as_ref().expect("restored session");
    let key_target = |project| credentials::project_target(app_id, &api.url, session.id, project);
    match action {
        ProjectAction::PairDevice { project_id, pairing } => {
            let target = key_target(project_id);
            super::pairing::run(api, session, project_id, pairing,
                || credentials::read_project(&target),
                |key, _| credentials::write_project(&target, Some(key)),
            ).await
        }
        ProjectAction::Catalog { root } => {
            let (root, path) = project_paths(&window, &root)?;
            if let Some(binding) = load(&path)? {
                return Ok(binding.view(api, session));
            }
            let entries = local(move || scan(&root)).await?;
            Ok(json!({"state": "available", "entries": entries}))
        }
        ProjectAction::Prepare {
            root,
            folders,
            excluded_notes,
            attachments,
            automatic_attachments,
            follow_attachment_changes,
            passphrase,
            exclusive,
        } => {
            let passphrase = Zeroizing::new(passphrase);
            if !exclusive {
                return Err("Confirm this project is not synced by another service.".into());
            }
            let (root, path) = project_paths(&window, &root)?;
            if load(&path)?.is_some() {
                return Err("This folder already has a Lode Sync enrollment.".into());
            }
            let selection = Selection {
                folders,
                excluded_notes,
                attachments,
                automatic_attachments: attachments && automatic_attachments,
                follow_attachment_changes: attachments && follow_attachment_changes,
            };
            let prepared = local(move || {
                let entries = scan(&root)?;
                let missing = consent::missing_changes(&entries, &selection);
                if !missing.is_empty() {
                    return Ok(Err(stale_enrollment(entries, missing)));
                }
                let preview = consent::preflight_entries(&root, preview(entries, &selection)?)?;
                let project = Uuid::new_v4();
                let (key, envelope, recovery) = crypto::new_project(project, &passphrase)?;
                Ok(Ok((selection, preview, project, key, envelope, recovery)))
            })
            .await?;
            let (selection, preview, project, key, envelope, recovery) = match prepared {
                Ok(prepared) => prepared,
                Err(stale) => return Ok(stale),
            };
            let id = Uuid::new_v4();
            let response = json!({"draftId": id, "entries": preview, "recoveryKey": recovery});
            let mut drafts = DRAFTS.lock().await;
            let now = Instant::now();
            drafts.retain(|_, draft| draft.expires > now);
            drafts.insert(
                path,
                Draft {
                    id,
                    preview,
                    key,
                    expires: now + Duration::from_secs(15 * 60),
                    binding: Binding {
                        version: 1,
                        origin: origin(api),
                        account: session.id,
                        project,
                        envelope: STANDARD.encode(envelope),
                        selection,
                        excluded_note_ids: BTreeMap::new(),
                        confirmed: false,
                        linked: false,
                        consent: Default::default(),
                        local: Default::default(),
                    },
                },
            );
            Ok(response)
        }
        ProjectAction::Confirm {
            root,
            draft_id,
            recovery_saved,
        } => {
            if !recovery_saved {
                return Err("Save the recovery key before enrolling this project.".into());
            }
            let (root, path) = project_paths(&window, &root)?;
            if load(&path)?.is_some() {
                return Err("This folder already has a Lode Sync enrollment. Reopen the project setup to continue.".into());
            }
            if !api.status(&session.access).await?.can_write {
                return Err(
                    "An active Lode Sync subscription is required to enroll a project.".into(),
                );
            }
            let mut drafts = DRAFTS.lock().await;
            let expected = Uuid::parse_str(&draft_id).ok();
            let now = Instant::now();
            let draft = drafts
                .get(&path)
                .is_some_and(|draft| expected == Some(draft.id) && draft.binding.matches(api, session))
                .then(|| drafts.remove(&path).expect("checked draft"));
            drafts.retain(|_, draft| draft.expires > now);
            drop(drafts);
            let checked = local(move || {
                let Some(mut draft) = draft else {
                    return Ok(Err(stale_enrollment(scan(&root)?, Default::default())));
                };
                let remembered = exclusions::remember(&root, &mut draft.binding);
                let entries = scan(&root)?;
                let changes = consent::review_changes(
                    &root,
                    &entries,
                    &draft.binding.selection,
                    &draft.preview,
                );
                if draft.expires <= now || !changes.is_empty() {
                    return Ok(Err(stale_enrollment(entries, changes)));
                }
                remembered?;
                repair::identify(&root, &mut draft.binding)?;
                Ok(Ok(draft))
            })
            .await?;
            let mut draft = match checked {
                Ok(draft) => draft,
                Err(stale) => return Ok(stale),
            };
            draft.binding.consent = if draft.preview.is_empty() {
                consent::Consent::allow_empty_link()
            } else {
                consent::Consent::approve(&draft.preview)
            };
            stage(
                &path,
                &draft.binding,
                &key_target(draft.binding.project),
                &draft.key,
            )?;
            create(api, session, &path, draft.binding).await
        }
        ProjectAction::Retry { root } => {
            let (root, path) = project_paths(&window, &root)?;
            folder_service_check(&root)?;
            let binding = load(&path)?.ok_or("There is no pending enrollment for this project.")?;
            if !binding.matches(api, session) {
                return Err(
                    "This project is enrolled with a different Lode Sync account or service."
                        .into(),
                );
            }
            if credentials::read_project(&key_target(binding.project))?.is_none() {
                return Err("The saved project key is missing. Unlock the project again.".into());
            }
            create(api, session, &path, binding).await
        }
        ProjectAction::List => {
            let bound = repair::primary_bindings(&state_dir(&window)?, api, session)?;
            let projects = list(api, session)
                .await?
                .into_iter()
                .map(|project| {
                    let key = credentials::read_project(&key_target(project.project_id))?;
                    let name = key.as_ref().and_then(|key| project.name(key).ok().flatten());
                    Ok(json!({"projectId": project.project_id, "unlocked": key.is_some(), "name": name,
                        "repairable": bound.contains_key(&project.project_id)}))
                })
                .collect::<Result<Vec<_>>>()?;
            Ok(json!(projects))
        }
        ProjectAction::NameProject { project_id, name } => {
            let key = credentials::read_project(&key_target(project_id))?
                .ok_or("Unlock this project before sharing its name.")?;
            let project = list(api, session).await?.into_iter()
                .find(|project| project.project_id == project_id)
                .ok_or("That project is not available in this account.")?;
            project.share_name(api, session, &key, &name).await?;
            Ok(Value::Null)
        }
        ProjectAction::DeleteCloudProject {
            project_id,
            confirmation,
        } => {
            delete_cloud_project(api, session, &project_id, &confirmation).await?;
            Ok(Value::Null)
        }
        ProjectAction::DisconnectMissingProject { root, project_id } => {
            let (_, path) = project_paths(&window, &root)?;
            let id = Uuid::parse_str(&project_id).map_err(|_| "Invalid Lode Sync project ID.")?;
            disconnect_missing_project(api, session, &path, id).await?;
            consent::clear_project(&path).await;
            Ok(Value::Null)
        }
        ProjectAction::Unlock {
            project_id,
            secret,
            recovery,
        } => {
            let secret = Zeroizing::new(secret);
            let id = Uuid::parse_str(&project_id).map_err(|_| "Invalid Lode Sync project ID.")?;
            let remote = list(api, session)
                .await?
                .into_iter()
                .find(|p| p.project_id == id)
                .ok_or("That project is not available in this account.")?;
            let target = key_target(id);
            local(move || {
                let via = if recovery {
                    crypto::Unlock::Recovery(&secret)
                } else {
                    crypto::Unlock::Passphrase(&secret)
                };
                unlock_remote(remote, via, &target)
            })
            .await
        }
        ProjectAction::PreviewLink { root, project_id } => {
            let (root, path) = project_paths(&window, &root)?;
            if load(&path)?.is_some() {
                return Err("This folder already has a Lode Sync enrollment.".into());
            }
            let project = Uuid::parse_str(&project_id).map_err(|_| "Invalid Lode Sync project ID.")?;
            let key = credentials::read_project(&key_target(project))?
                .ok_or("Unlock the cloud project before previewing the connection.")?;
            link_preview::prepare(api, session, project, root, path, &key).await
        }
        ProjectAction::Link {
            root,
            project_id,
            exclusive,
            preview_id,
        } => {
            if !exclusive {
                return Err("Confirm this local project is not synced by another service.".into());
            }
            let (root, path) = project_paths(&window, &root)?;
            let id = Uuid::parse_str(&project_id).map_err(|_| "Invalid Lode Sync project ID.")?;
            let remote = list(api, session)
                .await?
                .into_iter()
                .find(|project| project.project_id == id)
                .ok_or("That project is not available in this account.")?;
            let target = key_target(id);
            if load(&path)?.is_none() {
                link_preview::confirm(api, session, id, &root, &path, preview_id).await?;
            }
            // Keep STATE held until the local binding is saved, as in enrollment.
            link(&root, &path, api, session, remote, &target, LinkMode::ExistingFolder)
        }
        ProjectAction::OpenCloudProject {
            parent,
            name,
            project_id,
            recovery_copy,
        } => {
            let id = Uuid::parse_str(&project_id).map_err(|_| "Invalid Lode Sync project ID.")?;
            let mode = if recovery_copy {
                LinkMode::RecoveryCopy
            } else {
                LinkMode::NewFolder
            };
            let remote = list(api, session)
                .await?
                .into_iter()
                .find(|project| project.project_id == id)
                .ok_or("That project is not available in this account.")?;
            open_cloud_project(&window, &parent, &name, api, session, remote, &key_target(id), mode)
        }
        ProjectAction::ListProjectBackups { project_id } => {
            backup::list(api, session, project_id).await
        }
        ProjectAction::OpenProjectBackup { project_id, backup_id, parent, name } => {
            let key = credentials::read_project(&key_target(project_id))?
                .ok_or("Unlock the cloud project before recovering it.")?;
            backup::recover(&window, api, session, &key, project_id, backup_id, &parent, &name).await
        }
        ProjectAction::LocateMovedProject { root, project_id } => {
            let (root, path) = project_paths(&window, &root)?;
            let (source, binding) = repair::primary_bindings(&state_dir(&window)?, api, session)?
                .remove(&project_id).ok_or("There is no saved folder connection for this project.")?;
            let opened = root.clone();
            local(move || repair::move_binding(&root, &path, &source, binding)).await?;
            Ok(json!({"root": opened}))
        }
        ProjectAction::VerifySync { root } => {
            let (root, path) = project_paths(&window, &root)?;
            let binding = consent::load_bound(&path, api, session)?;
            let key = credentials::read_project(&key_target(binding.project))?
                .ok_or("Unlock this project's Lode Sync key on this device.")?;
            worker::verify_sync(root, path, binding, api, session, &key).await
        }
        ProjectAction::RebuildSync { root } => {
            let (root, path) = project_paths(&window, &root)?;
            let mut binding = consent::load_bound(&path, api, session)?;
            folder_service_check(&root)?;
            if repair::identify(&root, &mut binding)? {
                save(&path, &binding, false)?;
            }
            local(move || worker::rebuild(root, &path, &binding)).await?;
            Ok(Value::Null)
        }
        ProjectAction::UploadCatalog { root } => {
            let (root, path) = project_paths(&window, &root)?;
            let mut binding = consent::load_bound(&path, api, session)?;
            let (entries, binding) = local(move || {
                let entries = scan(&root)?;
                exclusions::refresh(&root, &path, &entries, &mut binding)?;
                Ok((entries, binding))
            }).await?;
            Ok(upload_catalog_view(entries, &binding))
        }
        ProjectAction::PreviewUpload {
            root,
            folders,
            excluded_notes,
            previous_exclusions,
            previous_exclusion_review_needed,
            attachments,
            automatic_attachments,
            follow_attachment_changes,
            exclusive,
        } => {
            if !exclusive {
                return Err("Confirm this project is not synced by another service.".into());
            }
            let (root, path) = project_paths(&window, &root)?;
            let mut binding = consent::load_bound(&path, api, session)?;
            if binding.local.recovery_copy {
                return Err("Uploads are disabled for recovery copies.".into());
            }
            if binding.linked && binding.selection.folders.is_empty()
                && !worker::initial_pull_finished(&root, &path, &binding)?
            {
                return Err("Let the first cloud download finish before reviewing uploads from this folder.".into());
            }
            let selection = Selection {
                folders,
                excluded_notes,
                attachments,
                automatic_attachments: attachments && automatic_attachments,
                follow_attachment_changes: attachments && follow_attachment_changes,
            };
            let prepared = local(move || {
                let entries = scan(&root)?;
                exclusions::refresh(&root, &path, &entries, &mut binding)?;
                let mut changes = consent::missing_changes(&entries, &selection);
                if previous_exclusions != binding.selection.excluded_notes
                    || previous_exclusion_review_needed != binding.consent.exclusion_review_needed()
                    || !changes.is_empty()
                {
                    consent::record_exclusion_changes(&previous_exclusions, &binding, &mut changes);
                    return Ok(Err(consent::stale_view(
                        changes,
                        upload_catalog_view(entries, &binding),
                    )));
                }
                Ok(Ok(consent::prepare_from_catalog(
                    &root, path, binding, selection, entries,
                )?))
            })
            .await?;
            match prepared {
                Ok(draft) => Ok(consent::offer(draft).await),
                Err(stale) => Ok(stale),
            }
        }
        ProjectAction::ConfirmUpload { root, draft_id } => {
            let (root, path) = project_paths(&window, &root)?;
            let mut binding = consent::load_bound(&path, api, session)?;
            let (root, path, entries, binding) = local(move || {
                let entries = scan(&root)?;
                exclusions::refresh(&root, &path, &entries, &mut binding)?;
                Ok((root, path, entries, binding))
            })
            .await?;
            let Ok(review) = consent::take(&path, &binding, &draft_id).await else {
                return Ok(consent::stale_view(
                    Default::default(),
                    upload_catalog_view(entries, &binding),
                ));
            };
            match local(move || review.confirm(&root, &binding)).await? {
                Ok(binding) => Ok(binding.view(api, session)),
                Err(stale) => Ok(stale),
            }
        }
        ProjectAction::SetPaused { root, paused } => {
            let (_, path) = project_paths(&window, &root)?;
            let mut binding = consent::load_bound(&path, api, session)?;
            consent::set_paused(&path, &mut binding, paused)?;
            consent::clear_project(&path).await;
            Ok(binding.view(api, session))
        }
        ProjectAction::ListAttachments { root } => {
            let (root, path) = project_paths(&window, &root)?;
            let binding = consent::load_bound(&path, api, session)?;
            let key = credentials::read_project(&key_target(binding.project))?
                .ok_or("Unlock this project's Lode Sync key on this device.")?;
            local(move || worker::list_attachments(root, &path, &binding, &key)).await
        }
        ProjectAction::DownloadAttachment {
            root,
            item_id,
            revision,
        } => {
            let (root, path) = project_paths(&window, &root)?;
            let binding = consent::load_bound(&path, api, session)?;
            let key = credentials::read_project(&key_target(binding.project))?
                .ok_or("Unlock this project's Lode Sync key on this device.")?;
            worker::download_attachment(
                root, &path, &binding, &key, api, session, &item_id, &revision,
            )
            .await
        }
        ProjectAction::AttachmentUploadCatalog { root } => {
            let (root, path) = project_paths(&window, &root)?;
            let binding = consent::load_bound(&path, api, session)?;
            let key = credentials::read_project(&key_target(binding.project))?
                .ok_or("Unlock this project's Lode Sync key on this device.")?;
            local(move || worker::attachment_upload_catalog(root, &path, &binding, &key)).await
        }
        ProjectAction::AttachmentReviews { root } => {
            let (root, path) = project_paths(&window, &root)?;
            let binding = consent::load_bound(&path, api, session)?;
            local(move || worker::attachment_reviews(root, &path, &binding)).await
        }
        ProjectAction::ResolveAttachmentReview { root, item_id, revision, delete_cloud } => {
            let (root, path) = project_paths(&window, &root)?;
            let binding = consent::load_bound(&path, api, session)?;
            let revision = revision.parse().map_err(|_| "Invalid attachment revision.")?;
            local(move || worker::resolve_attachment_review(root, &path, &binding, item_id, revision, delete_cloud)).await
        }
        ProjectAction::QueueAttachment {
            root,
            path: relative,
        } => {
            let (root, path) = project_paths(&window, &root)?;
            let binding = consent::load_bound(&path, api, session)?;
            let key = credentials::read_project(&key_target(binding.project))?
                .ok_or("Unlock this project's Lode Sync key on this device.")?;
            worker::queue_attachment(root, &path, &binding, &key, api, session, relative).await
        }
        ProjectAction::ResumeAttachmentUpload { root, operation_id, approval_id } => {
            let (root, path) = project_paths(&window, &root)?;
            let binding = consent::load_bound(&path, api, session)?;
            let key = credentials::read_project(&key_target(binding.project))?
                .ok_or("Unlock this project's Lode Sync key on this device.")?;
            local(move || {
                worker::resume_attachment_upload(root, &path, &binding, &key, operation_id, approval_id)
            }).await
        }
        ProjectAction::CancelAttachmentUpload { root, operation_id } => {
            let (root, path) = project_paths(&window, &root)?;
            let binding = consent::load_bound(&path, api, session)?;
            local(move || worker::cancel_attachment_upload(root, &path, &binding, &operation_id))
                .await
        }
        ProjectAction::HistoryItems { root } => {
            let (root, path) = project_paths(&window, &root)?;
            let binding = consent::load_bound(&path, api, session)?;
            let key = credentials::read_project(&key_target(binding.project))?
                .ok_or("Unlock this project's Lode Sync key on this device.")?;
            local(move || worker::history_items(root, &path, &binding, &key)).await
        }
        ProjectAction::Activity { root } => {
            let (root, path) = project_paths(&window, &root)?;
            let binding = consent::load_bound(&path, api, session)?;
            let key = credentials::read_project(&key_target(binding.project)).ok().flatten();
            local(move || worker::activity(root, &path, &binding, key.as_ref())).await
        }
        ProjectAction::NoteReview { root, path: note, keep_both } => {
            let (root, path) = project_paths(&window, &root)?;
            let binding = consent::load_bound(&path, api, session)?;
            local(move || worker::note_review(root, &path, &binding, &note, keep_both)).await
        }
        ProjectAction::NoteConflicts { root, path: note, keep, trashed } => {
            let (root, path) = project_paths(&window, &root)?;
            let binding = load(&path)?.ok_or("This folder is not linked to Lode Sync.")?;
            local(move || worker::note_conflicts(root, &path, &binding, &note, keep.as_deref(), &trashed)).await
        }
        ProjectAction::HistoryPage {
            root,
            item_id,
            before,
        } => {
            let (root, path) = project_paths(&window, &root)?;
            let binding = consent::load_bound(&path, api, session)?;
            let key = credentials::read_project(&key_target(binding.project))?
                .ok_or("Unlock this project's Lode Sync key on this device.")?;
            worker::history_page(
                root,
                &path,
                &binding,
                &key,
                api,
                session,
                &item_id,
                before.as_deref(),
            )
            .await
        }
        ProjectAction::RestoreRevision {
            root,
            item_id,
            revision,
            current_revision,
        } => {
            let (root, path) = project_paths(&window, &root)?;
            let binding = consent::load_bound(&path, api, session)?;
            let key = credentials::read_project(&key_target(binding.project))?
                .ok_or("Unlock this project's Lode Sync key on this device.")?;
            worker::restore_revision(
                root,
                &path,
                &binding,
                &key,
                api,
                session,
                &item_id,
                &revision,
                &current_revision,
            )
            .await
        }
        ProjectAction::CompareHistory { root, item_id, before, after } => {
            let (root, path) = project_paths(&window, &root)?;
            let binding = consent::load_bound(&path, api, session)?;
            let key = credentials::read_project(&key_target(binding.project))?
                .ok_or("Unlock this project's Lode Sync key on this device.")?;
            worker::compare_history(root, &path, &binding, &key, api, session, &item_id, &before, &after).await
        }
        ProjectAction::ExportCloudProject { .. }
        | ProjectAction::CloudExportStatus { .. }
        | ProjectAction::CancelCloudExport { .. }
        | ProjectAction::Discard { .. }
        | ProjectAction::Tick { .. }
        | ProjectAction::TrackNoteMove { .. }
        | ProjectAction::TrackAttachmentTrash { .. } => unreachable!(),
    }
}

#[cfg(test)]
pub(super) mod tests;
