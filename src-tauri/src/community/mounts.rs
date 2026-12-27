use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use cap_fs_ext::{DirExt, FollowSymlinks, MetadataExt, OpenOptionsFollowExt};
use cap_std::{
    ambient_authority,
    fs::{Dir, OpenOptions},
};
use serde_json::{json, Value};
use std::{collections::HashMap, path::Component};
use tauri::Webview;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_fs::FsExt;
use uuid::Uuid;

const GRANTS: &str = "mount-grants.json";
const FILE_LIMIT: usize = 16 * 1024 * 1024;

#[derive(Clone)]
pub(super) struct Identity {
    pub id: String,
    pub sha256: String,
    pub project: PathBuf,
    pub project_stamp: DirectoryStamp,
    pub plugin_name: String,
    pub project_grants: Vec<Permission>,
}

#[derive(Default)]
pub(super) struct Sessions(Mutex<HashMap<(String, String), Identity>>);

impl Sessions {
    pub fn start(&self, window: &str, token: String, identity: Identity) -> Result<()> {
        let mut sessions = self.0.lock().map_err(error)?;
        sessions.retain(|(label, _), prior| label != window || prior.id != identity.id);
        sessions.insert((window.into(), token), identity);
        Ok(())
    }

    pub fn stop(&self, window: &str, token: &str) {
        if let Ok(mut sessions) = self.0.lock() {
            sessions.remove(&(window.into(), token.into()));
        }
    }

    pub fn close(&self, window: &str) {
        if let Ok(mut sessions) = self.0.lock() {
            sessions.retain(|(label, _), _| label != window);
        }
    }

    fn get(&self, window: &str, token: &str) -> Result<Identity> {
        self.0
            .lock()
            .map_err(error)?
            .get(&(window.into(), token.into()))
            .cloned()
            .ok_or_else(|| "This trusted plugin session is no longer active.".into())
    }
}

#[derive(Clone, Copy, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
enum Access {
    Read,
    ReadWrite,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Grant {
    id: Uuid,
    project: PathBuf,
    project_stamp: DirectoryStamp,
    sha256: String,
    folder: PathBuf,
    folder_stamp: DirectoryStamp,
    access: Access,
}

impl Grant {
    fn belongs_to(&self, identity: &Identity) -> bool {
        self.project == identity.project
            && self.project_stamp == identity.project_stamp
            && self.sha256 == identity.sha256
    }

    fn description(&self) -> Value {
        json!({ "id": self.id, "name": self.folder.file_name().and_then(|name| name.to_str()).unwrap_or("External folder"), "access": self.access })
    }

    fn open(&self) -> Result<Dir> {
        let dir = open_root(&self.folder)?;
        if stamp(&dir)? != self.folder_stamp {
            return Err("The saved folder was replaced. Choose it again to give access.".into());
        }
        Ok(dir)
    }
}

#[derive(Clone, Copy, Eq, PartialEq, Serialize, Deserialize)]
pub(super) struct DirectoryStamp {
    device: u64,
    file: u64,
}

fn stamp(dir: &Dir) -> Result<DirectoryStamp> {
    let metadata = dir.dir_metadata().map_err(error)?;
    Ok(DirectoryStamp {
        device: metadata.dev(),
        file: metadata.ino(),
    })
}

pub(super) fn project_stamp(path: &Path) -> Result<DirectoryStamp> {
    stamp(&open_root(path)?)
}

pub(super) fn scoped_project(app: &AppHandle, project: &Path) -> Result<PathBuf> {
    if !project.is_absolute() || !app.fs_scope().is_allowed(project) {
        return Err("Choose an open project before using external mounts.".into());
    }
    let path = dunce::canonicalize(project).map_err(error)?;
    if !path.is_dir() || !app.fs_scope().is_allowed(&path) {
        return Err("The project folder is unavailable.".into());
    }
    Ok(path)
}

fn grants(path: &Path) -> Result<Vec<Grant>> {
    match File::open(path) {
        Ok(file) => serde_json::from_slice(&read_limited(file, 512 * 1024)?).map_err(error),
        Err(problem) if problem.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(problem) => Err(error(problem)),
    }
}

fn save(path: &Path, grants: &[Grant]) -> Result<()> {
    let bytes = serde_json::to_vec(grants).map_err(error)?;
    if bytes.len() > 512 * 1024 {
        return Err("The saved mount list is full.".into());
    }
    atomic_write(path, &bytes)
}

pub(super) fn session(
    app: &AppHandle,
    state: &Community,
    window: &str,
    token: &str,
) -> Result<(Identity, PathBuf)> {
    let identity = state.mounts.get(window, token)?;
    if project_stamp(&identity.project)? != identity.project_stamp {
        return Err("The project folder changed. Reopen the project to use saved mounts.".into());
    }
    let root = root(app)?;
    let folder = plugin_folder(&root, &identity.id)?;
    let release = selection(&folder)?.ok_or("The plugin was removed.")?.active;
    if release.sha256 != identity.sha256
        || !state.is_enabled(release.official())
        || catalog::blocked(&root, &release)
    {
        return Err("This plugin release is no longer active.".into());
    }
    Ok((identity, folder.join(GRANTS)))
}

fn open_root(path: &Path) -> Result<Dir> {
    if !path.is_absolute() {
        return Err("The selected mount is unavailable.".into());
    }
    let mut anchor = PathBuf::new();
    let mut components = path.components();
    for component in &mut components {
        anchor.push(component);
        if component == Component::RootDir {
            break;
        }
        if !matches!(component, Component::Prefix(_)) {
            return Err("The selected mount is unavailable.".into());
        }
    }
    let mut dir = Dir::open_ambient_dir(anchor, ambient_authority()).map_err(error)?;
    for component in components {
        let Component::Normal(part) = component else {
            return Err("The selected mount is unavailable.".into());
        };
        dir = dir.open_dir_nofollow(part).map_err(error)?;
    }
    Ok(dir)
}

fn valid_segment(segment: &str) -> bool {
    if segment.is_empty()
        || segment.starts_with('.')
        || segment.ends_with(['.', ' '])
        || segment.chars().any(|c| {
            c.is_control() || matches!(c, '\\' | '/' | ':' | '<' | '>' | '"' | '|' | '?' | '*')
        })
    {
        return false;
    }
    let stem = segment
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    !matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) && !stem
        .strip_prefix("COM")
        .or_else(|| stem.strip_prefix("LPT"))
        .is_some_and(|suffix| {
            matches!(
                suffix,
                "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
            )
        })
}

