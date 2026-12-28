use super::crypto;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{io, path::Path};
use uuid::Uuid;

pub(super) const MAX_NOTE: usize = 360 * 1024;
pub(super) use crate::note_save::PROJECT_SETTINGS_PATH;
pub(super) const PROJECT_SETTINGS_TITLE: &str = "Lode project settings";
pub(super) const INVALID_PROJECT_SETTINGS: &str = "The .lode file is not a Lode project settings file";
pub(super) const NOTE_SIZE_LIMIT: &str = "Notes must be 360 KiB (368,640 UTF-8 bytes) or smaller to sync";
pub(super) const NOTE_ENCODING: &str = "Notes must contain valid UTF-8 text to sync";
pub(super) const PORTABLE_NAME_ERROR: &str =
    "Choose a portable path with at most 255 UTF-8 bytes per name, including the extension.";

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
        if wire.version != 1 || !legacy_record_path_ok(&wire.path, kind) {
            return Err(invalid("Invalid encrypted file path or version"));
        }
        let text = match (kind, wire.markdown, wire.sha256) {
            (FileKind::Folder, None, None) => None,
            (FileKind::Note, Some(encoded), Some(expected)) => {
                let bytes = STANDARD.decode(encoded).map_err(io::Error::other)?;
                if bytes.len() > MAX_NOTE || digest(&bytes) != expected {
                    return Err(invalid("Encrypted note size or hash mismatch"));
                }
                validate_project_settings(&wire.path, &bytes)?;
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

pub(super) fn validate_project_settings(path: &str, bytes: &[u8]) -> io::Result<()> {
    if path == PROJECT_SETTINGS_PATH && !crate::note_save::is_project_settings_file(bytes) {
        return Err(invalid(INVALID_PROJECT_SETTINGS));
    }
    Ok(())
}

pub(super) fn digest(bytes: &[u8]) -> [u8; 32] {
    Sha256::digest(bytes).into()
}

pub(super) fn path_ok(path: &str, kind: FileKind) -> bool {
    relative_path_ok(path) && extension_ok(path, kind)
}

pub(super) fn legacy_record_path_ok(path: &str, kind: FileKind) -> bool {
    legacy_path_ok(path) && extension_ok(path, kind)
}

fn extension_ok(path: &str, kind: FileKind) -> bool {
    if path == PROJECT_SETTINGS_PATH {
        return kind == FileKind::Note;
    }
    kind == FileKind::Folder
        || Path::new(path)
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
}

pub(super) fn path_key(path: &str) -> String {
    icu_normalizer::ComposingNormalizer::new_nfc()
        .normalize(path)
        .to_lowercase()
}

pub(super) fn relative_path_ok(path: &str) -> bool {
    legacy_path_ok(path) && overlong_component(path).is_none()
}

pub(super) fn overlong_component(path: &str) -> Option<&str> {
    let mut start = 0;
    for part in path.split('/') {
        let end = start + part.len();
        if part.len() > 255 {
            return Some(&path[..end]);
        }
        start = end + 1;
    }
    None
}

// Wire version 1 previously accepted these paths. Filesystem writes still
// require a portable destination, and the other path checks apply to all rows.
pub(super) fn legacy_path_ok(path: &str) -> bool {
    if path == PROJECT_SETTINGS_PATH {
        return true;
    }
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

// Shorten each affected segment independently so a folder and its children
// recover into the same hierarchy. Keep the final file extension intact.
pub(super) fn recover_path(path: &str, file: bool) -> Option<String> {
    if !legacy_path_ok(path) || overlong_component(path).is_none() {
        return None;
    }
    let mut parts = path.split('/').peekable();
    let mut recovered = String::new();
    while let Some(part) = parts.next() {
        if !recovered.is_empty() {
            recovered.push('/');
        }
        if part.len() <= 255 {
            recovered.push_str(part);
            continue;
        }
        let (stem, extension) = if file && parts.peek().is_none() {
            part.rsplit_once('.').filter(|(_, ext)| ext.len() <= 15).unwrap_or((part, ""))
        } else {
            (part, "")
        };
        recovered.extend(stem.chars().take(24));
        recovered.push_str(" (recovered ");
        for byte in &digest(part.as_bytes())[..10] {
            use std::fmt::Write;
            let _ = write!(recovered, "{byte:02x}");
        }
        recovered.push(')');
        if !extension.is_empty() {
            recovered.push('.');
            recovered.push_str(extension);
        }
    }
    relative_path_ok(&recovered).then_some(recovered)
}

fn invalid(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn portable_limit_counts_utf8_bytes_including_extensions_and_parents() {
        for stem in ["a".repeat(252), "é".repeat(126), "🙂".repeat(63)] {
            let path = format!("Folder/{stem}.md");
            assert!(path_ok(&path, FileKind::Note));
            assert!(!path_ok(&format!("Folder/{stem}a.md"), FileKind::Note));
        }
        let folder = "é".repeat(128);
        let original = format!("{folder}/{}.md", "🙂".repeat(64));
        assert!(!path_ok(&original, FileKind::Note));
        let record = Record { path: original.clone(), text: Some("original text".into()) };
        assert_eq!(Record::decode(&record.encode().unwrap(), FileKind::Note).unwrap(), record);
        let recovered = recover_path(&original, true).unwrap();
        let recovered_folder = recover_path(&folder, false).unwrap();
        assert!(path_ok(&recovered, FileKind::Note));
        assert!(recovered.starts_with(&format!("{recovered_folder}/")));
        let unsafe_record = Record { path: format!("../{folder}/Note.md"), text: record.text };
        assert!(Record::decode(&unsafe_record.encode().unwrap(), FileKind::Note).is_err());
    }
}
