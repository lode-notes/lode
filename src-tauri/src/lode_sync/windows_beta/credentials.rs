use reqwest::Url;
use uuid::Uuid;
use windows::{
    core::{HRESULT, PCWSTR, PWSTR},
    Win32::{Foundation::ERROR_NOT_FOUND, Security::Credentials::*},
};
use zeroize::Zeroizing;

use super::crypto::Key;

pub(super) fn target(app_id: &str, url: &Url) -> Vec<u16> {
    // Portable profiles have distinct app identifiers. Different Supabase origins
    // must never read each other's tokens, even when they share a profile.
    format!("{app_id}/lode-sync/{}", url.origin().ascii_serialization())
        .encode_utf16()
        .chain([0])
        .collect()
}

pub(super) fn read(target: &[u16]) -> Result<Option<String>, String> {
    read_blob(target, "session", |blob| {
        std::str::from_utf8(blob)
            .ok()
            .filter(|text| !text.is_empty())
            .map(str::to_owned)
            .ok_or_else(|| "The Lode Sync session is invalid. Sign out and sign in again.".into())
    })
}

fn read_blob<T>(
    target: &[u16],
    name: &str,
    decode: impl FnOnce(&[u8]) -> Result<T, String>,
) -> Result<Option<T>, String> {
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

pub(super) fn write(target: &[u16], token: Option<String>) -> Result<(), String> {
    write_blob(
        target,
        "session",
        token.map(|token| Zeroizing::new(token.into_bytes())),
    )
}

fn write_blob(target: &[u16], name: &str, bytes: Option<Zeroizing<Vec<u8>>>) -> Result<(), String> {
    if let Some(mut bytes) = bytes {
        let mut target = target.to_vec();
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

pub(super) fn project_target(app_id: &str, url: &Url, user: Uuid, project: Uuid) -> Vec<u16> {
    format!(
        "{app_id}/lode-sync/{}/key/{user}/{project}",
        url.origin().ascii_serialization()
    )
    .encode_utf16()
    .chain([0])
    .collect()
}

pub(super) fn read_project(target: &[u16]) -> Result<Option<Key>, String> {
    read_blob(target, "project key", |blob| {
        Ok(Zeroizing::new(
            blob.try_into()
                .map_err(|_| "Invalid saved Lode Sync project key.")?,
        ))
    })
}

pub(super) fn write_project(target: &[u16], key: Option<&Key>) -> Result<(), String> {
    write_blob(
        target,
        "project key",
        key.map(|key| Zeroizing::new(key.to_vec())),
    )
}