fn split(path: &str) -> Result<Vec<&str>> {
    if path.is_empty() {
        return Ok(Vec::new());
    }
    let parts = path.split('/').collect::<Vec<_>>();
    if path.len() > 1024 || !parts.iter().all(|part| valid_segment(part)) {
        return Err("Use a visible path relative to the saved mount.".into());
    }
    Ok(parts)
}

fn open_subdir(mut dir: Dir, components: &[&str]) -> Result<Dir> {
    for part in components {
        dir = dir.open_dir_nofollow(part).map_err(error)?;
    }
    Ok(dir)
}

pub(super) fn open_read_mount(
    window: &tauri::WebviewWindow,
    token: &str,
    id: Uuid,
) -> Result<(PathBuf, Dir)> {
    let app = window.app_handle();
    let state = app.state::<Community>();
    let _guard = state.store.lock().map_err(error)?;
    let (identity, file) = session(app, &state, window.label(), token)?;
    let grant = grants(&file)?
        .into_iter()
        .find(|entry| entry.id == id && entry.belongs_to(&identity) && entry.access == Access::Read)
        .ok_or("Choose a read-only folder for the Calibre library.")?;
    let dir = grant.open()?;
    Ok((grant.folder, dir))
}

pub(super) fn read_relative(root: Dir, path: &str, limit: usize) -> Result<Vec<u8>> {
    let parts = split(path)?;
    let (name, parents) = parts
        .split_last()
        .ok_or("Choose a file inside the mount.")?;
    read(&open_subdir(root, parents)?, name, limit)
}

fn read(dir: &Dir, name: &str, limit: usize) -> Result<Vec<u8>> {
    if !dir.symlink_metadata(name).map_err(error)?.is_file() {
        return Err("Select a regular mounted file.".into());
    }
    let mut options = OpenOptions::new();
    options.read(true).follow(FollowSymlinks::No);
    #[cfg(unix)]
    {
        use cap_std::fs::OpenOptionsExt;
        options.custom_flags(rustix::fs::OFlags::NONBLOCK.bits() as i32);
    }
    let file = dir.open_with(name, &options).map_err(error)?;
    if !file.metadata().map_err(error)?.is_file() {
        return Err("Select a regular mounted file.".into());
    }
    read_limited(file, limit)
}

fn file_info(path: &str, metadata: &cap_std::fs::Metadata) -> Result<Value> {
    let modified = metadata.modified().map_err(error)?.into_std();
    let (sign, elapsed) = match modified.duration_since(std::time::UNIX_EPOCH) {
        Ok(elapsed) => (1i64, elapsed),
        Err(problem) => (-1, problem.duration()),
    };
    let size = metadata.len();
    Ok(json!({
        "path": path,
        "size": size,
        "modified": sign * elapsed.as_millis() as i64,
        "stamp": format!(
            "{size}:{}:{}:{sign}:{}:{}",
            metadata.dev(),
            metadata.ino(),
            elapsed.as_secs(),
            elapsed.subsec_nanos()
        ),
    }))
}

