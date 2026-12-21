use super::{Api, ApiError, Session};
use aes_gcm::{
    aead::{Aead, KeyInit, Payload},
    Aes256Gcm, Nonce,
};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use uuid::Uuid;
use zeroize::Zeroizing;

type Result<T> = std::result::Result<T, &'static str>;
pub(super) type Key = Zeroizing<[u8; 32]>;

const ENVELOPE: &[u8; 5] = b"LDKE\x01";
const NONCE: usize = 12;
const WRAPPED: usize = NONCE + 32 + 16;
pub(super) const ENVELOPE_LEN: usize = ENVELOPE.len() + 16 + 2 * WRAPPED;
const RECOVERY_PREFIX: &str = "lode1-";

fn random<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0; N];
    getrandom::fill(&mut bytes).map_err(|_| "Could not get secure randomness from the OS.")?;
    Ok(bytes)
}

fn passphrase_key(passphrase: &str, salt: &[u8; 16]) -> Result<Key> {
    if passphrase.is_empty() || passphrase.len() > 1024 {
        return Err("Enter a sync passphrase of at most 1024 UTF-8 bytes.");
    }
    let mut key = Zeroizing::new([0; 32]);
    // Fixed parameters for envelope v1. Untrusted envelopes cannot request more work.
    let params = Params::new(64 * 1024, 3, 1, Some(32)).expect("valid Argon2 parameters");
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(passphrase.as_bytes(), salt, key.as_mut())
        .map_err(|_| "Could not derive the sync passphrase key.")?;
    Ok(key)
}

fn seal(key: &Key, nonce: [u8; NONCE], aad: &[u8], plaintext: &[u8]) -> Result<Vec<u8>> {
    let cipher = Aes256Gcm::new(key.as_ref().into());
    let sealed = cipher
        .encrypt(
            &Nonce::from(nonce),
            Payload {
                msg: plaintext,
                aad,
            },
        )
        .map_err(|_| "Could not encrypt Lode Sync data.")?;
    let mut result = Vec::with_capacity(NONCE + sealed.len());
    result.extend_from_slice(&nonce);
    result.extend_from_slice(&sealed);
    Ok(result)
}

fn open(key: &Key, aad: &[u8], encrypted: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    let (nonce, ciphertext) = encrypted
        .split_first_chunk::<NONCE>()
        .ok_or("Invalid Lode Sync ciphertext.")?;
    Aes256Gcm::new(key.as_ref().into())
        .decrypt(
            &Nonce::from(*nonce),
            Payload {
                msg: ciphertext,
                aad,
            },
        )
        .map(Zeroizing::new)
        .map_err(|_| {
            "Could not unlock Lode Sync data. The key may be incorrect or the data damaged."
        })
}

#[cfg(any(mobile, test))]
pub(super) mod mobile_queue {
    use super::*;
    use hkdf::Hkdf;
    use sha2::Sha256;

    const HEADER: &[u8] = b"LDMQ\x01";

    fn key(project_key: &Key, salt: &[u8; 32]) -> Key {
        let mut key = Zeroizing::new([0; 32]);
        Hkdf::<Sha256>::new(Some(salt), project_key.as_ref())
            .expand(HEADER, key.as_mut())
            .expect("32-byte mobile queue key");
        key
    }

    fn context(project: Uuid, item: Uuid) -> Vec<u8> {
        [HEADER, project.as_bytes(), item.as_bytes()].concat()
    }

    pub(in super::super) fn encode(
        project_key: &Key,
        project: Uuid,
        item: Uuid,
        body: &[u8],
    ) -> Result<Vec<u8>> {
        let salt = random::<32>()?;
        let payload = seal(
            &key(project_key, &salt),
            random()?,
            &context(project, item),
            body,
        )?;
        Ok([HEADER, &salt, &payload].concat())
    }

