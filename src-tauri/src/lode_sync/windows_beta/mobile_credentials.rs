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
    #[cfg(target_os = "ios")]
    app: AppHandle,
    #[cfg(target_os = "android")]
    host: AndroidHost,
    origin: String,
}

pub(super) fn target(app: &AppHandle, url: &Url) -> Target {
    Target {
        #[cfg(target_os = "ios")]
        app: app.clone(),
        #[cfg(target_os = "android")]
        host: AndroidHost::Foreground(app.clone()),
        origin: origin_id(url),
    }
}

fn origin_id(url: &Url) -> String {
    format!("{:x}", Sha256::digest(url.origin().ascii_serialization()))
}

#[cfg(target_os = "android")]
enum AndroidHost {
    Foreground(AppHandle),
    Background { vm: jni::JavaVM, task: jni::objects::GlobalRef },
}

#[cfg(target_os = "android")]
pub(super) fn job_target(env: &jni::JNIEnv<'_>, task: &jni::objects::JObject<'_>, url: &Url) -> jni::errors::Result<Target> {
    Ok(Target {
        host: AndroidHost::Background { vm: env.get_java_vm()?, task: env.new_global_ref(task)? },
        origin: origin_id(url),
    })
}

#[cfg(target_os = "android")]
#[derive(Deserialize)]
struct Device {
    directory: PathBuf,
    active: bool,
}

impl Target {
    #[cfg(target_os = "android")]
    fn android_job<T>(&self, call: impl FnOnce(&mut jni::JNIEnv<'_>, &jni::objects::JObject<'_>) -> jni::errors::Result<T>) -> Result<T, String> {
        let AndroidHost::Background { vm, task } = &self.host else { unreachable!() };
        let failed = "Could not access Android background Sync storage.";
        let mut env = vm.attach_current_thread().map_err(|_| failed)?;
        let result = env.with_local_frame(8, |env| call(env, task.as_obj()));
        if env.exception_check().unwrap_or(false) { let _ = env.exception_clear(); }
        result.map_err(|_| failed.into())
    }

    #[cfg(target_os = "android")]
    fn device(&self) -> Result<Device, String> {
        match &self.host {
            AndroidHost::Foreground(app) => app.state::<Credentials>().0.run_mobile_plugin("device", ())
                .map_err(|_| "Could not open Android Sync storage.".into()),
            AndroidHost::Background { .. } => self.android_job(|env, task| {
                let value = env.call_method(task, "directory", "()Ljava/lang/String;", &[])?.l()?;
                let value = jni::objects::JString::from(value);
                let directory: String = env.get_string(&value)?.into();
                let active = env.call_method(task, "active", "()Z", &[])?.z()?;
                Ok(Device { directory: PathBuf::from(directory), active })
            }),
        }
    }

    #[cfg(target_os = "android")]
    pub(super) fn schedule_sync(&self) {
        if let AndroidHost::Foreground(app) = &self.host {
            let _ = app.state::<Credentials>().0.run_mobile_plugin::<serde_json::Value>("scheduleSync", ());
        }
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
        let name = format!("{}-{suffix}", self.origin);
        match &self.host {
            AndroidHost::Foreground(app) => {
                let reply: Blob = app.state::<Credentials>().0.run_mobile_plugin("readCredential", json!({"name": name}))
                    .map_err(|_| "Could not read a Lode Sync credential from Android Keystore.")?;
                Ok(reply.value)
            }
            AndroidHost::Background { .. } => self.android_job(|env, task| {
                let name = env.new_string(name)?;
                let value = env.call_method(task, "read", "(Ljava/lang/String;)Ljava/lang/String;", &[(&name).into()])?.l()?;
                if value.is_null() { return Ok(None); }
                let value = jni::objects::JString::from(value);
                let value: String = env.get_string(&value)?.into();
                Ok(Some(Zeroizing::new(value)))
            }),
        }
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
        let name = format!("{}-{suffix}", self.origin);
        match &self.host {
            AndroidHost::Foreground(app) => app.state::<Credentials>().0.run_mobile_plugin("writeCredential", Write { name, value })
                .map_err(|_| "Could not update a Lode Sync credential in Android Keystore.".into()),
            AndroidHost::Background { .. } => self.android_job(|env, task| {
                let name = env.new_string(name)?;
                let value = value.map(|value| env.new_string(value)).transpose()?;
                let null = jni::objects::JObject::null();
                env.call_method(task, "write", "(Ljava/lang/String;Ljava/lang/String;)V",
                    &[(&name).into(), value.as_ref().map_or(&null, |value| value.as_ref()).into()])?;
                Ok(())
            }),
        }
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
        match self.read_blob(&format!("{user}-{project}-label"))? {
            Some(bytes) if bytes.is_empty() => Ok(None),
            Some(bytes) => String::from_utf8(bytes.to_vec())
                .map(|label| Some(Zeroizing::new(label)))
                .map_err(|_| "The saved Lode Sync project name is invalid.".into()),
            None => self.read_credential(&format!("{user}-{project}-name")),
        }
    }

    pub(super) fn save_project_name(&self, user: Uuid, project: Uuid, name: &str) -> Result<(), String> {
        let name = name.trim();
        if name.chars().count() > 80 || name.chars().any(char::is_control) {
            return Err("Choose a project name up to 80 characters long.".into());
        }
        // Use the same encoded payload on both mobile platforms. An empty
        // label also overrides any name saved by an older build.
        self.write_blob(&format!("{user}-{project}-label"), Some(name.as_bytes()))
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
