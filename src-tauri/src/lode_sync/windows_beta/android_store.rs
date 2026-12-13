//! Android keeps server ciphertext by item ID and never materializes cloud
//! paths into an editable vault. Only explicit captures enter the outbox.
#![cfg_attr(not(target_os = "android"), allow(dead_code))]

use super::{
    crypto::{Content, Key},
    pull::counter,
    record::{FileKind, Record, MAX_NOTE},
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    fs,
    io::{self, BufReader},
    path::{Path, PathBuf},
};
use uuid::Uuid;

const MAX_CIPHERTEXT: usize = 512 * 1024;

#[derive(Deserialize, Serialize)]
pub(super) struct EncryptedNote {
    pub(super) operation: Uuid,
    pub(super) ciphertext: String,
}

impl EncryptedNote {
    fn open(&self, project: Uuid, item: Uuid, key: &Key) -> io::Result<Record> {
        if self.ciphertext.len() > MAX_CIPHERTEXT.div_ceil(3) * 4 {
            return Err(invalid("Oversize synced note"));
        }
        let data = STANDARD
            .decode(&self.ciphertext)
            .map_err(io::Error::other)?;
        if data.len() > MAX_CIPHERTEXT {
            return Err(invalid("Oversize synced note"));
        }
        let plaintext = note_context(project, item, self.operation)
            .decrypt(key, &data)
            .map_err(io::Error::other)?;
        Record::decode(&plaintext, FileKind::Note)
    }
}

pub(super) fn note_context(project: Uuid, item: Uuid, operation: Uuid) -> Content {
    Content::Record {
        project,
        item,
        operation,
        kind: FileKind::Note.crypto(),
        attachment: None,
    }
}

#[derive(Deserialize, Serialize)]
struct CachedNote {
    revision: u64,
    note: Option<EncryptedNote>,
}

#[derive(Deserialize, Serialize)]
pub(super) struct Capture {
    pub(super) operation: Uuid,
    pub(super) record: Record,
    pub(super) ciphertext: Option<String>,
    pub(super) conflict: bool,
}

#[derive(Serialize)]
pub(super) struct NoteSummary {
    item: Uuid,
    path: String,
    state: &'static str,
}

pub(super) struct Store {
    pub(super) dir: PathBuf,
    pub(super) project: Uuid,
}

impl Store {
    pub(super) fn new(account: &Path, project: Uuid) -> Self {
        Self {
            dir: account.join(project.to_string()),
            project,
        }
    }

    pub(super) fn initialize(&self) -> io::Result<()> {
        fs::create_dir_all(&self.dir)?;
        for dir in self.dir.ancestors().take(5) {
            sync_dir(dir)?;
        }
        Ok(())
    }

    pub(super) fn projects(account: &Path) -> io::Result<Vec<Uuid>> {
        ids(account, true)
    }

    fn notes_dir(&self) -> PathBuf {
        self.dir.join("notes")
    }

    fn queue_dir(&self) -> PathBuf {
        self.dir.join("queue")
    }

    pub(super) fn capture(&self, text: String) -> io::Result<Uuid> {
        if text.trim().is_empty() || text.len() > MAX_NOTE {
            return Err(invalid("Enter a capture of up to 360 KiB of Markdown."));
        }
        let item = Uuid::new_v4();
        let first_line = text
            .lines()
            .find(|line| !line.trim().is_empty())
            .unwrap_or_default();
        let title: String = first_line
            .trim_start_matches(['#', ' '])
            .chars()
            .take(48)
            .map(|ch| {
                if ch.is_alphanumeric() || matches!(ch, '-' | '_') {
                    ch
                } else {
                    ' '
                }
            })
            .collect();
        let title = title.trim();
        let title = if title.is_empty() { "Capture" } else { title };
        let capture = Capture {
            operation: Uuid::new_v4(),
            record: Record {
                path: format!("Inbox/{title} ({item}).md"),
                text: Some(text),
            },
            ciphertext: None,
            conflict: false,
        };
        self.save_capture(item, &capture)?;
        Ok(item)
    }

