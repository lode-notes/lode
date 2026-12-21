use super::crypto;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{io, path::Path};
use uuid::Uuid;

pub(super) const MAX_NOTE: usize = 360 * 1024;
pub(super) const NOTE_SIZE_LIMIT: &str = "Notes must be 360 KiB (368,640 UTF-8 bytes) or smaller to sync";
pub(super) const NOTE_ENCODING: &str = "Notes must contain valid UTF-8 text to sync";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(super) enum FileKind {
    Note,
    Folder,
}

impl FileKind {
    pub(super) fn crypto(self) -> crypto::Kind {
        match self {
            Self::Note => crypto::Kind::Note,
            Self::Folder => crypto::Kind::Folder,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(super) struct Record {
    pub(super) path: String,
    pub(super) text: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Wire {
    version: u8,
    path: String,
    markdown: Option<String>,
    sha256: Option<[u8; 32]>,
}

impl Record {
    pub(super) fn from_row(
        project: Uuid,
        item: Uuid,
        kind: FileKind,
        row: &Value,
        key: &crypto::Key,
    ) -> io::Result<Option<Self>> {
        let operation: Uuid = serde_json::from_value(row["operation_id"].clone())?;
        if !row["attachment_id"].is_null() {
            return Err(invalid("Unexpected attachment on a note or folder"));
        }
        if row["ciphertext"].is_null() {
            return Ok(None);
        }
        const RECORD_LIMIT: usize = 512 * 1024;
        let ciphertext = row["ciphertext"]
            .as_str()
            .filter(|text| text.len() <= RECORD_LIMIT.div_ceil(3) * 4)
            .ok_or_else(|| invalid("Invalid record ciphertext"))?;
        let data = STANDARD.decode(ciphertext).map_err(io::Error::other)?;
        if data.len() > RECORD_LIMIT {
            return Err(invalid("Oversize record ciphertext"));
        }
        let context = crypto::Content::Record {
            project,
            item,
            operation,
            kind: kind.crypto(),
            attachment: None,
        };
        let plaintext = context.decrypt(key, &data).map_err(io::Error::other)?;
        Ok(Some(Self::decode(&plaintext, kind)?))
    }

    pub(super) fn encode(&self) -> io::Result<Vec<u8>> {
        Ok(serde_json::to_vec(&Wire {
            version: 1,
            path: self.path.clone(),
            markdown: self
                .text
                .as_ref()
                .map(|text| STANDARD.encode(text.as_bytes())),
            sha256: self.text.as_ref().map(|text| digest(text.as_bytes())),
        })?)
    }

    pub(super) fn decode(data: &[u8], kind: FileKind) -> io::Result<Self> {
        let wire: Wire = serde_json::from_slice(data)?;
        if wire.version != 1 || !path_ok(&wire.path, kind) {
            return Err(invalid("Invalid encrypted file path or version"));
        }
        let text = match (kind, wire.markdown, wire.sha256) {
            (FileKind::Folder, None, None) => None,
            (FileKind::Note, Some(encoded), Some(expected)) => {
                let bytes = STANDARD.decode(encoded).map_err(io::Error::other)?;
                if bytes.len() > MAX_NOTE || digest(&bytes) != expected {
                    return Err(invalid("Encrypted note size or hash mismatch"));
                }
                Some(String::from_utf8(bytes).map_err(io::Error::other)?)
            }
            _ => return Err(invalid("Encrypted record does not match its item type")),
        };
        Ok(Self {
            path: wire.path,
            text,
        })
    }
}

pub(super) fn digest(bytes: &[u8]) -> [u8; 32] {
    Sha256::digest(bytes).into()
}

pub(super) fn path_ok(path: &str, kind: FileKind) -> bool {
    relative_path_ok(path)
        && (kind == FileKind::Folder
            || Path::new(path)
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("md")))
}

pub(super) fn path_key(path: &str) -> String {
    icu_normalizer::ComposingNormalizer::new_nfc()
        .normalize(path)
        .to_lowercase()
}

pub(super) fn relative_path_ok(path: &str) -> bool {
    !path.is_empty()
        && path.encode_utf16().count() <= 4000
        && path.split('/').all(|part| {
            let device = part
                .split('.')
                .next()
                .unwrap_or_default()
                .trim_end()
                .to_ascii_uppercase();
            !part.is_empty()
                && part.encode_utf16().count() <= 255
                && (!cfg!(target_os = "linux") || part.len() <= 255)
                && !part.starts_with('.')
                && !part.ends_with(['.', ' '])
                && !part.eq_ignore_ascii_case("Lode Trash")
                && !part
                    .chars()
                    .any(|c| c.is_control() || r#"<>:"\|?*"#.contains(c))
                && !matches!(
                    device.as_str(),
                    "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
                )
                && !["COM", "LPT"].iter().any(|prefix| {
                    device.strip_prefix(prefix).is_some_and(|n| {
                        [
                            "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "¹", "²", "³",
                        ]
                        .contains(&n)
                    })
                })
        })
}

fn invalid(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}
