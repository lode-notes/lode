use super::*;
#[cfg(target_os = "android")]
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::collections::HashMap;
use tauri::Webview;
use tauri_plugin_fs::FsExt;

#[cfg(target_os = "android")]
mod android;
#[cfg(windows)]
pub(crate) mod jobs;
#[cfg(mobile)]
pub(crate) mod mobile_folders;
mod secrets;

#[derive(Clone)]
pub(super) struct Session {
    manifest: Manifest,
    sha: String,
    project: PathBuf,
    #[cfg(desktop)]
    stamp: mounts::DirectoryStamp,
    grants: Vec<Permission>,
    #[cfg(mobile)]
    folders: HashMap<String, String>,
}

type SessionKey = (String, String);

#[derive(Default)]
pub(super) struct Sessions(Mutex<HashMap<SessionKey, Session>>);

impl Sessions {
    pub(super) fn start(
        &self,
        app: &AppHandle,
        label: &str,
        token: &str,
        manifest: Manifest,
        sha: String,
        project: &str,
        grants: Vec<Permission>,
    ) -> Result<()> {
        let project = scoped_project(app, Path::new(project))?;
        let grants = grants
            .into_iter()
            .filter(|grant| grant.requires_trusted_app() && manifest.permissions.contains(grant))
            .collect();
        let mut sessions = self.0.lock().map_err(error)?;
        sessions
            .retain(|(window, _), session| window != label || session.manifest.id != manifest.id);
        sessions.insert(
            (label.into(), token.into()),
            Session {
                #[cfg(desktop)]
                stamp: mounts::project_stamp(&project)?,
                project,
                manifest,
                sha,
                grants,
                #[cfg(mobile)]
                folders: HashMap::new(),
            },
        );
        Ok(())
    }

    pub(super) fn stop(&self, label: &str, token: &str) {
        if let Ok(mut sessions) = self.0.lock() {
            sessions.remove(&(label.into(), token.into()));
        }
    }

    pub(super) fn close(&self, label: &str) {
        if let Ok(mut sessions) = self.0.lock() {
            sessions.retain(|(window, _), _| window != label);
        }
    }

    fn get(
        &self,
        app: &AppHandle,
        community: &Community,
        key: &SessionKey,
        permission: Permission,
    ) -> Result<Session> {
        let session = self
            .0
            .lock()
            .map_err(error)?
            .get(key)
            .cloned()
            .ok_or("This plugin session has ended.")?;
        if !session.grants.contains(&permission) || !session.current_project(app)? {
            return Err("This platform capability has no active project grant.".into());
        }
        let root = root(app)?;
        let folder = plugin_folder(&root, &session.manifest.id)?;
        let release = selection(&folder)?
            .ok_or("The plugin is unavailable.")?
            .active;
        if release.sha256 != session.sha
            || !community.is_enabled(release.official())
            || catalog::blocked(&root, &release)
        {
            return Err("This plugin release is no longer active.".into());
        }
        Ok(session)
    }
}

fn scoped_project(app: &AppHandle, path: &Path) -> Result<PathBuf> {
    let project = dunce::canonicalize(path).map_err(error)?;
    if !path.is_absolute() || !project.is_dir() || !app.fs_scope().is_allowed(&project) {
        return Err("Choose an open project before using platform capabilities.".into());
    }
    Ok(project)
}

impl Session {
    fn current_project(&self, app: &AppHandle) -> Result<bool> {
        if self.project != scoped_project(app, &self.project)? {
            return Ok(false);
        }
        #[cfg(desktop)]
        if mounts::project_stamp(&self.project)? != self.stamp {
            return Ok(false);
        }
        Ok(true)
    }
}

#[derive(Deserialize)]
#[serde(
    tag = "type",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Action {
    Stop,
    SecretGet {
        key: String,
    },
    SecretSet {
        key: String,
        value: String,
    },
    SecretRemove {
        key: String,
    },
    #[cfg(mobile)]
    FolderRequest,
    #[cfg(mobile)]
    FolderEntries {
        id: String,
        path: String,
        offset: usize,
        limit: usize,
    },
    #[cfg(mobile)]
    FolderRead {
        id: String,
        path: String,
    },
    #[cfg(mobile)]
    FolderClose {
        id: String,
    },
    #[cfg(windows)]
    JobSchedule {
        task: String,
        data: Value,
        due_at: i64,
    },
    #[cfg(windows)]
    JobList,
    #[cfg(windows)]
    JobCancel {
        id: uuid::Uuid,
    },
    #[cfg(windows)]
    JobTake {
        id: uuid::Uuid,
    },
}

impl Action {
    fn permission(&self) -> Permission {
        match self {
            Self::Stop => unreachable!(),
            Self::SecretGet { .. } | Self::SecretSet { .. } | Self::SecretRemove { .. } => {
                Permission::DeviceSecrets
            }
            #[cfg(mobile)]
            Self::FolderRequest
            | Self::FolderEntries { .. }
            | Self::FolderRead { .. }
            | Self::FolderClose { .. } => Permission::ExternalFolders,
            #[cfg(windows)]
            Self::JobSchedule { .. }
            | Self::JobList
            | Self::JobCancel { .. }
            | Self::JobTake { .. } => Permission::OsJobs,
        }
    }
}

#[tauri::command]
pub async fn community_platform(
    app: AppHandle,
    webview: Webview,
    token: String,
    action: Action,
) -> Result<Value> {
    let key = (webview.window().label().to_owned(), token);
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Community>();
        if matches!(action, Action::Stop) {
            state.platform.stop(&key.0, &key.1);
            return Ok(Value::Null);
        }
        let session = {
            let _guard = state.store.lock().map_err(error)?;
            state
                .platform
                .get(&app, &state, &key, action.permission())?
        };
        match action {
            Action::Stop => unreachable!(),
            Action::SecretGet { key } => Ok(json!(secrets::read(
                &app,
                &secrets::target(&app, &session, &key)?
            )?)),
            Action::SecretSet { key, value } => {
                let value = zeroize::Zeroizing::new(value);
                if value.is_empty() || value.len() > 2048 {
                    return Err("Choose a secret between 1 and 2048 UTF-8 bytes.".into());
                }
                secrets::write(&app, &secrets::target(&app, &session, &key)?, Some(&value))?;
                Ok(Value::Null)
            }
            Action::SecretRemove { key } => {
                secrets::write(&app, &secrets::target(&app, &session, &key)?, None)?;
                Ok(Value::Null)
            }
            #[cfg(mobile)]
            action @ (Action::FolderRequest
            | Action::FolderEntries { .. }
            | Action::FolderRead { .. }
            | Action::FolderClose { .. }) => {
                mobile_folders::folder(&app, &state, &key, &session, action)
            }
            #[cfg(windows)]
            action => jobs::run(&app, &state, &key, &session, action),
        }
    })
    .await
    .map_err(error)?
}
