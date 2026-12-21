use super::*;
use std::collections::BTreeSet;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Activity {
    project_id: Uuid,
    paused: bool,
    download_only: bool,
    last_success: Option<u64>,
    uploads: BTreeSet<String>,
    downloads: BTreeSet<String>,
    blocked: BTreeSet<String>,
    local_only: Vec<FileIssue>,
    failed_uploads: Vec<FileIssue>,
    failed_downloads: Vec<FileIssue>,
    note_reviews: Vec<String>,
    attachment_reviews: usize,
    attachment_upload_review: Option<uploads::QueuedUpload>,
}

impl Activity {
    pub(super) fn caught_up(&self) -> bool {
        self.uploads.is_empty() && self.downloads.is_empty() && self.blocked.is_empty()
            && self.local_only.is_empty() && self.failed_uploads.is_empty() && self.failed_downloads.is_empty()
    }
}

impl Worker {
    pub(super) fn index_saved_copies(&mut self, catalog: &[Entry]) -> bool {
        if self.journal.note_reviews_indexed {
            return false;
        }
        for entry in catalog.iter().filter(|entry| entry.kind == Kind::Note) {
            let Some((_, tag)) = entry
                .path
                .strip_suffix(").md")
                .and_then(|path| path.rsplit_once(" (sync conflict "))
            else {
                continue;
            };
            let Some((name, revision)) = tag.rsplit_once('-') else {
                continue;
            };
            let Some(start) = name.len().checked_sub(36) else {
                continue;
            };
            let Some((side, id)) = name.split_at_checked(start) else {
                continue;
            };
            let Ok(id) = Uuid::parse_str(id) else {
                continue;
            };
            let Ok(revision) = revision.parse::<u64>() else {
                continue;
            };
            let Some(item) = self.journal.items.get(&id).filter(|item| {
                item.kind == FileKind::Note && revision > 0 && revision <= item.revision
            }) else {
                continue;
            };
            let original = match side.strip_suffix(' ') {
                Some("cloud") => item.collision_path.clone(),
                Some("local" | "queued") => item.baseline.as_ref().map(|base| base.path.clone()),
                Some(side)
                    if side.strip_prefix("local-").is_some_and(|hash| {
                        hash.len() == 12 && hash.bytes().all(|byte| byte.is_ascii_hexdigit())
                    }) =>
                {
                    item.baseline.as_ref().map(|base| base.path.clone())
                }
                _ => continue,
            };
            self.journal
                .note_reviews
                .entry(entry.path.clone())
                .or_insert(original.filter(|path| path != &entry.path));
        }
        self.journal.note_reviews_indexed = true;
        true
    }