    pub(in super::super) fn decode(
        project_key: &Key,
        project: Uuid,
        item: Uuid,
        body: &[u8],
    ) -> Result<Zeroizing<Vec<u8>>> {
        let (salt, ciphertext) = body
            .strip_prefix(HEADER)
            .and_then(|body| body.split_first_chunk::<32>())
            .ok_or("Invalid saved mobile Sync change.")?;
        open(&key(project_key, salt), &context(project, item), ciphertext)
    }
}

fn wrapper_aad(project: Uuid, header: &[u8], slot: u8) -> Vec<u8> {
    [header, project.as_bytes(), &[slot]].concat()
}

#[cfg(any(not(mobile), test))]
fn wrap(
    project: Uuid,
    passphrase: &str,
    key: &Key,
    recovery: &Key,
    salt: [u8; 16],
    pass_nonce: [u8; NONCE],
    recovery_nonce: [u8; NONCE],
) -> Result<Vec<u8>> {
    let mut envelope = Vec::from(*ENVELOPE);
    envelope.extend_from_slice(&salt);
    let password_slot = seal(
        &passphrase_key(passphrase, &salt)?,
        pass_nonce,
        &wrapper_aad(project, &envelope, 1),
        key.as_ref(),
    )?;
    let recovery_slot = seal(
        recovery,
        recovery_nonce,
        &wrapper_aad(project, &envelope, 2),
        key.as_ref(),
    )?;
    envelope.extend_from_slice(&password_slot);
    envelope.extend_from_slice(&recovery_slot);
    Ok(envelope)
}

#[cfg(any(not(mobile), test))]
pub(super) fn new_project(
    project: Uuid,
    passphrase: &str,
) -> Result<(Key, Vec<u8>, Zeroizing<String>)> {
    if passphrase.chars().filter(|c| !c.is_whitespace()).count() < 12 {
        return Err("Use a unique sync passphrase with at least 12 non-whitespace characters. Several random words work well.");
    }
    let key = Zeroizing::new(random()?);
    let recovery = Zeroizing::new(random()?);
    let envelope = wrap(
        project,
        passphrase,
        &key,
        &recovery,
        random()?,
        random()?,
        random()?,
    )?;
    let mut displayed = Zeroizing::new(String::from(RECOVERY_PREFIX));
    URL_SAFE_NO_PAD.encode_string(recovery.as_ref(), &mut displayed);
    Ok((key, envelope, displayed))
}

