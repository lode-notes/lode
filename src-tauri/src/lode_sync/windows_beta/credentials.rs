use reqwest::Url;
use uuid::Uuid;
use zeroize::Zeroizing;

use super::crypto::Key;

#[cfg(target_os = "linux")]
#[path = "credentials_linux.rs"]
mod linux;
#[cfg(target_os = "linux")]
use linux::{read_blob, write_blob};

pub(super) type Target = str;

pub(super) fn target(app_id: &str, url: &Url) -> String {
    // Portable profiles have distinct app identifiers. Different Supabase origins
    // must never read each other's tokens, even when they share a profile.
    format!("{app_id}/lode-sync/{}", url.origin().ascii_serialization())
}

#[cfg(windows)]
use windows::{
    core::{HRESULT, PCWSTR, PWSTR},
    Win32::{Foundation::ERROR_NOT_FOUND, Security::Credentials::*},
};
pub(super) fn read(target: &Target) -> Result<Option<String>, String> {
    read_blob(target, "session", |blob| {
        std::str::from_utf8(blob)
            .ok()
            .filter(|text| !text.is_empty())
            .map(str::to_owned)
            .ok_or_else(|| "The Lode Sync session is invalid. Sign out and sign in again.".into())
    })
}

#[cfg(windows)]
fn read_blob<T>(
    target: &Target,
    name: &str,
    decode: impl FnOnce(&[u8]) -> Result<T, String>,
) -> Result<Option<T>, String> {
    let target = target.encode_utf16().chain([0]).collect::<Vec<_>>();
    let mut pointer = std::ptr::null_mut();
    match unsafe {
        CredReadW(
            PCWSTR(target.as_ptr()),
            CRED_TYPE_GENERIC,
            None,
            &mut pointer,
        )
    } {
        Ok(()) => {
            let credential = unsafe { &*pointer };
            let token = if credential.CredentialBlobSize == 0 || credential.CredentialBlob.is_null()
            {
                decode(&[])
            } else {
                let blob = unsafe {
                    std::slice::from_raw_parts_mut(
                        credential.CredentialBlob,
                        credential.CredentialBlobSize as usize,
                    )
                };
                let token = decode(blob);
                zeroize::Zeroize::zeroize(blob);
                token
            };
            unsafe { CredFree(pointer.cast()) };
            token.map(Some)
        }
        Err(error) if error.code() == HRESULT::from_win32(ERROR_NOT_FOUND.0) => Ok(None),
        Err(_) => Err(format!(
            "Could not read the Lode Sync {name} from Windows Credential Manager."
        )),
    }
}

pub(super) fn write(target: &Target, token: Option<String>) -> Result<(), String> {
    write_blob(
        target,
        "session",
        token.map(|token| Zeroizing::new(token.into_bytes())),
    )
}

#[cfg(windows)]
fn write_blob(target: &Target, name: &str, bytes: Option<Zeroizing<Vec<u8>>>) -> Result<(), String> {
    let mut target = target.encode_utf16().chain([0]).collect::<Vec<_>>();
    if let Some(mut bytes) = bytes {
        let credential = CREDENTIALW {
            Type: CRED_TYPE_GENERIC,
            TargetName: PWSTR(target.as_mut_ptr()),
            CredentialBlob: bytes.as_mut_ptr(),
            CredentialBlobSize: bytes.len() as u32,
            Persist: CRED_PERSIST_LOCAL_MACHINE,
            ..Default::default()
        };
        let result = unsafe { CredWriteW(&credential, 0) };
        result.map_err(|_| {
            format!("Could not save the Lode Sync {name} to Windows Credential Manager.")
        })
    } else {
        match unsafe { CredDeleteW(PCWSTR(target.as_ptr()), CRED_TYPE_GENERIC, None) } {
            Ok(()) => Ok(()),
            Err(error) if error.code() == HRESULT::from_win32(ERROR_NOT_FOUND.0) => Ok(()),
            Err(_) => Err(format!(
                "Could not remove the Lode Sync {name} from Windows Credential Manager."
            )),
        }
    }
}

