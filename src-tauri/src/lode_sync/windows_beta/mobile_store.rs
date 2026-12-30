//! Mobile keeps server ciphertext by item ID and queues explicit note saves.

use super::{
    attachment::{self, Blob, Metadata, PLAINTEXT_LIMIT},
    crypto::{mobile_queue, Content, Key},
    pull::counter,
    record::{path_key, FileKind, Record, MAX_NOTE},
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Value};
#[cfg(mobile)]
use std::sync::Mutex;
#[cfg(mobile)]
use super::attachment_upload::{AttachmentEdit, Transfer, Upload, TRANSFER_FILE};
use std::{
    collections::BTreeSet,
    fs,
    io::{self, BufReader, Read, Write},
    path::{Path, PathBuf},
};
use uuid::Uuid;
use zeroize::Zeroizing;

#[path = "mobile_folders.rs"]
mod folders;
#[cfg(mobile)]
pub(super) use folders::context as folder_context;
#[path = "mobile_batch.rs"]
mod batch;
#[cfg(mobile)]
pub(crate) use batch::BatchInput;

const MAX_CIPHERTEXT: usize = 512 * 1024;
const QUOTA_RETRY_MS: u64 = 30_000;

pub(super) fn upload_time() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

#[cfg(mobile)]
pub(super) fn quota_retry_at() -> u64 {
    upload_time() + QUOTA_RETRY_MS
}

fn next_ready_upload<T>(
    dir: &Path,
    now: u64,
    mut read: impl FnMut(Uuid) -> io::Result<Option<(T, Option<u64>)>>,
) -> io::Result<(Option<T>, bool)> {
    let mut quota_blocked = false;
    let mut retry = None;
    for item in ids(dir, false)? {
        let Some((pending, retry_at)) = read(item)? else { continue };
        let Some(at) = retry_at else {
            // Let fresh writes through even if earlier failures are ready to retry.
            return Ok((Some(pending), quota_blocked));
        };
        if (1..=QUOTA_RETRY_MS).contains(&at.saturating_sub(now)) {
            quota_blocked = true;
        } else if retry.as_ref().is_none_or(|(_, oldest)| at < *oldest) {
            retry = Some((pending, at));
        }
    }
    Ok((retry.map(|(pending, _)| pending), quota_blocked))
}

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
    pub(super) fn open(&self, project: Uuid, item: Uuid, key: &Key) -> io::Result<Record> {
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
    pub(super) delete: bool,
    #[serde(default)]
    pub(super) base_revision: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    base: Option<Record>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    conflict_source: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    legacy_operation: Option<Uuid>,
    #[serde(default)]
    next: Option<Edit>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    quota_retry_at: Option<u64>,
}

#[derive(Deserialize, Serialize)]
struct Edit {
    operation: Uuid,
    record: Record,
    #[serde(default)]
    delete: bool,
}

#[path = "mobile_conflicts.rs"]
mod conflicts;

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
            delete: false,
            base_revision,
            base: None,
            conflict_source: None,
            legacy_operation: None,
            next: None,
            quota_retry_at: None,
        }
    }

    fn latest(&self) -> (Uuid, &Record) {
        self.next
            .as_ref()
            .map_or((self.operation, &self.record), |next| {
                (next.operation, &next.record)
            })
    }

    fn deleted(&self) -> bool {
        self.next.as_ref().map_or(self.delete, |next| next.delete)
    }
}

#[derive(Serialize)]
pub(super) struct NoteSummary {
    item: Uuid,
    path: String,
    state: &'static str,
    #[serde(rename = "conflictSource", skip_serializing_if = "Option::is_none")]
    conflict_source: Option<Uuid>,
}

pub(super) struct Store<'a> {
    pub(super) dir: PathBuf,
    pub(super) project: Uuid,
    key: &'a Key,
}

