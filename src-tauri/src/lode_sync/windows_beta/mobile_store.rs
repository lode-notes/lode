//! Mobile keeps server ciphertext by item ID and queues explicit note saves.

use super::{
    crypto::{mobile_queue, Content, Key},
    pull::counter,
    record::{FileKind, Record, MAX_NOTE},
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
#[cfg(mobile)]
use std::sync::Mutex;
use std::{
    collections::BTreeSet,
    fs,
    io::{self, BufReader},
    path::{Path, PathBuf},
};
use uuid::Uuid;
use zeroize::Zeroizing;

const MAX_CIPHERTEXT: usize = 512 * 1024;
// Local saves and network acknowledgments share the queue. Never hold this
// lock across a network request.
#[cfg(mobile)]
static STORAGE: Mutex<()> = Mutex::new(());

#[cfg(mobile)]
pub(super) fn lock() -> io::Result<std::sync::MutexGuard<'static, ()>> {
    STORAGE
        .lock()
        .map_err(|_| io::Error::other("Could not lock Sync storage."))
}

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

    fn editable(&self, project: Uuid, item: Uuid, key: &Key) -> io::Result<EditableNote> {
        Ok(EditableNote {
            operation: self.operation,
            record: self.open(project, item, key)?,
        })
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
    #[serde(default)]
    pub(super) base_revision: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    conflict_source: Option<Uuid>,
    #[serde(default)]
    next: Option<Edit>,
}

#[derive(Deserialize, Serialize)]
struct Edit {
    operation: Uuid,
    record: Record,
}

#[derive(Deserialize, Serialize)]
#[serde(untagged)]
enum SavedChange {
    Sealed { sealed: String },
    Legacy(Capture),
}

#[derive(Serialize)]
pub(super) struct EditableNote {
    #[serde(flatten)]
    record: Record,
    operation: Uuid,
}

#[derive(Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub(super) enum ConflictSource {
    Downloaded { note: EditableNote },
    Deleted,
    Unavailable,
}

impl Capture {
    fn new(operation: Uuid, record: Record, base_revision: u64) -> Self {
        Self {
            operation,
            record,
            ciphertext: None,
            conflict: false,
            base_revision,
            conflict_source: None,
            next: None,
        }
    }

    fn latest(&self) -> (Uuid, &Record) {
        self.next
            .as_ref()
            .map_or((self.operation, &self.record), |next| {
                (next.operation, &next.record)
            })
    }
}

#[derive(Serialize)]
pub(super) struct NoteSummary {
    item: Uuid,
    path: String,
    state: &'static str,
}

pub(super) struct Store<'a> {
    pub(super) dir: PathBuf,
    pub(super) project: Uuid,
    key: &'a Key,
}

