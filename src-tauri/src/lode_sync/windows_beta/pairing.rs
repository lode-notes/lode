use super::*;
use crate::lode_sync::PairingAction;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use hpke::{
    aead::ChaCha20Poly1305, kdf::HkdfSha256, kem::X25519HkdfSha256 as Kem, Deserializable,
    Kem as KemTrait, OpModeR, OpModeS, Serializable,
};
use serde::Serialize;
use std::time::{SystemTime, UNIX_EPOCH};
use zeroize::Zeroizing;

const INFO: &[u8] = b"Lode Sync Device Approval v1";
const LIFETIME: u64 = 600;
const REQUEST_PREFIX: &str = "lode-device1-";
const APPROVAL_PREFIX: &str = "lode-approve1-";
static PENDING: std::sync::Mutex<Option<Pending>> = std::sync::Mutex::new(None);
type Result<T> = std::result::Result<T, String>;

#[derive(Serialize, Deserialize)]
struct Request {
    account: Uuid,
    project: Uuid,
    id: Uuid,
    expires: u64,
    public: [u8; 32],
}

struct Pending {
    request: Request,
    secret: <Kem as KemTrait>::PrivateKey,
}

#[derive(Serialize, Deserialize)]
struct Approval {
    id: Uuid,
    encapsulated: [u8; 32],
    sealed: Vec<u8>,
}

fn now() -> Result<u64> {
    Ok(SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "Invalid system clock.")?
        .as_secs())
}

fn encode<T: Serialize>(prefix: &str, value: &T) -> Result<String> {
    let bytes = serde_json::to_vec(value).map_err(|_| "Could not create the pairing code.")?;
    Ok(format!("{prefix}{}", URL_SAFE_NO_PAD.encode(bytes)))
}

fn decode<T: DeserializeOwned>(prefix: &str, code: &str) -> Result<T> {
    let code = code
        .trim()
        .strip_prefix(prefix)
        .filter(|code| code.len() <= 1024)
        .ok_or("Invalid device pairing code.")?;
    let bytes = URL_SAFE_NO_PAD
        .decode(code)
        .map_err(|_| "Invalid device pairing code.")?;
    serde_json::from_slice(&bytes).map_err(|_| "Invalid device pairing code.".into())
}

fn fingerprint(code: &str) -> String {
    let [a, b, c, d, e, f, ..] = super::record::digest(code.trim().as_bytes());
    format!("{a:02X}{b:02X}-{c:02X}{d:02X}-{e:02X}{f:02X}")
}

fn confirm_fingerprint(code: &str, supplied: &str) -> Result<()> {
    if !fingerprint(code).eq_ignore_ascii_case(supplied.trim()) {
        return Err("The verification code does not match. Compare it with the code shown on the other device.".into());
    }
    Ok(())
}

fn validate(request: &Request, account: Uuid, project: Uuid) -> Result<()> {
    let now = now()?;
    if request.account != account || request.project != project {
        return Err("Choose the same account and cloud project on both devices.".into());
    }
    if !(now..=now + LIFETIME + 60).contains(&request.expires) {
        return Err(
            "The request expired. Create a new request and check the devices’ clocks.".into(),
        );
    }
    Ok(())
}

fn approve_key(request: &Request, key: &crypto::Key) -> Result<Approval> {
    let public = <Kem as KemTrait>::PublicKey::from_bytes(&request.public)
        .map_err(|_| "Invalid device request public key.")?;
    let aad = serde_json::to_vec(request).map_err(|_| "Invalid device request.")?;
    let (encapsulated, sealed) = hpke::single_shot_seal::<ChaCha20Poly1305, HkdfSha256, Kem>(
        &OpModeS::Base,
        &public,
        INFO,
        &key[..],
        &aad,
    )
    .map_err(|_| "Could not approve the device.")?;
    Ok(Approval {
        id: request.id,
        encapsulated: encapsulated.to_bytes().into(),
        sealed,
    })
}

fn open_key(pending: &Pending, approval: &Approval) -> Result<crypto::Key> {
    let encapsulated = <Kem as KemTrait>::EncappedKey::from_bytes(&approval.encapsulated)
        .map_err(|_| "Invalid device approval.")?;
    let aad = serde_json::to_vec(&pending.request).map_err(|_| "Invalid device request.")?;
    let bytes = Zeroizing::new(
        hpke::single_shot_open::<ChaCha20Poly1305, HkdfSha256, Kem>(
            &OpModeR::Base,
            &pending.secret,
            &encapsulated,
            INFO,
            &approval.sealed,
            &aad,
        )
        .map_err(|_| "This approval could not be opened on this device.")?,
    );
    Ok(Zeroizing::new(
        bytes
            .as_slice()
            .try_into()
            .map_err(|_| "Invalid approved project key.")?,
    ))
}