    pub(super) fn save_capture(&self, item: Uuid, capture: &Capture) -> io::Result<()> {
        write_json(&self.queue_dir(), item, capture)
    }

    pub(super) fn remove_capture(&self, item: Uuid) -> io::Result<()> {
        let dir = self.queue_dir();
        fs::remove_file(dir.join(item.to_string()))?;
        sync_dir(&dir)
    }

    pub(super) fn next_capture(&self) -> io::Result<Option<(Uuid, Capture)>> {
        let dir = self.queue_dir();
        for item in ids(&dir, false)? {
            if let Some(capture) = read_json::<Capture>(&dir, item)?.filter(|c| !c.conflict) {
                return Ok(Some((item, capture)));
            }
        }
        Ok(None)
    }

    pub(super) fn apply(&self, row: Value, key: &Key) -> io::Result<bool> {
        if matches!(row["kind"].as_str(), Some("folder" | "attachment")) {
            return Ok(false);
        }
        if row["kind"] != "note" || !row["attachment_id"].is_null() {
            return Err(invalid("Invalid synced note kind"));
        }
        let item = serde_json::from_value(row["item_id"].clone())?;
        let revision = note_revision(&row["revision"])?;
        let note = match row.get("ciphertext") {
            Some(Value::Null) => None,
            Some(Value::String(ciphertext)) => Some(EncryptedNote {
                operation: serde_json::from_value(row["operation_id"].clone())?,
                ciphertext: ciphertext.clone(),
            }),
            _ => return Err(invalid("Invalid synced note ciphertext")),
        };
        // A pull can confirm an upload whose response was lost, including
        // when the service has since stopped accepting new writes.
        let confirmed = if let Some(note) = &note {
            read_json::<Capture>(&self.queue_dir(), item)?.is_some_and(|capture| {
                capture.operation == note.operation
                    && capture.ciphertext.as_deref() == Some(note.ciphertext.as_str())
            })
        } else {
            false
        };
        let changed = self.cache(item, revision, note, key)?;
        if confirmed {
            self.remove_capture(item)?;
        }
        Ok(changed || confirmed)
    }

    pub(super) fn cache(
        &self,
        item: Uuid,
        revision: u64,
        note: Option<EncryptedNote>,
        key: &Key,
    ) -> io::Result<bool> {
        let dir = self.notes_dir();
        if read_json::<CachedNote>(&dir, item)?.is_some_and(|saved| saved.revision >= revision) {
            return Ok(false);
        }
        if let Some(note) = &note {
            note.open(self.project, item, key)?;
        }
        write_json(&dir, item, &CachedNote { revision, note })?;
        Ok(true)
    }

    pub(super) fn note(&self, item: Uuid, key: &Key) -> io::Result<Option<Record>> {
        if let Some(capture) = read_json::<Capture>(&self.queue_dir(), item)? {
            return Ok(Some(capture.record));
        }
        self.cached(item, key)
    }

    fn cached(&self, item: Uuid, key: &Key) -> io::Result<Option<Record>> {
        read_json::<CachedNote>(&self.notes_dir(), item)?
            .and_then(|cached| cached.note)
            .map(|note| note.open(self.project, item, key))
            .transpose()
    }

    pub(super) fn notes(&self, key: &Key) -> io::Result<Vec<NoteSummary>> {
        let mut notes = BTreeMap::new();
        // Read queue first. ACK handling saves the cache before removing the queue entry.
        let queue = self.queue_dir();
        for item in ids(&queue, false)? {
            if let Some(capture) = read_json::<Capture>(&queue, item)? {
                let state = if capture.conflict {
                    "conflict"
                } else {
                    "queued"
                };
                notes.insert(
                    item,
                    NoteSummary {
                        item,
                        path: capture.record.path,
                        state,
                    },
                );
            }
        }
        for item in ids(&self.notes_dir(), false)? {
            if !notes.contains_key(&item) {
                if let Some(note) = self.cached(item, key)? {
                    notes.insert(
                        item,
                        NoteSummary {
                            item,
                            path: note.path,
                            state: "synced",
                        },
                    );
                }
            }
        }
        let mut notes: Vec<_> = notes.into_values().collect();
        notes.sort_unstable_by(|a, b| a.path.cmp(&b.path).then(a.item.cmp(&b.item)));
        Ok(notes)
    }
}