#[cfg(all(test, any(target_os = "macos", target_os = "linux")))]
fn keyring_round_trip() {
    let id = format!("app.lode.test.{}", Uuid::new_v4());
    let staging = Url::parse("https://staging.supabase.co").unwrap();
    let other = Url::parse("https://other.supabase.co").unwrap();
    let session = target(&id, &staging);
    let user = Uuid::new_v4();
    let project = Uuid::new_v4();
    let key_target = project_target(&id, &staging, user, project);
    struct Cleanup<'a>(&'a Target, &'a Target);
    impl Drop for Cleanup<'_> {
        fn drop(&mut self) {
            let _ = write(self.0, None);
            let _ = write_project(self.1, None);
        }
    }
    let _cleanup = Cleanup(&session, &key_target);
    assert_eq!(read(&session).unwrap(), None);
    write(&session, Some("fixture-token".into())).unwrap();
    assert_eq!(read(&session).unwrap().as_deref(), Some("fixture-token"));
    write(&session, Some("rotated-token".into())).unwrap();
    assert_eq!(read(&session).unwrap().as_deref(), Some("rotated-token"));
    assert_eq!(read(&target(&id, &other)).unwrap(), None);
    let key = Zeroizing::new([b'k'; 32]);
    write_project(&key_target, Some(&key)).unwrap();
    assert_eq!(*read_project(&key_target).unwrap().unwrap(), *key);
    let unrelated = project_target(&id, &staging, Uuid::new_v4(), project);
    assert!(read_project(&unrelated).unwrap().is_none());
    write(&session, None).unwrap();
    assert_eq!(read(&session).unwrap(), None);
    assert!(read_project(&key_target).unwrap().is_some());
    write_project(&key_target, None).unwrap();
    assert!(read_project(&key_target).unwrap().is_none());
}

#[test]
#[cfg(target_os = "macos")]
#[ignore = "writes disposable items to the active macOS Keychain"]
fn lode_sync_macos_keychain_round_trip() {
    keyring_round_trip();
}

#[test]
#[cfg(target_os = "linux")]
#[ignore = "requires an unlocked Secret Service keyring and writes disposable items"]
fn lode_sync_linux_keyring_round_trip() {
    keyring_round_trip();
}

pub(super) fn project_target(app_id: &str, url: &Url, user: Uuid, project: Uuid) -> String {
    format!("{}/key/{user}/{project}", target(app_id, url))
}

pub(super) fn read_project(target: &Target) -> Result<Option<Key>, String> {
    read_blob(target, "project key", |blob| {
        Ok(Zeroizing::new(
            blob.try_into()
                .map_err(|_| "Invalid saved Lode Sync project key.")?,
        ))
    })
}

pub(super) fn write_project(target: &Target, key: Option<&Key>) -> Result<(), String> {
    write_blob(
        target,
        "project key",
        key.map(|key| Zeroizing::new(key.to_vec())),
    )
}

#[cfg(target_os = "macos")]
const SERVICE: &str = "app.lode.desktop.sync";
// errSecItemNotFound. Locked or denied Keychain access is an error, not sign-out.
#[cfg(target_os = "macos")]
const ITEM_NOT_FOUND: i32 = -25300;

#[cfg(target_os = "macos")]
fn read_blob<T>(
    target: &Target,
    name: &str,
    decode: impl FnOnce(&[u8]) -> Result<T, String>,
) -> Result<Option<T>, String> {
    use security_framework::passwords::{generic_password, PasswordOptions};
    match generic_password(PasswordOptions::new_generic_password(SERVICE, target)) {
        Ok(bytes) => decode(&Zeroizing::new(bytes)).map(Some),
        Err(error) if error.code() == ITEM_NOT_FOUND => Ok(None),
        Err(_) => Err(format!("Could not read the Lode Sync {name} from macOS Keychain.")),
    }
}

#[cfg(target_os = "macos")]
fn write_blob(target: &Target, name: &str, bytes: Option<Zeroizing<Vec<u8>>>) -> Result<(), String> {
    use security_framework::passwords::{delete_generic_password, set_generic_password};
    // Use the local login Keychain, not a synchronizable item or a file fallback.
    if let Some(bytes) = bytes {
        set_generic_password(SERVICE, target, &bytes)
            .map_err(|_| format!("Could not save the Lode Sync {name} to macOS Keychain."))
    } else {
        match delete_generic_password(SERVICE, target) {
            Ok(()) => Ok(()),
            Err(error) if error.code() == ITEM_NOT_FOUND => Ok(()),
            Err(_) => Err(format!("Could not remove the Lode Sync {name} from macOS Keychain.")),
        }
    }
}