fn check_external(project: &Path, folder: &Path) -> Result<()> {
    if project.starts_with(folder) || folder.starts_with(project) {
        return Err("Choose a folder outside the project that does not contain the project.".into());
    }
    Ok(())
}

fn write(dir: &Dir, name: &str, data: &[u8]) -> Result<()> {
    match dir.symlink_metadata(name) {
        Ok(info) if !info.is_file() => return Err("Select a regular mounted file.".into()),
        Err(problem) if problem.kind() != io::ErrorKind::NotFound => return Err(error(problem)),
        _ => {}
    }
    let stage = format!(".lode-mount-{}", Uuid::new_v4());
    let mut file = dir
        .open_with(&stage, OpenOptions::new().write(true).create_new(true))
        .map_err(error)?;
    let saved = file.write_all(data).and_then(|()| file.sync_all());
    drop(file);
    let result = saved.and_then(|()| dir.rename(&stage, dir, name));
    if result.is_err() {
        let _ = dir.remove_file(&stage);
    }
    result.map_err(error)
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case", deny_unknown_fields)]
pub enum Action {
    Stop,
    Request {
        write: bool,
        #[serde(default)]
        outside_project: bool,
    },
    Grants,
    Entries {
        id: Uuid,
        path: String,
        offset: usize,
        limit: usize,
    },
    Files {
        id: Uuid,
        offset: usize,
        limit: usize,
    },
    Stat {
        id: Uuid,
        path: String,
    },
    Read {
        id: Uuid,
        path: String,
    },
    Write {
        id: Uuid,
        path: String,
        data: String,
    },
}

#[tauri::command]
pub async fn community_mount(
    app: AppHandle,
    webview: Webview,
    state: State<'_, Community>,
    token: String,
    action: Action,
) -> Result<Value> {
    let window = webview.window();
    let label = window.label();
    if !slug(&token, 48) {
        return Err("Invalid saved mount session.".into());
    }
    if matches!(action, Action::Stop) {
        state.mounts.stop(label, &token);
        state.preview.stop(label, &token)?;
        return Ok(Value::Null);
    }
    let selected = if let Action::Request {
        write,
        outside_project,
    } = action
    {
        let identity = {
            let _guard = state.store.lock().map_err(error)?;
            session(&app, &state, label, &token)?.0
        };
        let access = if write {
            Access::ReadWrite
        } else {
            Access::Read
        };
        let mode = if write { "read and write" } else { "read" };
        if !app.dialog().message(format!("{} is asking to {mode} a folder outside this project. Lode will remember access for this project and plugin release.", identity.plugin_name))
            .title("Saved external folder access")
            .buttons(MessageDialogButtons::OkCancelCustom("Choose folder".into(), "Cancel".into()))
            .blocking_show() { return Ok(Value::Null); }
        let Some(choice) = app
            .dialog()
            .file()
            .set_title(format!(
                "Allow {} to {mode} a folder across restarts",
                identity.plugin_name
            ))
            .blocking_pick_folder()
        else {
            return Ok(Value::Null);
        };
        let folder = dunce::canonicalize(choice.into_path().map_err(error)?).map_err(error)?;
        if outside_project {
            check_external(&identity.project, &folder)?;
        }
        let profile = dunce::canonicalize(root(&app)?).map_err(error)?;
        if folder.starts_with(&profile) || profile.starts_with(&folder) {
            return Err("Choose a folder outside Lode's profile.".into());
        }
        let folder_stamp = stamp(&open_root(&folder)?)?;
        Some((folder, folder_stamp, access))
    } else {
        None
    };

    let _guard = state.store.lock().map_err(error)?;
    let (identity, file) = session(&app, &state, label, &token)?;
    let mut saved = grants(&file)?;
    if let Some((folder, folder_stamp, access)) = selected {
        if let Some(prior) = saved.iter().find(|entry| {
            entry.belongs_to(&identity)
                && entry.folder == folder
                && entry.folder_stamp == folder_stamp
                && entry.access == access
        }) {
            return Ok(prior.description());
        }
        if saved.len() >= 128
            || saved
                .iter()
                .filter(|grant| grant.belongs_to(&identity))
                .count()
                >= 16
        {
            return Err("Revoke a saved mount before adding another.".into());
        }
        let entry = Grant {
            id: Uuid::new_v4(),
            project: identity.project,
            project_stamp: identity.project_stamp,
            sha256: identity.sha256,
            folder,
            folder_stamp,
            access,
        };
        let info = entry.description();
        saved.push(entry);
        save(&file, &saved)?;
        return Ok(info);
    }

    let open = |id: Uuid| -> Result<(&Grant, Dir)> {
        let grant = saved
            .iter()
            .find(|entry| entry.id == id && entry.belongs_to(&identity))
            .ok_or("This mount grant is unavailable.")?;
        Ok((grant, grant.open()?))
    };
    match action {
        Action::Grants => Ok(Value::Array(
            saved
                .iter()
                .filter(|entry| entry.belongs_to(&identity))
                .map(Grant::description)
                .collect(),
        )),
        Action::Entries {
            id,
            path,
            offset,
            limit,
        } => {
            if !(1..=200).contains(&limit) {
                return Err("Choose a page size between 1 and 200.".into());
            }
            let (_, root) = open(id)?;
            let dir = open_subdir(root, &split(&path)?)?;
            let mut entries = Vec::new();
            for entry in dir.entries().map_err(error)? {
                let entry = entry.map_err(error)?;
                let Ok(name) = entry.file_name().into_string() else {
                    continue;
                };
                let kind = entry.file_type().map_err(error)?;
                if valid_segment(&name) && (kind.is_dir() || kind.is_file()) {
                    entries.push((name, if kind.is_dir() { "folder" } else { "file" }));
                    if entries.len() > 20_000 {
                        return Err(
                            "This folder contains too many entries for a saved mount.".into()
                        );
                    }
                }
            }
            entries.sort_unstable();
            Ok(Value::Array(
                entries
                    .into_iter()
                    .skip(offset)
                    .take(limit)
                    .map(|(name, kind)| json!({ "name": name, "kind": kind }))
                    .collect(),
            ))
        }
        Action::Files { id, offset, limit } => {
            if !(1..=200).contains(&limit) {
                return Err("Choose a page size between 1 and 200.".into());
            }
            let (grant, dir) = open(id)?;
            check_external(&identity.project, &grant.folder)?;
            let mut files = Vec::new();
            for entry in dir.entries().map_err(error)? {
                let entry = entry.map_err(error)?;
                let Ok(name) = entry.file_name().into_string() else {
                    continue;
                };
                if valid_segment(&name) && entry.file_type().map_err(error)?.is_file() {
                    files.push(name);
                    if files.len() > 20_000 {
                        return Err("This folder contains too many files for a saved mount.".into());
                    }
                }
            }
            files.sort_unstable();
            let end = offset.saturating_add(limit);
            let next = (end < files.len()).then_some(end);
            let mut page = Vec::new();
            for name in files.into_iter().skip(offset).take(limit) {
                match dir.symlink_metadata(&name) {
                    Ok(metadata) if metadata.is_file() => page.push(file_info(&name, &metadata)?),
                    Ok(_) => continue,
                    Err(problem) if problem.kind() == io::ErrorKind::NotFound => continue,
                    Err(problem) => return Err(error(problem)),
                }
            }
            Ok(json!({ "files": page, "nextOffset": next }))
        }
        Action::Stat { id, path } => {
            let (grant, dir) = open(id)?;
            check_external(&identity.project, &grant.folder)?;
            if !valid_segment(&path) {
                return Err("Choose a file directly inside the mounted folder.".into());
            }
            let metadata = dir.symlink_metadata(&path).map_err(error)?;
            if !metadata.is_file() {
                return Err("Select a regular mounted file.".into());
            }
            file_info(&path, &metadata)
        }
        Action::Read { id, path } => {
            let (_, root) = open(id)?;
            Ok(json!(
                STANDARD.encode(read_relative(root, &path, FILE_LIMIT)?)
            ))
        }
        Action::Write { id, path, data } => {
            let (grant, root) = open(id)?;
            if grant.access != Access::ReadWrite {
                return Err("This mount only has read access.".into());
            }
            if data.len() > FILE_LIMIT.div_ceil(3) * 4 {
                return Err("Mounted writes are limited to 16 MiB.".into());
            }
            let data = STANDARD.decode(data).map_err(error)?;
            if data.len() > FILE_LIMIT {
                return Err("Mounted writes are limited to 16 MiB.".into());
            }
            let parts = split(&path)?;
            let (name, parents) = parts
                .split_last()
                .ok_or("Choose a file inside the mount.")?;
            write(&open_subdir(root, parents)?, name, &data)?;
            Ok(Value::Null)
        }
        Action::Stop | Action::Request { .. } => unreachable!(),
    }
}

#[tauri::command]
pub fn community_manage_mounts(
    app: AppHandle,
    state: State<'_, Community>,
    id: String,
    project: String,
    revoke: Option<Uuid>,
) -> Result<Value> {
    let project = scoped_project(&app, Path::new(&project))?;
    let _guard = state.store.lock().map_err(error)?;
    let file = plugin_folder(&root(&app)?, &id)?.join(GRANTS);
    let mut saved = grants(&file)?;
    if let Some(id) = revoke {
        let size = saved.len();
        saved.retain(|grant| grant.id != id || grant.project != project);
        if size != saved.len() {
            save(&file, &saved)?;
        }
    }
    Ok(Value::Array(saved.iter().filter(|grant| grant.project == project).map(|grant| {
        json!({ "mount": grant.description(), "path": grant.folder, "sha256": grant.sha256 })
    }).collect()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saved_mounts_bind_project_release_and_directory_identity() {
        let temp = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(temp.path()).unwrap();
        let project = base.join("project");
        let folder = base.join("mount");
        fs::create_dir(&project).unwrap();
        fs::create_dir(&folder).unwrap();
        let identity = Identity {
            id: "test.mount".into(),
            sha256: digest(b"release"),
            project: project.clone(),
            project_stamp: project_stamp(&project).unwrap(),
            plugin_name: "Mount".into(),
            project_grants: Vec::new(),
        };
        let grant = Grant {
            id: Uuid::new_v4(),
            project,
            project_stamp: identity.project_stamp,
            sha256: identity.sha256.clone(),
            folder: folder.clone(),
            folder_stamp: project_stamp(&folder).unwrap(),
            access: Access::ReadWrite,
        };
        let grants_file = base.join(GRANTS);
        save(&grants_file, &[grant]).unwrap();
        let mut stored = grants(&grants_file).unwrap();
        let entry = stored.pop().unwrap();
        assert!(entry.belongs_to(&identity));
        assert!(check_external(&identity.project, &folder).is_ok());
        assert!(check_external(&identity.project, &identity.project.join("inside")).is_err());
        assert!(check_external(&identity.project, &base).is_err());
        assert!(!entry.belongs_to(&Identity {
            sha256: digest(b"new release"),
            ..identity.clone()
        }));
        assert!(!entry.belongs_to(&Identity {
            project: folder.clone(),
            ..identity
        }));
        let dir = open_root(&folder).unwrap();
        write(&dir, "example.txt", b"content").unwrap();
        assert_eq!(read(&dir, "example.txt", FILE_LIMIT).unwrap(), b"content");
        let before = file_info("example.txt", &dir.symlink_metadata("example.txt").unwrap()).unwrap();
        assert_eq!(before["path"], "example.txt");
        assert_eq!(before["size"], 7);
        write(&dir, "example.txt", b"replacement").unwrap();
        let after = file_info("example.txt", &dir.symlink_metadata("example.txt").unwrap()).unwrap();
        assert_ne!(before["stamp"], after["stamp"]);
        assert_eq!(
            read(&dir, "example.txt", FILE_LIMIT).unwrap(),
            b"replacement"
        );
        drop(dir);
        fs::rename(&folder, base.join("previous mount")).unwrap();
        fs::create_dir(&folder).unwrap();
        assert!(project_stamp(&folder).unwrap() != entry.folder_stamp);
        save(&grants_file, &[]).unwrap();
        assert!(grants(&grants_file).unwrap().is_empty());
    }

    #[test]
    fn rejects_paths_outside_the_mount_or_to_special_entries() {
        for path in [
            "../sibling.txt",
            "/etc/hosts",
            "C:/Windows",
            "logs\\output",
            "NUL.txt",
            ".private/value",
            "safe/COM¹.txt",
        ] {
            assert!(split(path).is_err(), "{path}");
        }
        assert_eq!(split("logs/example.txt").unwrap(), ["logs", "example.txt"]);
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinked_mount_roots_and_files() {
        let temp = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(temp.path()).unwrap();
        fs::write(base.join("secret.txt"), b"unmounted").unwrap();
        fs::create_dir(base.join("mount")).unwrap();
        std::os::unix::fs::symlink(base.join("secret.txt"), base.join("mount/alias.txt")).unwrap();
        std::os::unix::fs::symlink(base.join("mount"), base.join("alias")).unwrap();
        assert!(open_root(&base.join("alias")).is_err());
        let dir = open_root(&base.join("mount")).unwrap();
        assert!(read(&dir, "alias.txt", FILE_LIMIT).is_err());
        assert!(write(&dir, "alias.txt", b"new text").is_err());
    }
}