pub(super) fn note_revision(value: &Value) -> io::Result<u64> {
    let revision = counter(value.as_str().unwrap_or_default())?;
    if revision == 0 {
        return Err(invalid("Invalid synced note revision"));
    }
    Ok(revision)
}

fn ids(dir: &Path, directories: bool) -> io::Result<Vec<Uuid>> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error),
    };
    let mut result = Vec::new();
    for entry in entries {
        let entry = entry?;
        let kind = entry.file_type()?;
        if if directories {
            kind.is_dir()
        } else {
            kind.is_file()
        } {
            if let Ok(id) = Uuid::parse_str(&entry.file_name().to_string_lossy()) {
                result.push(id);
            }
        }
    }
    result.sort_unstable();
    Ok(result)
}

fn read_json<T: DeserializeOwned>(dir: &Path, item: Uuid) -> io::Result<Option<T>> {
    match fs::File::open(dir.join(item.to_string())) {
        Ok(file) => Ok(Some(serde_json::from_reader(BufReader::new(file))?)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

fn write_json(dir: &Path, item: Uuid, value: &impl Serialize) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    let mut temp = tempfile::NamedTempFile::new_in(dir)?;
    serde_json::to_writer(&mut temp, value)?;
    temp.as_file().sync_all()?;
    temp.persist(dir.join(item.to_string()))?;
    sync_dir(dir)?;
    sync_dir(dir.parent().expect("project storage has a parent"))
}

fn sync_dir(dir: &Path) -> io::Result<()> {
    #[cfg(target_os = "android")]
    fs::File::open(dir)?.sync_all()?;
    #[cfg(not(target_os = "android"))]
    let _ = dir;
    Ok(())
}

fn invalid(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use zeroize::Zeroizing;

    #[test]
    fn capture_reopens_and_acknowledgment_survives_pull_replay() {
        let account = tempfile::tempdir().unwrap();
        let project = Uuid::new_v4();
        let key = Zeroizing::new([7; 32]);
        let store = Store::new(account.path(), project);
        store.initialize().unwrap();
        let item = store
            .capture("# First / idea\n\nExact bytes.\r\n".into())
            .unwrap();
        let store = Store::new(account.path(), project);
        let (queued_item, mut queued) = store.next_capture().unwrap().unwrap();
        assert_eq!(item, queued_item);
        assert_eq!(
            queued.record.path,
            format!("Inbox/First   idea ({item}).md")
        );
        let sealed = STANDARD.encode(
            note_context(project, item, queued.operation)
                .encrypt(&key, &queued.record.encode().unwrap())
                .unwrap(),
        );
        queued.ciphertext = Some(sealed.clone());
        store.save_capture(item, &queued).unwrap();
        let store = Store::new(account.path(), project);
        let (_, retry) = store.next_capture().unwrap().unwrap();
        assert_eq!(retry.operation, queued.operation);
        assert_eq!(retry.ciphertext, queued.ciphertext);
        let row = json!({"kind": "note", "item_id": item, "operation_id": queued.operation,
            "revision": "1", "ciphertext": sealed});
        assert!(store.apply(row.clone(), &key).unwrap());
        assert!(store.next_capture().unwrap().is_none());
        assert_eq!(store.note(item, &key).unwrap(), Some(queued.record));
        assert!(!store.apply(row.clone(), &key).unwrap());
        assert!(store
            .apply(
                json!({"kind": "note", "item_id": item,
            "revision": "2", "ciphertext": null}),
                &key
            )
            .unwrap());
        assert!(!store.apply(row, &key).unwrap());
        assert_eq!(store.note(item, &key).unwrap(), None);
        assert!(Store::new(account.path(), Uuid::new_v4())
            .notes(&key)
            .unwrap()
            .is_empty());
    }
}