    pub(super) fn activity(
        &self,
        binding: &Binding,
        capture: Option<&Capture>,
        key: Option<&crypto::Key>,
    ) -> Activity {
        let changes = &self.journal.attachment_changes;
        let mut activity = Activity {
            project_id: binding.project,
            paused: binding.consent.paused(),
            download_only: !binding.consent.approved(),
            last_success: fs::read(self.path.with_file_name("last-sync.json"))
                .ok()
                .and_then(|data| serde_json::from_slice(&data).ok()),
            uploads: BTreeSet::new(),
            downloads: BTreeSet::new(),
            blocked: BTreeSet::new(),
            local_only: self.journal.local_only.iter().map(|(path, reason)| FileIssue::new(path, reason)).collect(),
            failed_uploads: self.journal.upload_failures.iter()
                .filter(|(id, failure)| !self.journal.local_only.contains_key(&failure.issue.path)
                    && self.journal.download_failures.get(id)
                        .is_none_or(|download| download.reason != failure.issue.reason))
                .map(|(_, failure)| failure.issue.clone())
                .collect(),
            failed_downloads: self.journal.download_failures.values().cloned().collect(),
            note_reviews: self
                .journal
                .note_reviews
                .keys()
                .filter(|path| self.root.join(path).is_file())
                .cloned()
                .collect(),
            attachment_reviews: changes.review_count(),
            attachment_upload_review: None,
        };
        for (id, item) in &self.journal.items {
            if self.journal.upload_failures.contains_key(id) || self.journal.download_failures.contains_key(id) {
                continue;
            }
            let change = item
                .pending
                .as_ref()
                .or_else(|| item.claimed.as_ref().map(|claim| &claim.source));
            if let Some(change) =
                change.filter(|change| scope(binding, &change.path, item.kind, false))
            {
                if capture.is_some_and(|capture| capture.blocked.contains(id))
                    || item.collision_path.is_some()
                {
                    activity.blocked.insert(change.path.clone());
                } else if binding.consent.approved() {
                    activity.uploads.insert(change.path.clone());
                }
            } else if capture.is_some_and(|capture| capture.blocked.contains(id)) {
                if let Some(base) = item
                    .baseline
                    .as_ref()
                    .filter(|base| scope(binding, &base.path, item.kind, false))
                {
                    activity.blocked.insert(base.path.clone());
                }
            }
            // A newer row for an item with an outstanding upload is held until its acknowledgment is known.
            if item.claimed.is_some() && self.journal.deferred.contains_key(id) {
                if let Some(change) = change {
                    activity.downloads.insert(change.path.clone());
                }
            }
        }
        for plan in self.journal.pending_applies.values().filter(|plan| {
            !self.journal.download_failures.contains_key(&plan.item)
        }) {
            if let Some(path) = plan
                .write
                .as_ref()
                .map(|record| &record.path)
                .or(plan.last_path.as_ref())
            {
                activity.downloads.insert(path.clone());
            }
        }
        if let Some(path) = changes.pending_path() {
            activity.uploads.insert(path.to_owned());
        }
        if let Some(queued) =
            key.and_then(|key| uploads::queued_upload(self, binding, key).ok().flatten())
        {
            activity.uploads.insert(queued.path.clone());
            if queued.resume_approval_id.is_some() {
                activity.attachment_upload_review = Some(queued);
            }
        }
        activity.blocked.retain(|path| !self.journal.local_only.contains_key(path));
        activity
    }

    pub(super) fn record_success(&self, activity: &mut Activity) {
        let now = now_ms();
        // The open app receives the exact time. Coalesce disk writes during idle polling.
        if activity
            .last_success
            .is_none_or(|last| now.saturating_sub(last) >= 60_000 || last > now)
        {
            let _ = save_json(&self.path.with_file_name("last-sync.json"), &now);
        }
        activity.last_success = Some(now);
    }
}

pub(in crate::lode_sync::windows_beta::project) fn activity(
    root: PathBuf,
    path: &Path,
    binding: &Binding,
    key: Option<&crypto::Key>,
) -> Result<Value> {
    let worker =
        Worker::open(root, &journal_dir(path, binding), binding.project).map_err(local_error)?;
    Ok(json!(worker.activity(binding, None, key)))
}

pub(in crate::lode_sync::windows_beta::project) fn note_review(
    root: PathBuf,
    path: &Path,
    binding: &Binding,
    note: &str,
    keep_both: bool,
) -> Result<Value> {
    let mut worker =
        Worker::open(root, &journal_dir(path, binding), binding.project).map_err(local_error)?;
    let other = worker
        .journal
        .note_reviews
        .get(note)
        .ok_or("This copy is no longer waiting for review.")?;
    if keep_both {
        worker.journal.note_reviews.remove(note);
        worker.save().map_err(local_error)?;
        return Ok(Value::Null);
    }
    let read = |path: &str| match vault::observe(&worker.root, path, FileKind::Note) {
        Ok(note) => Ok(note.record.text),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(local_error(error)),
    };
    let saved = read(note)?.ok_or("This saved copy has moved or was deleted.")?;
    let current = other.as_deref().map(read).transpose()?.flatten();
    Ok(json!({"path": note, "saved": saved, "otherPath": other, "other": current}))
}