impl<'a> Store<'a> {
    pub(super) fn new(account: &Path, project: Uuid, key: &'a Key) -> Self {
        Self {
            dir: account.join(project.to_string()),
            project,
            key,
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
        let capture = Capture::new(
            Uuid::new_v4(),
            Record {
                path: format!("Inbox/{title} ({item}).md"),
                text: Some(text),
            },
            0,
        );
        self.save_capture(item, &capture)?;
        Ok(item)
    }

    fn save_capture(&self, item: Uuid, capture: &Capture) -> io::Result<()> {
        let body = Zeroizing::new(serde_json::to_vec(capture)?);
        let sealed =
            mobile_queue::encode(self.key, self.project, item, &body).map_err(io::Error::other)?;
        write_json(
            &self.queue_dir(),
            item,
            &SavedChange::Sealed {
                sealed: STANDARD.encode(sealed),
            },
        )
    }

    fn remove_capture(&self, item: Uuid) -> io::Result<()> {
        let dir = self.queue_dir();
        fs::remove_file(dir.join(item.to_string()))?;
        sync_dir(&dir)
    }

    fn queued(&self, item: Uuid) -> io::Result<Option<Capture>> {
        match read_json(&self.queue_dir(), item)? {
            Some(SavedChange::Sealed { sealed }) => {
                let bytes = STANDARD.decode(sealed).map_err(io::Error::other)?;
                let body = mobile_queue::decode(self.key, self.project, item, &bytes)
                    .map_err(io::Error::other)?;
                Ok(Some(serde_json::from_slice(&body)?))
            }
            Some(SavedChange::Legacy(capture)) => Ok(Some(capture)),
            None => Ok(None),
        }
    }

    pub(super) fn save_edit(
        &self,
        item: Uuid,
        operation: Uuid,
        path: String,
        text: String,
    ) -> io::Result<bool> {
        if text.len() > MAX_NOTE || !super::record::path_ok(&path, FileKind::Note) {
            return Err(invalid(
                "Enter a note of up to 360 KiB of Markdown with a valid path.",
            ));
        }
        let next_operation = Uuid::new_v4();
        let record = Record {
            path,
            text: Some(text),
        };
        if let Some(mut queued) = self.queued(item)? {
            let (current, saved) = queued.latest();
            if !queued.conflict && current == operation && saved.path == record.path {
                queued.next = Some(Edit {
                    operation: next_operation,
                    record,
                });
                self.save_capture(item, &queued)?;
                return Ok(false);
            }
        } else if let Some(cached) = read_json::<CachedNote>(&self.notes_dir(), item)? {
            if let Some(note) = cached.note.filter(|note| note.operation == operation) {
                if note.open(self.project, item, self.key)?.path == record.path {
                    self.save_capture(
                        item,
                        &Capture::new(next_operation, record, cached.revision),
                    )?;
                    return Ok(false);
                }
            }
        }
        // The editor's base changed while it was open. Save the draft under a
        // separate ID so it cannot overwrite or resurrect the original note.
        let mut recovery = Capture::new(next_operation, record, 0);
        recovery.conflict = true;
        recovery.conflict_source = Some(item);
        self.save_capture(Uuid::new_v4(), &recovery)?;
        Ok(true)
    }

    pub(super) fn recover_to_inbox(&self, item: Uuid, operation: Uuid) -> io::Result<()> {
        let copy = self.saved_conflict(item, operation)?;
        // Use a stable copy ID so an interruption between writing the copy and
        // removing the conflict cannot create duplicates.
        let copy_id = operation;
        if self.queued(copy_id)?.is_none()
            && read_json::<CachedNote>(&self.notes_dir(), copy_id)?.is_none()
        {
            let record = Record {
                path: format!("Inbox/Sync conflict ({copy_id}).md"),
                text: copy.latest().1.text.clone(),
            };
            self.save_capture(copy_id, &Capture::new(Uuid::new_v4(), record, 0))?;
        }
        self.remove_capture(item)
    }

    fn saved_conflict(&self, item: Uuid, operation: Uuid) -> io::Result<Capture> {
        self.queued(item)?
            .filter(|queued| queued.conflict && queued.latest().0 == operation)
            .ok_or_else(|| invalid("Reopen the saved conflict to continue."))
    }

    pub(super) fn conflict_source(
        &self,
        item: Uuid,
        operation: Uuid,
    ) -> io::Result<ConflictSource> {
        let draft = self.saved_conflict(item, operation)?;
        // Older conflicts with a saved base used the original item ID. A
        // detached legacy draft has no reliable link, even if paths match.
        let Some(source) = draft
            .conflict_source
            .or_else(|| (draft.base_revision != 0).then_some(item))
        else {
            return Ok(ConflictSource::Unavailable);
        };
        let Some(cached) = read_json::<CachedNote>(&self.notes_dir(), source)? else {
            return Ok(ConflictSource::Unavailable);
        };
        match cached.note {
            Some(note) => Ok(ConflictSource::Downloaded {
                note: note.editable(self.project, source, self.key)?,
            }),
            None => Ok(ConflictSource::Deleted),
        }
    }

    pub(super) fn seal_capture(
        &self,
        item: Uuid,
        operation: Uuid,
        ciphertext: String,
    ) -> io::Result<()> {
        let mut current = self
            .queued(item)?
            .filter(|queued| queued.operation == operation)
            .ok_or_else(|| invalid("The saved change was replaced before upload."))?;
        current.ciphertext = Some(ciphertext);
        self.save_capture(item, &current)
    }

    pub(super) fn conflict(&self, item: Uuid, operation: Uuid) -> io::Result<()> {
        if let Some(mut current) = self
            .queued(item)?
            .filter(|queued| queued.operation == operation)
        {
            current.conflict = true;
            current.conflict_source = Some(item);
            self.save_capture(item, &current)?;
        }
        Ok(())
    }

    pub(super) fn acknowledge(
        &self,
        item: Uuid,
        revision: u64,
        operation: Uuid,
    ) -> io::Result<bool> {
        let Some(current) = self
            .queued(item)?
            .filter(|queued| queued.operation == operation)
        else {
            return Ok(false);
        };
        if let Some(next) = current.next {
            self.save_capture(item, &Capture::new(next.operation, next.record, revision))?;
        } else {
            self.remove_capture(item)?;
        }
        Ok(true)
    }

    pub(super) fn next_capture(&self) -> io::Result<Option<(Uuid, Capture)>> {
        let dir = self.queue_dir();
        for item in ids(&dir, false)? {
            if let Some(capture) = self.queued(item)?.filter(|c| !c.conflict) {
                return Ok(Some((item, capture)));
            }
        }
        Ok(None)
    }

    pub(super) fn apply(&self, row: Value) -> io::Result<bool> {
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
            self.queued(item)?.is_some_and(|capture| {
                capture.operation == note.operation
                    && capture.ciphertext.as_deref() == Some(note.ciphertext.as_str())
            })
        } else {
            false
        };
        let changed = self.cache(item, revision, note)?;
        if confirmed {
            let operation = serde_json::from_value(row["operation_id"].clone())?;
            self.acknowledge(item, revision, operation)?;
        }
        Ok(changed || confirmed)
    }

