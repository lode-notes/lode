//! Authorized attachment downloads. Return bytes only after authenticating the blob
//! and matching it to the size and hash in its decrypted record.

use super::{crypto, Api, Session};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use uuid::Uuid;
use zeroize::Zeroizing;

const ENCRYPTED_LIMIT: usize = 25 * 1024 * 1024;
const FRAME_BYTES: usize = 5 + 12 + 16; // LDSC header, nonce, and GCM tag
pub(super) const PLAINTEXT_LIMIT: usize = ENCRYPTED_LIMIT - FRAME_BYTES;
pub(super) const SIZE_LIMIT: &str = "Attachments must be 26,214,367 bytes or smaller (25 MiB including encryption)";
const INVALID_SIZE: &str = "The encrypted Lode Sync attachment has an unexpected size.";

pub(super) fn has_supported_extension(path: &str) -> bool {
    std::path::Path::new(path).extension().and_then(|ext| ext.to_str()).is_some_and(|ext| {
        matches!(ext.to_ascii_lowercase().as_str(),
            "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "avif" | "bmp" | "ico" | "pdf"
            | "mp3" | "wav" | "ogg" | "m4a" | "flac" | "mp4" | "webm" | "mov")
    })
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Metadata {
    pub(super) version: u8,
    pub(super) path: String,
    pub(super) plaintext_bytes: u64,
    pub(super) sha256: [u8; 32],
}

impl Metadata {
    pub(super) fn from_row(
        project: Uuid,
        item: Uuid,
        row: &Value,
        key: &crypto::Key,
    ) -> Result<Option<(Self, Blob)>, &'static str> {
        const INVALID: &str = "Invalid Lode Sync attachment record.";
        let uuid = |field: &str| {
            row[field]
                .as_str()
                .and_then(|s| Uuid::parse_str(s).ok())
                .ok_or(INVALID)
        };
        if uuid("item_id")? != item || row["kind"] != "attachment" {
            return Err(INVALID);
        }
        let operation = uuid("operation_id")?;
        if row.get("ciphertext").is_some_and(Value::is_null) && row["attachment_id"].is_null() {
            return Ok(None);
        }
        let attachment = uuid("attachment_id")?;
        let ciphertext = row["ciphertext"].as_str().ok_or(INVALID)?;
        use base64::{engine::general_purpose::STANDARD, Engine};
        const RECORD_LIMIT: usize = 512 * 1024;
        if ciphertext.len() > RECORD_LIMIT.div_ceil(3) * 4 {
            return Err(INVALID);
        }
        let ciphertext = STANDARD.decode(ciphertext).map_err(|_| INVALID)?;
        if ciphertext.len() > RECORD_LIMIT {
            return Err(INVALID);
        }
        let plaintext = crypto::Content::Record {
            project,
            item,
            operation,
            kind: crypto::Kind::Attachment,
            attachment: Some(attachment),
        }
        .decrypt(key, &ciphertext)?;
        let metadata: Self = serde_json::from_slice(&plaintext).map_err(|_| INVALID)?;
        if metadata.version != 1 {
            return Err(INVALID);
        }
        let blob = Blob {
            project,
            item,
            attachment,
            plaintext_bytes: metadata.plaintext_bytes,
            sha256: metadata.sha256,
        };
        blob.encrypted_len()?;
        Ok(Some((metadata, blob)))
    }
}

pub(super) struct Blob {
    pub(super) project: Uuid,
    pub(super) item: Uuid,
    pub(super) attachment: Uuid,
    // Both fields must come from authenticated attachment record metadata.
    pub(super) plaintext_bytes: u64,
    pub(super) sha256: [u8; 32],
}

