#![cfg_attr(mobile, allow(dead_code))]

#[cfg(desktop)]
pub(crate) mod ai;
pub(crate) mod catalog;
#[cfg(desktop)]
pub(crate) mod runtime;
pub(crate) mod settings;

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
    #[cfg(desktop)]
    runtime: runtime::Runner,
    #[cfg(desktop)]
    ai: ai::Service,
}

impl Community {
    pub fn new() -> Self {
        Self {
            safe_mode: std::env::args_os().any(|arg| arg == "--safe-mode"),
            enabled: AtomicBool::new(false),
            store: Mutex::new(()),
            #[cfg(desktop)]
            runtime: runtime::Runner::default(),
            #[cfg(desktop)]
            ai: ai::Service::default(),
        }
    }

    fn is_enabled(&self, official: bool) -> bool {
        !self.safe_mode && (official || self.enabled.load(Ordering::Acquire))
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
    let enabled = !state.safe_mode && root(&app)?.join("community-enabled").is_file();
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

#[cfg(desktop)]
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
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Bundle {
    format: u32,
    manifest: Manifest,
    code: String,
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
        let mut bundle: Self = serde_json::from_slice(bytes)
            .map_err(|err| format!("Invalid plugin package: {err}"))?;
        if bundle.format != 1 || bundle.manifest.api_version != 1 {
            return Err(
                "This package needs a different Lode plugin API or package version.".into(),
            );
        }
        bundle.manifest.validate()?;
        if bundle.code.trim().is_empty() {
            return Err("The plugin package contains no JavaScript.".into());
        }
        let terminal_permission = bundle
            .manifest
            .permissions
            .contains(&Permission::OpenTerminal);
        if terminal_permission != bundle.terminal_engine.is_some()
            || terminal_permission && bundle.manifest.id != TERMINAL_PLUGIN
        {
            return Err("Only the Project Terminal package can provide a terminal engine.".into());
        }
        bundle.manifest.permissions.sort_unstable();
        Ok(bundle)
    }
}

impl Manifest {
    fn validate(&self) -> Result<()> {
        let unique =
            |values: &[Permission]| values.iter().collect::<HashSet<_>>().len() == values.len();
        if !plugin_id(&self.id)
            || !valid_version(&self.version)
            || !text(&self.name, 80)
            || !text(&self.author, 80)
            || !text(&self.description, 360)
            || !unique(&self.permissions)
            || self.commands.len() > 32
            || (self.commands.is_empty()
                && self.panels.is_empty()
                && (!self.paste_transform || !self.permissions.is_empty()))
        {
            return Err(
                "Invalid plugin ID, version, metadata, permissions, or entry points.".into(),
            );
        }
        let mut ids = HashSet::new();
        if !self.commands.iter().all(|command| {
            slug(&command.id, 48)
                && text(&command.title, 100)
                && ids.insert(&command.id)
                && (!command.note_menu || self.permissions.contains(&Permission::AskAi))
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
        settings::validate(&self.settings)
    }
}

fn text(value: &str, length: usize) -> bool {
    !value.trim().is_empty()
        && value.chars().count() <= length
        && !value.chars().any(char::is_control)
}

fn slug(value: &str, length: usize) -> bool {
    !value.is_empty()
        && value.len() <= length
        && value
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
        && value.as_bytes()[0].is_ascii_alphanumeric()
        && value.as_bytes()[value.len() - 1].is_ascii_alphanumeric()
}

fn plugin_id(value: &str) -> bool {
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

#[derive(Serialize, Deserialize)]
struct Selection {
    active: Release,
    previous: Option<Release>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Installed {
    manifest: Manifest,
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

fn load_bundle(folder: &Path, release: &Release) -> Result<Bundle> {
    let bytes = read_limited(
        File::open(package_path(folder, &release.sha256)?).map_err(error)?,
        MAX_PACKAGE,
    )?;
    if digest(&bytes) != release.sha256 {
        return Err("The installed plugin file no longer matches its checksum.".into());
    }
    Bundle::decode(&bytes)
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
    let manifest = load_bundle(folder, &selected.active)?.manifest;
    Ok(Installed {
        settings: settings::load(folder, &manifest.settings),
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
    if !root.exists() {
        return Ok(Vec::new());
    }
    let mut items = Vec::new();
    for entry in fs::read_dir(&root)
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
            if let Ok(plugin) = installed(&root, &entry.path(), selected) {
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
}

#[tauri::command]
pub async fn community_install(
    app: AppHandle,
    state: State<'_, Community>,
    source: InstallSource,
) -> Result<Installed> {
    let root = root(&app)?;
    let (bytes, listing) = match source {
        InstallSource::File { package } => {
            check_install_enabled(&state, false)?;
            (package.into_bytes(), None)
        }
        InstallSource::Catalog {
            repository,
            id,
            sha256,
        } => {
            let repo = catalog::repository(&repository)?;
            check_install_enabled(&state, repo == OFFICIAL_REPOSITORY)?;
            let item = catalog::find(&root, &repo, &id, &sha256)?;
            let bytes = catalog::download(&item).await?;
            (bytes, Some((repo, item)))
        }
    };
    let _guard = state.store.lock().map_err(error)?;
    let official = listing.as_ref().is_some_and(|(repo, item)| {
        repo == OFFICIAL_REPOSITORY && item.repository == OFFICIAL_REPOSITORY
    });
    check_install_enabled(&state, official)?;
    install(&root, &bytes, listing)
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
    if bytes.len() > MAX_PACKAGE {
        return Err("The plugin package exceeds 2 MiB.".into());
    }
    let bundle = Bundle::decode(bytes)?;
    let sha256 = digest(bytes);
    if let Some((_, item)) = &listing {
        if item.id != bundle.manifest.id
            || item.version != bundle.manifest.version
            || item.sha256 != sha256
        {
            return Err(
                "The package does not match the catalog's ID, version, or checksum.".into(),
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
            return installed(root, &folder, selected.unwrap());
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
        })
        .count()
        >= MAX_PLUGINS
    {
        return Err("This profile already has the maximum of 128 downloaded plugins.".into());
    }
    atomic_write(&package_path(&folder, &release.sha256)?, bytes)?;
    let previous = selected.map(|old| old.active);
    let selected = Selection {
        active: release,
        previous,
    };
    write_selection(&folder, &selected)?;
    installed(root, &folder, selected)
}

fn write_selection(folder: &Path, selected: &Selection) -> Result<()> {
    atomic_write(
        &folder.join("selection.json"),
        &serde_json::to_vec(selected).map_err(error)?,
    )?;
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
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Manage {
    Remove,
    Rollback,
}

#[cfg(desktop)]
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
            state.ai.cancel(&id);
            if folder.exists() {
                fs::remove_dir_all(folder).map_err(error)?;
            }
        }
        Manage::Rollback => {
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
    use serde_json::json;

    #[cfg(desktop)]
    #[test]
    fn terminal_engine_requires_official_provenance_and_an_intact_package() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path();
        let mut state = Community::new();
        state.safe_mode = false;
        let mut terminal: serde_json::Value = serde_json::from_slice(&package("0.1.0")).unwrap();
        terminal["manifest"]["id"] = json!(TERMINAL_PLUGIN);
        terminal["manifest"]["permissions"] = json!(["terminal:open"]);
        terminal["terminalEngine"] =
            json!({"helpers": {"fixture": "GwcA+CUAwpD45QA="}, "licenses": "MIT"});
        let data = serde_json::to_vec(&terminal).unwrap();
        let sha256 = digest(&data);
        let listing: catalog::Entry = serde_json::from_value(json!({
            "id": TERMINAL_PLUGIN, "name": "Terminal", "author": "Lode", "description": "Terminal fixture",
            "apiVersion": 1, "repository": OFFICIAL_REPOSITORY, "version": "0.1.0",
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
            "apiVersion": 1, "permissions": [], "commands": [{ "id": "hello", "title": "Hello" }],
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
