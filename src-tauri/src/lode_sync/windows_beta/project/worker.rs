//! One durable journal per local binding. Local capture precedes network I/O.
//! The cursor may lag the journal, and replays are fenced by item revision.
use super::*;
use super::super::ApiError;
use crate::lode_sync::windows_beta::pull::{self, Checkpoint, Outcome};
use crate::lode_sync::windows_beta::record::{
    digest, legacy_path_ok, overlong_component, recover_path, FileKind, Record,
};
use std::{
    collections::{BTreeMap, HashMap},
    io,
};

#[cfg(test)]
pub(super) mod tests;
pub(super) mod vault;
mod downloads;
mod history;
mod note_moves;
mod uploads;
mod attachment_changes;
mod activity;
pub(super) use activity::{activity, note_conflicts, note_review};
pub(super) use attachment_changes::track_trash as track_attachment_trash;
pub(super) use attachment_changes::{resolve as resolve_attachment_review, reviews as attachment_reviews};
pub(super) use uploads::{
    attachment_upload_catalog, cancel_attachment_upload, queue_attachment, resume_attachment_upload,
};
pub(super) use history::{compare_history, history_items, history_page, restore_revision};
pub(super) use downloads::{download_attachment, known_cloud_attachments, list_attachments};
pub(super) use note_moves::track_note_move;
#[cfg(test)]
pub(super) use uploads::verify_upload as verify_attachment_upload;