    pub(super) fn cache(
        &self,
        item: Uuid,
        revision: u64,
        note: Option<EncryptedNote>,
    ) -> io::Result<bool> {
        let dir = self.notes_dir();
        if read_json::<CachedNote>(&dir, item)?.is_some_and(|saved| saved.revision >= revision) {
            return Ok(false);
        }
        if let Some(note) = &note {
            note.open(self.project, item, self.key)?;
        }
        write_json(&dir, item, &CachedNote { revision, note })?;
        Ok(true)
    }

    pub(super) fn note(&self, item: Uuid, conflict: bool) -> io::Result<Option<EditableNote>> {
        if let Some(capture) = self.queued(item)? {
            if capture.conflict == conflict {
                let (operation, record) = capture.latest();
                return Ok(Some(EditableNote {
                    operation,
                    record: record.clone(),
                }));
            }
        }
        if conflict {
            Ok(None)
        } else {
            self.cached(item)
        }
    }

    fn cached(&self, item: Uuid) -> io::Result<Option<EditableNote>> {
        read_json::<CachedNote>(&self.notes_dir(), item)?
            .and_then(|cached| cached.note)
            .map(|note| note.editable(self.project, item, self.key))
            .transpose()
    }

    pub(super) fn notes(&self) -> io::Result<Vec<NoteSummary>> {
        let mut notes = Vec::new();
        let mut pending = BTreeSet::new();
        // Read queue first. ACK handling saves the cache before removing the queue entry.
        let queue = self.queue_dir();
        for item in ids(&queue, false)? {
            if let Some(capture) = self.queued(item)? {
                let state = if capture.conflict {
                    "conflict"
                } else {
                    pending.insert(item);
                    "queued"
                };
                notes.push(NoteSummary {
                    item,
                    path: capture.latest().1.path.clone(),
                    state,
                });
            }
        }
        for item in ids(&self.notes_dir(), false)? {
            if !pending.contains(&item) {
                if let Some(note) = self.cached(item)? {
                    notes.push(NoteSummary {
                        item,
                        path: note.record.path,
                        state: "synced",
                    });
                }
            }
        }
        notes.sort_unstable_by(|a, b| {
            a.path
                .cmp(&b.path)
                .then(a.item.cmp(&b.item))
                .then(a.state.cmp(b.state))
        });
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
    #[cfg(target_os = "ios")]
    rustix::fs::fsync(fs::File::open(dir)?)?;
    #[cfg(all(unix, not(target_os = "ios")))]
    fs::File::open(dir)?.sync_all()?;
    #[cfg(not(unix))]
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
        let store = Store::new(account.path(), project, &key);
        store.initialize().unwrap();
        let item = store
            .capture("# First / idea\n\nExact bytes.\r\n".into())
            .unwrap();
        let store = Store::new(account.path(), project, &key);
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
        let store = Store::new(account.path(), project, &key);
        let (_, retry) = store.next_capture().unwrap().unwrap();
        assert_eq!(retry.operation, queued.operation);
        assert_eq!(retry.ciphertext, queued.ciphertext);
        let row = json!({"kind": "note", "item_id": item, "operation_id": queued.operation,
            "revision": "1", "ciphertext": sealed});
        assert!(store.apply(row.clone()).unwrap());
        assert!(store.next_capture().unwrap().is_none());
        assert_eq!(
            store.note(item, false).unwrap().unwrap().record,
            queued.record
        );
        assert!(!store.apply(row.clone()).unwrap());
        assert!(store
            .apply(json!({"kind": "note", "item_id": item,
            "revision": "2", "ciphertext": null}),)
            .unwrap());
        assert!(!store.apply(row).unwrap());
        assert!(store.note(item, false).unwrap().is_none());
        assert!(Store::new(account.path(), Uuid::new_v4(), &key)
            .notes()
            .unwrap()
            .is_empty());
    }

