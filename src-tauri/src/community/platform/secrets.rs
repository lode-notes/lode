use super::*;
#[cfg(desktop)]
use zeroize::Zeroizing;

pub(super) fn target(app: &AppHandle, session: &Session, key: &str) -> Result<String> {
    if !slug(key, 48) {
        return Err("Use a secret ID of up to 48 lowercase letters, digits, and hyphens.".into());
    }
    let scope = serde_json::to_vec(&(
        &app.config().identifier,
        &session.project,
        &session.manifest.id,
        &session.sha,
        #[cfg(desktop)]
        session.stamp,
        key,
    ))
    .map_err(error)?;
    Ok(digest(&scope))
}

#[cfg(not(target_os = "ios"))]
pub(super) fn decode(bytes: &[u8]) -> Result<String> {
    std::str::from_utf8(bytes)
        .map(str::to_owned)
        .map_err(|_| "The saved plugin secret is invalid.".into())
}

#[cfg(target_os = "android")]
pub(super) use super::android::{read_secret as read, write_secret as write};

#[cfg(target_os = "ios")]
pub(super) use super::mobile_folders::{read_secret as read, write_secret as write};

#[cfg(windows)]
pub(super) use windows_store::{read, write};

#[cfg(windows)]
mod windows_store {
    use super::*;
    use windows::{
        core::{HRESULT, PCWSTR, PWSTR},
        Win32::{Foundation::ERROR_NOT_FOUND, Security::Credentials::*},
    };

    fn target(name: &str) -> Vec<u16> {
        format!("app.lode.plugin-secret/{name}")
            .encode_utf16()
            .chain([0])
            .collect()
    }

    pub(in super::super) fn read(_: &AppHandle, name: &str) -> Result<Option<String>> {
        let name = target(name);
        let mut pointer = std::ptr::null_mut();
        match unsafe { CredReadW(PCWSTR(name.as_ptr()), CRED_TYPE_GENERIC, None, &mut pointer) } {
            Ok(()) => {
                let credential = unsafe { &*pointer };
                let value =
                    if credential.CredentialBlobSize == 0 || credential.CredentialBlob.is_null() {
                        Err("The saved plugin secret is empty.".into())
                    } else {
                        let bytes = unsafe {
                            std::slice::from_raw_parts_mut(
                                credential.CredentialBlob,
                                credential.CredentialBlobSize as usize,
                            )
                        };
                        let value = decode(bytes);
                        zeroize::Zeroize::zeroize(bytes);
                        value
                    };
                unsafe { CredFree(pointer.cast()) };
                value.map(Some)
            }
            Err(problem) if problem.code() == HRESULT::from_win32(ERROR_NOT_FOUND.0) => Ok(None),
            Err(_) => {
                Err("Could not read the plugin secret from Windows Credential Manager.".into())
            }
        }
    }

    pub(in super::super) fn write(_: &AppHandle, name: &str, value: Option<&str>) -> Result<()> {
        let mut name = target(name);
        if let Some(value) = value {
            let mut bytes = Zeroizing::new(value.as_bytes().to_vec());
            let credential = CREDENTIALW {
                Type: CRED_TYPE_GENERIC,
                TargetName: PWSTR(name.as_mut_ptr()),
                CredentialBlob: bytes.as_mut_ptr(),
                CredentialBlobSize: bytes.len() as u32,
                Persist: CRED_PERSIST_LOCAL_MACHINE,
                ..Default::default()
            };
            unsafe { CredWriteW(&credential, 0) }.map_err(|_| {
                "Could not save the plugin secret to Windows Credential Manager.".into()
            })
        } else {
            match unsafe { CredDeleteW(PCWSTR(name.as_ptr()), CRED_TYPE_GENERIC, None) } {
                Ok(()) => Ok(()),
                Err(problem) if problem.code() == HRESULT::from_win32(ERROR_NOT_FOUND.0) => Ok(()),
                Err(_) => Err(
                    "Could not remove the plugin secret from Windows Credential Manager.".into(),
                ),
            }
        }
    }
}

#[cfg(target_os = "macos")]
const SERVICE: &str = "app.lode.plugin-secret";

#[cfg(target_os = "macos")]
pub(super) fn read(_: &AppHandle, name: &str) -> Result<Option<String>> {
    use security_framework::passwords::{generic_password, PasswordOptions};
    match generic_password(PasswordOptions::new_generic_password(SERVICE, name)) {
        Ok(bytes) => decode(&Zeroizing::new(bytes)).map(Some),
        Err(problem) if problem.code() == -25300 => Ok(None),
        Err(_) => Err("Could not read the plugin secret from Keychain.".into()),
    }
}

#[cfg(target_os = "macos")]
pub(super) fn write(_: &AppHandle, name: &str, value: Option<&str>) -> Result<()> {
    use security_framework::passwords::{delete_generic_password, set_generic_password};
    match value {
        Some(value) => set_generic_password(SERVICE, name, value.as_bytes())
            .map_err(|_| "Could not save the plugin secret to Keychain.".into()),
        None => match delete_generic_password(SERVICE, name) {
            Ok(()) => Ok(()),
            Err(problem) if problem.code() == -25300 => Ok(()),
            Err(_) => Err("Could not remove the plugin secret from Keychain.".into()),
        },
    }
}

#[cfg(target_os = "linux")]
fn with_collection<T>(
    run: impl FnOnce(secret_service::blocking::Collection<'_>) -> Result<T>,
) -> Result<T> {
    use secret_service::{blocking::SecretService, EncryptionType};
    let unavailable =
        |_| "Plugin secrets require an unlocked desktop keyring (Secret Service).".to_owned();
    let service = SecretService::connect(EncryptionType::Dh).map_err(unavailable)?;
    let collection = service.get_default_collection().map_err(unavailable)?;
    collection.ensure_unlocked().map_err(unavailable)?;
    run(collection)
}

#[cfg(target_os = "linux")]
pub(super) fn read(_: &AppHandle, name: &str) -> Result<Option<String>> {
    with_collection(|collection| {
        let items = collection
            .search_items(HashMap::from([("app.lode.plugin.secret", name)]))
            .map_err(error)?;
        match items.as_slice() {
            [] => Ok(None),
            [item] => decode(&Zeroizing::new(item.get_secret().map_err(error)?)).map(Some),
            _ => Err("Multiple entries exist for this plugin secret.".into()),
        }
    })
}

#[cfg(target_os = "linux")]
pub(super) fn write(_: &AppHandle, name: &str, value: Option<&str>) -> Result<()> {
    with_collection(|collection| {
        let attrs = HashMap::from([("app.lode.plugin.secret", name)]);
        if let Some(value) = value {
            collection
                .create_item(
                    "Lode plugin secret",
                    attrs,
                    value.as_bytes(),
                    true,
                    "text/plain",
                )
                .map_err(error)?;
        } else {
            for item in collection.search_items(attrs).map_err(error)? {
                item.delete().map_err(error)?;
            }
        }
        Ok(())
    })
}
