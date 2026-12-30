use super::*;
use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    Wry,
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

struct Folders(PluginHandle<Wry>);

#[cfg(target_os = "ios")]
pub(crate) fn shared_capture_directory(app: &AppHandle) -> Result<Option<PathBuf>> {
    #[derive(Deserialize)]
    struct Reply {
        directory: Option<PathBuf>,
    }
    let reply: Reply = app.state::<Folders>().0.run_mobile_plugin("sharedCaptureDirectory", ())
        .map_err(|_| "Could not open shared captures.")?;
    Ok(reply.directory)
}

#[cfg(target_os = "ios")]
pub(crate) fn read_secret(app: &AppHandle, name: &str) -> Result<Option<String>> {
    #[derive(Deserialize)]
    struct Reply {
        value: Option<String>,
    }
    let reply: Reply = app
        .state::<Folders>()
        .0
        .run_mobile_plugin("readSecret", json!({ "name": name }))
        .map_err(|_| "Could not read the plugin secret from Keychain.")?;
    Ok(reply.value)
}

#[cfg(target_os = "ios")]
pub(crate) fn write_secret(
    app: &AppHandle,
    name: &str,
    value: Option<&str>,
) -> Result<()> {
    #[derive(Serialize)]
    struct Write<'a> {
        name: &'a str,
        value: Option<&'a str>,
    }
    let _: Value = app
        .state::<Folders>()
        .0
        .run_mobile_plugin("writeSecret", Write { name, value })
        .map_err(|_| "Could not update the plugin secret in Keychain.")?;
    Ok(())
}

#[cfg(target_os = "ios")]
pub(crate) fn sync_storage(app: &AppHandle) -> Result<(PathBuf, bool)> {
    #[derive(Deserialize)]
    struct Storage {
        directory: PathBuf,
        active: bool,
    }
    let storage: Storage = app.state::<Folders>().0.run_mobile_plugin("syncStorage", ())
        .map_err(|_| "Could not open Lode Sync storage.")?;
    Ok((storage.directory, storage.active))
}

#[cfg(target_os = "ios")]
pub(crate) struct SyncTransfer(AppHandle);

#[cfg(target_os = "ios")]
impl SyncTransfer {
    pub(crate) fn begin(app: &AppHandle) -> Option<Self> {
        let _: Value = app.state::<Folders>().0.run_mobile_plugin("beginSyncTransfer", ()).ok()?;
        Some(Self(app.clone()))
    }
}

#[cfg(target_os = "ios")]
impl Drop for SyncTransfer {
    fn drop(&mut self) {
        let _ = self.0.state::<Folders>().0.run_mobile_plugin::<Value>("endSyncTransfer", ());
    }
}

pub(crate) fn init() -> TauriPlugin<Wry> {
    Builder::new("lode-plugin-folders")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let handle = api.register_android_plugin("app.lode.mobile", "PluginFolders")?;
            #[cfg(target_os = "ios")]
            let handle = lode_plugin_folders_ios::register(api)?;
            app.manage(Folders(handle));
            Ok(())
        })
        .build()
}

pub(super) fn folder(
    app: &AppHandle,
    state: &Community,
    key: &SessionKey,
    session: &Session,
    action: Action,
) -> Result<Value> {
    let picker = &app.state::<Folders>().0;
    let lookup = |id: &str| {
        session
            .folders
            .get(id)
            .ok_or_else(|| "This external folder grant has ended.".to_owned())
    };
    let send = |command: &str, args| {
        picker
            .run_mobile_plugin(command, args)
            .map_err(|_| "The external folder provider could not complete the request.".to_owned())
    };
    match action {
        Action::FolderRequest => {
            if session.folders.len() >= 8 {
                return Err("Close an external folder before opening another.".into());
            }
            if !app
                .dialog()
                .message(format!(
                    "{} requests read access to a folder you select for this session.",
                    session.manifest.name
                ))
                .title("External folder access")
                .buttons(MessageDialogButtons::OkCancelCustom(
                    "Choose folder".into(),
                    "Cancel".into(),
                ))
                .blocking_show()
            {
                return Ok(Value::Null);
            }
            #[derive(Deserialize)]
            struct Choice {
                uri: Option<String>,
                name: Option<String>,
            }
            let picked: Choice = picker.run_mobile_plugin("pick", ()).map_err(error)?;
            let Some(uri) = picked.uri else {
                return Ok(Value::Null);
            };
            let _guard = state.store.lock().map_err(error)?;
            state
                .platform
                .get(app, state, key, Permission::ExternalFolders)?;
            let mut sessions = state.platform.0.lock().map_err(error)?;
            let session = sessions
                .get_mut(key)
                .ok_or("This plugin session has ended.")?;
            if session.folders.len() >= 8 {
                return Err("Close an external folder before opening another.".into());
            }
            let id = uuid::Uuid::new_v4().to_string();
            session.folders.insert(id.clone(), uri);
            Ok(json!({ "id": id, "name": picked.name.unwrap_or_else(|| "External folder".into()) }))
        }
        Action::FolderEntries {
            id,
            path,
            offset,
            limit,
        } => {
            if !(1..=200).contains(&limit) || offset > 20_000 {
                return Err("Use a page size between 1 and 200 and an offset up to 20000.".into());
            }
            send(
                "entries",
                json!({"tree": lookup(&id)?, "parts": parts(&path)?, "offset": offset, "limit": limit}),
            )
        }
        Action::FolderRead { id, path } => {
            let parts = parts(&path)?;
            if parts.is_empty() {
                return Err("Choose a file inside the folder.".into());
            }
            send("read", json!({"tree": lookup(&id)?, "parts": parts}))
        }
        Action::FolderClose { id } => {
            if let Some(session) = state.platform.0.lock().map_err(error)?.get_mut(key) {
                session.folders.remove(&id);
            }
            Ok(Value::Null)
        }
        _ => unreachable!(),
    }
}

fn parts(path: &str) -> Result<Vec<&str>> {
    if path.is_empty() {
        return Ok(Vec::new());
    }
    let parts: Vec<_> = path.split('/').collect();
    if path.len() > 1024
        || parts.len() > 32
        || parts.iter().any(|part| {
            part.is_empty()
                || part.starts_with('.')
                || part
                    .chars()
                    .any(|ch| ch.is_control() || matches!(ch, '\\' | ':'))
        })
    {
        return Err("Use a visible path relative to the external folder.".into());
    }
    Ok(parts)
}