impl Record {
    fn stamp(&self) -> Stamp {
        Stamp {
            path: self.path.clone(),
            hash: digest(self.text.as_deref().unwrap_or_default().as_bytes()),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
struct Stamp {
    path: String,
    hash: [u8; 32],
}

struct Observation {
    record: Record,
    identity: vault::Identity,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
struct Change {
    record: Option<Record>,
    path: String,
}

#[derive(Clone, Serialize, Deserialize)]
struct Claimed {
    operation: Uuid,
    base: u64,
    source: Change,
    ciphertext: Option<String>,
}

impl Claimed {
    fn body(&self, project: Uuid, id: Uuid, kind: FileKind) -> Value {
        let mut body = self.operation_body(id, kind);
        body["p_project_id"] = json!(project);
        body
    }

    fn operation_body(&self, id: Uuid, kind: FileKind) -> Value {
        json!({"p_item_id": id, "p_operation_id": self.operation,
            "p_base_revision": self.base.to_string(), "p_kind": kind, "p_ciphertext": self.ciphertext})
    }
}

const PUSH_BATCH_ITEMS: usize = 8;
const MAX_RECORD_BYTES: usize = 524_288;
const MAX_RECORD_BASE64: usize = MAX_RECORD_BYTES.div_ceil(3) * 4;
// Leave room for JSON metadata under the server's 2 MiB limit.
const PUSH_BATCH_CIPHERTEXT_BYTES: usize = 1536 * 1024;

struct Upload {
    id: Uuid,
    kind: FileKind,
    claim: Claimed,
}

fn matching_upload_replies(uploads: &[Upload], replies: &[Value]) -> bool {
    uploads.len() == replies.len() && uploads.iter().zip(replies).all(|(upload, reply)| {
        reply["operation_id"].as_str().and_then(|id| Uuid::parse_str(id).ok())
            == Some(upload.claim.operation)
    })
}

fn validate_claim(
    key: &crypto::Key,
    project: Uuid,
    id: Uuid,
    kind: FileKind,
    claim: &Claimed,
) -> std::result::Result<(), SendError> {
    match (&claim.source.record, &claim.ciphertext) {
        (Some(source), Some(encoded)) if source.path == claim.source.path => {
            if !vault::path_ok(&source.path, kind) {
                return Err(super::super::record::PORTABLE_NAME_ERROR.into());
            }
            if encoded.len() > MAX_RECORD_BASE64 {
                return Err("Invalid saved Lode Sync upload.".into());
            }
            let data = STANDARD.decode(encoded).map_err(io::Error::other).map_err(local_error)?;
            let context = crypto::Content::Record {
                project,
                item: id,
                operation: claim.operation,
                kind: kind.crypto(),
                attachment: None,
            };
            let decoded = context.decrypt(key, &data)?;
            if Record::decode(&decoded, kind).map_err(local_error)? != *source {
                return Err("The saved upload does not match its source bytes.".into());
            }
        }
        (None, None) => {}
        _ => return Err("Invalid saved Lode Sync upload.".into()),
    }
    Ok(())
}

fn upload_error_message(error: &ApiError) -> String {
    let message = error.message();
    match error {
        error if error.storage_quota_exceeded() => message,
        ApiError::Rejected(status, _) => format!("{message} (HTTP {})", status.as_u16()),
        ApiError::Invalid => "Lode Sync returned an invalid upload response.".into(),
        _ => message,
    }
}

fn upload_error(error: ApiError) -> SendError {
    if error.subscription_required() {
        SendError::WriteBlocked(error.message())
    } else {
        SendError::Failed(upload_error_message(&error))
    }
}

#[derive(Clone, Serialize, Deserialize)]
struct Item {
    kind: FileKind,
    revision: u64,
    // The last applied/acknowledged contents and their materialized local path.
    baseline: Option<Stamp>,
    identity: Option<vault::Identity>,
    // Pending holds the exact source bytes even if the disk file is no longer available.
    pending: Option<Change>,
    claimed: Option<Claimed>,
    #[serde(default)]
    due: u64,
    #[serde(default)]
    last_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    collision_path: Option<String>,
    #[serde(default)]
    collision_resolving: bool,
}

impl Item {
    fn capture_path(&self) -> Option<&str> {
        self.pending
            .as_ref()
            .map(|change| &change.path)
            .or_else(|| self.baseline.as_ref().map(|stamp| &stamp.path))
            .or_else(|| self.claimed_file_path())
            .map(String::as_str)
    }

    fn claimed_file_path(&self) -> Option<&String> {
        let source = &self.claimed.as_ref()?.source;
        source.record.as_ref().map(|_| &source.path)
    }

    fn unresolved_note_collision(&self) -> Option<(&str, &str)> {
        if self.kind != FileKind::Note || self.collision_resolving {
            return None;
        }
        Some((self.baseline.as_ref()?.path.as_str(), self.collision_path.as_deref()?))
    }
}

#[derive(Clone, Serialize, Deserialize)]
struct Apply {
    item: Uuid,
    revision: u64,
    kind: FileKind,
    retire: Option<Stamp>,
    write: Option<Record>,
    preserve: Vec<Record>,
    policy_paths: Vec<String>,
    #[serde(default)]
    last_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    merge_base: Option<Record>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    collision_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    copied_from: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    recovered_from: Option<String>,
}

impl Apply {
    fn paths(&self) -> impl Iterator<Item = &str> {
        self.policy_paths
            .iter()
            .map(String::as_str)
            .chain(self.preserve.iter().map(|record| record.path.as_str()))
    }
}

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
struct FileIssue {
    path: String,
    reason: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RenameIssue {
    path: String,
    kind: Kind,
    original_path: Option<String>,
}

impl FileIssue {
    fn new(path: &str, reason: impl ToString) -> Self {
        Self {
            path: path.into(),
            reason: reason.to_string(),
        }
    }
}

#[derive(Serialize, Deserialize)]
struct UploadFailure {
    issue: FileIssue,
    last_attempt: u64,
}

#[derive(Serialize, Deserialize)]
struct Journal {
    version: u8,
    project: Uuid,
    first_sent: Option<Uuid>,
    items: BTreeMap<Uuid, Item>,
    deferred: BTreeMap<Uuid, Value>,
    // Nonempty folders retired by incoming changes and scaffolding created for
    // child records are not new local folders to publish on the next scan.
    implicit_folders: HashSet<String>,
    #[serde(default)]
    retired_folders: BTreeMap<String, String>,
    #[serde(default)]
    initial_pull_finished: bool,
    #[serde(default)]
    attachment_changes: attachment_changes::State,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    note_reviews: BTreeMap<String, Option<String>>,
    #[serde(default)]
    note_reviews_indexed: bool,
    // Older journals recorded one interrupted application here.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    applying: Option<Apply>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pending_applies: BTreeMap<Uuid, Apply>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    download_failures: BTreeMap<Uuid, FileIssue>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    upload_failures: BTreeMap<Uuid, UploadFailure>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    recovered_names: BTreeMap<Uuid, String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    local_only: BTreeMap<String, String>,
}

struct Worker {
    root: PathBuf,
    path: PathBuf,
    journal: Journal,
    failed_uploads_this_round: HashSet<Uuid>,
}

#[derive(Default)]
struct Capture {
    blocked: HashSet<Uuid>,
    attachments: Vec<Entry>,
    missing_exclusion: bool,
    rename_paths: BTreeMap<String, Kind>,
}

#[derive(Debug)]
enum SendError {
    Failed(String),
    WriteBlocked(String),
    Journal(io::Error),
}

impl From<String> for SendError {
    fn from(message: String) -> Self {
        Self::Failed(message)
    }
}

impl From<&str> for SendError {
    fn from(message: &str) -> Self {
        Self::Failed(message.into())
    }
}

fn allow_pull(sent: std::result::Result<bool, SendError>, blocked: &mut Option<String>) -> Result<bool> {
    match sent {
        Ok(sent) => Ok(sent),
        Err(SendError::Journal(error)) => Err(local_error(error)),
        Err(SendError::Failed(message) | SendError::WriteBlocked(message)) => {
            *blocked = Some(message);
            Ok(false)
        }
    }
}

enum ApplyError {
    File(FileIssue),
    Journal(io::Error),
}

impl From<io::Error> for ApplyError {
    fn from(error: io::Error) -> Self {
        Self::Journal(error)
    }
}

fn invalid(msg: &'static str) -> io::Error {
    io::Error::new(ErrorKind::InvalidData, msg)
}
pub(super) fn folded(path: &str) -> String {
    let lower = path.to_lowercase();
    #[cfg(windows)]
    return lower;
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    return unix::nfc(&lower);
}

pub(super) fn local_note_digest(root: &Path, path: &str) -> io::Result<[u8; 32]> {
    let local = vault::observe(root, path, FileKind::Note)?;
    Ok(digest(local.record.text.as_deref().unwrap_or_default().as_bytes()))
}

pub(super) fn blocked_parent(root: &Path, path: &str) -> bool {
    path.match_indices('/').any(|(index, _)| {
        fs::symlink_metadata(root.join(&path[..index]))
            .is_ok_and(|entry| !entry.is_dir() || excluded_metadata(&entry))
    })
}

fn scope_key(path: &str) -> String {
    #[cfg(windows)]
    return folded(path);
    // The worker blocks portable-name collisions on all volumes, but consent
    // must not include differently cased siblings on case-sensitive filesystems.
    #[cfg(target_os = "macos")]
    return unix::nfc(path);
    #[cfg(target_os = "linux")]
    return path.to_owned();
}
fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn scope(binding: &Binding, path: &str, kind: FileKind, incoming: bool) -> bool {
    let folded_path = folded(path);
    if kind == FileKind::Note
        && binding
            .selection
            .excluded_notes
            .iter()
            .any(|p| folded(p) == folded_path)
    {
        return false;
    }
    folder_scope(binding, path, kind == FileKind::Folder, incoming)
}

fn folder_scope(binding: &Binding, path: &str, ancestors: bool, incoming: bool) -> bool {
    if incoming && binding.linked && binding.selection.folders.is_empty() {
        return true;
    }
    let path = scope_key(path);
    binding.selection.folders.iter().any(|p| {
        let p = scope_key(p);
        p == "."
            || p == path
            || path.strip_prefix(&p).is_some_and(|v| v.starts_with('/'))
            || (ancestors && p.strip_prefix(&path).is_some_and(|v| v.starts_with('/')))
    })
}

fn upload_entry_in_scope(binding: &Binding, entry: &Entry) -> bool {
    match entry.kind {
        Kind::Folder => scope(binding, &entry.path, FileKind::Folder, false),
        Kind::Note => scope(binding, &entry.path, FileKind::Note, false),
        Kind::Attachment => {
            binding.selection.attachments && folder_scope(binding, &entry.path, false, false)
        }
    }
}

fn journal_dir(path: &Path, binding: &Binding) -> PathBuf {
    binding.local.journal_home(path).join(binding.project.to_string())
}

fn revision(row: &Value) -> io::Result<u64> {
    let text = row.as_str().ok_or_else(|| invalid("Missing revision"))?;
    text.parse::<u64>()
        .ok()
        .filter(|&n| n > 0 && n <= i64::MAX as u64 && n.to_string() == text)
        .ok_or_else(|| invalid("Invalid revision"))
}

pub(super) fn save_json(path: &Path, value: &impl Serialize) -> io::Result<()> {
    let mut file = tempfile::NamedTempFile::new_in(path.parent().unwrap())?;
    serde_json::to_writer(&mut file, value)?;
    file.as_file().sync_all()?;
    file.persist(path)?;
    Ok(())
}

impl Worker {
    fn open(root: PathBuf, dir: &Path, project: Uuid) -> io::Result<Self> {
        fs::create_dir_all(dir)?;
        let path = dir.join("worker.json");
        let mut journal = match fs::File::open(&path) {
            Ok(file) => serde_json::from_reader(io::BufReader::new(file))?,
            Err(e) if e.kind() == ErrorKind::NotFound => Journal {
                version: 1,
                project,
                first_sent: None,
                items: BTreeMap::new(),
                deferred: BTreeMap::new(),
                implicit_folders: HashSet::new(),
                retired_folders: BTreeMap::new(),
                initial_pull_finished: false,
                attachment_changes: Default::default(),
                note_reviews: BTreeMap::new(),
                note_reviews_indexed: true,
                applying: None,
                pending_applies: BTreeMap::new(),
                download_failures: BTreeMap::new(),
                upload_failures: BTreeMap::new(),
                recovered_names: BTreeMap::new(),
                local_only: BTreeMap::new(),
            },
            Err(e) => return Err(e),
        };
        if journal.version != 1 || journal.project != project {
            return Err(invalid("Invalid sync journal binding"));
        }
        if let Some(plan) = journal.applying.take() {
            journal.pending_applies.entry(plan.item).or_insert(plan);
        }
        Ok(Self {
            root,
            path,
            journal,
            failed_uploads_this_round: HashSet::new(),
        })
    }

    fn save(&self) -> io::Result<()> {
        save_json(&self.path, &self.journal)
    }

    fn merge_base_path(&self, item: Uuid) -> PathBuf {
        self.path.with_file_name("merge-bases").join(item.to_string())
    }

    fn save_merge_base(&self, item: Uuid, record: Option<&Record>) -> io::Result<()> {
        let path = self.merge_base_path(item);
        if let Some(record) = record {
            fs::create_dir_all(path.parent().unwrap())?;
            save_json(&path, record)
        } else {
            match fs::remove_file(path) {
                Err(err) if err.kind() == ErrorKind::NotFound => Ok(()),
                other => other,
            }
        }
    }

    fn merge_note(&self, item: Uuid, stamp: &Stamp, local: &Record, remote: &Record) -> Option<Record> {
        let file = fs::File::open(self.merge_base_path(item)).ok()?;
        let base: Record = serde_json::from_reader(io::BufReader::new(file)).ok()?;
        if base.stamp() != *stamp {
            return None;
        }
        super::super::merge::notes(&base, local, remote)
    }

    fn capture(&mut self, catalog: Vec<Entry>, binding: &Binding) -> io::Result<Capture> {
        check_scan_limit(
            &self.root,
            catalog.iter().filter(|entry| upload_entry_in_scope(binding, entry)),
        )
        .map_err(io::Error::other)?;
        let mut dirty = self.index_saved_copies(&catalog);
        let mut paths: HashMap<String, (FileKind, Observation)> = HashMap::new();
        // An interrupted plan can have created copies or retired a path that
        // it will replace. Keep those partial writes out of local capture.
        let mut uncertain: HashSet<_> = self.journal.pending_applies.values()
            .flat_map(Apply::paths)
            .map(folded)
            .collect();
        let mut identities = HashMap::<_, Option<String>>::new();
        let mut move_candidates = Vec::new();
        let mut capture = Capture::default();
        let mut local_only = BTreeMap::new();
        if !binding.selection.excluded_notes.is_empty() {
            let names: HashSet<_> = catalog.iter().filter(|entry| entry.kind == Kind::Note)
                .map(|entry| entry.path.as_str()).collect();
            capture.missing_exclusion = binding.consent.exclusion_review_needed()
                || binding.selection.excluded_notes.iter().any(|name| {
                    name != record::PROJECT_SETTINGS_PATH
                        && (!names.contains(name.as_str()) || vault::note_identity(&self.root, name).is_err())
                });
        }
        let protected_ids: HashSet<_> = binding.excluded_note_ids.iter()
            .filter(|(name, _)| name.as_str() != record::PROJECT_SETTINGS_PATH)
            .map(|(_, identity)| *identity)
            .collect();
        for entry in catalog {
            if let Some(path) = overlong_component(&entry.path).filter(|_| legacy_path_ok(&entry.path)) {
                let kind = if path == entry.path { entry.kind } else { Kind::Folder };
                if folder_scope(binding, &entry.path, kind == Kind::Folder, true) {
                    capture.rename_paths.insert(path.to_owned(), kind);
                }
            }
            let in_scope = upload_entry_in_scope(binding, &entry);
            let kind = match entry.kind {
                Kind::Folder => FileKind::Folder,
                Kind::Note => FileKind::Note,
                Kind::Attachment => {
                    if in_scope {
                        if let Some(reason) = entry.size_block() {
                            local_only.insert(entry.path.clone(), reason.to_owned());
                        }
                    }
                    if binding.selection.follow_attachment_changes
                        || (in_scope && binding.selection.automatic_attachments)
                    {
                        capture.attachments.push(entry);
                    }
                    continue;
                }
            };
            let key = folded(&entry.path);
            if !in_scope || !vault::path_ok(&entry.path, kind) {
                // A collision or move to this path must hold the tracked item.
                uncertain.insert(key.clone());
                move_candidates.push((entry.path, kind, key));
                continue;
            }
            match vault::observe(&self.root, &entry.path, kind) {
                Ok(value) => {
                    if kind == FileKind::Note && protected_ids.contains(&value.identity) {
                        uncertain.insert(key);
                        continue;
                    }
                    identities
                        .entry(value.identity)
                        .and_modify(|v| *v = None)
                        .or_insert_with(|| Some(key.clone()));
                    if paths.insert(key.clone(), (kind, value)).is_some() {
                        uncertain.insert(key);
                    }
                }
                Err(error) => {
                    if kind == FileKind::Note && error.kind() == ErrorKind::InvalidData {
                        let identity = vault::note_identity(&self.root, &entry.path).ok();
                        if let Some(identity) = identity {
                            // An unreadable rename still holds the original cloud item.
                            identities.entry(identity).and_modify(|v| *v = None)
                                .or_insert_with(|| Some(key.clone()));
                        }
                        if identity.is_none_or(|id| !protected_ids.contains(&id)) {
                            local_only.insert(entry.path, error.to_string());
                        }
                    }
                    uncertain.insert(key);
                }
            }
        }
        // A missing tracked path could be a move outside the selection or to
        // a legacy name. Open those candidates for identity only when needed.
        if self.journal.items.values().any(|item| {
            item.identity.is_some()
                && item.capture_path().is_some_and(|path| {
                    let key = folded(path);
                    !uncertain.contains(&key)
                        && !paths.get(&key).is_some_and(|(kind, _)| *kind == item.kind)
                })
        }) {
            for (path, kind, key) in move_candidates {
                if let Ok(identity) =
                    vault::entry_identity(&self.root, &path, kind == FileKind::Folder)
                {
                    identities.entry(identity).and_modify(|v| *v = None).or_insert(Some(key));
                }
            }
        }
        let known_paths: HashSet<_> = self
            .journal
            .items
            .values()
            .filter_map(|item| {
                item.pending
                    .as_ref()
                    .filter(|c| c.record.is_some())
                    .map(|c| &c.path)
                    .or_else(|| item.baseline.as_ref().map(|s| &s.path))
                    .or_else(|| item.claimed_file_path())
                    .map(|p| folded(p))
            })
            .collect();
        let collision_paths: HashSet<_> = self.collision_paths().map(folded).collect();
        let due = now_ms() + 2_500;
        for (&id, item) in &mut self.journal.items {
            if self.journal.pending_applies.contains_key(&id) {
                capture.blocked.insert(id);
                continue;
            }
            if item.kind == FileKind::Note
                && item.identity.is_some_and(|identity| protected_ids.contains(&identity))
            {
                capture.blocked.insert(id);
                continue;
            }
            if capture.missing_exclusion && item.kind == FileKind::Note
                && item.claimed.as_ref().is_some_and(|claim| {
                    claim.source.record.is_some() && item.baseline.as_ref().is_none_or(|base| {
                        folded(&base.path) != folded(&claim.source.path)
                    })
                })
            {
                // The first claim may already have consumed the pending change.
                capture.blocked.insert(id);
            }
            let Some(path) = item.capture_path() else {
                continue;
            };
            let old_key = folded(path);
            if uncertain.contains(&old_key) || collision_paths.contains(&old_key) {
                capture.blocked.insert(id);
                continue;
            }
            let settings_key = super::super::record::PROJECT_SETTINGS_PATH;
            let new_key = if old_key == settings_key || paths.get(&old_key).is_some_and(|(k, _)| *k == item.kind) {
                old_key.clone()
            } else {
                note_moves::replacement(&self.path, id, item, path, &identities)
                    .or_else(|| {
                        item.identity
                            .and_then(|key| identities.get(&key))
                            .and_then(Option::as_ref)
                            .cloned()
                    })
                    .filter(|k| k != settings_key && !known_paths.contains(k))
                    .unwrap_or_else(|| old_key.clone())
            };
            if uncertain.contains(&new_key) || collision_paths.contains(&new_key) {
                capture.blocked.insert(id);
                continue;
            }
            let next = if let Some((kind, value)) = paths.get(&new_key) {
                if *kind != item.kind {
                    capture.blocked.insert(id);
                    continue;
                }
                let actual = &value.record.path;
                if !scope(binding, path, item.kind, false)
                    || !scope(binding, actual, item.kind, false)
                    || (capture.missing_exclusion && item.kind == FileKind::Note
                        && (item.identity != Some(value.identity)
                            || item.baseline.as_ref().is_none_or(|base| folded(&base.path) != folded(actual))))
                {
                    // A move across the selection boundary is never a deletion.
                    paths.remove(&new_key);
                    capture.blocked.insert(id);
                    continue;
                }
                let (_, value) = paths.remove(&new_key).unwrap();
                if item.identity != Some(value.identity) {
                    item.identity = Some(value.identity);
                    dirty = true;
                }
                let base = item
                    .claimed
                    .as_ref()
                    .map(|c| c.source.record.as_ref().map(Record::stamp))
                    .unwrap_or_else(|| item.baseline.clone());
                // The materialized copy already has the new path locally, but
                // the cloud still needs a rename even if the bytes are unchanged.
                if Some(value.record.stamp()) == base
                    && !(item.collision_resolving && item.claimed.is_none())
                {
                    None
                } else {
                    Some(Change {
                        path: value.record.path.clone(),
                        record: Some(value.record),
                    })
                }
            } else {
                if !scope(binding, path, item.kind, false)
                    || !matches!(fs::symlink_metadata(self.root.join(path)), Err(e) if e.kind() == ErrorKind::NotFound)
                {
                    capture.blocked.insert(id);
                    continue;
                }
                if item
                    .claimed
                    .as_ref()
                    .map(|c| c.source.record.is_some())
                    .unwrap_or(item.baseline.is_some())
                {
                    Some(Change {
                        path: path.to_owned(),
                        record: None,
                    })
                } else {
                    None
                }
            };
            if item.pending != next {
                if item.claimed.is_none() {
                    self.journal.upload_failures.remove(&id);
                }
                item.pending = next;
                item.due = due;
                dirty = true;
            }
        }
        for (key, (kind, value)) in paths {
            if known_paths.contains(&key)
                || uncertain.contains(&key)
                || collision_paths.contains(&key)
                || !scope(binding, &value.record.path, kind, false)
                || (kind == FileKind::Note && capture.missing_exclusion)
                || (kind == FileKind::Folder && self.journal.implicit_folders.contains(&key))
            {
                continue;
            }
            let id = Uuid::new_v4();
            self.journal.items.insert(
                id,
                Item {
                    kind,
                    revision: 0,
                    baseline: None,
                    identity: Some(value.identity),
                    pending: Some(Change {
                        path: value.record.path.clone(),
                        record: Some(value.record),
                    }),
                    claimed: None,
                    due,
                    last_path: None,
                    collision_path: None,
                    collision_resolving: false,
                },
            );
            dirty = true;
        }
        if self.journal.local_only != local_only {
            self.journal.local_only = local_only;
            dirty = true;
        }
        if dirty {
            self.save()?;
        }
        Ok(capture)
    }

    fn defer_download(
        &mut self,
        item: Uuid,
        rev: u64,
        raw: &Value,
        issue: Option<FileIssue>,
    ) -> io::Result<()> {
        let saved = self.journal.deferred.get(&item)
            .and_then(|row| revision(&row["revision"]).ok());
        let mut changed = saved.is_none_or(|saved| saved < rev);
        if changed {
            self.journal.deferred.insert(item, raw.clone());
        }
        if let Some(issue) = issue {
            if self.journal.download_failures.get(&item) != Some(&issue) {
                self.journal.download_failures.insert(item, issue);
                changed = true;
            }
        }
        if changed {
            self.save()?;
        }
        Ok(())
    }

    fn clear_deferred(&mut self, item: Uuid, applied: u64) {
        if self.journal.deferred.get(&item)
            .and_then(|row| revision(&row["revision"]).ok())
            .is_some_and(|rev| rev <= applied)
        {
            self.journal.deferred.remove(&item);
            self.journal.download_failures.remove(&item);
        }
    }

    fn apply(
        &mut self,
        raw: Value,
        key: &crypto::Key,
        binding: &Binding,
        force_conflict: bool,
    ) -> io::Result<()> {
        let item: Uuid = serde_json::from_value(raw["item_id"].clone())?;
        let rev = revision(&raw["revision"])?;
        let existing = self.journal.items.get(&item).cloned();
        let existing = existing.as_ref();
        if existing.is_some_and(|v| v.revision >= rev) {
            return Ok(());
        }
        if raw["kind"] == "attachment" {
            return self.defer_download(item, rev, &raw, None);
        }
        let kind: FileKind = serde_json::from_value(raw["kind"].clone())?;
        if existing.is_some_and(|v| v.kind != kind) {
            return Err(invalid("Sync item kind changed"));
        }
        let mut incoming = Record::from_row(binding.project, item, kind, &raw, key)?;
        if let Some(plan) = self.journal.pending_applies.get(&item) {
            return if rev > plan.revision {
                self.defer_download(item, rev, &raw, None)
            } else {
                Ok(())
            };
        }
        let baseline = existing.and_then(|v| v.baseline.as_ref());
        let pending = existing.and_then(|v| {
            v.pending
                .as_ref()
                .or_else(|| v.claimed.as_ref().map(|c| &c.source))
        });
        if incoming
            .as_ref()
            .is_some_and(|v| !scope(binding, &v.path, kind, true))
            || baseline.is_some_and(|v| !scope(binding, &v.path, kind, true))
            || pending.is_some_and(|v| !scope(binding, &v.path, kind, true))
        {
            return self.defer_download(item, rev, &raw, None);
        }
        // The old client may have committed this upload before the new client
        // held it back. A confirmed acknowledgment keeps a queued rename on
        // the same item instead of treating the rename as a conflicting edit.
        if let Some((previous, claim)) = existing.and_then(|previous| previous.claimed.as_ref().map(|claim| (previous, claim))) {
            if claim.source.record.as_ref().is_some_and(|record| !vault::path_ok(&record.path, kind))
                && raw["operation_id"] == json!(claim.operation)
                && raw["ciphertext"] == json!(claim.ciphertext)
                && previous.pending.as_ref().is_some_and(|change| {
                    change.record.as_ref().is_none_or(|record| vault::path_ok(&record.path, kind))
                })
            {
                if kind == FileKind::Note {
                    self.save_merge_base(item, incoming.as_ref())?;
                }
                let saved = self.journal.items.get_mut(&item).unwrap();
                saved.revision = rev;
                saved.baseline = incoming.as_ref().map(Record::stamp);
                saved.claimed = None;
                self.clear_deferred(item, rev);
                self.journal.upload_failures.remove(&item);
                return self.save();
            }
        }
        if existing.and_then(|v| v.claimed.as_ref()).is_some_and(|claim| {
            claim.source.record.as_ref().is_none_or(|record| vault::path_ok(&record.path, kind))
        }) && !force_conflict {
            return self.defer_download(item, rev, &raw, None);
        }
        let mut recovered_from = None;
        if let Some(remote) = incoming.as_mut() {
            if let Some(path) = recover_path(&remote.path, kind == FileKind::Note) {
                recovered_from = Some(std::mem::replace(&mut remote.path, path));
            }
        }
        let mut preserve = vec![];
        let mut retire = None;
        let mut conflict = false;
        let mut merge_base = None;
        let mut collision_path = None;
        let mut copied_from = None;
        let source_path = pending
            .and_then(|c| c.record.as_ref())
            .map(|r| r.path.as_str())
            .or_else(|| baseline.map(|s| s.path.as_str()));
        if let Some(remote) = incoming.as_mut() {
            if let Some(original) = existing
                .filter(|item| item.collision_resolving)
                .and_then(|item| item.collision_path.as_ref())
                .filter(|original| folded(original) == folded(&remote.path))
            {
                // A newer cloud edit at the old path still belongs at the
                // chosen copy. Merge or preserve edits there before retrying.
                if let Some(path) = source_path {
                    remote.path = path.to_owned();
                    collision_path = Some(original.clone());
                }
            }
        }
        if let Some(path) = source_path {
            match vault::observe(&self.root, path, kind) {
                Ok(current) => {
                    let stamp = current.record.stamp();
                    let dirty = baseline != Some(&stamp)
                        || (incoming.is_none() && existing.is_some_and(|item| item.collision_resolving));
                    if incoming.as_ref().map(Record::stamp).as_ref() != Some(&stamp) {
                        if dirty && kind == FileKind::Note {
                            // If the queue and disk disagree, preserve both sources as before.
                            let merged = baseline.zip(incoming.as_ref()).and_then(|(base, remote)| {
                                if pending.is_some_and(|change| change.record.as_ref() != Some(&current.record)) {
                                    return None;
                                }
                                self.merge_note(item, base, &current.record, remote)
                            });
                            if let Some(merged) = merged {
                                if incoming.as_ref() != Some(&merged) {
                                    merge_base = incoming.replace(merged);
                                }
                            } else {
                                preserve.push(conflict_copy(current.record, item, rev, "local"));
                            }
                        }
                        if incoming.as_ref().map(Record::stamp).as_ref() != Some(&stamp) {
                            retire = Some(stamp);
                        }
                    }
                    conflict = dirty;
                }
                Err(e) if e.kind() == ErrorKind::NotFound => {
                    conflict = baseline.is_some();
                }
                Err(error) => {
                    let issue = FileIssue::new(path, error);
                    return self.defer_download(item, rev, &raw, Some(issue));
                }
            }
        }
        if let Some(local) = pending
            .and_then(|c| c.record.as_ref())
            .filter(|r| r.text.is_some())
        {
            let stamp = local.stamp();
            if baseline != Some(&stamp)
                && retire.as_ref() != Some(&stamp)
                && incoming.as_ref().map(Record::stamp).as_ref() != Some(&stamp)
            {
                preserve.push(conflict_copy(local.clone(), item, rev, "queued"));
            }
        }
        if let Some(remote) = incoming.as_mut() {
            let same = source_path.is_some_and(|path| folded(path) == folded(&remote.path));
            if !same {
                let occupied = fs::symlink_metadata(self.root.join(&remote.path)).is_ok();
                let blocked_parent = blocked_parent(&self.root, &remote.path);
                let folded_remote = folded(&remote.path);
                let can_adopt = occupied && !blocked_parent && !self.journal.items.values().any(|other| {
                    other.baseline.as_ref().is_some_and(|base| folded(&base.path) == folded_remote)
                        || other.pending.as_ref().is_some_and(|pending| folded(&pending.path) == folded_remote)
                }) && (binding.linked && !binding.consent.approved()
                    || (kind == FileKind::Folder && self.journal.implicit_folders.contains(&folded_remote)))
                    && vault::observe(&self.root, &remote.path, kind).is_ok_and(|file| file.record == *remote);
                if blocked_parent || (occupied && !can_adopt) {
                    if recovered_from.is_none() {
                        collision_path = Some(remote.path.clone());
                    }
                    if let Some(base) = baseline.filter(|_| collision_path.is_some() && existing.and_then(|item| item.collision_path.as_ref()) == collision_path.as_ref()) {
                        remote.path = base.path.clone();
                    } else {
                        copied_from = Some(remote.path.clone());
                        if blocked_parent {
                            remote.path = remote.path.rsplit('/').next().unwrap().to_owned();
                        }
                        *remote = conflict_copy(remote.clone(), item, rev, "cloud");
                    }
                }
            } else if same
                && conflict
                && retire.is_none()
                && kind == FileKind::Note
                && pending.is_some_and(|v| v.record.is_none())
            {
                // Local delete vs remote edit: preserve the deletion at the
                // original name and materialize the remote edit as a new copy.
                copied_from = Some(remote.path.clone());
                *remote = conflict_copy(remote.clone(), item, rev, "cloud");
            }
        }
        let policy_paths = baseline
            .map(|v| v.path.clone())
            .into_iter()
            .chain(pending.map(|v| v.path.clone()))
            .chain(recovered_from.clone().or_else(|| incoming.as_ref().map(|v| v.path.clone())))
            .collect();
        let last_path = incoming.as_ref().map(|r| r.path.clone()).or_else(|| {
            baseline.map(|s| s.path.clone()).or_else(|| existing.and_then(|item| item.last_path.clone()))
        });
        self.journal.pending_applies.insert(item, Apply {
            item,
            revision: rev,
            kind,
            retire,
            write: incoming,
            preserve,
            policy_paths,
            last_path,
            merge_base,
            collision_path,
            copied_from,
            recovered_from,
        });
        self.save()?;
        self.finish_apply(item)
    }

    fn record_download_issue(&mut self, item: Uuid, issue: FileIssue) -> io::Result<()> {
        if self.journal.download_failures.get(&item) != Some(&issue) {
            self.journal.download_failures.insert(item, issue);
            self.save()?;
        }
        Ok(())
    }

    fn resume_applies(&mut self, binding: &Binding) -> io::Result<()> {
        let items: Vec<_> = self.journal.pending_applies.keys().copied().collect();
        for item in items {
            let plan = &self.journal.pending_applies[&item];
            if let Some(path) = plan.policy_paths.iter().find(|path| !scope(binding, path, plan.kind, true)) {
                let issue = FileIssue::new(path, "The recovery write is outside the current sync selection.");
                self.record_download_issue(item, issue)?;
            } else {
                self.finish_apply(item)?;
            }
        }
        Ok(())
    }

    fn retry_downloads(&mut self, key: &crypto::Key, binding: &Binding) -> io::Result<bool> {
        let deferred: Vec<_> = self.journal.deferred.iter()
            .filter(|(_, row)| row["kind"] != "attachment")
            .map(|(&item, row)| (item, row.clone()))
            .collect();
        let mut changed = false;
        for (item, row) in deferred {
            self.apply(row, key, binding, false)?;
            changed |= !self.journal.deferred.contains_key(&item);
        }
        Ok(changed)
    }

    fn finish_apply(&mut self, item: Uuid) -> io::Result<()> {
        match self.materialize(self.journal.pending_applies[&item].clone()) {
            Ok(()) => Ok(()),
            Err(ApplyError::File(issue)) => self.record_download_issue(item, issue),
            Err(ApplyError::Journal(error)) => Err(error),
        }
    }

    fn materialize(&mut self, mut plan: Apply) -> std::result::Result<(), ApplyError> {
        // A journal written before the portable limit may already have a
        // durable write plan. Recover its destination before replaying it.
        let mut updated_plan = false;
        if let Some(record) = plan.write.as_mut() {
            if let Some(path) = recover_path(&record.path, plan.kind == FileKind::Note) {
                plan.recovered_from = Some(std::mem::replace(&mut record.path, path));
                plan.last_path = Some(record.path.clone());
                if let Some(base) = plan.merge_base.as_mut() {
                    base.path.clone_from(&record.path);
                }
                updated_plan = true;
            }
        }
        for record in &mut plan.preserve {
            if let Some(path) = recover_path(&record.path, record.text.is_some()) {
                record.path = path;
                updated_plan = true;
            }
        }
        if updated_plan {
            self.journal.pending_applies.insert(plan.item, plan.clone());
            self.save()?;
        }
        for record in &plan.preserve {
            vault::create(&self.root, record)
                .map_err(|error| ApplyError::File(FileIssue::new(&record.path, error)))?;
        }
        if let Some(old) = plan.retire.take() {
            let file_error = |error| ApplyError::File(FileIssue::new(&old.path, error));
            let removed = match vault::retire(&self.root, &old, plan.kind) {
                Err(e) if e.kind() == ErrorKind::WouldBlock && plan.kind == FileKind::Note => {
                    // A writer changed the note between planning and retiring
                    // it. Recover that additional edit before retrying the plan.
                    let late = vault::observe(&self.root, &old.path, plan.kind).map_err(file_error)?.record;
                    let stamp = late.stamp();
                    let tag = stamp.hash[..6]
                        .iter()
                        .map(|b| format!("{b:02x}"))
                        .collect::<String>();
                    let copy = conflict_copy(late, plan.item, plan.revision, &format!("local-{tag}"));
                    vault::create(&self.root, &copy)
                        .map_err(|error| ApplyError::File(FileIssue::new(&copy.path, error)))?;
                    if !plan.preserve.contains(&copy) {
                        plan.preserve.push(copy);
                    }
                    plan.retire = Some(stamp.clone());
                    self.journal.pending_applies.insert(plan.item, plan.clone());
                    self.save()?;
                    let removed = vault::retire(&self.root, &stamp, plan.kind).map_err(file_error)?;
                    plan.retire = None;
                    removed
                }
                other => other.map_err(file_error)?,
            };
            if !removed
                && plan.kind == FileKind::Folder
                && plan
                    .write
                    .as_ref()
                    .is_none_or(|r| folded(&r.path) != folded(&old.path))
            {
                self.journal.implicit_folders.insert(folded(&old.path));
                self.journal
                    .retired_folders
                    .insert(folded(&old.path), old.path);
            }
            // Fence the removal before creating a replacement at the same
            // path. A restart must not retire that newly written replacement.
            self.journal.pending_applies.insert(plan.item, plan.clone());
            self.save()?;
        }
        let identity = if let Some(record) = &plan.write {
            let file_error = |error| ApplyError::File(FileIssue::new(&record.path, error));
            vault::create(&self.root, record).map_err(file_error)?;
            if plan.kind == FileKind::Folder {
                self.journal.retired_folders.remove(&folded(&record.path));
            }
            for (i, _) in record.path.match_indices('/') {
                self.journal
                    .implicit_folders
                    .insert(folded(&record.path[..i]));
            }
            Some(vault::observe(&self.root, &record.path, plan.kind).map_err(file_error)?.identity)
        } else {
            None
        };
        let base = plan.merge_base.as_ref().or(plan.write.as_ref());
        let collision_resolving = plan.collision_path.is_some()
            && self.journal.items.get(&plan.item).is_some_and(|item| {
                item.collision_resolving && item.collision_path == plan.collision_path
            });
        if plan.kind == FileKind::Note {
            self.save_merge_base(plan.item, base)?;
            if let Some(previous) = self.journal.items.get(&plan.item) {
                if let Some((original, copy)) = previous.collision_path.as_ref().zip(previous.baseline.as_ref()) {
                    if plan.collision_path.as_ref() != Some(original)
                        && self.journal.note_reviews.get(&copy.path).and_then(Option::as_ref) == Some(original)
                    {
                        self.journal.note_reviews.remove(&copy.path);
                    }
                }
                if previous.collision_path.is_none() && plan.collision_path.is_none() {
                    if let Some(before) = previous.baseline.as_ref().map(|base| base.path.as_str()) {
                        let after = plan.write.as_ref().map(|record| record.path.as_str());
                        follow_note_reviews(&mut self.journal.note_reviews, before, after);
                    }
                }
            }
            for copy in &plan.preserve {
                let other = plan.write.as_ref().map(|record| record.path.clone());
                self.journal.note_reviews.insert(copy.path.clone(), other);
            }
            if let Some((copy, original)) = plan.write.as_ref().zip(plan.copied_from) {
                self.journal.note_reviews.insert(copy.path.clone(), Some(original));
            }
        }
        let pending = plan.write.as_ref()
            .filter(|_| plan.merge_base.is_some() || collision_resolving)
            .map(|write| Change { record: Some(write.clone()), path: write.path.clone() });
        self.journal.items.insert(
            plan.item,
            Item {
                kind: plan.kind,
                revision: plan.revision,
                baseline: base.map(Record::stamp),
                identity,
                pending,
                claimed: None,
                due: 0,
                last_path: plan.last_path,
                collision_path: plan.collision_path,
                collision_resolving,
            },
        );
        if let Some(original) = plan.recovered_from {
            self.journal.recovered_names.insert(plan.item, original);
        } else {
            self.journal.recovered_names.remove(&plan.item);
        }
        self.clear_deferred(plan.item, plan.revision);
        self.journal.pending_applies.remove(&plan.item);
        self.journal.download_failures.remove(&plan.item);
        self.journal.upload_failures.remove(&plan.item);
        self.save()?;
        Ok(())
    }

    fn clean_retired_folders(&mut self, binding: &Binding) -> io::Result<()> {
        let mut removed = Vec::new();
        for (normalized, path) in &self.journal.retired_folders {
            if !scope(binding, path, FileKind::Folder, true) {
                continue;
            }
            match vault::retire(
                &self.root,
                &Stamp {
                    path: path.clone(),
                    hash: digest(b""),
                },
                FileKind::Folder,
            ) {
                Ok(true) => removed.push(normalized.clone()),
                Ok(false) => {} // Still has files; never remove recursively.
                Err(_) => {}    // May be in use or replaced by a non-folder.
            }
        }
        if removed.is_empty() {
            return Ok(());
        }
        for path in removed {
            self.journal.retired_folders.remove(&path);
            self.journal.implicit_folders.remove(&path);
        }
        self.save()
    }

    fn can_send(
        &self,
        id: Uuid,
        item: &Item,
        source: &Change,
        binding: &Binding,
        review: Option<&[consent::ReviewedEntry]>,
    ) -> bool {
        binding.consent.approved()
            && !self.collision_blocks_upload(item, source, binding)
            && source.record.as_ref().is_none_or(|record| {
                vault::path_ok(&record.path, item.kind)
                    && !(self.journal.recovered_names.contains_key(&id)
                        && item.baseline.as_ref().is_some_and(|base| base.path == source.path))
            })
            && scope(binding, &source.path, item.kind, false)
            && item
                .baseline
                .as_ref()
                .is_none_or(|v| scope(binding, &v.path, item.kind, false))
            && review.is_none_or(|entries| {
                let kind = match item.kind {
                    FileKind::Note => Kind::Note,
                    FileKind::Folder => Kind::Folder,
                };
                entries.iter().any(|entry| {
                    entry.matches_source(
                        &source.path,
                        kind,
                        source
                            .record
                            .as_ref()
                            .map(|r| r.text.as_deref().unwrap_or_default().as_bytes()),
                    )
                })
            })
    }

    fn collision_blocks_upload(&self, item: &Item, source: &Change, binding: &Binding) -> bool {
        if let Some(original) = &item.collision_path {
            if !item.collision_resolving
                || source.record.is_none()
                || !scope(binding, original, item.kind, false)
            {
                return true;
            }
        }
        // A pull can add a collision after this round's capture. Recheck the
        // reservation before sending any item at the occupied path.
        let path = folded(&source.path);
        let baseline = item.baseline.as_ref().map(|base| folded(&base.path));
        self.collision_paths().any(|original| {
            let original = folded(original);
            original == path || baseline.as_ref() == Some(&original)
        })
    }

    fn collision_paths(&self) -> impl Iterator<Item = &str> {
        self.journal.items.values().filter_map(|item| item.collision_path.as_deref())
            .chain(self.journal.pending_applies.values().filter_map(|plan| plan.collision_path.as_deref()))
    }

    async fn claim(
        &mut self,
        api: &Api,
        session: &Session,
        key: &crypto::Key,
        id: Uuid,
        source: Change,
    ) -> std::result::Result<Claimed, SendError> {
        let item = &self.journal.items[&id];
        let project = self.journal.project;
        let operation = Uuid::new_v4();
        let ciphertext = if let Some(record) = &source.record {
            let plaintext = record.encode().map_err(local_error)?;
            if plaintext.len() + 33 > MAX_RECORD_BYTES {
                return Err(
                    "A Markdown note exceeds the sync record limit. It was saved locally.".into(),
                );
            }
            let grant = crypto::EncryptionGrant::request(api, session, project)
                .await
                .map_err(String::from)?;
            let context = crypto::Content::Record {
                project,
                item: id,
                operation,
                kind: item.kind.crypto(),
                attachment: None,
            };
            Some(STANDARD.encode(context.encrypt_granted(grant, key, &plaintext)?))
        } else {
            None
        };
        let claim = Claimed {
            operation,
            base: item.revision,
            source,
            ciphertext,
        };
        let staged = self.journal.items.get_mut(&id).unwrap();
        staged.claimed = Some(claim.clone());
        staged.pending = None;
        self.save().map_err(SendError::Journal)?;
        Ok(claim)
    }

    async fn send(
        &mut self,
        api: &Api,
        session: &Session,
        key: &crypto::Key,
        binding: &Binding,
        capture: &Capture,
        retries_only: bool,
    ) -> std::result::Result<bool, SendError> {
        if !binding.consent.approved() {
            return Ok(false);
        }
        let first = binding.consent.needs_first_review(self.journal.first_sent);
        let mut candidates: Vec<_> = self.journal.items.iter().filter(|(id, item)| {
            !capture.blocked.contains(id)
                && !self.failed_uploads_this_round.contains(id)
                && !self.journal.pending_applies.contains_key(id)
                && (item.claimed.is_some() || !self.journal.download_failures.contains_key(id))
                && item
                    .pending
                    .as_ref()
                    .is_none_or(|c| scope(binding, &c.path, item.kind, false))
                && (item.claimed.is_some()
                    || (!retries_only && item.pending.is_some() && item.due <= now_ms()))
        }).collect();
        // Deletions can succeed at quota. Within each group, give fresh writes
        // a chance and rotate through previously failed items.
        candidates.sort_by_key(|(id, item)| {
            let source = item.claimed.as_ref().map(|claim| &claim.source).or(item.pending.as_ref());
            (
                source.is_some_and(|change| change.record.is_some()),
                self.journal.upload_failures.get(id).map(|failure| failure.last_attempt),
            )
        });
        let mut selected = Vec::new();
        let mut review = None;
        for (&id, item) in candidates {
            let claim = item.claimed.as_ref().filter(|claim| {
                claim.source.record.as_ref().is_none_or(|record| vault::path_ok(&record.path, item.kind))
            });
            let source = claim
                .map(|claim| &claim.source)
                .or_else(|| (!retries_only && item.due <= now_ms()).then_some(item.pending.as_ref()).flatten());
            let Some(source) = source else { continue };
            if !self.can_send(id, item, source, binding, None) {
                continue;
            }
            if first && review.is_none() {
                review = Some(consent::recheck_first_upload(&self.root, binding)?);
            }
            if self.can_send(id, item, source, binding, review.as_deref()) {
                selected.push((id, item.kind, source.clone(), claim.cloned()));
            } else if first && !retries_only && item.claimed.is_some() && item.due <= now_ms() {
                // A new review may approve a newer save but not the exact bytes
                // of a stranded claim. Start a new operation against the same
                // known base; normal conflict handling preserves both versions.
                if let Some(next) = item
                    .pending
                    .as_ref()
                    .filter(|next| self.can_send(id, item, next, binding, review.as_deref()))
                {
                    selected.push((id, item.kind, next.clone(), None));
                }
            }
            if selected.len() == PUSH_BATCH_ITEMS {
                break;
            }
        }

        let mut uploads = Vec::new();
        let mut ciphertext_bytes = 0;
        for (id, kind, source, replay) in selected {
            let next_bytes = match &replay {
                Some(claim) => claim.ciphertext.as_ref().map_or(0, String::len),
                None if source.record.is_some() => MAX_RECORD_BASE64,
                None => 0,
            };
            if !uploads.is_empty() && ciphertext_bytes + next_bytes > PUSH_BATCH_CIPHERTEXT_BYTES {
                break;
            }
            let path = source.path.clone();
            let claim = match replay {
                Some(claim) => Ok(claim),
                None => self.claim(api, session, key, id, source).await,
            };
            match claim.and_then(|claim| {
                validate_claim(key, binding.project, id, kind, &claim)?;
                Ok(claim)
            }) {
                Ok(claim) => {
                    ciphertext_bytes += claim.ciphertext.as_ref().map_or(0, String::len);
                    uploads.push(Upload { id, kind, claim });
                }
                Err(error) => self.upload_failed(id, &path, error)?,
            }
        }
        if uploads.is_empty() {
            return Ok(false);
        }

        if uploads.len() > 1 {
            self.check_uploads(binding, &uploads)?;
            let operations: Vec<_> = uploads.iter()
                .map(|upload| upload.claim.operation_body(upload.id, upload.kind))
                .collect();
            let reply = api.post::<Vec<Value>>(
                "rest/v1/rpc/lode_sync_push_batch",
                Some(&session.access),
                json!({"p_project_id": binding.project, "p_operations": operations}),
            ).await;
            match reply {
                Ok(replies) if matching_upload_replies(&uploads, &replies) => {
                    let mut changed = false;
                    for (upload, reply) in uploads.into_iter().zip(replies) {
                        changed |= self.finish_upload(key, binding, upload, Ok(reply))?;
                    }
                    return Ok(changed);
                }
                // The schema cache can lag the migration. Only fall back
                // when PostgREST confirms it never dispatched the batch.
                Err(ApiError::Rejected(status, ref body))
                    if status.as_u16() == 404 && body.code.as_deref() == Some("PGRST202") => {}
                other => {
                    let error = match other {
                        Ok(_) => ApiError::Invalid,
                        Err(error) => error,
                    };
                    if error.subscription_required() {
                        return Err(upload_error(error));
                    }
                    let message = upload_error_message(&error);
                    for upload in uploads {
                        self.upload_failed(upload.id, &upload.claim.source.path,
                            SendError::Failed(message.clone()))?;
                    }
                    return Ok(false);
                }
            }
        }

        let mut changed = false;
        for upload in uploads {
            // An earlier single-push conflict can change which paths are safe.
            self.check_uploads(binding, std::slice::from_ref(&upload))?;
            let reply = api.post(
                "rest/v1/rpc/lode_sync_push",
                Some(&session.access),
                upload.claim.body(binding.project, upload.id, upload.kind),
            ).await.map_err(upload_error);
            changed |= self.finish_upload(key, binding, upload, reply)?;
        }
        Ok(changed)
    }

    fn check_uploads(&self, binding: &Binding, uploads: &[Upload]) -> Result<()> {
        folder_service_check(&self.root)?;
        let reviewed = binding.consent.needs_first_review(self.journal.first_sent)
            .then(|| consent::recheck_first_upload(&self.root, binding)).transpose()?;
        for upload in uploads {
            if !self.can_send(upload.id, &self.journal.items[&upload.id], &upload.claim.source,
                binding, reviewed.as_deref())
            {
                return Err("The queued file no longer matches the upload review.".into());
            }
        }
        Ok(())
    }

    fn upload_failed(&mut self, id: Uuid, path: &str, error: SendError) -> std::result::Result<(), SendError> {
        let SendError::Failed(reason) = error else { return Err(error) };
        self.failed_uploads_this_round.insert(id);
        self.journal.upload_failures.insert(id, UploadFailure {
            issue: FileIssue::new(path, reason),
            last_attempt: now_ms(),
        });
        self.save().map_err(SendError::Journal)
    }

    fn finish_upload(
        &mut self,
        key: &crypto::Key,
        binding: &Binding,
        upload: Upload,
        reply: std::result::Result<Value, SendError>,
    ) -> std::result::Result<bool, SendError> {
        let path = upload.claim.source.path.clone();
        let id = upload.id;
        match reply.and_then(|reply| self.apply_upload_reply(key, binding, upload, reply)) {
            Ok(()) => Ok(true),
            Err(error) => {
                self.upload_failed(id, &path, error)?;
                Ok(false)
            }
        }
    }

    fn apply_upload_reply(
        &mut self,
        key: &crypto::Key,
        binding: &Binding,
        upload: Upload,
        reply: Value,
    ) -> std::result::Result<(), SendError> {
        let Upload { id, claim, .. } = upload;
        match reply["status"].as_str() {
            Some("accepted") => {
                let revision = revision(&reply["revision"]).map_err(local_error)?;
                if revision < claim.base || (revision == claim.base && claim.ciphertext.is_some()) {
                    return Err("Unexpected Lode Sync acknowledgment.".into());
                }
                self.acknowledge_upload(id, revision, &claim.source).map_err(SendError::Journal)?;
            }
            Some("conflict") => {
                let current = reply.get("current")
                    .ok_or("Unexpected Lode Sync conflict acknowledgment.")?;
                if current.is_null() {
                    // The server may have pruned an old tombstone. Do not turn
                    // absence into a local deletion. Requeue live bytes at base 0.
                    let item = self.journal.items.get_mut(&id).unwrap();
                    item.revision = 0;
                    item.baseline = None;
                    if item.pending.is_none() && claim.source.record.is_some() {
                        item.pending = Some(claim.source);
                    }
                    if item.pending.as_ref().is_some_and(|c| c.record.is_none()) {
                        item.pending = None;
                    }
                    item.claimed = None;
                } else {
                    let current_id: Uuid = serde_json::from_value(current["item_id"].clone())
                        .map_err(io::Error::other)
                        .map_err(local_error)?;
                    if current_id != id {
                        return Err("Unexpected Lode Sync conflict acknowledgment.".into());
                    }
                    self.apply(current.clone(), key, binding, true)
                        .map_err(SendError::Journal)?;
                    if self.journal.items[&id].claimed.is_some() {
                        if let Some(issue) = self.journal.download_failures.get(&id) {
                            return Err(issue.reason.clone().into());
                        }
                        return Err("A queued upload conflicts with a cloud version outside the current selection.".into());
                    }
                }
            }
            Some("rejected") if reply["code"] == "storage_quota_exceeded" => {
                return Err(super::super::STORAGE_QUOTA_MESSAGE.into());
            }
            Some("rejected") if reply["code"] == "invalid_mutation" => {
                return Err("Lode Sync could not complete the request. Try again later.".into());
            }
            _ => return Err("Unexpected Lode Sync upload response.".into()),
        }
        self.journal.first_sent = binding.consent.approval_id();
        self.journal.upload_failures.remove(&id);
        self.save().map_err(SendError::Journal)?;
        Ok(())
    }

    fn acknowledge_upload(&mut self, id: Uuid, revision: u64, source: &Change) -> io::Result<()> {
        let previous = &self.journal.items[&id];
        if previous.kind == FileKind::Note {
            self.save_merge_base(id, source.record.as_ref())?;
            if previous.collision_path.is_none() {
                if let Some(before) = previous.baseline.as_ref().map(|base| base.path.as_str()) {
                    let after = source.record.as_ref().map(|record| record.path.as_str());
                    follow_note_reviews(&mut self.journal.note_reviews, before, after);
                }
            }
        }
        let item = self.journal.items.get_mut(&id).unwrap();
        item.revision = revision;
        item.last_path = Some(source.path.clone());
        item.baseline = source.record.as_ref().map(Record::stamp);
        item.claimed = None;
        if item.collision_resolving {
            item.collision_path = None;
            item.collision_resolving = false;
        }
        self.journal.recovered_names.remove(&id);
        self.clear_deferred(id, revision);
        Ok(())
    }
}

fn follow_note_reviews(reviews: &mut BTreeMap<String, Option<String>>, before: &str, after: Option<&str>) {
    if Some(before) != after {
        for original in reviews.values_mut().filter(|path| path.as_deref() == Some(before)) {
            *original = after.map(str::to_owned);
        }
    }
}

fn local_error(error: io::Error) -> String {
    format!("Could not apply Lode Sync changes: {error}. Local editing is still available.")
}

pub(super) async fn tick(window: WebviewWindow, requested: String, api: &Api) -> Result<Value> {
    let (root, path) = project_paths(&window, &requested)?;
    // Same lock as enrollment, opt-in and sign-out. The UI only starts another
    // tick once the preceding one returns. One process per profile.
    let mut state = STATE.lock().await;
    let Some(mut binding) = load(&path)? else {
        return Ok(Value::Null);
    };
    if binding.origin != origin(api)
        || !binding.confirmed
    {
        return Ok(Value::Null);
    }
    if state
        .session
        .as_ref()
        .is_some_and(|s| s.id != binding.account)
    {
        return Ok(Value::Null);
    }
    if binding.consent.paused() || (!binding.linked && !binding.consent.approved()) {
        if !state.session.as_ref().is_some_and(|session| binding.matches(api, session)) {
            return Ok(Value::Null);
        }
        let activity = local(move || activity(root, &path, &binding, None)).await?;
        return Ok(json!({"active": false, "changed": false, "more": false, "activity": activity}));
    }
    let target = credentials::target(&window.config().identifier, &api.url);
    let session = match state.restore(api, &target).await {
        Ok(true) => {
            let session = state.session.as_ref().expect("restored session");
            if !binding.matches(api, session) {
                return Ok(Value::Null);
            }
            Ok(session)
        }
        Ok(false) => {
            return Ok(json!({"active": false, "changed": false, "more": false, "signInRequired": true}));
        }
        Err(issue) => Err(issue),
    };
    if repair::identify(&root, &mut binding)? {
        save(&path, &binding, false)?;
    }
    let key_target = credentials::project_target(
        &window.config().identifier,
        &api.url,
        binding.account,
        binding.project,
    );
    let key = credentials::read_project(&key_target)?
        .ok_or("Unlock this project's Lode Sync key on this device.")?;
    let dir = journal_dir(&path, &binding);
    let (mut worker, capture, binding) = prepare_worker(root, path, binding, dir.clone()).await?;
    let result = match session {
        Ok(session) => round(&mut worker, &dir, api, session, &key, &binding, &capture).await,
        Err(issue) => Err(issue),
    };
    let mut reply = match result {
        Ok(reply) => reply,
        Err(issue) => json!({"active": true, "changed": false, "more": false, "issue": issue}),
    };
    if reply["active"] == true {
        let mut activity = worker.activity(&binding, Some(&capture), Some(&key));
        if reply["issue"].is_null() && reply["more"] == false && activity.caught_up() {
            worker.record_success(&mut activity);
        }
        reply["activity"] = json!(activity);
    }
    Ok(reply)
}

async fn prepare_worker(root: PathBuf, path: PathBuf, mut binding: Binding, dir: PathBuf)
    -> Result<(Worker, Capture, Binding)>
{
    local(move || {
        let mut catalog = scan(&root)?;
        exclusions::refresh(&root, &path, &catalog, &mut binding)?;
        let mut worker = Worker::open(root, &dir, binding.project).map_err(local_error)?;
        if !worker.journal.pending_applies.is_empty() {
            worker.resume_applies(&binding).map_err(local_error)?;
            catalog = scan(&worker.root)?;
            exclusions::refresh(&worker.root, &path, &catalog, &mut binding)?;
        }
        let capture = worker.capture(catalog, &binding).map_err(local_error)?;
        Ok((worker, capture, binding))
    }).await
}

pub(super) async fn verify_sync(
    root: PathBuf, path: PathBuf, mut binding: Binding, api: &Api, session: &Session, key: &crypto::Key,
) -> Result<Value> {
    if binding.consent.paused() || (!binding.linked && !binding.consent.approved()) {
        return Err("Resume Lode Sync before verifying this project.".into());
    }
    folder_service_check(&root)?;
    if repair::identify(&root, &mut binding)? {
        save(&path, &binding, false)?;
    }
    let dir = journal_dir(&path, &binding);
    let (mut worker, _, binding) = prepare_worker(root.clone(), path, binding, dir).await?;
    let mut index = BTreeMap::new();
    for (&id, item) in &worker.journal.items {
        if item.revision != 0 {
            index.insert(id, item.revision);
        }
    }
    // This includes attachment metadata and rows already saved for normal retry.
    for (&id, row) in &worker.journal.deferred {
        let revision = revision(&row["revision"]).map_err(local_error)?;
        let saved = index.entry(id).or_default();
        *saved = (*saved).max(revision);
    }
    let report = pull::verify(api, session, binding.project, index,
        || folder_service_check(&root).map_err(io::Error::other),
        |row| worker.apply(row, key, &binding, false),
    ).await.map_err(local_error)?;
    Ok(json!(report))
}

pub(super) fn initial_pull_finished(root: &Path, path: &Path, binding: &Binding) -> Result<bool> {
    let worker = Worker::open(root.to_owned(), &journal_dir(path, binding), binding.project)
        .map_err(local_error)?;
    Ok(worker.journal.initial_pull_finished)
}

pub(super) fn rebuild(root: PathBuf, path: &Path, binding: &Binding) -> Result<()> {
    let dir = journal_dir(path, binding);
    // Validate the journal before resetting the derived cursor. It may be the
    // only place a pending edit or an interrupted write is still recorded.
    let unreadable = "The local edit journal could not be read. Open a fresh copy to recover the cloud files.";
    if !dir.join("worker.json").try_exists().map_err(local_error)? {
        // A worker may never have run on a new folder. An earlier checkpoint
        // with a missing journal means the local revisions can no longer be verified.
        let checkpoint = Checkpoint::open(&dir, binding.project).map_err(|_| unreadable)?;
        if checkpoint.cursor() != 0 {
            return Err(unreadable.into());
        }
    }
    Worker::open(root, &dir, binding.project).map_err(|_| unreadable)?;
    Checkpoint::request_rebuild(&dir, binding.project).map_err(local_error)
}

pub(super) fn matches_legacy_folder(root: &Path, path: &Path, binding: &Binding) -> Result<bool> {
    let worker = Worker::open(root.to_owned(), &journal_dir(path, binding), binding.project)
        .map_err(local_error)?;
    let mut tracked = worker.journal.items.values().filter_map(|item| {
        let path = item.pending.as_ref().and_then(|change| change.record.as_ref())
            .map(|record| &record.path).or_else(|| item.baseline.as_ref().map(|stamp| &stamp.path))?;
        Some((path, item.kind, item.identity?))
    }).peekable();
    Ok(tracked.peek().is_some() && tracked.all(|(path, kind, identity)| {
        vault::observe(root, path, kind).is_ok_and(|file| file.identity == identity)
    }))
}

async fn round(
    worker: &mut Worker,
    dir: &Path,
    api: &Api,
    session: &Session,
    key: &crypto::Key,
    binding: &Binding,
    capture: &Capture,
) -> Result<Value> {
    if binding.consent.paused() {
        return Ok(Value::Null);
    }
    folder_service_check(&worker.root)?;
    let mut checkpoint = Checkpoint::open(dir, binding.project).map_err(local_error)?;
    if checkpoint.needs_rebuild() {
        let outcome = checkpoint.recover_snapshot(api, session, || Ok(()), |row| {
            folder_service_check(&worker.root).map_err(io::Error::other)?;
            worker.apply(row, key, binding, false)
        }).await.map_err(local_error)?;
        if outcome == Outcome::SnapshotRequired {
            return Err("The cloud project changed during repair. Lode will try again.".into());
        }
        return Ok(json!({"active": true, "changed": true, "more": true}));
    }
    // Try lost acknowledgments first. Pull holds competing rows for claims
    // that still need a reply while continuing with other items.
    worker.failed_uploads_this_round.clear();
    let mut blocked = None;
    if allow_pull(worker.send(api, session, key, binding, capture, true).await, &mut blocked)? {
        return Ok(json!({"active": true, "changed": true, "more": true}));
    }
    // Initial approval is matched before pull can change its reviewed catalog.
    if blocked.is_none() && binding.consent.approved()
        && binding.consent.needs_first_review(worker.journal.first_sent)
        && allow_pull(worker.send(api, session, key, binding, capture, false).await, &mut blocked)?
    {
        return Ok(json!({"active": true, "changed": true, "more": true}));
    }
    let cursor = checkpoint.cursor();
    let response = api
        .post(
            "rest/v1/rpc/lode_sync_pull",
            Some(&session.access),
            json!({
                "p_project_id": binding.project, "p_after": cursor.to_string(),
            }),
        )
        .await
        .map_err(|e| e.message())?;
    folder_service_check(&worker.root)?;
    let outcome = checkpoint
        .apply_page(cursor, response, |_, row| {
            worker.apply(row, key, binding, false)
        })
        .map_err(local_error)?;
    let mut changed = checkpoint.cursor() != cursor;
    if outcome == Outcome::SnapshotRequired {
        let snapshot = checkpoint
            .recover_snapshot(api, session, || Ok(()), |row| {
                folder_service_check(&worker.root).map_err(io::Error::other)?;
                worker.apply(row, key, binding, false)
            })
            .await
            .map_err(local_error)?;
        if snapshot == Outcome::SnapshotRequired {
            return Err("The cloud snapshot expired during download. Lode will retry.".into());
        }
        changed = true;
    } else if outcome == (Outcome::Applied { has_more: false }) {
        changed |= worker.retry_downloads(key, binding).map_err(local_error)?;
        if !worker.journal.initial_pull_finished {
            worker.journal.initial_pull_finished = true;
            worker.save().map_err(local_error)?;
        }
        if blocked.is_none() {
            changed |= allow_pull(worker.send(api, session, key, binding, capture, false).await, &mut blocked)?;
        }
    }
    worker.clean_retired_folders(binding).map_err(local_error)?;
    if outcome == (Outcome::Applied { has_more: false })
        && attachment_changes::receive(worker, api, session, key, binding).await?
    {
        return Ok(json!({"active": true, "changed": true, "more": true}));
    }
    if let Some(message) = blocked {
        return Err(message);
    }
    if outcome == (Outcome::Applied { has_more: false }) {
        history::send(worker, api, session, key, binding).await?;
        if uploads::send(worker, api, session, key, binding).await? {
            return Ok(json!({"active": true, "changed": changed, "more": true}));
        }
        if attachment_changes::sync(worker, api, session, key, binding, &capture.attachments).await? {
            return Ok(json!({"active": true, "changed": changed, "more": true}));
        }
        if uploads::queue_new(worker, api, session, key, binding, &capture.attachments).await? {
            uploads::send(worker, api, session, key, binding).await?;
            return Ok(json!({"active": true, "changed": changed, "more": true}));
        }
    }
    let more = changed || worker.journal.items.iter().any(|(id, item)| {
        !capture.blocked.contains(id)
            && !worker.journal.upload_failures.contains_key(id)
            && !worker.journal.download_failures.contains_key(id)
            && !worker.journal.pending_applies.contains_key(id)
            && item.pending.as_ref().is_some_and(|change| worker.can_send(*id, item, change, binding, None))
    });
    let issue = (capture.missing_exclusion && outcome == (Outcome::Applied { has_more: false }))
        .then_some("An excluded note could not be located. Review upload selection before syncing unverified notes.");
    Ok(json!({"active": true, "changed": changed, "more": more, "issue": issue}))
}

fn conflict_copy(mut record: Record, item: Uuid, rev: u64, side: &str) -> Record {
    if let Some(path) = recover_path(&record.path, record.text.is_some()) {
        record.path = path;
    }
    let parent = record
        .path
        .rsplit_once('/')
        .map(|(parent, _)| format!("{parent}/"))
        .unwrap_or_default();
    let leaf = record.path.rsplit('/').next().unwrap_or_default();
    let stem = if record.path == super::super::record::PROJECT_SETTINGS_PATH {
        super::super::record::PROJECT_SETTINGS_TITLE
    } else if record.text.is_some() {
        &leaf[..leaf.len().saturating_sub(3)]
    } else {
        leaf
    };
    let stem: String = stem.chars().take(32).collect();
    let ext = if record.text.is_some() { ".md" } else { "" };
    let leaf = format!("{stem} (sync conflict {side} {item}-{rev}){ext}");
    let path = format!("{parent}{leaf}");
    record.path = if super::super::record::relative_path_ok(&path) { path } else { leaf };
    record
}
