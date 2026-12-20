//! Propagate edits only after this device has observed the matching cloud bytes.
use super::*;
use crate::lode_sync::windows_beta::{
    attachment::{Blob, Metadata, PLAINTEXT_LIMIT},
    attachment_upload::{AttachmentEdit, EditReply, Upload},
};

#[derive(Clone, Deserialize, Serialize)]
struct Tracked {
    path: String,
    revision: u64,
    file: vault::AttachmentFile,
}

#[derive(Clone, Deserialize, Serialize)]
struct Pending {
    source: String,
    target: Option<Tracked>,
    approval: Uuid,
    request: AttachmentEdit,
}

#[derive(Default, Deserialize, Serialize)]
pub(super) struct State {
    tracked: BTreeMap<Uuid, Tracked>,
    trash: BTreeMap<Uuid, u64>,
    pending: Option<Pending>,
}

impl State {
    pub(super) fn holds_path(&self, path: &str) -> bool {
        let path = folded(path);
        self.tracked
            .values()
            .any(|tracked| folded(&tracked.path) == path)
    }
}

pub(in crate::lode_sync::windows_beta::project) fn track_trash(
    root: PathBuf,
    path: &Path,
    binding: &Binding,
    attachment: &str,
) -> Result<()> {
    if !binding.selection.follow_attachment_changes || uploads::permit(binding, attachment).is_err()
    {
        return Ok(());
    }
    let mut worker = Worker::open(root, &journal_dir(path, binding.project), binding.project)
        .map_err(local_error)?;
    let changes = &mut worker.journal.attachment_changes;
    let mut matching = changes
        .tracked
        .iter()
        .filter(|(_, track)| track.path == attachment);
    if let Some((&item, tracked)) = matching.next() {
        if matching.next().is_none() {
            changes.trash.insert(item, tracked.revision);
            worker.save().map_err(local_error)?;
        }
    }
    Ok(())
}

pub(super) fn record_download(
    worker: &mut Worker,
    item: Uuid,
    revision: u64,
    metadata: &Metadata,
) -> Result<()> {
    let Ok(file) = vault::attachment_file(&worker.root, &metadata.path) else {
        return Ok(());
    };
    if vault::read_attachment(&worker.root, &metadata.path, PLAINTEXT_LIMIT)
        .is_ok_and(|bytes| digest(&bytes) == metadata.sha256)
        && vault::attachment_file(&worker.root, &metadata.path).ok() == Some(file)
    {
        worker.journal.attachment_changes.tracked.insert(
            item,
            Tracked {
                path: metadata.path.clone(),
                file,
                revision,
            },
        );
        worker.save().map_err(local_error)?;
    }
    Ok(())
}

pub(super) fn record_upload(
    worker: &mut Worker,
    item: Uuid,
    base: u64,
    revision: u64,
    metadata: &Metadata,
) -> Result<()> {
    let changes = &mut worker.journal.attachment_changes;
    if changes.trash.get(&item) == Some(&base) {
        changes.trash.insert(item, revision);
        if let Some(tracked) = changes.tracked.get_mut(&item) {
            tracked.revision = revision;
        }
    }
    record_download(worker, item, revision, metadata)
}

async fn send_pending(
    worker: &mut Worker,
    api: &Api,
    session: &Session,
    binding: &Binding,
    pending: Pending,
) -> Result<bool> {
    if Some(pending.approval) != binding.consent.approval_id()
        || uploads::permit(binding, &pending.source).is_err()
        || pending
            .target
            .as_ref()
            .is_some_and(|target| uploads::permit(binding, &target.path).is_err())
    {
        worker.journal.attachment_changes.pending = None;
        worker.save().map_err(local_error)?;
        return Ok(true);
    }
    let reply = pending.request.send(api, session, binding.project).await?;
    let changes = &mut worker.journal.attachment_changes;
    changes.pending = None;
    changes.trash.remove(&pending.request.item);
    match reply {
        EditReply::Accepted(revision) => {
            if let Some(target) = pending.target {
                changes
                    .tracked
                    .insert(pending.request.item, Tracked { revision, ..target });
            } else if let Some(tracked) = changes.tracked.get_mut(&pending.request.item) {
                // Keep the original path reserved so a later scan never resurrects a stale copy.
                tracked.revision = revision;
            }
            worker.save().map_err(local_error)?;
            Ok(true)
        }
        EditReply::Conflict => {
            worker.save().map_err(local_error)?;
            Err("An attachment changed on another device. Your local move or Trash entry was kept. Review cloud attachments before trying again.".into())
        }
    }
}

