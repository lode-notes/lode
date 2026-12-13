use super::Target;
use secret_service::{blocking::SecretService, EncryptionType, Error};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use zeroize::Zeroizing;

const UNAVAILABLE: &str =
    "Lode Sync needs an unlocked default desktop keyring (Secret Service). Set it up or unlock it, then try again.";

fn entry_id(target: &Target) -> String {
    format!("{:x}", Sha256::digest(target.as_bytes()))
}

pub(super) fn read_blob<T>(
    target: &Target,
    name: &str,
    decode: impl FnOnce(&[u8]) -> Result<T, String>,
) -> Result<Option<T>, String> {
    let service = SecretService::connect(EncryptionType::Dh).map_err(|_| UNAVAILABLE)?;
    let collection = service.get_default_collection().map_err(|_| UNAVAILABLE)?;
    collection.ensure_unlocked().map_err(|_| UNAVAILABLE)?;
    let id = entry_id(target);
    let items = collection
        .search_items(HashMap::from([("app.lode.sync.entry", id.as_str())]))
        .map_err(|_| format!("Could not find the Lode Sync {name} in the desktop keyring."))?;
    match items.as_slice() {
        [] => Ok(None),
        [item] => {
            let bytes = item.get_secret().map_err(|_| UNAVAILABLE)?;
            decode(&Zeroizing::new(bytes)).map(Some)
        }
        _ => Err(format!(
            "Multiple entries for the Lode Sync {name} exist in the desktop keyring."
        )),
    }
}

pub(super) fn write_blob(
    target: &Target,
    name: &str,
    bytes: Option<Zeroizing<Vec<u8>>>,
) -> Result<(), String> {
    let service = SecretService::connect(EncryptionType::Dh).map_err(|_| UNAVAILABLE)?;
    let collection = service.get_default_collection().map_err(|_| UNAVAILABLE)?;
    collection.ensure_unlocked().map_err(|_| UNAVAILABLE)?;
    let id = entry_id(target);
    let attributes = HashMap::from([("app.lode.sync.entry", id.as_str())]);
    if let Some(bytes) = bytes {
        let label = format!("Lode Sync {name}");
        collection
            .create_item(&label, attributes, &bytes, true, "application/octet-stream")
            .map_err(|_| format!("Could not save the Lode Sync {name} in the desktop keyring."))?;
    } else {
        let failed = || format!("Could not remove the Lode Sync {name} from the desktop keyring.");
        for item in collection.search_items(attributes).map_err(|_| failed())? {
            match item.delete() {
                Ok(()) | Err(Error::NoResult) => {}
                Err(_) => return Err(failed()),
            }
        }
    }
    Ok(())
}