impl Blob {
    pub(super) fn encrypted_len(&self) -> Result<usize, &'static str> {
        if self.plaintext_bytes > PLAINTEXT_LIMIT as u64 {
            return Err("This attachment exceeds the Lode Sync encrypted attachment limit.");
        }
        Ok(self.plaintext_bytes as usize + FRAME_BYTES)
    }

    pub(super) fn verify(
        &self,
        key: &crypto::Key,
        ciphertext: &[u8],
    ) -> Result<Zeroizing<Vec<u8>>, &'static str> {
        if ciphertext.len() != self.encrypted_len()? {
            return Err(INVALID_SIZE);
        }
        let bytes = crypto::Content::Blob {
            project: self.project,
            item: self.item,
            attachment: self.attachment,
        }
        .decrypt(key, ciphertext)?;
        let digest: [u8; 32] = Sha256::digest(bytes.as_slice()).into();
        if digest != self.sha256 {
            return Err("The Lode Sync attachment does not match its saved checksum.");
        }
        Ok(bytes)
    }

    pub(super) async fn download(
        &self,
        api: &Api,
        session: &Session,
        key: &crypto::Key,
    ) -> Result<Zeroizing<Vec<u8>>, &'static str> {
        let ciphertext = self.download_encrypted(api, session, |_| {}).await?;
        self.verify(key, &ciphertext)
    }

    pub(super) async fn download_encrypted(
        &self,
        api: &Api,
        session: &Session,
        progress: impl Fn(usize),
    ) -> Result<Vec<u8>, &'static str> {
        crate::offline::online(self.fetch_encrypted(api, session, progress)).await?
    }

    async fn fetch_encrypted(
        &self,
        api: &Api,
        session: &Session,
        progress: impl Fn(usize),
    ) -> Result<Vec<u8>, &'static str> {
        let expected = self.encrypted_len()?;
        let mut response = api
            .client
            .post(
                api.url
                    .join("functions/v1/sync-download")
                    .expect("fixed download path"),
            )
            .header("apikey", &api.key)
            .bearer_auth(&session.access)
            .header(reqwest::header::CONTENT_TYPE, "application/json")
            .body(serde_json::json!({ "attachment_id": self.attachment }).to_string())
            .send()
            .await
            .map_err(|_| "Could not reach Lode Sync to download the attachment.")?;
        if response.status() != reqwest::StatusCode::OK {
            return Err("Lode Sync could not download this attachment. Try again later.");
        }
        if response
            .content_length()
            .is_some_and(|len| len != expected as u64)
        {
            return Err(INVALID_SIZE);
        }
        let mut ciphertext = Vec::with_capacity(expected);
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|_| "The Lode Sync attachment download was interrupted.")?
        {
            if chunk.len() > expected - ciphertext.len() {
                return Err(INVALID_SIZE);
            }
            ciphertext.extend_from_slice(&chunk);
            progress(self.plaintext_bytes.min(ciphertext.len().saturating_sub(FRAME_BYTES) as u64) as usize);
        }
        if ciphertext.len() != expected {
            return Err(INVALID_SIZE);
        }
        Ok(ciphertext)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_damaged_or_mismatched_attachments() {
        let key = Zeroizing::new([42; 32]);
        let bytes = b"test attachment\0\xff";
        let mut blob = Blob {
            project: Uuid::new_v4(),
            item: Uuid::new_v4(),
            attachment: Uuid::new_v4(),
            plaintext_bytes: bytes.len() as u64,
            sha256: Sha256::digest(bytes).into(),
        };
        let ciphertext = crypto::Content::Blob {
            project: blob.project,
            item: blob.item,
            attachment: blob.attachment,
        }
        .encrypt(&key, bytes)
        .unwrap();
        assert_eq!(blob.verify(&key, &ciphertext).unwrap().as_slice(), bytes);
        assert!(blob
            .verify(&key, &ciphertext[..ciphertext.len() - 1])
            .is_err());
        let mut tampered = ciphertext.clone();
        tampered[FRAME_BYTES] ^= 1;
        assert!(blob.verify(&key, &tampered).is_err());
        blob.sha256[0] ^= 1;
        assert!(blob.verify(&key, &ciphertext).is_err());
        blob.sha256[0] ^= 1;
        blob.item = Uuid::new_v4();
        assert!(blob.verify(&key, &ciphertext).is_err());
        blob.plaintext_bytes = (ENCRYPTED_LIMIT - FRAME_BYTES) as u64;
        assert_eq!(blob.encrypted_len().unwrap(), ENCRYPTED_LIMIT);
        blob.plaintext_bytes += 1;
        assert!(blob.encrypted_len().is_err());
    }
}