fn vacant(root: &Path, path: &str) -> bool {
    matches!(fs::symlink_metadata(root.join(path)), Err(err) if err.kind() == ErrorKind::NotFound)
}

fn changed_path(
    root: &Path,
    tracked: &Tracked,
    entries: &[Entry],
    by_path: &HashMap<String, usize>,
) -> Option<(String, vault::AttachmentFile)> {
    let original = folded(&tracked.path);
    let mut same = entries
        .iter()
        .filter(|entry| folded(&entry.path) == original);
    if let Some(entry) = same.next().filter(|_| same.next().is_none()) {
        let file = vault::attachment_file(root, &entry.path).ok()?;
        return (file != tracked.file || entry.path != tracked.path)
            .then(|| (entry.path.clone(), file));
    }
    if !vacant(root, &tracked.path) {
        return None;
    }
    let mut matches = entries
        .iter()
        .filter(|entry| !by_path.contains_key(&folded(&entry.path)))
        .filter_map(|entry| {
            vault::attachment_file(root, &entry.path)
                .ok()
                .map(|file| (&entry.path, file))
        })
        .filter(|(_, file)| file.identity == tracked.file.identity);
    let (path, file) = matches.next()?;
    matches.next().is_none().then(|| (path.clone(), file))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn move_tracks_file_identity_and_ignores_an_equal_copy() {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        fs::write(root.join("Original.pdf"), b"original").unwrap();
        let mut tracked = Tracked {
            path: "Original.pdf".into(),
            revision: 1,
            file: vault::attachment_file(&root, "Original.pdf").unwrap(),
        };
        let cloud = HashMap::from([(folded(&tracked.path), 1)]);
        fs::write(root.join("Copy.pdf"), b"original").unwrap();
        fs::rename(root.join("Original.pdf"), root.join("Moved.pdf")).unwrap();
        let entries = scan(&root).unwrap();
        assert_eq!(
            changed_path(&root, &tracked, &entries, &cloud).unwrap().0,
            "Moved.pdf"
        );
        fs::remove_file(root.join("Moved.pdf")).unwrap();
        assert!(changed_path(&root, &tracked, &scan(&root).unwrap(), &cloud).is_none());

        fs::write(root.join("Original.pdf"), b"first").unwrap();
        tracked.file = vault::attachment_file(&root, "Original.pdf").unwrap();
        fs::write(root.join("Original.pdf"), b"replacement bytes").unwrap();
        assert_eq!(
            changed_path(&root, &tracked, &scan(&root).unwrap(), &cloud)
                .unwrap()
                .0,
            "Original.pdf"
        );
    }
}