    fn row(
        store: &Store<'_>,
        item: Uuid,
        operation: Uuid,
        revision: u64,
        path: &str,
        text: &str,
    ) -> Value {
        let record = Record {
            path: path.into(),
            text: Some(text.into()),
        };
        let ciphertext = note_context(store.project, item, operation)
            .encrypt(store.key, &record.encode().unwrap())
            .unwrap();
        json!({ "kind": "note", "item_id": item, "operation_id": operation,
            "revision": revision.to_string(), "ciphertext": STANDARD.encode(ciphertext) })
    }

    #[test]
    fn mobile_edit_retains_item_and_promotes_latest_save_after_lost_ack() {
        let account = tempfile::tempdir().unwrap();
        let project = Uuid::new_v4();
        let item = Uuid::new_v4();
        let key = Zeroizing::new([7; 32]);
        let store = Store::new(account.path(), project, &key);
        store.initialize().unwrap();
        assert_eq!(Store::projects(account.path()).unwrap(), [project]);
        let base = Uuid::new_v4();
        store
            .apply(row(&store, item, base, 3, "Plan.md", "Desktop original"))
            .unwrap();
        assert!(!store
            .save_edit(item, base, "Plan.md".into(), "Phone first".into())
            .unwrap());
        let (queued_item, first) = store.next_capture().unwrap().unwrap();
        assert_eq!((queued_item, first.base_revision), (item, 3));
        let first_row = row(&store, item, first.operation, 5, "Plan.md", "Phone first");
        let ciphertext = first_row["ciphertext"].as_str().unwrap();
        store
            .seal_capture(item, first.operation, ciphertext.into())
            .unwrap();
        assert!(!store
            .save_edit(
                item,
                first.operation,
                "Plan.md".into(),
                "Phone newest\r\n".into()
            )
            .unwrap());

        let store = Store::new(account.path(), project, &key);
        let (_, retry) = store.next_capture().unwrap().unwrap();
        assert_eq!(retry.operation, first.operation);
        assert_eq!(retry.ciphertext.as_deref(), Some(ciphertext));
        assert!(store.apply(first_row.clone()).unwrap());
        assert!(!store.apply(first_row).unwrap());
        let (queued, next) = store.next_capture().unwrap().unwrap();
        assert_eq!((queued, next.base_revision), (item, 5));
        assert_ne!(next.operation, first.operation);
        assert_eq!(next.record.text.as_deref(), Some("Phone newest\r\n"));
        let persisted = fs::read_to_string(store.queue_dir().join(item.to_string())).unwrap();
        assert!(!persisted.contains("Phone newest"));
        assert!(!persisted.contains("Plan.md"));
    }

