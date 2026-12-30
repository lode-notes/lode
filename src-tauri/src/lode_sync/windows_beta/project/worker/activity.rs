use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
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
    note_reviews: BTreeSet<String>,
    conflict_notes: BTreeSet<String>,
    rename_paths: Vec<RenameIssue>,
    attachment_reviews: usize,
    attachment_transfer: Option<uploads::QueuedUpload>,
    attachment_upload_review: Option<uploads::QueuedUpload>,
}

impl Activity {
    pub(super) fn caught_up(&self) -> bool {
        self.uploads.is_empty() && self.downloads.is_empty() && self.blocked.is_empty()
            && self.local_only.is_empty() && self.failed_uploads.is_empty() && self.failed_downloads.is_empty()
            && self.rename_paths.is_empty()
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
                .map(String::as_str)
                .chain(self.journal.items.values().filter_map(|item| {
                    // Earlier versions could dismiss a review without resolving its collision.
                    item.unresolved_note_collision().map(|(copy, _)| copy)
                }))
                .filter(|path| self.root.join(path).is_file())
                .map(str::to_owned)
                .collect(),
            conflict_notes: self.journal.note_reviews.iter()
                .filter(|(copy, _)| self.root.join(copy).is_file())
                .filter_map(|(_, original)| original.clone())
                .chain(self.journal.items.values().filter_map(|item| {
                    let (copy, original) = item.unresolved_note_collision()?;
                    self.root.join(copy).is_file().then(|| original.to_owned())
                }))
                .collect(),
            attachment_reviews: changes.review_count(),
            attachment_transfer: None,
            attachment_upload_review: None,
            rename_paths: Vec::new(),
        };
        let mut rename_paths: BTreeMap<_, _> = capture.into_iter()
            .flat_map(|capture| &capture.rename_paths)
            .map(|(path, &kind)| (path.clone(), RenameIssue { path: path.clone(), kind, original_path: None }))
            .collect();
        for (id, item) in &self.journal.items {
            if let Some(original) = item.collision_path.as_deref().filter(|original| {
                item.collision_resolving && scope(binding, original, item.kind, false)
                    && self.root.join(original).is_file()
            }) {
                activity.blocked.insert(original.to_owned());
            }
            if self.journal.upload_failures.contains_key(id) || self.journal.download_failures.contains_key(id) {
                continue;
            }
            let change = item
                .pending
                .as_ref()
                .or_else(|| item.claimed.as_ref().map(|claim| &claim.source));
            if let Some(original) = self.journal.recovered_names.get(id) {
                if let Some(base) = item.baseline.as_ref().filter(|base| self.root.join(&base.path).exists()) {
                    let path = &base.path;
                    let kind = if item.kind == FileKind::Note { Kind::Note } else { Kind::Folder };
                    rename_paths.insert(path.clone(), RenameIssue {
                        path: path.clone(),
                        kind,
                        original_path: Some(original.clone()),
                    });
                    if change.is_none_or(|change| change.path == *path && change.record.is_some()) {
                        continue;
                    }
                }
            }
            if change.is_some_and(|change| overlong_component(&change.path).is_some()) {
                continue;
            }
            if let Some(change) =
                change.filter(|change| scope(binding, &change.path, item.kind, false))
            {
                if capture.is_some_and(|capture| capture.blocked.contains(id))
                    || self.collision_blocks_upload(item, change, binding)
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
            } else if queued.progress.is_some() {
                activity.attachment_transfer = Some(queued);
            }
        }
        activity.blocked.retain(|path| !self.journal.local_only.contains_key(path));
        activity.rename_paths = rename_paths.into_values().collect();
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

pub(in crate::lode_sync::windows_beta::project) fn note_conflicts(
    root: PathBuf,
    path: &Path,
    binding: &Binding,
    note: &str,
    keep: Option<&str>,
    trashed: &[String],
) -> Result<Value> {
    let mut worker =
        Worker::open(root, &journal_dir(path, binding), binding.project).map_err(local_error)?;
    if !worker.journal.note_reviews_indexed {
        worker.index_saved_copies(&scan(&worker.root)?);
    }
    for copy in trashed {
        if worker.journal.note_reviews.get(copy).and_then(Option::as_deref) == Some(note)
            && !worker.root.join(copy).try_exists().map_err(local_error)?
            && !worker.journal.items.values().any(|item| {
                item.unresolved_note_collision().is_some_and(|(path, _)| path == copy)
            })
        {
            worker.journal.note_reviews.remove(copy);
        }
    }
    if !trashed.is_empty() {
        worker.save().map_err(local_error)?;
        return Ok(Value::Null);
    }
    let collisions: BTreeMap<_, _> = worker.journal.items.iter().filter_map(|(&id, item)| {
        let (copy, original) = item.unresolved_note_collision()?;
        (original == note).then(|| (copy.to_owned(), id))
    }).collect();
    let paths: BTreeSet<_> = worker.journal.note_reviews.iter()
        .filter(|(_, original)| original.as_deref() == Some(note))
        .map(|(copy, _)| copy.clone())
        .chain(collisions.keys().cloned())
        .filter(|copy| copy != note && worker.root.join(copy).is_file())
        .collect();
    if paths.is_empty() {
        return Ok(Value::Null);
    }
    let current = vault::observe(&worker.root, note, FileKind::Note).map_err(local_error)?;
    let copies: Vec<_> = paths.iter()
        .map(|copy| vault::observe(&worker.root, copy, FileKind::Note))
        .collect::<io::Result<_>>().map_err(local_error)?;
    let revisions: BTreeMap<_, _> = worker.journal.items.iter().filter_map(|(id, item)| {
        let related = |path: &str| path == note || paths.contains(path);
        (item.baseline.as_ref().is_some_and(|base| related(&base.path))
            || item.collision_path.as_deref().is_some_and(related)
            || item.pending.as_ref().is_some_and(|change| related(&change.path))
            || item.claimed.as_ref().is_some_and(|claim| related(&claim.source.path)))
            .then_some((id, (item.revision, item.claimed.as_ref().map(|claim| claim.operation))))
    }).collect();
    let versions: Vec<_> = std::iter::once(&current).chain(&copies)
        .map(|version| (version.record.stamp(), version.identity)).collect();
    let body = serde_json::to_vec(&(versions, revisions, &collisions)).map_err(|error| error.to_string())?;
    let revision = STANDARD.encode(digest(&body));
    let blocked = collisions.iter().any(|(copy, id)| {
        binding.consent.paused() || !binding.consent.approved()
            || !scope(binding, note, FileKind::Note, false)
            || !scope(binding, copy, FileKind::Note, false)
            || worker.journal.pending_applies.contains_key(id)
            || worker.journal.items[id].claimed.is_some()
    });
    if let Some(expected) = keep {
        if expected != revision || blocked {
            return Ok(Value::Null);
        }
        for copy in &copies {
            if let Some(id) = collisions.get(&copy.record.path) {
                if binding.excluded_note_ids.values().any(|identity| *identity == copy.identity) {
                    return Err("The saved copy is excluded from uploads.".into());
                }
                let item = worker.journal.items.get_mut(id).unwrap();
                item.collision_resolving = true;
                item.pending = Some(Change { path: copy.record.path.clone(), record: Some(copy.record.clone()) });
                item.due = 0;
                worker.journal.upload_failures.remove(id);
            }
            worker.journal.note_reviews.remove(&copy.record.path);
        }
        worker.save().map_err(local_error)?;
    }
    Ok(json!({
        "revision": revision, "original": current.record, "copies": copies.into_iter().map(|copy| copy.record).collect::<Vec<_>>(),
        "separatePathsOnly": !collisions.is_empty(), "blocked": blocked,
    }))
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
    if !worker.journal.note_reviews_indexed {
        worker.index_saved_copies(&scan(&worker.root)?);
    }
    let collision = worker.journal.items.iter().find_map(|(&id, item)| {
        let (copy, original) = item.unresolved_note_collision()?;
        (copy == note).then_some((id, original))
    });
    let other_path = if let Some((_, original)) = collision {
        Some(original)
    } else {
        worker.journal.note_reviews.get(note)
            .ok_or("This copy is no longer waiting for review.")?.as_deref()
    };
    let resolution_blocked = collision.and_then(|(id, original)| {
        if binding.consent.paused() {
            Some("Resume sync to resolve this collision.")
        } else if !binding.consent.approved()
            || !scope(binding, note, FileKind::Note, false)
            || !scope(binding, original, FileKind::Note, false)
        {
            Some("Approve an upload selection that includes both paths before resolving this collision.")
        } else if worker.journal.pending_applies.contains_key(&id) || worker.journal.items[&id].claimed.is_some() {
            Some("Sync must finish processing the saved copy before it can resolve this collision.")
        } else {
            None
        }
    });
    if keep_both {
        let resolution = if let Some((id, original)) = collision {
            if let Some(reason) = resolution_blocked {
                return Err(reason.into());
            }
            let copy = vault::observe(&worker.root, note, FileKind::Note).map_err(local_error)?;
            if binding.excluded_note_ids.values().any(|identity| *identity == copy.identity) {
                return Err("The saved copy is excluded from uploads.".into());
            }
            let result = json!({"path": note, "otherPath": original});
            let item = worker.journal.items.get_mut(&id).unwrap();
            item.collision_resolving = true;
            item.pending = Some(Change { path: note.to_owned(), record: Some(copy.record) });
            item.due = 0;
            worker.journal.upload_failures.remove(&id);
            result
        } else {
            Value::Null
        };
        worker.journal.note_reviews.remove(note);
        worker.save().map_err(local_error)?;
        return Ok(resolution);
    }
    let read = |path: &str| match vault::observe(&worker.root, path, FileKind::Note) {
        Ok(note) => Ok(note.record.text),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(local_error(error)),
    };
    let saved = read(note)?.ok_or("This saved copy has moved or was deleted.")?;
    let current = other_path.map(read).transpose()?.flatten();
    Ok(json!({
        "path": note, "saved": saved, "otherPath": other_path, "other": current,
        "collision": collision.is_some(), "resolutionBlocked": resolution_blocked
    }))
}
