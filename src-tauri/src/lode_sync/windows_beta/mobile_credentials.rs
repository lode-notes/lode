use super::{crypto::Key, Tokens, User};
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::Url;
use serde::{Deserialize, Serialize};
#[cfg(target_os = "android")]
use serde_json::json;
use sha2::{Digest, Sha256};
use std::path::PathBuf;
#[cfg(target_os = "ios")]
use tauri::AppHandle;
#[cfg(target_os = "android")]
use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    AppHandle, Manager, Wry,
};
use uuid::Uuid;
use zeroize::Zeroizing;

#[cfg(target_os = "android")]
struct Credentials(PluginHandle<Wry>);

#[cfg(target_os = "android")]
pub(crate) fn plugin_secret<T: serde::de::DeserializeOwned>(
    app: &AppHandle,
    command: &str,
    args: impl Serialize,
) -> Result<T, String> {
    app.state::<Credentials>()
        .0
        .run_mobile_plugin(command, args)
        .map_err(|_| "Could not access the plugin secret in Android Keystore.".into())
}

#[cfg(target_os = "android")]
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

#[cfg(target_os = "android")]
#[derive(Deserialize)]
struct Device {
    directory: PathBuf,
    active: bool,
}

impl Target {
    #[cfg(target_os = "android")]
    fn device(&self) -> Result<Device, String> {
        self.app
            .state::<Credentials>()
            .0
            .run_mobile_plugin("device", ())
            .map_err(|_| "Could not open Android Sync storage.".into())
    }

    pub(super) fn account_dir(&self, user: Uuid) -> Result<PathBuf, String> {
        #[cfg(target_os = "android")]
        let directory = self.device()?.directory.join("lode-sync");
        #[cfg(target_os = "ios")]
        let directory = crate::community::platform::mobile_folders::sync_storage(&self.app)?.0;
        Ok(directory.join(&self.origin).join(user.to_string()))
    }

    pub(super) fn active(&self) -> Result<bool, String> {
        #[cfg(target_os = "android")]
        return Ok(self.device()?.active);
        #[cfg(target_os = "ios")]
        return Ok(crate::community::platform::mobile_folders::sync_storage(&self.app)?.1);
    }

    #[cfg(target_os = "ios")]
    pub(super) fn begin_transfer(&self) -> Option<crate::community::platform::mobile_folders::SyncTransfer> {
        crate::community::platform::mobile_folders::SyncTransfer::begin(&self.app)
    }

    #[cfg(target_os = "ios")]
    fn keychain_name(&self, suffix: &str) -> String {
        format!(
            "{:x}",
            Sha256::digest(format!("lode-sync/{}/{suffix}", self.origin))
        )
    }

    #[cfg(target_os = "android")]
    fn read_credential(&self, suffix: &str) -> Result<Option<Zeroizing<String>>, String> {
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
        Ok(reply.value)
    }

    #[cfg(target_os = "ios")]
    fn read_credential(&self, suffix: &str) -> Result<Option<Zeroizing<String>>, String> {
        crate::community::platform::mobile_folders::read_secret(
            &self.app,
            &self.keychain_name(suffix),
        )
        .map(|value| value.map(Zeroizing::new))
    }

    fn read_blob(&self, suffix: &str) -> Result<Option<Zeroizing<Vec<u8>>>, String> {
        self.read_credential(suffix)?
            .map(|value| {
                STANDARD
                    .decode(value.as_bytes())
                    .map(Zeroizing::new)
                    .map_err(|_| "Invalid saved Lode Sync credential.".into())
            })
            .transpose()
    }

    #[cfg(target_os = "android")]
    fn write_credential(&self, suffix: &str, value: Option<&str>) -> Result<(), String> {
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
                    value,
                },
            )
            .map_err(|_| "Could not update a Lode Sync credential in Android Keystore.".into())
    }

    #[cfg(target_os = "ios")]
    fn write_credential(&self, suffix: &str, value: Option<&str>) -> Result<(), String> {
        crate::community::platform::mobile_folders::write_secret(
            &self.app,
            &self.keychain_name(suffix),
            value,
        )
    }

    fn write_blob(&self, suffix: &str, value: Option<&[u8]>) -> Result<(), String> {
        let value = value.map(|bytes| Zeroizing::new(STANDARD.encode(bytes)));
        self.write_credential(suffix, value.as_ref().map(|text| text.as_str()))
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

    pub(super) fn project_name(&self, user: Uuid, project: Uuid) -> Result<Option<Zeroizing<String>>, String> {
        self.read_credential(&format!("{user}-{project}-name"))
    }

    pub(super) fn save_project_name(&self, user: Uuid, project: Uuid, name: &str) -> Result<(), String> {
        let name = name.trim();
        if name.chars().count() > 80 || name.chars().any(char::is_control) {
            return Err("Choose a project name up to 80 characters long.".into());
        }
        self.write_credential(&format!("{user}-{project}-name"), (!name.is_empty()).then_some(name))
    }
}

#[derive(Deserialize, Serialize)]
struct SavedSession<T> {
    user: T,
    refresh: Option<Zeroizing<String>>,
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
    Ok(saved(target)?.and_then(|session| session.refresh))
}

pub(super) fn identity(target: &Target) -> Result<Option<User>, String> {
    Ok(saved(target)?.map(|session| session.user))
}

pub(super) fn remember(target: &Target, tokens: &Tokens) -> Result<(), String> {
    if identity(target)?.is_some_and(|user| user.id != tokens.user.id) {
        return Err("Sign out on this device before switching accounts.".into());
    }
    let bytes = serde_json::to_vec(&SavedSession {
        user: &tokens.user,
        refresh: Some(Zeroizing::new(tokens.refresh_token.clone())),
    })
    .map_err(|_| "Could not encode the Lode Sync session.")?;
    target.write_blob("session", Some(&Zeroizing::new(bytes)))
}

pub(super) fn expire(target: &Target) -> Result<(), String> {
    if let Some(user) = identity(target)? {
        let bytes = serde_json::to_vec(&SavedSession {
            user,
            refresh: None,
        })
        .map_err(|_| "Could not save the offline Lode Sync identity.")?;
        target.write_blob("session", Some(&Zeroizing::new(bytes)))?;
    }
    Ok(())
}

pub(super) fn clear(target: &Target) -> Result<(), String> {
    target.write_blob("session", None)
}