#[cfg(mobile)]
#[derive(Deserialize, Serialize)]
pub(super) struct QueuedAttachmentEdit {
    pub(super) item: Uuid,
    pub(super) base: u64,
    pub(super) path: Option<String>,
    pub(super) sealed_request: Option<AttachmentEdit>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) quota_retry_at: Option<u64>,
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

    #[cfg(mobile)]
    pub(super) fn last_sync(account: &Path, project: Uuid) -> io::Result<Option<u64>> {
        read_json(&account.join(project.to_string()).join("activity"), Uuid::nil())
    }

    #[cfg(mobile)]
    pub(super) fn record_sync(&self, now: u64) -> io::Result<()> {
        let dir = self.dir.join("activity");
        let previous: Option<u64> = read_json(&dir, Uuid::nil())?;
        if previous.is_none_or(|last| now.saturating_sub(last) >= 60_000 || last > now) {
            write_json(&dir, Uuid::nil(), &now)?;
        }
        Ok(())
    }

    #[cfg(any(mobile, test))]
    pub(super) fn cloud_note_revision(&self, item: Uuid) -> io::Result<u64> {
        read_json::<CachedNote>(&self.notes_dir(), item)?.map(|cached| cached.revision)
            .ok_or_else(|| invalid("This note has no synced versions on this device yet."))
    }

    #[cfg(mobile)]
    pub(super) fn verification_index(&self) -> io::Result<std::collections::BTreeMap<Uuid, u64>> {
        #[derive(Deserialize)]
        struct Version {
            revision: String,
        }
        let mut index = std::collections::BTreeMap::new();
        let notes = self.notes_dir();
        for item in ids(&notes, false)? {
            if let Some(note) = read_json::<CachedNote>(&notes, item)? {
                index.insert(item, note.revision);
            }
        }
        for directory in [self.folder_dir(), self.attachments_dir()] {
            for item in ids(&directory, false)? {
                if let Some(row) = read_json::<Version>(&directory, item)? {
                    index.insert(item, counter(&row.revision)?);
                }
            }
        }
        Ok(index)
    }

    #[cfg(any(mobile, test))]
    pub(super) fn restore_note_text(&self, item: Uuid, expected: u64, text: String) -> io::Result<()> {
        if self.queued(item)?.is_some() || self.cloud_note_revision(item)? != expected {
            return Err(invalid("Sync your latest changes and reopen version history before restoring."));
        }
        let mut current = self.cached(item)?.ok_or_else(|| invalid("The current note was deleted."))?;
        if current.record.text.as_ref() != Some(&text) {
            current.record.text = Some(text);
            self.update(item, current.operation, current.record, false, false)?;
        }
        Ok(())
    }

    #[cfg(target_os = "android")]
    pub(super) fn has_pending_writes(account: &Path, project: Uuid) -> io::Result<bool> {
        let dir = account.join(project.to_string());
        Ok(!ids(&dir.join("queue"), false)?.is_empty()
            || dir.join("batch-pending").try_exists()?
            || !ids(&dir.join("folder-queue"), false)?.is_empty()
            || !ids(&dir.join("attachment-edits"), false)?.is_empty()
            || dir.join("attachment-draft").try_exists()?
            || dir.join("attachment-stage").join(Uuid::nil().to_string()).try_exists()?)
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
        self.write_capture(&self.queue_dir(), item, capture)
    }

    fn write_capture(&self, dir: &Path, item: Uuid, capture: &Capture) -> io::Result<()> {
        let body = Zeroizing::new(serde_json::to_vec(capture)?);
        let sealed =
            mobile_queue::encode(self.key, self.project, item, &body).map_err(io::Error::other)?;
        write_json(
            dir,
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
        self.read_capture(&self.queue_dir(), item)
    }

    fn read_capture(&self, dir: &Path, item: Uuid) -> io::Result<Option<Capture>> {
        match read_json(dir, item)? {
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

    #[cfg(test)]
    fn save_edit(
        &self,
        item: Uuid,
        operation: Uuid,
        path: String,
        text: String,
    ) -> io::Result<bool> {
        self.save_edit_from(item, operation, path, text, None)
    }

    pub(super) fn save_edit_from(
        &self,
        item: Uuid,
        operation: Uuid,
        path: String,
        text: String,
        original: Option<String>,
    ) -> io::Result<bool> {
        if text.len() > MAX_NOTE || !super::record::legacy_record_path_ok(&path, FileKind::Note) {
            return Err(invalid(
                "Enter a note of up to 360 KiB of Markdown with a valid path.",
            ));
        }
        super::record::validate_project_settings(&path, text.as_bytes())?;
        let record = Record {
            path,
            text: Some(text),
        };
        if let Some(original) = original.filter(|text| text.len() <= MAX_NOTE) {
            if let Some(latest) = self.note(item, false)?.filter(|note| note.operation != operation) {
                let base = Record { path: record.path.clone(), text: Some(original) };
                if let Some(merged) = super::merge::notes(&base, &record, &latest.record) {
                    if merged == latest.record {
                        return Ok(false);
                    }
                    return self.update(item, latest.operation, merged, false, true);
                }
            }
        }
        self.update(item, operation, record, false, true)
    }

    pub(super) fn create_note(&self, item: Uuid, path: String, text: String) -> io::Result<()> {
        if !super::record::path_ok(&path, FileKind::Note) || text.len() > MAX_NOTE {
            return Err(invalid(
                "Choose a portable Markdown path with at most 255 UTF-8 bytes per name and enter up to 360 KiB of text.",
            ));
        }
        super::record::validate_project_settings(&path, text.as_bytes())?;
        if self.queued(item)?.is_some()
            || read_json::<CachedNote>(&self.notes_dir(), item)?.is_some()
        {
            return Ok(());
        }
        self.check_file_destination(item, &path)?;
        self.save_capture(
            item,
            &Capture::new(
                Uuid::new_v4(),
                Record {
                    path,
                    text: Some(text),
                },
                0,
            ),
        )
    }

    fn check_file_destination(&self, item: Uuid, path: &str) -> io::Result<()> {
        let normalized = path_key(path);
        let below = |path: &str, parent: &str| path.strip_prefix(parent).is_some_and(|tail| tail.starts_with('/'));
        let overlaps = |other: &str| {
            let other = path_key(other);
            other == normalized || below(&other, &normalized) || below(&normalized, &other)
        };
        if self.folders()?.iter().any(|folder| {
            let folder = path_key(folder);
            folder == normalized || below(&folder, &normalized)
        }) || self.attachments()?.iter().any(|entry| {
            entry["item"] != json!(item) && entry["path"].as_str().is_some_and(overlaps)
        })
        {
            return Err(invalid("A synced attachment or folder already uses that path."));
        }
        if self
            .notes()?
            .iter()
            .any(|note| note.item != item && overlaps(&note.path))
        {
            return Err(invalid("A synced note already uses that name."));
        }
        for pending in ids(&self.queue_dir(), false)? {
            if pending != item
                && self.queued(pending)?.is_some_and(|change| {
                    !change.conflict && overlaps(&change.record.path)
                })
            {
                return Err(invalid("That name is waiting to sync. Choose a different name or try again after syncing."));
            }
        }
        Ok(())
    }

    pub(super) fn rename_note(&self, item: Uuid, operation: Uuid, path: String) -> io::Result<()> {
        if !super::record::path_ok(&path, FileKind::Note) {
            return Err(invalid(super::record::PORTABLE_NAME_ERROR));
        }
        if self
            .note(item, false)?
            .is_some_and(|note| note.record.path == path)
        {
            return Ok(());
        }
        let mut note = self.current_note(item, operation)?;
        self.check_file_destination(item, &path)?;
        note.record.path = path;
        self.update(item, operation, note.record, false, false)?;
        Ok(())
    }

    pub(super) fn delete_note(&self, item: Uuid, operation: Uuid) -> io::Result<()> {
        if self.note(item, false)?.is_none() {
            return Ok(());
        }
        let note = self.current_note(item, operation)?;
        self.update(item, operation, note.record, true, false)?;
        Ok(())
    }

    fn current_note(&self, item: Uuid, operation: Uuid) -> io::Result<EditableNote> {
        self.note(item, false)?
            .filter(|note| note.operation == operation)
            .ok_or_else(|| invalid("This note changed on another device. Reopen it and try again."))
    }

    fn update(
        &self,
        item: Uuid,
        operation: Uuid,
        record: Record,
        delete: bool,
        preserve_edit: bool,
    ) -> io::Result<bool> {
        self.detach_conflict(item)?;
        let next_operation = Uuid::new_v4();
        if let Some(mut queued) = self.queued(item)? {
            let (current, saved) = queued.latest();
            if !queued.conflict
                && !queued.deleted()
                && current == operation
                && (!preserve_edit || saved.path == record.path)
            {
                queued.next = Some(Edit {
                    operation: next_operation,
                    record,
                    delete,
                });
                self.save_capture(item, &queued)?;
                return Ok(false);
            }
        } else if let Some(cached) = read_json::<CachedNote>(&self.notes_dir(), item)? {
            if let Some(note) = cached.note.filter(|note| note.operation == operation) {
                let base = note.open(self.project, item, self.key)?;
                if !preserve_edit || base.path == record.path {
                    let mut change = Capture::new(next_operation, record, cached.revision);
                    change.delete = delete;
                    change.base = Some(base);
                    self.save_capture(item, &change)?;
                    return Ok(false);
                }
            }
        }
        if !preserve_edit {
            return Err(invalid(
                "This note changed on another device. Reopen it and try again.",
            ));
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
        self.recover(
            item,
            operation,
            &copy,
            format!("Inbox/Sync conflict ({operation}).md"),
        )
    }

    pub(super) fn recover_conflicts(&self) -> io::Result<bool> {
        let mut changed = false;
        for item in ids(&self.queue_dir(), false)? {
            let Some(copy) = self.queued(item)?.filter(|queued| queued.conflict) else {
                continue;
            };
            let (operation, record) = copy.latest();
            if let Some(source) = copy.source(item).filter(|_| self.reviewable_conflict(&copy)) {
                let already_recovered = self.queued(operation)?.is_some_and(|note| !note.conflict)
                    || self.cached(operation)?.is_some();
                if self.cached(source)?.is_some() && !already_recovered {
                    continue;
                }
            }
            let path = conflicts::recovered_path(record, operation);
            self.recover(item, operation, &copy, path)?;
            changed = true;
        }
        Ok(changed)
    }

    fn recover(&self, item: Uuid, operation: Uuid, copy: &Capture, path: String) -> io::Result<()> {
        // Commit the recovery copy before removing the original queue record.
        let copy_id = operation;
        if item == copy_id || (self.queued(copy_id)?.is_none()
            && read_json::<CachedNote>(&self.notes_dir(), copy_id)?.is_none())
        {
            let record = Record {
                path,
                text: copy.latest().1.text.clone(),
            };
            self.save_capture(copy_id, &Capture::new(Uuid::new_v4(), record, 0))?;
        }
        if item == copy_id {
            return Ok(());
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
        let Some(source) = draft.source(item) else {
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

    pub(super) fn reconcile(&self, item: Uuid, operation: Uuid) -> io::Result<()> {
        let Some(current) = self.queued(item)?.filter(|change| change.operation == operation) else {
            return Ok(());
        };
        let cached = read_json::<CachedNote>(&self.notes_dir(), item)?;
        if let Some(cached) = cached.filter(|cached| cached.revision > current.base_revision) {
            if let Some(note) = cached.note.filter(|_| !current.deleted()) {
                let remote = note.open(self.project, item, self.key)?;
                if current.legacy_operation == Some(note.operation) {
                    let mut rebased = Capture::new(Uuid::new_v4(), current.latest().1.clone(), cached.revision);
                    rebased.base = Some(remote);
                    return self.save_capture(item, &rebased);
                }
                if let Some(merged) = current.base.as_ref()
                    .and_then(|base| super::merge::notes(base, current.latest().1, &remote))
                {
                    if merged == remote {
                        return self.remove_capture(item);
                    }
                    // The old request hit a confirmed conflict. Rebase the
                    // latest local edit with a fresh ID and preserve exact retries.
                    let mut rebased = Capture::new(Uuid::new_v4(), merged, cached.revision);
                    rebased.base = Some(remote);
                    return self.save_capture(item, &rebased);
                }
            }
        }
        self.conflict(item, operation)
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
            let mut promoted = Capture::new(next.operation, next.record, revision);
            promoted.delete = next.delete;
            promoted.base = (!current.delete).then_some(current.record);
            self.save_capture(item, &promoted)?;
        } else {
            self.remove_capture(item)?;
        }
        Ok(true)
    }

    #[cfg(test)]
    fn next_capture(&self) -> io::Result<Option<(Uuid, Capture)>> {
        Ok(self.ready_capture(upload_time())?.0)
    }

    pub(super) fn ready_capture(&self, now: u64) -> io::Result<(Option<(Uuid, Capture)>, bool)> {
        next_ready_upload(&self.queue_dir(), now, |item| {
            let Some(mut capture) = self.queued(item)?.filter(|capture| !capture.conflict) else {
                return Ok(None);
            };
            if !capture.delete && !super::record::path_ok(&capture.record.path, FileKind::Note) {
                let Some(next) = capture.next.take().filter(|next| {
                    next.delete || super::record::path_ok(&next.record.path, FileKind::Note)
                }) else {
                    return Ok(None);
                };
                capture.legacy_operation = capture.ciphertext.as_ref().map(|_| capture.operation);
                capture.operation = next.operation;
                capture.record = next.record;
                capture.delete = next.delete;
                capture.ciphertext = None;
                capture.quota_retry_at = None;
                self.save_capture(item, &capture)?;
            }
            let retry_at = capture.quota_retry_at;
            Ok(Some(((item, capture), retry_at)))
        })
    }

    pub(super) fn defer_capture(&self, item: Uuid, operation: Uuid, retry_at: u64) -> io::Result<()> {
        if let Some(mut capture) = self.queued(item)?.filter(|capture| capture.operation == operation) {
            capture.quota_retry_at = Some(retry_at);
            self.save_capture(item, &capture)?;
        }
        Ok(())
    }

    pub(super) fn apply(&self, row: Value) -> io::Result<bool> {
        if row["kind"] == "attachment" {
            return self.apply_attachment(row);
        }
        if row["kind"] == "folder" {
            return self.apply_folder(row);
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
        let deleted_by = if note.is_none() {
            row["operation_id"]
                .as_str()
                .and_then(|id| Uuid::parse_str(id).ok())
        } else {
            None
        };
        let confirmed = self.queued(item)?.is_some_and(|capture| match &note {
            Some(note) => {
                capture.operation == note.operation
                    && capture.ciphertext.as_deref() == Some(note.ciphertext.as_str())
            }
            None => capture.delete && Some(capture.operation) == deleted_by,
        });
        let changed = self.cache(item, revision, note)?;
        if confirmed {
            let operation = serde_json::from_value(row["operation_id"].clone())?;
            self.acknowledge(item, revision, operation)?;
        }
        Ok(changed || confirmed)
    }

    fn attachments_dir(&self) -> PathBuf {
        self.dir.join("attachments")
    }

    fn attachment_draft_path(&self) -> PathBuf {
        self.dir.join("attachment-draft")
    }

    fn attachment_stage_dir(&self) -> PathBuf {
        self.dir.join("attachment-stage")
    }

    pub(super) fn attachment_pending(&self) -> io::Result<bool> {
        Ok(self.attachment_draft_path().try_exists()?
            || self.attachment_stage_dir().join(Uuid::nil().to_string()).try_exists()?)
    }

    #[cfg(any(mobile, test))]
    pub(super) fn local_change_count(&self) -> io::Result<usize> {
        // Count items with local changes, including deletions and saved conflicts
        // that don't appear in the normal file list.
        Ok(ids(&self.queue_dir(), false)?.len()
            + ids(&self.folder_queue(), false)?.len()
            + ids(&self.attachment_edits(), false)?.len()
            + usize::from(self.attachment_pending()?))
    }

    #[cfg(mobile)]
    pub(super) fn queued_edit_paths(&self) -> io::Result<BTreeSet<String>> {
        let mut paths = self.queued_folder_paths()?;
        for item in ids(&self.queue_dir(), false)? {
            if let Some(change) = self.queued(item)? {
                paths.insert(change.latest().1.path.clone());
            }
        }
        for item in ids(&self.attachment_edits(), false)? {
            let Some(edit) = self.read_attachment_edit(item)? else { continue };
            if let Some(path) = edit.path {
                paths.insert(path);
            } else if let Some(row) = read_json::<Value>(&self.attachments_dir(), item)? {
                if let Some((metadata, _)) = Metadata::from_row(self.project, item, &row, self.key).map_err(io::Error::other)? {
                    paths.insert(metadata.path);
                }
            }
        }
        paths.extend(self.queued_attachment_path()?);
        Ok(paths)
    }

    pub(super) fn queue_attachment(&self, folder: &str, name: &str, base64: &str, replacement: Option<(Uuid, u64)>) -> io::Result<String> {
        if name.contains('/') || !attachment::has_supported_extension(name) {
            return Err(invalid("Choose a supported image, PDF, audio, or video file."));
        }
        if self.attachment_pending()? {
            return Err(invalid("An attachment is already waiting to sync from this device."));
        }
        let (item, revision, path) = if let Some((item, revision)) = replacement {
            #[cfg(mobile)]
            if self.read_attachment_edit(item)?.is_some() {
                return Err(invalid("Wait for the queued attachment change to sync first."));
            }
            let (_, metadata, _) = self.attachment(item, revision)?;
            (item, revision, metadata.path)
        } else {
            let item = Uuid::new_v4();
            (item, 0, format!("{folder}/{item}/{name}"))
        };
        if !super::record::relative_path_ok(&path) || base64.len() > PLAINTEXT_LIMIT.div_ceil(3) * 4 {
            return Err(invalid("Choose a valid path and an attachment within the 25 MiB sync limit."));
        }
        let bytes = Zeroizing::new(STANDARD.decode(base64).map_err(io::Error::other)?);
        if bytes.len() > PLAINTEXT_LIMIT {
            return Err(invalid("This file exceeds the 25 MiB encrypted attachment limit."));
        }
        self.write_attachment_draft(item, revision, &path, &bytes)?;
        Ok(path)
    }

    fn write_attachment_draft(&self, item: Uuid, revision: u64, path: &str, bytes: &[u8]) -> io::Result<()> {
        let mut data = Zeroizing::new(Vec::with_capacity(9 + path.len() + 1 + bytes.len()));
        data.push(0); // No legacy path can start with a NUL.
        data.extend_from_slice(&revision.to_be_bytes());
        data.extend_from_slice(path.as_bytes());
        data.push(0);
        data.extend_from_slice(bytes);
        let sealed = mobile_queue::encode(self.key, self.project, item, &data).map_err(io::Error::other)?;
        let mut temporary = tempfile::NamedTempFile::new_in(&self.dir)?;
        temporary.write_all(item.as_bytes())?;
        temporary.write_all(&sealed)?;
        temporary.as_file().sync_all()?;
        temporary.persist(self.attachment_draft_path()).map_err(|err| err.error)?;
        sync_dir(&self.dir)
    }

    pub(super) fn attachment_draft(&self) -> io::Result<Option<(Uuid, u64, Metadata, Zeroizing<Vec<u8>>)>> {
        let saved = match fs::read(self.attachment_draft_path()) {
            Ok(saved) => saved,
            Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(err) => return Err(err),
        };
        let (id, sealed) = saved.split_first_chunk::<16>().ok_or_else(|| invalid("Invalid queued attachment"))?;
        let item = Uuid::from_bytes(*id);
        let data = mobile_queue::decode(self.key, self.project, item, sealed).map_err(io::Error::other)?;
        let (revision, data) = if let Some(data) = data.strip_prefix(&[0]) {
            let (revision, rest) = data.split_first_chunk().ok_or_else(|| invalid("Invalid queued attachment revision"))?;
            (u64::from_be_bytes(*revision), rest)
        } else {
            (0, data.as_slice())
        };
        let split = data.iter().position(|byte| *byte == 0).ok_or_else(|| invalid("Invalid queued attachment path"))?;
        let path = std::str::from_utf8(&data[..split]).map_err(io::Error::other)?.to_owned();
        let bytes = Zeroizing::new(data[split + 1..].to_vec());
        if !super::record::legacy_path_ok(&path) || bytes.len() > PLAINTEXT_LIMIT {
            return Err(invalid("Invalid queued attachment"));
        }
        let metadata = Metadata { version: 1, path, plaintext_bytes: bytes.len() as u64, sha256: super::record::digest(&bytes) };
        Ok(Some((item, revision, metadata, bytes)))
    }

    #[cfg(any(mobile, test))]
    fn attachment_edits(&self) -> PathBuf { self.dir.join("attachment-edits") }

    #[cfg(mobile)]
    pub(super) fn save_attachment_edit(&self, edit: &QueuedAttachmentEdit) -> io::Result<()> {
        let source = Zeroizing::new(serde_json::to_vec(edit)?);
        let sealed = mobile_queue::encode(self.key, self.project, edit.item, &source).map_err(io::Error::other)?;
        write_json(&self.attachment_edits(), edit.item, &STANDARD.encode(sealed))
    }

    #[cfg(mobile)]
    fn read_attachment_edit(&self, item: Uuid) -> io::Result<Option<QueuedAttachmentEdit>> {
        let Some(saved) = read_json::<String>(&self.attachment_edits(), item)? else { return Ok(None); };
        let bytes = STANDARD.decode(saved).map_err(io::Error::other)?;
        let source = mobile_queue::decode(self.key, self.project, item, &bytes).map_err(io::Error::other)?;
        let edit: QueuedAttachmentEdit = serde_json::from_slice(&source)?;
        if edit.item != item { return Err(invalid("Invalid queued attachment edit")); }
        Ok(Some(edit))
    }

    #[cfg(mobile)]
    pub(super) fn queue_attachment_edit(&self, item: Uuid, base: u64, path: Option<String>) -> io::Result<()> {
        if self.attachment_pending()? || self.read_attachment_edit(item)?.is_some_and(|edit| {
            edit.path.as_ref().is_none_or(|path| super::record::relative_path_ok(path))
        }) {
            return Err(invalid("Wait for the queued attachment change to sync first."));
        }
        let (_, metadata, _) = self.attachment(item, base)?;
        if let Some(path) = &path {
            if path == &metadata.path { return Ok(()); }
            if !super::record::relative_path_ok(path) || !attachment::has_supported_extension(path) {
                return Err(invalid("Choose a valid attachment path with a supported extension."));
            }
            let old_extension = std::path::Path::new(&metadata.path).extension().and_then(|ext| ext.to_str());
            let new_extension = std::path::Path::new(path).extension().and_then(|ext| ext.to_str());
            if !old_extension.zip(new_extension).is_some_and(|(a, b)| a.eq_ignore_ascii_case(b)) {
                return Err(invalid("Keep the current file extension when renaming an attachment."));
            }
            self.check_file_destination(item, path)?;
        }
        self.save_attachment_edit(&QueuedAttachmentEdit {
            item, base, path, sealed_request: None, quota_retry_at: None,
        })
    }

    #[cfg(mobile)]
    pub(super) fn ready_attachment_edit(&self, now: u64) -> io::Result<(Option<QueuedAttachmentEdit>, bool)> {
        next_ready_upload(&self.attachment_edits(), now, |item| {
            Ok(self.read_attachment_edit(item)?.filter(|edit| {
                edit.path.as_ref().is_none_or(|path| super::record::relative_path_ok(path))
            }).map(|edit| {
                let retry_at = edit.quota_retry_at;
                (edit, retry_at)
            }))
        })
    }

    #[cfg(mobile)]
    pub(super) fn clear_attachment_edit(&self, item: Uuid) -> io::Result<()> {
        let dir = self.attachment_edits();
        fs::remove_file(dir.join(item.to_string()))?;
        sync_dir(&dir)
    }

    #[cfg(mobile)]
    pub(super) fn staged_attachment(&self) -> io::Result<Option<Upload>> {
        read_json(&self.attachment_stage_dir(), Uuid::nil())
    }

    #[cfg(mobile)]
    pub(super) fn attachment_transfer(&self) -> PathBuf {
        self.dir.join(TRANSFER_FILE)
    }

    #[cfg(mobile)]
    pub(super) fn queued_attachment_path(&self) -> io::Result<Option<String>> {
        let path = if let Some(upload) = self.staged_attachment()? {
            upload.metadata(self.key).map_err(io::Error::other)?.0.path
        } else if let Some((_, _, metadata, _)) = self.attachment_draft()? {
            metadata.path
        } else {
            return Ok(None);
        };
        Ok(Some(path))
    }

    #[cfg(mobile)]
    pub(super) fn rename_attachment_draft(&self, path: &str) -> io::Result<()> {
        if !super::record::relative_path_ok(path) || !attachment::has_supported_extension(path) {
            return Err(invalid(super::record::PORTABLE_NAME_ERROR));
        }
        if self.queued_attachment_path()?.and_then(|path| super::record::recover_path(&path, true)).is_none() {
            return Err(invalid("This attachment no longer needs a shorter name."));
        }
        let staged = self.staged_attachment()?;
        let (item, base, old, bytes) = if let Some((item, base, metadata, bytes)) = self.attachment_draft()? {
            (item, base, metadata.path, bytes)
        } else {
            let (item, old, bytes) = self.export_queued_attachment()?
                .ok_or_else(|| invalid("The queued attachment is no longer available."))?;
            (item, staged.as_ref().unwrap().base, old, bytes)
        };
        let extension = |value: &str| value.rsplit_once('.').map(|(_, ext)| ext.to_ascii_lowercase());
        if extension(&old) != extension(path) {
            return Err(invalid("Keep the current file extension when renaming an attachment."));
        }
        self.check_file_destination(item, path)?;
        let base = if let Some(upload) = staged {
            match read_json::<Value>(&self.attachments_dir(), item)? {
                Some(row) if row["operation_id"] == json!(upload.operation) => note_revision(&row["revision"])?,
                _ => base,
            }
        } else {
            base
        };
        self.write_attachment_draft(item, base, path, &bytes)?;
        self.clear_staged_attachment()
    }

    #[cfg(mobile)]
    pub(super) fn export_queued_attachment(
        &self,
    ) -> io::Result<Option<(Uuid, String, Zeroizing<Vec<u8>>)>> {
        if let Some((item, _, metadata, bytes)) = self.attachment_draft()? {
            return Ok(Some((item, metadata.path, bytes)));
        }
        // A restart during upload cleanup can leave just the staged request.
        let Some(upload) = self.staged_attachment()? else {
            return Ok(None);
        };
        if upload.project != self.project || upload.approved_under.is_some() {
            return Err(invalid("Invalid mobile attachment queue binding."));
        }
        let (metadata, blob) = upload.metadata(self.key).map_err(io::Error::other)?;
        let ciphertext = STANDARD
            .decode(&upload.ciphertext)
            .map_err(io::Error::other)?;
        let bytes = blob
            .verify(self.key, &ciphertext)
            .map_err(io::Error::other)?;
        Ok(Some((upload.item, metadata.path, bytes)))
    }

    #[cfg(mobile)]
    pub(super) fn stage_attachment(&self, upload: &Upload) -> io::Result<()> {
        Transfer::clear(&self.attachment_transfer())?;
        write_json(&self.attachment_stage_dir(), Uuid::nil(), upload)
    }

    pub(super) fn clear_attachment_draft(&self) -> io::Result<()> {
        match fs::remove_file(self.attachment_draft_path()) {
            Ok(()) => sync_dir(&self.dir),
            Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(err) => Err(err),
        }
    }

    #[cfg(mobile)]
    pub(super) fn clear_staged_attachment(&self) -> io::Result<()> {
        Transfer::clear(&self.attachment_transfer())?;
        let dir = self.attachment_stage_dir();
        match fs::remove_file(dir.join(Uuid::nil().to_string())) {
            Ok(()) => sync_dir(&dir),
            Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(err) => Err(err),
        }
    }

    fn offline_attachment_dir(&self) -> PathBuf {
        self.dir.join("offline-attachments")
    }

    fn offline_attachment_file(&self, blob: &Blob) -> io::Result<Option<fs::File>> {
        let mut file = match fs::File::open(self.offline_attachment_dir().join(blob.item.to_string())) {
            Ok(file) => file,
            Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(err) => return Err(err),
        };
        let expected = blob.encrypted_len().map_err(invalid)?;
        let mut attachment = [0; 16];
        if file.metadata()?.len() != (attachment.len() + expected) as u64 {
            return Ok(None);
        }
        file.read_exact(&mut attachment)?;
        Ok((attachment == *blob.attachment.as_bytes()).then_some(file))
    }

    pub(super) fn read_offline_attachment(&self, blob: &Blob) -> io::Result<Option<Zeroizing<Vec<u8>>>> {
        let Some(file) = self.offline_attachment_file(blob)? else { return Ok(None) };
        let limit = blob.encrypted_len().map_err(invalid)?;
        let mut ciphertext = Vec::with_capacity(limit);
        file.take(limit as u64 + 1).read_to_end(&mut ciphertext)?;
        blob.verify(self.key, &ciphertext).map(Some).map_err(invalid)
    }

    pub(super) fn keep_attachment_offline(&self, blob: &Blob, ciphertext: &[u8]) -> io::Result<()> {
        blob.verify(self.key, ciphertext).map_err(invalid)?;
        let dir = self.offline_attachment_dir();
        fs::create_dir_all(&dir)?;
        let mut temporary = tempfile::NamedTempFile::new_in(&dir)?;
        temporary.write_all(blob.attachment.as_bytes())?;
        temporary.write_all(ciphertext)?;
        temporary.as_file().sync_all()?;
        temporary.persist(dir.join(blob.item.to_string()))?;
        sync_dir(&dir)?;
        sync_dir(&self.dir)
    }

    pub(super) fn remove_offline_attachment(&self, item: Uuid) -> io::Result<()> {
        let dir = self.offline_attachment_dir();
        match fs::remove_file(dir.join(item.to_string())) {
            Ok(()) => sync_dir(&dir),
            Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(err) => Err(err),
        }
    }

    fn apply_attachment(&self, row: Value) -> io::Result<bool> {
        let item: Uuid = serde_json::from_value(row["item_id"].clone())?;
        let revision = note_revision(&row["revision"])?;
        let dir = self.attachments_dir();
        let previous = read_json::<Value>(&dir, item)?;
        if previous.as_ref().is_some_and(|saved| {
            note_revision(&saved["revision"]).is_ok_and(|previous| previous >= revision)
        }) {
            return Ok(false);
        }
        Metadata::from_row(self.project, item, &row, self.key).map_err(io::Error::other)?;
        write_json(&dir, item, &row)?;
        // A move can reuse the same blob. A replacement or deletion must not
        // show the previous bytes as available for the new revision.
        if previous.is_some_and(|saved| saved["attachment_id"] != row["attachment_id"]) {
            let _ = self.remove_offline_attachment(item);
        }
        Ok(true)
    }

    pub(super) fn attachments(&self) -> io::Result<Vec<Value>> {
        let dir = self.attachments_dir();
        let mut entries = Vec::new();
        for item in ids(&dir, false)? {
            let Some(row) = read_json::<Value>(&dir, item)? else {
                continue;
            };
            if let Some((meta, blob)) =
                Metadata::from_row(self.project, item, &row, self.key).map_err(io::Error::other)?
            {
                #[cfg(mobile)]
                let queued = self.read_attachment_edit(item)?.filter(|edit| {
                    note_revision(&row["revision"]).ok() == Some(edit.base)
                });
                #[cfg(mobile)]
                let (path, pending) = match queued {
                    Some(edit) if edit.path.as_ref().is_some_and(|path| !super::record::relative_path_ok(path)) => {
                        (edit.path.unwrap(), false)
                    }
                    Some(edit) => match edit.path { Some(path) => (path, true), None => continue },
                    None => (meta.path, false),
                };
                #[cfg(not(mobile))]
                let (path, pending) = (meta.path, false);
                if super::record::legacy_path_ok(&path) {
                    let available_offline = self.offline_attachment_file(&blob).is_ok_and(|file| file.is_some());
                    entries.push(json!({
                        "item": item, "path": path, "bytes": meta.plaintext_bytes,
                        "revision": row["revision"], "pending": pending, "availableOffline": available_offline,
                    }));
                }
            }
        }
        entries.sort_unstable_by(|a, b| {
            a["path"]
                .as_str()
                .cmp(&b["path"].as_str())
                .then(a["item"].as_str().cmp(&b["item"].as_str()))
        });
        Ok(entries)
    }

    pub(super) fn attachment(
        &self,
        item: Uuid,
        revision: u64,
    ) -> io::Result<(Value, Metadata, Blob)> {
        let unavailable = || invalid("This attachment changed. Refresh the project and try again.");
        let row = read_json::<Value>(&self.attachments_dir(), item)?
            .filter(|row| note_revision(&row["revision"]).ok() == Some(revision))
            .ok_or_else(unavailable)?;
        let (meta, blob) = Metadata::from_row(self.project, item, &row, self.key)
            .map_err(io::Error::other)?
            .filter(|(meta, _)| super::record::legacy_path_ok(&meta.path))
            .ok_or_else(unavailable)?;
        Ok((row, meta, blob))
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
                if !conflict && capture.deleted() {
                    return Ok(None);
                }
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
                    if capture.deleted() {
                        continue;
                    }
                    "queued"
                };
                notes.push(NoteSummary {
                    item,
                    path: capture.latest().1.path.clone(),
                    state,
                    conflict_source: (capture.conflict && self.reviewable_conflict(&capture))
                        .then(|| capture.source(item)).flatten(),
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
                        conflict_source: None,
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

    #[cfg(any(mobile, test))]
    pub(super) fn export_notes(&self) -> io::Result<Vec<(Uuid, String, String)>> {
        let mut notes = Vec::new();
        let mut bytes = 0;
        let mut summaries = self.notes()?;
        // If paths collide, keep the current note at its original ZIP path.
        summaries.sort_by_key(|note| note.state == "conflict");
        for note in summaries {
            if let Some(current) = self.note(note.item, note.state == "conflict")? {
                let text = current.record.text.unwrap_or_default();
                bytes += text.len();
                if bytes > 64 * 1024 * 1024 || notes.len() == 20_000 {
                    return Err(invalid("The project exceeds the ZIP archive’s note limits."));
                }
                let path = if note.state == "conflict"
                    && current.record.path == super::record::PROJECT_SETTINGS_PATH
                {
                    format!("{} (sync conflict {}).md", super::record::PROJECT_SETTINGS_TITLE, current.operation)
                } else {
                    current.record.path
                };
                notes.push((note.item, path, text));
            }
        }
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

    #[test]
    fn quota_deferral_keeps_the_exact_note_and_releases_other_writes() {
        let account = tempfile::tempdir().unwrap();
        let key = Zeroizing::new([31; 32]);
        let project = Uuid::new_v4();
        let store = Store::new(account.path(), project, &key);
        let blocked = Uuid::from_u128(1);
        let smaller = Uuid::from_u128(2);
        let deleted = Uuid::from_u128(3);
        let now = 10_000;
        let retry_at = now + QUOTA_RETRY_MS;
        store.create_note(blocked, "Large.md".into(), "text".repeat(512)).unwrap();
        store.create_note(smaller, "Small.md".into(), "small".into()).unwrap();
        let deletion_base = Uuid::new_v4();
        let existing = Record { path: "Old.md".into(), text: Some("old".into()) };
        let existing_bytes = note_context(project, deleted, deletion_base)
            .encrypt(&key, &existing.encode().unwrap())
            .unwrap();
        store.cache(deleted, 3, Some(EncryptedNote {
            operation: deletion_base,
            ciphertext: STANDARD.encode(existing_bytes),
        })).unwrap();
        store.delete_note(deleted, deletion_base).unwrap();

        let (next, deferred) = store.ready_capture(now).unwrap();
        let (item, pending) = next.unwrap();
        assert_eq!(item, blocked);
        assert!(!deferred);
        let ciphertext = STANDARD.encode(note_context(project, item, pending.operation)
            .encrypt(&key, &pending.record.encode().unwrap()).unwrap());
        store.seal_capture(item, pending.operation, ciphertext.clone()).unwrap();
        store.defer_capture(item, pending.operation, retry_at).unwrap();

        // The queue order and the exact request survive a fresh Store.
        let reopened = Store::new(account.path(), project, &key);
        assert_eq!(reopened.ready_capture(retry_at).unwrap().0.unwrap().0, smaller);
        let (next, deferred) = reopened.ready_capture(now).unwrap();
        let (item, small) = next.unwrap();
        assert!(deferred);
        assert_eq!(item, smaller);
        reopened.acknowledge(item, 4, small.operation).unwrap();
        let (item, deletion) = reopened.ready_capture(now).unwrap().0.unwrap();
        assert_eq!(item, deleted);
        assert!(deletion.delete);
        reopened.acknowledge(item, 5, deletion.operation).unwrap();
        let (next, deferred) = reopened.ready_capture(now).unwrap();
        assert!(next.is_none());
        assert!(deferred);

        let (next, deferred) = reopened.ready_capture(retry_at).unwrap();
        let (item, retried) = next.unwrap();
        assert!(!deferred);
        assert_eq!(item, blocked);
        assert_eq!(retried.operation, pending.operation);
        assert_eq!(retried.ciphertext.as_deref(), Some(ciphertext.as_str()));
    }
    use serde_json::json;
    use zeroize::Zeroizing;

    #[test]
    fn restoring_note_text_keeps_the_current_path_and_rejects_pending_edits() {
        let account = tempfile::tempdir().unwrap();
        let key = Zeroizing::new([7; 32]);
        let (project, item, operation) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        let store = Store::new(account.path(), project, &key);
        store.initialize().unwrap();
        let record = Record { path: "Notes/Current name.md".into(), text: Some("Current text".into()) };
        let ciphertext = STANDARD.encode(note_context(project, item, operation).encrypt(&key, &record.encode().unwrap()).unwrap());
        store.cache(item, 3, Some(EncryptedNote { operation, ciphertext })).unwrap();
        assert!(store.restore_note_text(item, 2, "Older text".into()).is_err());
        assert!(store.next_capture().unwrap().is_none());
        store.restore_note_text(item, 3, "Older text".into()).unwrap();
        assert!(store.restore_note_text(item, 3, "Other text".into()).is_err());
        let (_, queued) = store.next_capture().unwrap().unwrap();
        assert_eq!(queued.base_revision, 3);
        assert_eq!(queued.record.path, record.path);
        assert_eq!(queued.record.text.as_deref(), Some("Older text"));
    }

    #[test]
    fn mobile_attachment_draft_is_private_and_survives_restart() {
        let account = tempfile::tempdir().unwrap();
        let key = Zeroizing::new([7; 32]);
        let project = Uuid::new_v4();
        let store = Store::new(account.path(), project, &key);
        store.initialize().unwrap();
        let payload = b"sample PDF bytes\0\xff";
        let encoded = STANDARD.encode(payload);
        assert!(store.queue_attachment("../outside", "Private.pdf", &encoded, None).is_err());
        let path = store.queue_attachment("Notes", "Private.pdf", &encoded, None).unwrap();
        assert!(store.queue_attachment("Notes", "Extra.pdf", &encoded, None).is_err());
        let raw = fs::read(store.attachment_draft_path()).unwrap();
        assert!(!raw.windows("Private.pdf".len()).any(|part| part == b"Private.pdf"));
        assert!(!raw.windows(payload.len()).any(|part| part == payload));

        let reopened = Store::new(account.path(), project, &key);
        let (_, base, metadata, bytes) = reopened.attachment_draft().unwrap().unwrap();
        assert_eq!(base, 0);
        assert_eq!(bytes.as_slice(), payload);
        assert_eq!(metadata.path, path);
        assert_eq!(metadata.sha256, super::super::record::digest(payload));
        reopened.clear_attachment_draft().unwrap();
        assert!(reopened.attachment_draft().unwrap().is_none());
        assert_eq!(reopened.local_change_count().unwrap(), 0);
    }

    #[test]
    fn device_export_preserves_queued_edits_and_both_versions_of_a_conflict() {
        let account = tempfile::tempdir().unwrap();
        let key = Zeroizing::new([7; 32]);
        let store = Store::new(account.path(), Uuid::new_v4(), &key);
        store.initialize().unwrap();
        let (conflicted, edited, deleted, operation) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        for (item, path) in [
            (conflicted, "Plan.md"),
            (edited, "Queue.md"),
            (deleted, "Deleted.md"),
        ] {
            store
                .apply(row(&store, item, operation, 1, path, "Cloud text"))
                .unwrap();
        }
        store
            .save_edit(conflicted, operation, "Plan.md".into(), "Draft\r\n".into())
            .unwrap();
        let draft = store.note(conflicted, false).unwrap().unwrap();
        store.conflict(conflicted, draft.operation).unwrap();
        store
            .save_edit(edited, operation, "Queue.md".into(), "Queued edit".into())
            .unwrap();
        store.delete_note(deleted, operation).unwrap();

        assert_eq!(store.local_change_count().unwrap(), 3);
        assert_eq!(
            store.export_notes().unwrap(),
            [
                (conflicted, "Plan.md".into(), "Cloud text".into()),
                (edited, "Queue.md".into(), "Queued edit".into()),
                (conflicted, "Plan.md".into(), "Draft\r\n".into()),
            ]
        );
        assert!(store.note(conflicted, true).unwrap().is_some());
    }

    #[test]
    fn device_export_does_not_activate_a_conflicted_project_settings_draft() {
        let account = tempfile::tempdir().unwrap();
        let key = Zeroizing::new([7; 32]);
        let store = Store::new(account.path(), Uuid::new_v4(), &key);
        store.initialize().unwrap();
        let path = super::super::record::PROJECT_SETTINGS_PATH;
        let text = r#"{"format":"lode-project-settings","version":1,"settings":{"appearance":{"mode":"dark"}}}"#;
        assert!(store.save_edit(Uuid::new_v4(), Uuid::new_v4(), path.into(), text.into()).unwrap());
        let exported = store.export_notes().unwrap();
        assert_eq!(exported.len(), 1);
        assert!(exported[0].1.starts_with("Lode project settings (sync conflict "));
        assert_eq!(exported[0].2, text);
    }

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
    fn mobile_rebases_the_latest_queued_edit_after_a_conflict() {
        let account = tempfile::tempdir().unwrap();
        let project = Uuid::new_v4();
        let item = Uuid::new_v4();
        let key = Zeroizing::new([7; 32]);
        let store = Store::new(account.path(), project, &key);
        let base = Uuid::new_v4();
        store.apply(row(&store, item, base, 1, "Plan.md", "a\r\nb\r\nc\r\n")).unwrap();
        store.save_edit(item, base, "Plan.md".into(), "draft\r\nb\r\nc\r\n".into()).unwrap();
        let (_, first) = store.next_capture().unwrap().unwrap();
        store.save_edit(item, first.operation, "Plan.md".into(), "latest\r\nb\r\nc\r\n".into()).unwrap();
        let remote = row(&store, item, Uuid::new_v4(), 2, "Plan.md", "a\r\nb\r\npeer\r\n");
        store.apply(remote.clone()).unwrap();
        store.reconcile(item, first.operation).unwrap();

        let reopened = Store::new(account.path(), project, &key);
        assert!(!reopened.apply(remote).unwrap());
        reopened.reconcile(item, first.operation).unwrap();
        let (queued, merged) = reopened.next_capture().unwrap().unwrap();
        assert_eq!((queued, merged.base_revision), (item, 2));
        assert_ne!(merged.operation, first.operation);
        assert!(merged.ciphertext.is_none());
        assert_eq!(merged.record.text.as_deref(), Some("latest\r\nb\r\npeer\r\n"));
        assert!(!reopened.recover_conflicts().unwrap());
    }

    #[test]
    fn mobile_merges_an_edit_that_was_open_during_a_pull() {
        let account = tempfile::tempdir().unwrap();
        let item = Uuid::new_v4();
        let key = Zeroizing::new([7; 32]);
        let store = Store::new(account.path(), Uuid::new_v4(), &key);
        let opened = Uuid::new_v4();
        let base = "a\nb\nc";
        store.apply(row(&store, item, opened, 1, "Plan.md", base)).unwrap();
        store.apply(row(&store, item, Uuid::new_v4(), 2, "Plan.md", "a\nb\npeer")).unwrap();
        assert!(!store.save_edit_from(item, opened, "Plan.md".into(), "local\nb\nc".into(), Some(base.into())).unwrap());
        let (queued, merged) = store.next_capture().unwrap().unwrap();
        assert_eq!((queued, merged.base_revision), (item, 2));
        assert_eq!(merged.record.text.as_deref(), Some("local\nb\npeer"));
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
        store.reconcile(item, pending.operation).unwrap();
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
    fn rename_and_delete_survive_lost_acknowledgments_and_keep_the_item_id() {
        let account = tempfile::tempdir().unwrap();
        let key = Zeroizing::new([7; 32]);
        let item = Uuid::new_v4();
        let store = Store::new(account.path(), Uuid::new_v4(), &key);
        store.initialize().unwrap();
        store
            .create_note(item, "Plan.md".into(), "Draft".into())
            .unwrap();
        store
            .create_note(item, "Plan.md".into(), "Draft".into())
            .unwrap();
        assert!(store
            .create_note(Uuid::new_v4(), "plan.md".into(), "Duplicate".into())
            .is_err());
        let (_, created) = store.next_capture().unwrap().unwrap();
        store
            .rename_note(item, created.operation, "Notes/Trip.md".into())
            .unwrap();
        let renamed = store.note(item, false).unwrap().unwrap();
        assert_eq!(renamed.record.path, "Notes/Trip.md");
        assert!(store.delete_note(item, created.operation).is_err());
        store.acknowledge(item, 1, created.operation).unwrap();
        let (_, pending) = store.next_capture().unwrap().unwrap();
        assert_eq!(pending.operation, renamed.operation);
        assert_eq!(pending.base_revision, 1);
        store.delete_note(item, renamed.operation).unwrap();
        store.acknowledge(item, 2, renamed.operation).unwrap();
        let (_, deletion) = store.next_capture().unwrap().unwrap();
        assert!(deletion.delete);
        assert_eq!(deletion.base_revision, 2);
        assert!(store.notes().unwrap().is_empty());
        assert!(store
            .create_note(Uuid::new_v4(), "Notes/Trip.md".into(), "New".into())
            .is_err());
        let tombstone = json!({"kind":"note", "item_id":item, "revision":"3",
            "operation_id": deletion.operation, "ciphertext":null});
        let reopened = Store::new(account.path(), store.project, &key);
        assert!(reopened.apply(tombstone.clone()).unwrap());
        assert!(!reopened.apply(tombstone).unwrap());
        assert!(reopened.next_capture().unwrap().is_none());
        assert!(reopened.note(item, false).unwrap().is_none());
        reopened
            .create_note(Uuid::new_v4(), "Notes/Trip.md".into(), "New".into())
            .unwrap();
    }

    #[test]
    fn legacy_queued_note_stays_available_and_a_rename_releases_it() {
        let folder = tempfile::tempdir().unwrap();
        let key = Zeroizing::new([17; 32]);
        let store = Store::new(folder.path(), Uuid::new_v4(), &key);
        store.initialize().unwrap();
        let item = Uuid::new_v4();
        let operation = Uuid::new_v4();
        let path = format!("{}.md", "🙂".repeat(64));
        assert!(store.create_note(Uuid::new_v4(), path.clone(), "draft".into()).is_err());
        let accepted = row(&store, item, operation, 1, &path, "draft");
        let mut old = Capture::new(operation, Record { path, text: Some("draft".into()) }, 0);
        old.ciphertext = accepted["ciphertext"].as_str().map(str::to_owned);
        store.save_capture(item, &old).unwrap();
        assert!(store.next_capture().unwrap().is_none());
        assert_eq!(store.note(item, false).unwrap().unwrap().record.text.as_deref(), Some("draft"));
        store.rename_note(item, operation, "Shorter.md".into()).unwrap();
        let (queued_item, capture) = store.next_capture().unwrap().unwrap();
        assert_eq!(queued_item, item);
        assert_ne!(capture.operation, operation);
        assert_eq!(capture.record.path, "Shorter.md");
        assert_eq!(capture.record.text.as_deref(), Some("draft"));
        store.apply(accepted).unwrap();
        store.reconcile(item, capture.operation).unwrap();
        let (queued_item, rebased) = store.next_capture().unwrap().unwrap();
        assert_eq!(queued_item, item);
        assert_eq!(rebased.base_revision, 1);
        assert_eq!(rebased.record, capture.record);
    }

    #[test]
    fn note_conflicts_reject_a_new_revision_and_keep_discarded_text_in_trash() {
        let account = tempfile::tempdir().unwrap();
        let key = Zeroizing::new([48; 32]);
        let store = Store::new(account.path(), Uuid::new_v4(), &key);
        let item = Uuid::new_v4();
        let base = Uuid::new_v4();
        store.initialize().unwrap();
        store.apply(row(&store, item, base, 1, "Plan.md", "Base")).unwrap();
        store.save_edit(item, base, "Plan.md".into(), "Draft".into()).unwrap();
        let operation = store.note(item, false).unwrap().unwrap().operation;
        store.apply(row(&store, item, Uuid::new_v4(), 2, "Plan.md", "Peer")).unwrap();
        store.conflict(item, operation).unwrap();
        let review = store.note_conflicts(item).unwrap();
        store.apply(row(&store, item, Uuid::new_v4(), 3, "Renamed.md", "Newest")).unwrap();
        assert!(!store.resolve_conflicts(item, review["revision"].as_str().unwrap(), false, Some("Merged".into())).unwrap());
        assert!(store.conflict_trash().unwrap().is_empty());
        let new_review = store.note_conflicts(item).unwrap();
        assert_eq!(new_review["original"]["path"], "Renamed.md");
        assert!(store.resolve_conflicts(item, new_review["revision"].as_str().unwrap(), false, Some("Merged".into())).unwrap());
        assert!(store.note_conflicts(item).unwrap().is_null());
        assert_eq!(store.note(item, false).unwrap().unwrap().record.text.as_deref(), Some("Merged"));
        assert_eq!(store.queued(item).unwrap().unwrap().base_revision, 3);
        assert_eq!(store.conflict_trash().unwrap().len(), 2);
        store.restore_conflict_trash(operation, "Restored.md".into()).unwrap();
        assert_eq!(store.note(operation, false).unwrap().unwrap().record.text.as_deref(), Some("Draft"));
        assert_eq!(store.conflict_trash().unwrap().len(), 1);
    }

    #[test]
    fn recovery_keeps_latest_edit_and_resumes_between_copy_and_cleanup() {
        let account = tempfile::tempdir().unwrap();
        let key = Zeroizing::new([11; 32]);
        let project = Uuid::new_v4();
        let item = Uuid::new_v4();
        let base = Uuid::new_v4();
        let store = Store::new(account.path(), project, &key);
        store.initialize().unwrap();
        store
            .apply(row(&store, item, base, 1, "Notes/Plan.md", "Base"))
            .unwrap();
        store
            .save_edit(item, base, "Notes/Plan.md".into(), "First".into())
            .unwrap();
        let first = store.note(item, false).unwrap().unwrap();
        store
            .save_edit(
                item,
                first.operation,
                "Notes/Plan.md".into(),
                "Newest".into(),
            )
            .unwrap();
        store
            .apply(row(
                &store,
                item,
                Uuid::new_v4(),
                2,
                "Notes/Peer.md",
                "Peer",
            ))
            .unwrap();
        store.conflict(item, first.operation).unwrap();
        let conflict = store.queued(item).unwrap().unwrap();
        let (copy, _) = conflict.latest();
        assert!(!store.recover_conflicts().unwrap());
        let review = store.note_conflicts(item).unwrap();
        assert_eq!(review["copies"][0]["text"], "Newest");
        assert!(store.resolve_conflicts(item, review["revision"].as_str().unwrap(), true, None).unwrap());
        // Recreate the interrupted state where the copy is durable and the original queue file remains.
        store.save_capture(item, &conflict).unwrap();
        let reopened = Store::new(account.path(), project, &key);
        assert!(reopened.recover_conflicts().unwrap());
        assert!(!reopened.recover_conflicts().unwrap());
        let notes = reopened.notes().unwrap();
        assert_eq!(notes.len(), 2);
        let recovered = reopened.note(copy, false).unwrap().unwrap();
        assert!(recovered.record.path.starts_with("Notes/Plan (Recovered "));
        assert_eq!(recovered.record.text.as_deref(), Some("Newest"));
        assert_eq!(
            reopened
                .note(item, false)
                .unwrap()
                .unwrap()
                .record
                .text
                .as_deref(),
            Some("Peer")
        );
    }

    #[test]
    fn mobile_attachment_index_keeps_revisions_and_tombstones() {
        let account = tempfile::tempdir().unwrap();
        let key = Zeroizing::new([4; 32]);
        let store = Store::new(account.path(), Uuid::new_v4(), &key);
        store.initialize().unwrap();
        let item = Uuid::new_v4();
        let operation = Uuid::new_v4();
        let attachment = Uuid::new_v4();
        let metadata = Metadata {
            version: 1,
            path: "Images/Picture.png".into(),
            plaintext_bytes: 3,
            sha256: super::super::record::digest(b"abc"),
        };
        let context = |operation| Content::Record {
            project: store.project,
            item,
            operation,
            attachment: Some(attachment),
            kind: super::super::crypto::Kind::Attachment,
        };
        let ciphertext = STANDARD.encode(
            context(operation)
                .encrypt(&key, &serde_json::to_vec(&metadata).unwrap())
                .unwrap(),
        );
        let row = json!({"kind":"attachment", "item_id":item, "revision":"5", "operation_id":operation, "attachment_id":attachment, "ciphertext":ciphertext});
        assert!(store.apply(row.clone()).unwrap());
        assert_eq!(
            store.attachments().unwrap()[0]["path"],
            "Images/Picture.png"
        );
        assert_eq!(store.attachment(item, 5).unwrap().0, row);
        assert!(store.attachment(item, 4).is_err());
        assert_eq!(store.attachments().unwrap()[0]["availableOffline"], false);
        let (_, _, blob) = store.attachment(item, 5).unwrap();
        let sealed = Content::Blob { project: store.project, item, attachment }
            .encrypt(&key, b"abc").unwrap();
        assert!(store.keep_attachment_offline(&blob, b"damaged").is_err());
        store.keep_attachment_offline(&blob, &sealed).unwrap();
        let reopened = Store::new(account.path(), store.project, &key);
        assert_eq!(reopened.read_offline_attachment(&blob).unwrap().unwrap().as_slice(), b"abc");
        assert_eq!(reopened.attachments().unwrap()[0]["availableOffline"], true);
        assert_eq!(reopened.local_change_count().unwrap(), 0);
        let mut renamed_metadata = metadata;
        renamed_metadata.path = "Images/Renamed.png".into();
        let rename = Uuid::new_v4();
        let renamed_ciphertext = STANDARD.encode(context(rename).encrypt(&key, &serde_json::to_vec(&renamed_metadata).unwrap()).unwrap());
        let mut renamed = row.clone();
        renamed["revision"] = json!("6");
        renamed["operation_id"] = json!(rename);
        renamed["ciphertext"] = json!(renamed_ciphertext);
        assert!(reopened.apply(renamed).unwrap());
        assert_eq!(reopened.attachments().unwrap()[0]["availableOffline"], true);
        reopened.remove_offline_attachment(item).unwrap();
        assert_eq!(reopened.attachments().unwrap()[0]["availableOffline"], false);
        reopened.keep_attachment_offline(&blob, &sealed).unwrap();
        let replacement = STANDARD.encode(b"replacement");
        assert!(store.queue_attachment("Images", "Replacement.png", &replacement, Some((item, 4))).is_err());
        assert_eq!(store.queue_attachment("Images", "Replacement.png", &replacement, Some((item, 6))).unwrap(), renamed_metadata.path);
        let (queued, revision, metadata, bytes) = store.attachment_draft().unwrap().unwrap();
        assert_eq!((queued, revision), (item, 6));
        assert_eq!(metadata.path, "Images/Renamed.png");
        assert_eq!(bytes.as_slice(), b"replacement");
        assert_eq!(reopened.local_change_count().unwrap(), 1);
        let deleted = json!({"kind":"attachment", "item_id":item, "revision":"7", "operation_id":Uuid::new_v4(), "attachment_id":null, "ciphertext":null});
        assert!(store.apply(deleted).unwrap());
        assert!(store.read_offline_attachment(&blob).unwrap().is_none());
        assert!(!store.apply(row).unwrap());
        assert!(store.attachments().unwrap().is_empty());
        assert!(store.attachment(item, 5).is_err());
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
