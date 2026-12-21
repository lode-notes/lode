//! Local file-upload consent. Enrollment and linking never grant it.
use super::*;
use std::io::{self, Read};
use worker::vault;

const REVIEW_CHANGED: &str =
    "The upload preview expired or the selection changed. Review a new preview.";
const PAUSED: &str = "Resume this project's sync before approving a file upload.";
static DRAFTS: async_runtime::Mutex<BTreeMap<PathBuf, Review>> =
    async_runtime::Mutex::const_new(BTreeMap::new());

#[derive(Clone, Default, PartialEq, Eq, Deserialize, Serialize)]
pub(super) struct Consent {
    paused: bool,
    // Only a fingerprint of the reviewed scoped catalog goes in the binding.
    // Metadata-only approvals from the old field name require a new review.
    #[serde(rename = "first_upload_content_v2")]
    first_upload: Option<[u8; 32]>,
    #[serde(default)]
    approval_id: Option<Uuid>,
    #[serde(default)]
    empty_link: bool,
    #[serde(default)]
    exclusion_review_needed: bool,
}

impl Consent {
    pub(super) fn paused(&self) -> bool {
        self.paused
    }

    pub(super) fn approved(&self) -> bool {
        !self.paused
            && self.approval_id.is_some()
            && (self.first_upload.is_some() || self.empty_link)
    }

    pub(super) fn approval_id(&self) -> Option<Uuid> {
        self.approval_id
    }

    pub(super) fn needs_first_review(&self, sent: Option<Uuid>) -> bool {
        !self.empty_link && sent != self.approval_id
    }

    pub(super) fn exclusion_review_needed(&self) -> bool {
        self.exclusion_review_needed
    }

    pub(super) fn require_exclusion_review(&mut self) {
        self.exclusion_review_needed = true;
    }

    pub(super) fn allow_empty_link() -> Self {
        Self {
            empty_link: true,
            approval_id: Some(Uuid::new_v4()),
            ..Self::default()
        }
    }

    pub(super) fn approve(entries: &[ReviewedEntry]) -> Self {
        Self {
            first_upload: Some(fingerprint(entries)),
            approval_id: Some(Uuid::new_v4()),
            ..Self::default()
        }
    }
}

pub(super) struct Review {
    id: Uuid,
    expires: Instant,
    path: PathBuf,
    binding: Binding,
    selection: Selection,
    entries: Vec<ReviewedEntry>,
}

#[derive(PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ReviewedEntry {
    #[serde(flatten)]
    pub(super) entry: Entry,
    #[serde(skip)]
    sha256: Option<[u8; 32]>,
    blocked_reason: Option<String>,
}

impl ReviewedEntry {
    // Use the exact source bytes that form the outgoing plaintext. Folder records
    // use an empty slice; a tombstone has no source and must never match.
    pub(super) fn matches_source(&self, path: &str, kind: Kind, source: Option<&[u8]>) -> bool {
        let Some(bytes) = source else { return false };
        self.blocked_reason.is_none()
            && self.entry.path == path
            && self.entry.kind == kind
            && self.entry.bytes == bytes.len() as u64
            && self
                .sha256
                .is_none_or(|expected| Sha256::digest(bytes).as_slice() == expected)
    }
}

pub(super) fn load_bound(path: &Path, api: &Api, session: &Session) -> Result<Binding> {
    let binding = load(path)?.ok_or("Set up Lode Sync for this project first.")?;
    if !binding.matches(api, session) {
        return Err(
            "This project is enrolled with a different Lode Sync account or service.".into(),
        );
    }
    if !binding.confirmed {
        return Err("Complete this project's enrollment first.".into());
    }
    Ok(binding)
}

pub(super) fn prepare(
    root: &Path,
    path: PathBuf,
    binding: Binding,
    selection: Selection,
) -> Result<Review> {
    if binding.consent.paused {
        return Err(PAUSED.into());
    }
    let entries = reviewed_entries(root, &selection)?;
    if entries.is_empty() {
        return Err("There are no files or folders in this upload selection.".into());
    }
    Ok(Review {
        id: Uuid::new_v4(),
        expires: Instant::now() + Duration::from_secs(15 * 60),
        path,
        binding,
        selection,
        entries,
    })
}

pub(super) async fn offer(review: Review) -> Value {
    let view = json!({"draftId": review.id, "entries": review.entries});
    let mut drafts = DRAFTS.lock().await;
    let now = Instant::now();
    drafts.retain(|_, review| review.expires > now);
    drafts.insert(review.path.clone(), review);
    view
}

pub(super) async fn clear(id: Option<Uuid>) {
    DRAFTS
        .lock()
        .await
        .retain(|_, review| id.is_some_and(|id| id != review.id));
}

pub(super) async fn clear_project(path: &Path) {
    DRAFTS.lock().await.remove(path);
}

