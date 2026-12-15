use super::{crypto::Key, Tokens, User};
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    AppHandle, Manager, Wry,
};
use uuid::Uuid;
use zeroize::Zeroizing;

struct Credentials(PluginHandle<Wry>);

pub(crate) fn plugin_secret<T: serde::de::DeserializeOwned>(
    app: &AppHandle, command: &str, args: impl Serialize,
) -> Result<T, String> {
    app.state::<Credentials>().0.run_mobile_plugin(command, args)
        .map_err(|_| "Could not access the plugin secret in Android Keystore.".into())
}

pub(crate) fn plugin() -> TauriPlugin<Wry> {
    Builder::new("lode-sync-credentials")
        .setup(|app, api| {
            app.manage(Credentials(api.register_android_plugin(
                "app.lode.mobile",
                "SyncCredentialsPlugin",
            )?));
            Ok(())
        })
        .build()
}

pub(super) struct Target {
    app: AppHandle,
    origin: String,
}

pub(super) fn target(app: &AppHandle, url: &Url) -> Target {
    Target {
        app: app.clone(),
        origin: format!("{:x}", Sha256::digest(url.origin().ascii_serialization())),
    }
}

#[derive(Deserialize)]
struct Device {
    directory: PathBuf,
    active: bool,
}

impl Target {
    fn device(&self) -> Result<Device, String> {
        self.app
            .state::<Credentials>()
            .0
            .run_mobile_plugin("device", ())
            .map_err(|_| "Could not open Android Sync storage.".into())
    }

    pub(super) fn account_dir(&self, user: Uuid) -> Result<PathBuf, String> {
        Ok(self
            .device()?
            .directory
            .join("lode-sync")
            .join(&self.origin)
            .join(user.to_string()))
    }

    pub(super) fn active(&self) -> Result<bool, String> {
        Ok(self.device()?.active)
    }

    fn read_blob(&self, suffix: &str) -> Result<Option<Zeroizing<Vec<u8>>>, String> {
        #[derive(Deserialize)]
        struct Blob {
            value: Option<Zeroizing<String>>,
        }
        let reply: Blob = self
            .app
            .state::<Credentials>()
            .0
            .run_mobile_plugin(
                "readCredential",
                json!({"name": format!("{}-{suffix}", self.origin)}),
            )
            .map_err(|_| "Could not read a Lode Sync credential from Android Keystore.")?;
        reply
            .value
            .map(|value| {
                STANDARD
                    .decode(value.as_bytes())
                    .map(Zeroizing::new)
                    .map_err(|_| "Invalid saved Lode Sync credential.".into())
            })
            .transpose()
    }

    fn write_blob(&self, suffix: &str, value: Option<&[u8]>) -> Result<(), String> {
        let value = value.map(|bytes| Zeroizing::new(STANDARD.encode(bytes)));
        #[derive(Serialize)]
        struct Write<'a> {
            name: String,
            value: Option<&'a str>,
        }
        self.app
            .state::<Credentials>()
            .0
            .run_mobile_plugin(
                "writeCredential",
                Write {
                    name: format!("{}-{suffix}", self.origin),
                    value: value.as_ref().map(|text| text.as_str()),
                },
            )
            .map_err(|_| "Could not update a Lode Sync credential in Android Keystore.".into())
    }

    pub(super) fn project_key(&self, user: Uuid, project: Uuid) -> Result<Option<Key>, String> {
        self.read_blob(&format!("{user}-{project}"))?
            .map(|blob| {
                let bytes = blob
                    .as_slice()
                    .try_into()
                    .map_err(|_| "Invalid saved project key.")?;
                Ok(Zeroizing::new(bytes))
            })
            .transpose()
    }

    pub(super) fn save_project_key(
        &self,
        user: Uuid,
        project: Uuid,
        key: &Key,
    ) -> Result<(), String> {
        self.write_blob(&format!("{user}-{project}"), Some(key.as_ref()))
    }
}

#[derive(Deserialize, Serialize)]
struct SavedSession<T> {
    user: T,
    refresh: Zeroizing<String>,
}

fn saved(target: &Target) -> Result<Option<SavedSession<User>>, String> {
    target
        .read_blob("session")?
        .map(|bytes| {
            serde_json::from_slice(&bytes)
                .map_err(|_| "The saved Lode Sync session is invalid.".into())
        })
        .transpose()
}

pub(super) fn read(target: &Target) -> Result<Option<Zeroizing<String>>, String> {
    Ok(saved(target)?.map(|session| session.refresh))
}

pub(super) fn identity(target: &Target) -> Result<Option<User>, String> {
    Ok(saved(target)?.map(|session| session.user))
}

pub(super) fn remember(target: &Target, tokens: &Tokens) -> Result<(), String> {
    let bytes = serde_json::to_vec(&SavedSession {
        user: &tokens.user,
        refresh: Zeroizing::new(tokens.refresh_token.clone()),
    })
    .map_err(|_| "Could not encode the Lode Sync session.")?;
    target.write_blob("session", Some(&Zeroizing::new(bytes)))
}

pub(super) fn clear(target: &Target) -> Result<(), String> {
    target.write_blob("session", None)
}