pub(super) fn clear() {
    if let Ok(mut pending) = PENDING.lock() {
        *pending = None;
    }
}

pub(super) async fn run(
    api: &Api,
    session: &Session,
    project: Uuid,
    action: PairingAction,
    read: impl FnOnce() -> Result<Option<crypto::Key>>,
    save: impl FnOnce(&crypto::Key, Option<String>) -> Result<()>,
) -> Result<Value> {
    let remote = api
        .list_projects(session)
        .await?
        .into_iter()
        .find(|p| p.project_id == project)
        .ok_or("This cloud project is no longer available.")?;
    match action {
        PairingAction::Request => {
            let (secret, public) = Kem::gen_keypair();
            let request = Request {
                account: session.id,
                project,
                id: Uuid::new_v4(),
                expires: now()? + LIFETIME,
                public: public.to_bytes().into(),
            };
            let code = encode(REQUEST_PREFIX, &request)?;
            let expires_at = request.expires * 1000;
            *PENDING
                .lock()
                .map_err(|_| "Could not start device pairing.")? =
                Some(Pending { request, secret });
            Ok(json!({"code": code, "fingerprint": fingerprint(&code), "expiresAt": expires_at}))
        }
        PairingAction::Approve {
            code,
            fingerprint: supplied,
        } => {
            let request: Request = decode(REQUEST_PREFIX, &code)?;
            validate(&request, session.id, project)?;
            confirm_fingerprint(&code, &supplied)?;
            let key = read()?.ok_or("Unlock this project before approving a new device.")?;
            let code = encode(APPROVAL_PREFIX, &approve_key(&request, &key)?)?;
            Ok(json!({"code": code, "fingerprint": fingerprint(&code), "expiresAt": request.expires * 1000}))
        }
        PairingAction::Accept {
            code,
            fingerprint: supplied,
        } => {
            let approval: Approval = decode(APPROVAL_PREFIX, &code)?;
            confirm_fingerprint(&code, &supplied)?;
            let mut pending = PENDING
                .lock()
                .map_err(|_| "Could not open the device pairing request.")?;
            let saved = pending
                .as_ref()
                .filter(|p| p.request.id == approval.id)
                .ok_or("Create a device request on this device first.")?;
            validate(&saved.request, session.id, project)?;
            let key = open_key(saved, &approval)?;
            if read()?.is_some_and(|saved| *saved != *key) {
                return Err(
                    "The approved key differs from the key already saved on this device.".into(),
                );
            }
            let name = remote.name(&key)?;
            save(&key, name.clone())?;
            *pending = None;
            Ok(json!({"name": name}))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn approval_round_trips_only_for_the_requested_device_and_project() {
        let (secret, public) = Kem::gen_keypair();
        let request = Request {
            account: Uuid::new_v4(),
            project: Uuid::new_v4(),
            id: Uuid::new_v4(),
            expires: now().unwrap() + LIFETIME,
            public: public.to_bytes().into(),
        };
        let private = Zeroizing::new([19; 32]);
        let approval = approve_key(&request, &private).unwrap();
        let code = encode(APPROVAL_PREFIX, &approval).unwrap();
        assert!(confirm_fingerprint(&code, "0000-0000-0000").is_err());
        confirm_fingerprint(&code, &fingerprint(&code)).unwrap();
        let approval: Approval = decode(APPROVAL_PREFIX, &code).unwrap();
        validate(&request, request.account, request.project).unwrap();
        assert!(validate(&request, request.account, Uuid::new_v4()).is_err());
        let mut pending = Pending { request, secret };
        assert_eq!(*open_key(&pending, &approval).unwrap(), *private);
        let (other, _) = Kem::gen_keypair();
        let original = std::mem::replace(&mut pending.secret, other);
        assert!(open_key(&pending, &approval).is_err());
        pending.secret = original;
        pending.request.project = Uuid::new_v4();
        assert!(open_key(&pending, &approval).is_err());
        pending.request.expires = 0;
        assert!(validate(
            &pending.request,
            pending.request.account,
            pending.request.project
        )
        .is_err());
    }
}