pub(super) async fn take(path: &Path, binding: &Binding, id: &str) -> Result<Review> {
    let id = Uuid::parse_str(id).map_err(|_| REVIEW_CHANGED)?;
    let mut drafts = DRAFTS.lock().await;
    let now = Instant::now();
    drafts.retain(|_, review| review.expires > now);
    if !drafts
        .get(path)
        .is_some_and(|review| review.id == id && review.binding == *binding)
    {
        return Err(REVIEW_CHANGED.into());
    }
    Ok(drafts.remove(path).expect("checked review"))
}

pub(super) fn confirm(root: &Path, review: Review) -> Result<Binding> {
    let Review {
        path,
        mut binding,
        selection,
        entries,
        ..
    } = review;
    binding.selection = selection;
    exclusions::remember(root, &mut binding)?;
    if reviewed_entries(root, &binding.selection)? != entries {
        return Err(REVIEW_CHANGED.into());
    }
    binding.consent = Consent::approve(&entries);
    save(&path, &binding, false)?;
    Ok(binding)
}

pub(super) fn set_paused(path: &Path, binding: &mut Binding, paused: bool) -> Result<()> {
    if binding.consent.paused != paused {
        let mut updated = binding.clone();
        updated.consent = Consent {
            paused,
            exclusion_review_needed: binding.consent.exclusion_review_needed,
            ..Consent::default()
        };
        save(path, &updated, false)?;
        *binding = updated;
    }
    Ok(())
}

// Call under the binding's single-writer lock before dispatching the first
// file request. The worker must also match the request's source against a
// returned entry; a fresh catalog alone says nothing about an older outbox item.
pub(super) fn recheck_first_upload(root: &Path, binding: &Binding) -> Result<Vec<ReviewedEntry>> {
    let expected = binding
        .consent
        .first_upload
        .filter(|_| binding.confirmed && !binding.consent.paused)
        .ok_or("Review and approve the file selection before the first upload.")?;
    let fresh = reviewed_entries(root, &binding.selection)?;
    if fresh.is_empty() || fingerprint(&fresh) != expected {
        return Err(REVIEW_CHANGED.into());
    }
    Ok(fresh)
}

pub(super) fn reviewed_entries(root: &Path, selection: &Selection) -> Result<Vec<ReviewedEntry>> {
    let entries = preview(scan(root)?, selection)?;
    check_scan_limit(root, entries.iter())?;
    Ok(entries
        .into_iter()
        .map(|entry| {
            let (sha256, blocked_reason) = match preflight(root, &entry) {
                Ok(hash) => (hash, None),
                Err(reason) => (None, Some(reason.to_owned())),
            };
            ReviewedEntry {
                entry,
                sha256,
                blocked_reason,
            }
        })
        .collect())
}

fn preflight(root: &Path, entry: &Entry) -> std::result::Result<Option<[u8; 32]>, &'static str> {
    if let Some(reason) = entry.size_block() {
        return Err(reason);
    }
    if !record::relative_path_ok(&entry.path) {
        return Err("This path contains a name that Lode Sync cannot use");
    }
    const UNREADABLE: &str = "Lode could not read this path for the upload review";
    let folder = entry.kind == Kind::Folder;
    let (mut file, _pins) = vault::open_entry(root, &entry.path, folder).map_err(|_| UNREADABLE)?;
    if folder {
        return Ok(None);
    }
    let info = file.metadata().map_err(|_| UNREADABLE)?;
    if info.len() != entry.bytes || file_times(&info) != (entry.modified, entry.created) {
        return Err("The file changed during review. Preview again to include the new version");
    }
    let mut digest = Sha256::new();
    let mut source = (&mut file).take(entry.bytes);
    let read = if entry.kind == Kind::Note {
        let mut bytes = Vec::new();
        let read = source.read_to_end(&mut bytes).map_err(|_| UNREADABLE)?;
        std::str::from_utf8(&bytes).map_err(|_| record::NOTE_ENCODING)?;
        digest.update(&bytes);
        read as u64
    } else {
        io::copy(&mut source, &mut digest).map_err(|_| UNREADABLE)?
    };
    if read != entry.bytes || vault::changed(&info, &file.metadata().map_err(|_| UNREADABLE)?) {
        return Err("The file changed during review. Preview again to include the new version");
    }
    Ok(Some(digest.finalize().into()))
}

fn fingerprint(entries: &[ReviewedEntry]) -> [u8; 32] {
    let mut digest = Sha256::new();
    digest.update(b"lode-sync-upload-preview-v2\0");
    for ReviewedEntry { entry, sha256, .. } in
        entries.iter().filter(|entry| entry.blocked_reason.is_none())
    {
        digest.update((entry.path.len() as u64).to_le_bytes());
        digest.update(entry.path.as_bytes());
        digest.update([match entry.kind {
            Kind::Folder => 1,
            Kind::Note => 2,
            Kind::Attachment => 3,
        }]);
        digest.update(entry.bytes.to_le_bytes());
        digest.update(entry.modified.to_le_bytes());
        digest.update(entry.created.to_le_bytes());
        if let Some(sha256) = sha256 {
            digest.update(sha256);
        }
    }
    digest.finalize().into()
}