pub(super) async fn sync(
    worker: &mut Worker,
    api: &Api,
    session: &Session,
    key: &crypto::Key,
    binding: &Binding,
    entries: &[Entry],
) -> Result<bool> {
    let Some(approval) = binding.consent.approval_id().filter(|_| {
        binding.consent.approved()
            && binding.selection.follow_attachment_changes
            && binding.selection.attachments
    }) else {
        return Ok(false);
    };
    let changes = &worker.journal.attachment_changes;
    if let Some(pending) = changes.pending.clone() {
        return send_pending(worker, api, session, binding, pending).await;
    }

    let mut cloud: Vec<(u64, Metadata, Blob)> = Vec::new();
    let mut by_path = HashMap::<String, usize>::new();
    for (&item, row) in &worker.journal.deferred {
        if row["kind"] != "attachment" {
            continue;
        }
        if let Some((metadata, blob)) = Metadata::from_row(binding.project, item, row, key)? {
            *by_path.entry(folded(&metadata.path)).or_default() += 1;
            cloud.push((
                revision(&row["revision"]).map_err(local_error)?,
                metadata,
                blob,
            ));
        }
    }
    let needs_review = binding
        .consent
        .needs_first_review(worker.journal.first_sent);
    let mut dirty = false;
    for (revision, mut metadata, blob) in cloud {
        if uploads::permit(binding, &metadata.path).is_err()
            || by_path[&folded(&metadata.path)] != 1
        {
            continue;
        }
        let changes = &mut worker.journal.attachment_changes;
        let tracked = changes
            .tracked
            .get(&blob.item)
            .filter(|track| track.revision == revision && track.path == metadata.path);
        if let Some(tracked) = tracked {
            if changes.trash.get(&blob.item) == Some(&revision) {
                if !needs_review && vacant(&worker.root, &metadata.path) {
                    let pending = Pending {
                        source: metadata.path,
                        target: None,
                        approval,
                        request: AttachmentEdit::delete(blob.item, revision),
                    };
                    changes.pending = Some(pending.clone());
                    worker.save().map_err(local_error)?;
                    return send_pending(worker, api, session, binding, pending).await;
                }
                if !vacant(&worker.root, &metadata.path) {
                    changes.trash.remove(&blob.item);
                    dirty = true;
                }
                continue;
            }
            let Some((path, file)) = changed_path(&worker.root, tracked, entries, &by_path) else {
                continue;
            };
            if file.bytes > PLAINTEXT_LIMIT as u64 || uploads::permit(binding, &path).is_err() {
                continue;
            }
            let Ok(bytes) = vault::read_attachment(&worker.root, &path, PLAINTEXT_LIMIT) else {
                continue;
            };
            if vault::attachment_file(&worker.root, &path).ok() != Some(file) {
                continue;
            }
            let digest = digest(&bytes);
            let source = std::mem::replace(&mut metadata.path, path.clone());
            if metadata.sha256 == digest {
                let target = Tracked {
                    revision,
                    file,
                    path,
                };
                if metadata.path == source {
                    changes.tracked.insert(blob.item, target);
                    dirty = true;
                    continue;
                }
                if needs_review {
                    continue;
                }
                let request =
                    AttachmentEdit::rename(api, session, key, &blob, revision, &metadata).await?;
                let pending = Pending {
                    source,
                    target: Some(target),
                    approval,
                    request,
                };
                worker.journal.attachment_changes.pending = Some(pending.clone());
                worker.save().map_err(local_error)?;
                return send_pending(worker, api, session, binding, pending).await;
            }
            uploads::verify_review(worker, binding, &path, &bytes)?;
            metadata.sha256 = digest;
            metadata.plaintext_bytes = bytes.len() as u64;
            let upload = Upload::stage(
                api,
                session,
                key,
                binding.project,
                blob.item,
                revision,
                Some(approval),
                &metadata,
                &bytes,
            )
            .await?;
            if dirty {
                worker.save().map_err(local_error)?;
            }
            uploads::write_upload(worker, &upload)?;
            return Ok(true);
        }

        // Adopt a file after an exact verified match, including older manual uploads.
        if let Ok(file) = vault::attachment_file(&worker.root, &metadata.path) {
            if file.bytes == metadata.plaintext_bytes
                && vault::read_attachment(&worker.root, &metadata.path, PLAINTEXT_LIMIT)
                    .is_ok_and(|bytes| digest(&bytes) == metadata.sha256)
                && vault::attachment_file(&worker.root, &metadata.path).ok() == Some(file)
            {
                changes.tracked.insert(
                    blob.item,
                    Tracked {
                        path: metadata.path,
                        revision,
                        file,
                    },
                );
                dirty = true;
            }
        }
    }
    if dirty {
        worker.save().map_err(local_error)?;
    }
    Ok(false)
}