pub(super) enum Unlock<'a> {
    Passphrase(&'a str),
    Recovery(&'a str),
}

pub(super) fn unlock(project: Uuid, envelope: &[u8], via: Unlock<'_>) -> Result<Key> {
    if envelope.len() != ENVELOPE_LEN || !envelope.starts_with(ENVELOPE) {
        return Err("Unsupported Lode Sync project key envelope.");
    }
    let (header, slots) = envelope.split_at(ENVELOPE.len() + 16);
    let (password_slot, recovery_slot) = slots.split_at(WRAPPED);
    let (slot, encrypted, wrapping_key) = match via {
        Unlock::Passphrase(passphrase) => (
            1,
            password_slot,
            passphrase_key(
                passphrase,
                header[ENVELOPE.len()..].try_into().expect("salt length"),
            )?,
        ),
        Unlock::Recovery(text) => {
            let encoded = text
                .trim()
                .strip_prefix(RECOVERY_PREFIX)
                .filter(|s| s.len() == 43)
                .ok_or("Enter the recovery key beginning with lode1-.")?;
            let mut key = Zeroizing::new([0; 32]);
            if URL_SAFE_NO_PAD.decode_slice(encoded, key.as_mut()).ok() != Some(32) {
                return Err("Enter a valid Lode Sync recovery key.");
            }
            (2, recovery_slot, key)
        }
    };
    let plaintext = open(
        &wrapping_key,
        &wrapper_aad(project, header, slot),
        encrypted,
    )?;
    Ok(Zeroizing::new(
        plaintext
            .as_slice()
            .try_into()
            .map_err(|_| "Invalid Lode Sync project key.")?,
    ))
}

// The data protocol is exercised here before the sync writer is allowed to use it.
#[allow(dead_code)]
pub(super) enum Content {
    Record {
        project: Uuid,
        item: Uuid,
        operation: Uuid,
        kind: Kind,
        attachment: Option<Uuid>,
    },
    Blob {
        project: Uuid,
        item: Uuid,
        attachment: Uuid,
    },
}

#[allow(dead_code)]
pub(super) enum Kind {
    Note = 1,
    Folder = 2,
    Attachment = 3,
    ProjectName = 4,
}

/// One server-accounted encryption. Never stored or cloned; a lost grant is
/// burned. Retries of uploads replay bytes instead of calling encrypt again.
pub(super) struct EncryptionGrant(Uuid);

impl EncryptionGrant {
    pub(super) async fn request(
        api: &Api,
        session: &Session,
        project: Uuid,
    ) -> std::result::Result<Self, ApiError> {
        let reply: serde_json::Value = api
            .post(
                "rest/v1/rpc/lode_sync_grant_file_encryption",
                Some(&session.access),
                serde_json::json!({"p_project_id": project}),
            )
            .await?;
        match reply["status"].as_str() {
            Some("granted") if reply["project_id"].as_str().and_then(|id| id.parse().ok()) == Some(project) => Ok(Self(project)),
            Some("exhausted") => Err(ApiError::GrantDenied("This project's encryption budget is exhausted. Local changes are safe; contact Lode support before uploading again.")),
            _ => Err(ApiError::GrantDenied("Lode Sync did not grant a file encryption.")),
        }
    }

    #[cfg(test)]
    pub(super) fn fixture(project: Uuid) -> Self {
        Self(project)
    }
}

#[allow(dead_code)]
impl Content {
    fn aad(self) -> Vec<u8> {
        let mut aad = b"LDSC\x01".to_vec();
        match self {
            Self::Record {
                project,
                item,
                operation,
                kind,
                attachment,
            } => {
                aad.push(1);
                aad.extend_from_slice(project.as_bytes());
                aad.extend_from_slice(item.as_bytes());
                aad.extend_from_slice(operation.as_bytes());
                aad.push(kind as u8);
                aad.push(u8::from(attachment.is_some()));
                if let Some(id) = attachment {
                    aad.extend_from_slice(id.as_bytes());
                }
            }
            Self::Blob {
                project,
                item,
                attachment,
            } => {
                aad.push(2);
                aad.extend_from_slice(project.as_bytes());
                aad.extend_from_slice(item.as_bytes());
                aad.extend_from_slice(attachment.as_bytes());
            }
        }
        aad
    }

    pub(super) fn encrypt_granted(
        self,
        grant: EncryptionGrant,
        key: &Key,
        plaintext: &[u8],
    ) -> Result<Vec<u8>> {
        let project = match &self {
            Self::Record { project, .. } | Self::Blob { project, .. } => *project,
        };
        if project != grant.0 {
            return Err("Lode Sync encryption grant belongs to another project.".into());
        }
        self.seal_content(key, plaintext)
    }

    #[cfg(test)]
    pub(super) fn encrypt(self, key: &Key, plaintext: &[u8]) -> Result<Vec<u8>> {
        self.seal_content(key, plaintext)
    }

    fn seal_content(self, key: &Key, plaintext: &[u8]) -> Result<Vec<u8>> {
        let mut data = b"LDSC\x01".to_vec();
        data.extend_from_slice(&seal(key, random()?, &self.aad(), plaintext)?);
        Ok(data)
    }

    pub(super) fn decrypt(self, key: &Key, data: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
        open(
            key,
            &self.aad(),
            data.strip_prefix(b"LDSC\x01")
                .ok_or("Unsupported Lode Sync ciphertext version.")?,
        )
    }
}

#[cfg(test)]
mod tests;