    #[test]
    fn mobile_conflict_preserves_peer_and_local_versions() {
        let account = tempfile::tempdir().unwrap();
        let project = Uuid::new_v4();
        let item = Uuid::new_v4();
        let key = Zeroizing::new([9; 32]);
        let store = Store::new(account.path(), project, &key);
        store.initialize().unwrap();
        let base = Uuid::new_v4();
        store
            .apply(row(&store, item, base, 1, "Plan.md", "Original"))
            .unwrap();
        store
            .save_edit(item, base, "Plan.md".into(), "Saved on phone".into())
            .unwrap();
        let (_, pending) = store.next_capture().unwrap().unwrap();
        let remote = Uuid::new_v4();
        store
            .apply(row(&store, item, remote, 2, "Renamed.md", "Desktop change"))
            .unwrap();
        store.conflict(item, pending.operation).unwrap();
        let store = Store::new(account.path(), project, &key);
        assert_eq!(store.notes().unwrap().len(), 2);
        assert!(store.next_capture().unwrap().is_none());
        assert_eq!(
            store
                .note(item, true)
                .unwrap()
                .unwrap()
                .record
                .text
                .as_deref(),
            Some("Saved on phone")
        );
        assert_eq!(
            store
                .note(item, false)
                .unwrap()
                .unwrap()
                .record
                .text
                .as_deref(),
            Some("Desktop change")
        );
        assert!(matches!(
            store.conflict_source(item, pending.operation).unwrap(),
            ConflictSource::Downloaded { note }
                if note.operation == remote && note.record.path == "Renamed.md"
                    && note.record.text.as_deref() == Some("Desktop change")
        ));
        assert!(store.conflict_source(item, base).is_err());
        store
            .apply(json!({ "kind": "note", "item_id": item, "revision": "3", "ciphertext": null }))
            .unwrap();
        assert!(store.note(item, false).unwrap().is_none());
        assert!(matches!(
            store.conflict_source(item, pending.operation).unwrap(),
            ConflictSource::Deleted
        ));
        store.recover_to_inbox(item, pending.operation).unwrap();
        let (copy_item, copy) = store.next_capture().unwrap().unwrap();
        assert_ne!(item, copy_item);
        assert_eq!(copy.base_revision, 0);
        assert_eq!(copy.record.text.as_deref(), Some("Saved on phone"));
        assert!(copy.record.path.starts_with("Inbox/"));
        assert!(store.note(item, true).unwrap().is_none());
        assert!(store
            .save_edit(item, remote, "Plan.md".into(), "An open draft".into())
            .unwrap());
        let conflict = store
            .notes()
            .unwrap()
            .into_iter()
            .find(|note| note.state == "conflict")
            .unwrap();
        assert_ne!(conflict.item, item);
        let store = Store::new(account.path(), project, &key);
        let draft = store.note(conflict.item, true).unwrap().unwrap();
        assert_eq!(draft.record.text.as_deref(), Some("An open draft"));
        assert!(matches!(
            store
                .conflict_source(conflict.item, draft.operation)
                .unwrap(),
            ConflictSource::Deleted
        ));
        store
            .apply(row(
                &store,
                item,
                Uuid::new_v4(),
                4,
                "Restored.md",
                "Restored",
            ))
            .unwrap();
        assert!(matches!(
            store.conflict_source(conflict.item, draft.operation).unwrap(),
            ConflictSource::Downloaded { note } if note.record.path == "Restored.md"
        ));
    }

    #[test]
    fn legacy_conflict_comparison_requires_a_known_item() {
        let account = tempfile::tempdir().unwrap();
        let key = Zeroizing::new([7; 32]);
        let store = Store::new(account.path(), Uuid::new_v4(), &key);
        store.initialize().unwrap();
        let item = Uuid::new_v4();
        store
            .apply(row(&store, item, Uuid::new_v4(), 2, "Plan.md", "Peer"))
            .unwrap();
        let record = Record {
            path: "Plan.md".into(),
            text: Some("Draft".into()),
        };
        let mut linked = Capture::new(Uuid::new_v4(), record.clone(), 1);
        linked.conflict = true;
        store.save_capture(item, &linked).unwrap();
        assert!(matches!(
            store.conflict_source(item, linked.operation).unwrap(),
            ConflictSource::Downloaded { note } if note.record.text.as_deref() == Some("Peer")
        ));

        let id = Uuid::new_v4();
        let mut detached = Capture::new(Uuid::new_v4(), record, 0);
        detached.conflict = true;
        store.save_capture(id, &detached).unwrap();
        assert!(matches!(
            store.conflict_source(id, detached.operation).unwrap(),
            ConflictSource::Unavailable
        ));
    }

    #[test]
    fn legacy_capture_keeps_its_operation_and_uses_encryption_on_next_write() {
        let account = tempfile::tempdir().unwrap();
        let key = Zeroizing::new([7; 32]);
        let store = Store::new(account.path(), Uuid::new_v4(), &key);
        let item = Uuid::new_v4();
        let operation = Uuid::new_v4();
        write_json(&store.queue_dir(), item, &json!({
            "operation": operation, "record": { "path": "Inbox/Old.md", "text": "Saved earlier" },
            "ciphertext": null, "conflict": false
        })).unwrap();
        let (_, before) = store.next_capture().unwrap().unwrap();
        assert_eq!((before.operation, before.base_revision), (operation, 0));
        store
            .seal_capture(item, operation, "example".into())
            .unwrap();
        let sealed = fs::read(store.queue_dir().join(item.to_string())).unwrap();
        assert!(!String::from_utf8_lossy(&sealed).contains("Saved earlier"));
        fs::write(store.queue_dir().join(Uuid::new_v4().to_string()), sealed).unwrap();
        assert!(store.notes().is_err());
    }
}
