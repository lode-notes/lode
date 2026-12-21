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
    #[serde(default)]
    sha256: Option<[u8; 32]>,
    #[serde(default)]
    gone: bool,
}

#[derive(Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Review {
    path: String,
    destination: Option<String>,
    revision: u64,
    reason: ReviewReason,
}

#[derive(Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum ReviewReason {
    ExternalRemoval,
    OutsideUploadScope,
    OutsideSourceScope,
    LocalChange,
    OccupiedDestination,
    OutsideDownloadScope,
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
    #[serde(default)]
    reviews: BTreeMap<Uuid, Review>,
    #[serde(default)]
    kept: BTreeMap<Uuid, u64>,
    #[serde(default)]
    retirements: BTreeMap<Uuid, Retirement>,
    #[serde(default)]
    boundary_paths: BTreeMap<Uuid, String>,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
struct Retirement {
    token: Uuid,
    finished: bool,
}

impl State {
    pub(super) fn review_count(&self) -> usize {
        self.reviews.len()
    }

    pub(super) fn pending_path(&self) -> Option<&str> {
        self.pending.as_ref().map(|pending| pending.source.as_str())
    }

    pub(super) fn holds_path(&self, path: &str) -> bool {
        let path = folded(path);
        self.tracked
            .values()
            .any(|tracked| folded(&tracked.path) == path)
            || self
                .boundary_paths
                .values()
                .any(|target| folded(target) == path)
    }
}

pub(in crate::lode_sync::windows_beta::project) fn reviews(
    root: PathBuf,
    path: &Path,
    binding: &Binding,
) -> Result<Value> {
    let worker = Worker::open(root, &journal_dir(path, binding), binding.project)
        .map_err(local_error)?;
    Ok(json!(worker
        .journal
        .attachment_changes
        .reviews
        .iter()
        .map(|(id, review)| {
            json!({"itemId": id, "revision": review.revision.to_string(), "path": review.path,
            "destination": review.destination, "reason": review.reason})
        })
        .collect::<Vec<_>>()))
}

pub(in crate::lode_sync::windows_beta::project) fn resolve(
    root: PathBuf,
    path: &Path,
    binding: &Binding,
    item: Uuid,
    revision: u64,
    delete_cloud: bool,
) -> Result<Value> {
    folder_service_check(&root)?;
    let mut worker = Worker::open(root, &journal_dir(path, binding), binding.project)
        .map_err(local_error)?;
    let changes = &mut worker.journal.attachment_changes;
    let review = changes
        .reviews
        .get(&item)
        .filter(|r| r.revision == revision)
        .ok_or("This attachment changed. Refresh the review list.")?;
    if delete_cloud {
        if !matches!(
            review.reason,
            ReviewReason::ExternalRemoval | ReviewReason::OutsideUploadScope
        ) || !binding.selection.follow_attachment_changes
            || changes
                .tracked
                .get(&item)
                .is_none_or(|track| track.revision != revision)
            || worker.journal.deferred.get(&item).is_none_or(|row| {
                row["ciphertext"].is_null()
                    || super::revision(&row["revision"]).ok() != Some(revision)
            })
            || !vacant(&worker.root, &review.path)
        {
            return Err("This attachment changed. Refresh the review list.".into());
        }
        uploads::permit(binding, &review.path)?;
        changes.trash.insert(item, revision);
    } else {
        changes.kept.insert(item, revision);
    }
    changes.reviews.remove(&item);
    worker.save().map_err(local_error)?;
    Ok(Value::Null)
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
    let mut worker = Worker::open(root, &journal_dir(path, binding), binding.project)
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
) -> Result<bool> {
    let Ok(file) = vault::attachment_file(&worker.root, &metadata.path) else {
        return Ok(false);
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
                sha256: Some(metadata.sha256),
                gone: false,
            },
        );
        worker.journal.attachment_changes.reviews.remove(&item);
        worker.journal.attachment_changes.kept.remove(&item);
        worker.journal.attachment_changes.retirements.remove(&item);
        worker
            .journal
            .attachment_changes
            .boundary_paths
            .remove(&item);
        worker.save().map_err(local_error)?;
        return Ok(true);
    }
    Ok(false)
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
    record_download(worker, item, revision, metadata).map(|_| ())
}

async fn send_pending(
    worker: &mut Worker,
    api: &Api,
    session: &Session,
    binding: &Binding,
    pending: Pending,
) -> Result<bool> {
    if Some(pending.approval) != binding.consent.approval_id()
        || !permits_tracked_source(binding, &pending.source)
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
            changes.reviews.remove(&pending.request.item);
            changes.retirements.remove(&pending.request.item);
            changes.boundary_paths.remove(&pending.request.item);
            if let Some(target) = pending.target {
                changes
                    .tracked
                    .insert(pending.request.item, Tracked { revision, ..target });
            } else if let Some(tracked) = changes.tracked.get_mut(&pending.request.item) {
                // Keep the original path reserved so a later scan never resurrects a stale copy.
                tracked.revision = revision;
                tracked.gone = true;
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

fn permits_tracked_source(binding: &Binding, path: &str) -> bool {
    binding.consent.approved() && binding.selection.attachments
        && legacy_path_ok(path) && attachment::has_supported_extension(path)
        && folder_scope(binding, path, false, false)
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

fn safe_bytes(root: &Path, path: &str, sha: [u8; 32]) -> Option<Zeroizing<Vec<u8>>> {
    let bytes = vault::read_attachment(root, path, PLAINTEXT_LIMIT).ok()?;
    (digest(&bytes) == sha).then_some(bytes)
}

fn review_remote(
    worker: &mut Worker,
    item: Uuid,
    revision: u64,
    track: &Tracked,
    destination: Option<String>,
    reason: ReviewReason,
) -> Result<()> {
    let state = &mut worker.journal.attachment_changes;
    let review = Review {
        path: track.path.clone(),
        destination,
        revision,
        reason,
    };
    if state.reviews.get(&item) != Some(&review) {
        state.reviews.insert(item, review);
        worker.save().map_err(local_error)?;
    }
    Ok(())
}

pub(super) async fn receive(
    worker: &mut Worker,
    api: &Api,
    session: &Session,
    key: &crypto::Key,
    binding: &Binding,
) -> Result<bool> {
    let mut tracked = Vec::new();
    for (&item, track) in &worker.journal.attachment_changes.tracked {
        let Some(row) = worker.journal.deferred.get(&item) else {
            continue;
        };
        let version = revision(&row["revision"]).map_err(local_error)?;
        if version > track.revision
            && worker.journal.attachment_changes.kept.get(&item) != Some(&version)
        {
            tracked.push((item, track.clone(), version));
        }
    }
    for (item, mut track, version) in tracked {
        let mut remote =
            Metadata::from_row(binding.project, item, &worker.journal.deferred[&item], key)?;
        let destination = remote.as_ref().map(|(metadata, _)| metadata.path.clone());
        if !folder_scope(binding, &track.path, false, true)
            || destination.as_ref().is_some_and(|path| {
                !legacy_path_ok(path) || !attachment::has_supported_extension(path)
                    || !folder_scope(binding, path, false, true)
            })
        {
            review_remote(
                worker,
                item,
                version,
                &track,
                destination,
                ReviewReason::OutsideDownloadScope,
            )?;
            continue;
        }
        if let Some((metadata, _)) = remote.as_mut() {
            if let Some(path) = recover_path(&metadata.path, true) {
                metadata.path = path;
            }
        }
        if track.sha256.is_none()
            && !track.gone
            && worker
                .journal
                .attachment_changes
                .reviews
                .get(&item)
                .is_none_or(|review| {
                    review.revision != version || review.reason != ReviewReason::LocalChange
                })
        {
            let rows = history::rows(
                api,
                session,
                binding.project,
                item,
                track.revision.checked_add(1),
                1,
            )
            .await?;
            if let Some(row) = rows
                .first()
                .filter(|row| revision(&row["revision"]).ok() == Some(track.revision))
            {
                if let Some((previous, _)) = Metadata::from_row(binding.project, item, row, key)? {
                    if previous.path == track.path {
                        track.sha256 = Some(previous.sha256);
                        worker
                            .journal
                            .attachment_changes
                            .tracked
                            .insert(item, track.clone());
                        worker.save().map_err(local_error)?;
                    }
                }
            }
        }
        let hash = track.sha256.unwrap_or_default();
        let stamp = Stamp {
            path: track.path.clone(),
            hash,
        };
        let state = &worker.journal.attachment_changes;
        let retirement = state.retirements.get(&item).copied();
        let mut retired = track.gone || retirement.is_some_and(|plan| plan.finished);
        if !retired && vacant(&worker.root, &track.path) {
            if let Some(plan) = retirement {
                retired = vault::attachment_recovered(&worker.root, &stamp, plan.token)
                    .map_err(local_error)?;
            }
        }
        if track.sha256.is_none() && !retired {
            review_remote(
                worker,
                item,
                version,
                &track,
                destination,
                ReviewReason::LocalChange,
            )?;
            continue;
        }
        let local = track
            .sha256
            .and_then(|hash| safe_bytes(&worker.root, &track.path, hash));
        if !retired && local.is_none() {
            review_remote(
                worker,
                item,
                version,
                &track,
                destination,
                ReviewReason::LocalChange,
            )?;
            continue;
        }
        if let Some((metadata, _)) = &remote {
            let same_file = local.is_some()
                && (metadata.path == track.path
                    || folded(&metadata.path) == folded(&track.path)
                        && vault::attachment_file(&worker.root, &metadata.path)
                            .ok()
                            .zip(vault::attachment_file(&worker.root, &track.path).ok())
                            .is_some_and(|(a, b)| a.identity == b.identity));
            if (retired || !same_file) && !vacant(&worker.root, &metadata.path) {
                if retirement.is_some()
                    && retired
                    && safe_bytes(&worker.root, &metadata.path, metadata.sha256).is_some()
                {
                    record_download(worker, item, version, metadata)?;
                    continue;
                }
                review_remote(
                    worker,
                    item,
                    version,
                    &track,
                    destination,
                    ReviewReason::OccupiedDestination,
                )?;
                continue;
            }
            if !retired && metadata.path == track.path && metadata.sha256 == hash {
                record_download(worker, item, version, metadata)?;
                continue;
            }
        }
        // Download and authenticate a replacement before touching the local file.
        let bytes = if let Some((metadata, blob)) = &remote {
            if metadata.sha256 == hash && local.is_some() {
                local
            } else {
                Some(blob.download(api, session, key).await?)
            }
        } else {
            None
        };
        folder_service_check(&worker.root)?;
        if !retired {
            let mut plan = retirement.unwrap_or_else(|| Retirement {
                token: Uuid::new_v4(),
                finished: false,
            });
            if retirement.is_none() {
                worker
                    .journal
                    .attachment_changes
                    .retirements
                    .insert(item, plan);
                worker.save().map_err(local_error)?;
            }
            if !vault::recover_attachment(&worker.root, &stamp, plan.token).map_err(local_error)? {
                review_remote(
                    worker,
                    item,
                    version,
                    &track,
                    destination,
                    ReviewReason::LocalChange,
                )?;
                continue;
            }
            plan.finished = true;
            worker
                .journal
                .attachment_changes
                .retirements
                .insert(item, plan);
            worker.save().map_err(local_error)?;
        }
        if let Some(((metadata, _), bytes)) = remote.as_ref().zip(bytes) {
            match vault::create_attachment(&worker.root, &metadata.path, &bytes) {
                Ok(()) => {
                    record_download(worker, item, version, metadata)?;
                }
                Err(error) if error.kind() == ErrorKind::AlreadyExists => {
                    review_remote(
                        worker,
                        item,
                        version,
                        &track,
                        destination,
                        ReviewReason::OccupiedDestination,
                    )?;
                }
                Err(error) => return Err(local_error(error)),
            }
        } else {
            let changes = &mut worker.journal.attachment_changes;
            let old = changes.tracked.get_mut(&item).expect("tracked");
            old.revision = version;
            old.gone = true;
            changes.retirements.remove(&item);
            changes.reviews.remove(&item);
            changes.trash.remove(&item);
            worker.save().map_err(local_error)?;
        }
        return Ok(true);
    }
    Ok(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn metadata(path: &str, bytes: &[u8]) -> Metadata {
        Metadata {
            version: 1,
            path: path.into(),
            plaintext_bytes: bytes.len() as u64,
            sha256: digest(bytes),
        }
    }

    #[test]
    fn external_removal_and_boundary_move_wait_for_explicit_review() {
        tauri::async_runtime::block_on(async {
            let temp = tempfile::tempdir().unwrap();
            let root = dunce::canonicalize(temp.path()).unwrap().join("vault");
            fs::create_dir_all(root.join("Included")).unwrap();
            fs::create_dir_all(root.join("Outside")).unwrap();
            let binding_path = temp.path().join("binding.json");
            let project = Uuid::new_v4();
            let mut binding = super::super::tests::binding(project);
            binding.selection.folders = vec!["Included".into()];
            binding.selection.attachments = true;
            binding.selection.follow_attachment_changes = true;
            binding.consent = consent::Consent::approve(&[]);
            let mut worker =
                Worker::open(root.clone(), &journal_dir(&binding_path, &binding), project).unwrap();
            let key = Zeroizing::new([72; 32]);
            let moved = Uuid::new_v4();
            let removed = Uuid::new_v4();
            for (item, path) in [
                (moved, "Included/Move.pdf"),
                (removed, "Included/Delete.pdf"),
            ] {
                let meta = metadata(path, b"fixture");
                fs::write(root.join(path), b"fixture").unwrap();
                record_download(&mut worker, item, 1, &meta).unwrap();
                worker
                    .apply(
                        row(project, item, Uuid::new_v4(), 1, &key, Some(&meta)),
                        &key,
                        &binding,
                        false,
                    )
                    .unwrap();
            }
            fs::rename(
                root.join("Included/Move.pdf"),
                root.join("Outside/Move.pdf"),
            )
            .unwrap();
            fs::remove_file(root.join("Included/Delete.pdf")).unwrap();
            let api = Api {
                url: reqwest::Url::parse("http://127.0.0.1:1/").unwrap(),
                client: reqwest::Client::new(),
                key: "fixture".into(),
            };
            let session = Session {
                access: "fixture".into(),
                id: Uuid::nil(),
                email: String::new(),
                expires_at: std::time::Instant::now(),
            };
            assert!(!sync(
                &mut worker,
                &api,
                &session,
                &key,
                &binding,
                &scan(&root).unwrap()
            )
            .await
            .unwrap());
            assert!(worker.journal.attachment_changes.trash.is_empty());
            assert_eq!(
                worker.journal.attachment_changes.reviews[&moved]
                    .destination
                    .as_deref(),
                Some("Outside/Move.pdf")
            );
            assert!(resolve(root.clone(), &binding_path, &binding, removed, 2, true).is_err());
            resolve(root.clone(), &binding_path, &binding, moved, 1, false).unwrap();
            resolve(root.clone(), &binding_path, &binding, removed, 1, true).unwrap();
            let worker =
                Worker::open(root.clone(), &journal_dir(&binding_path, &binding), project).unwrap();
            assert!(worker.journal.attachment_changes.reviews.is_empty());
            assert_eq!(
                worker.journal.attachment_changes.trash.get(&removed),
                Some(&1)
            );
            assert_eq!(fs::read(root.join("Outside/Move.pdf")).unwrap(), b"fixture");
        });
    }

    fn row(
        project: Uuid,
        item: Uuid,
        attachment: Uuid,
        rev: u64,
        key: &crypto::Key,
        meta: Option<&Metadata>,
    ) -> Value {
        let operation = Uuid::new_v4();
        let ciphertext = meta.map(|meta| {
            STANDARD.encode(
                crypto::Content::Record {
                    project,
                    item,
                    operation,
                    kind: crypto::Kind::Attachment,
                    attachment: Some(attachment),
                }
                .encrypt(key, &serde_json::to_vec(meta).unwrap())
                .unwrap(),
            )
        });
        json!({"item_id": item, "operation_id": operation, "revision": rev.to_string(),
            "kind": "attachment", "ciphertext": ciphertext, "attachment_id": meta.map(|_| attachment)})
    }

    #[test]
    fn remote_changes_follow_downloads_and_keep_local_edits() {
        tauri::async_runtime::block_on(async {
            use std::io::{Read, Write};
            let temp = tempfile::tempdir().unwrap();
            let root = dunce::canonicalize(temp.path()).unwrap().join("vault");
            fs::create_dir(&root).unwrap();
            let project = Uuid::new_v4();
            let binding = super::super::tests::binding(project);
            let state = temp.path().join("state");
            let mut worker = Worker::open(root.clone(), &state, project).unwrap();
            let key = Zeroizing::new([57; 32]);
            let moved = Uuid::new_v4();
            let replaced = Uuid::new_v4();
            for (item, path) in [(moved, "Old.pdf"), (replaced, "Replace.pdf")] {
                fs::write(root.join(path), b"downloaded").unwrap();
                record_download(&mut worker, item, 1, &metadata(path, b"downloaded")).unwrap();
            }

            // Only the replacement needs a blob request. A move can reuse the verified local bytes.
            let attachment = Uuid::new_v4();
            let sealed = crypto::Content::Blob {
                project,
                item: replaced,
                attachment,
            }
            .encrypt(&key, b"new cloud bytes")
            .unwrap();
            let listener = std::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)).unwrap();
            let address = listener.local_addr().unwrap();
            let server = std::thread::spawn(move || {
                let (mut socket, _) = listener.accept().unwrap();
                socket
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                let mut request = Vec::new();
                let mut buf = [0; 512];
                while !request.windows(4).any(|bytes| bytes == b"\r\n\r\n") {
                    let read = socket.read(&mut buf).unwrap();
                    assert!(read > 0);
                    request.extend_from_slice(&buf[..read]);
                }
                assert!(request.starts_with(b"POST /functions/v1/sync-download "));
                write!(
                    socket,
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    sealed.len()
                )
                .unwrap();
                socket.write_all(&sealed).unwrap();
            });
            let api = Api {
                url: reqwest::Url::parse(&format!("http://{address}/")).unwrap(),
                client: reqwest::Client::builder()
                    .timeout(Duration::from_secs(5))
                    .build()
                    .unwrap(),
                key: "fixture".into(),
            };
            let session = Session {
                access: "fixture".into(),
                id: Uuid::nil(),
                email: String::new(),
                expires_at: std::time::Instant::now(),
            };
            worker
                .apply(
                    row(
                        project,
                        moved,
                        Uuid::new_v4(),
                        2,
                        &key,
                        Some(&metadata("Moved.pdf", b"downloaded")),
                    ),
                    &key,
                    &binding,
                    false,
                )
                .unwrap();
            worker
                .apply(
                    row(
                        project,
                        replaced,
                        attachment,
                        3,
                        &key,
                        Some(&metadata("Replace.pdf", b"new cloud bytes")),
                    ),
                    &key,
                    &binding,
                    false,
                )
                .unwrap();
            assert!(receive(&mut worker, &api, &session, &key, &binding)
                .await
                .unwrap());
            assert!(receive(&mut worker, &api, &session, &key, &binding)
                .await
                .unwrap());
            server.join().unwrap();
            assert!(!root.join("Old.pdf").exists());
            assert_eq!(fs::read(root.join("Moved.pdf")).unwrap(), b"downloaded");
            assert_eq!(
                fs::read(root.join("Replace.pdf")).unwrap(),
                b"new cloud bytes"
            );

            fs::write(root.join("Replace.pdf"), b"local edits").unwrap();
            worker
                .apply(
                    row(project, moved, Uuid::nil(), 4, &key, None),
                    &key,
                    &binding,
                    false,
                )
                .unwrap();
            worker
                .apply(
                    row(project, replaced, Uuid::nil(), 5, &key, None),
                    &key,
                    &binding,
                    false,
                )
                .unwrap();
            assert!(receive(&mut worker, &api, &session, &key, &binding)
                .await
                .unwrap());
            assert!(!receive(&mut worker, &api, &session, &key, &binding)
                .await
                .unwrap());
            assert!(!root.join("Moved.pdf").exists());
            assert_eq!(fs::read(root.join("Replace.pdf")).unwrap(), b"local edits");
            assert!(
                worker.journal.attachment_changes.reviews[&replaced].reason
                    == ReviewReason::LocalChange
            );
            assert_eq!(
                fs::read_dir(root.join(".lode-sync-recovery"))
                    .unwrap()
                    .count(),
                3
            );
        });
    }

    #[test]
    fn move_tracks_file_identity_and_ignores_an_equal_copy() {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        fs::write(root.join("Original.pdf"), b"original").unwrap();
        let mut tracked = Tracked {
            path: "Original.pdf".into(),
            revision: 1,
            file: vault::attachment_file(&root, "Original.pdf").unwrap(),
            sha256: None,
            gone: false,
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

    let changes = &mut worker.journal.attachment_changes;
    let previous = changes.boundary_paths.len();
    changes.boundary_paths.retain(|item, path| {
        changes.tracked.get(item).is_some_and(|track| {
            vault::attachment_file(&worker.root, path)
                .is_ok_and(|file| file.identity == track.file.identity)
        })
    });
    let mut dirty = previous != changes.boundary_paths.len();

    let mut cloud: Vec<(u64, Metadata, Blob)> = Vec::new();
    let mut by_path = HashMap::<String, usize>::new();
    for (&item, row) in &worker.journal.deferred {
        if row["kind"] != "attachment" {
            continue;
        }
        if let Some((mut metadata, blob)) = Metadata::from_row(binding.project, item, row, key)? {
            let has_original = changes.tracked.get(&item).is_some_and(|track| track.path == metadata.path);
            if let Some(path) = recover_path(&metadata.path, true).filter(|_| !has_original) {
                metadata.path = path;
            }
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
    for (revision, mut metadata, blob) in cloud {
        if by_path[&folded(&metadata.path)] != 1 {
            continue;
        }
        let changes = &mut worker.journal.attachment_changes;
        let tracked = changes
            .tracked
            .get(&blob.item)
            .filter(|track| track.revision == revision && track.path == metadata.path);
        if let Some(tracked) = tracked {
            if !permits_tracked_source(binding, &metadata.path) {
                if let Some((path, _)) = changed_path(&worker.root, tracked, entries, &by_path)
                    .filter(|(path, _)| uploads::permit(binding, path).is_ok())
                {
                    if changes.boundary_paths.get(&blob.item) != Some(&path) {
                        changes.boundary_paths.insert(blob.item, path.clone());
                        dirty = true;
                    }
                    let review = Review {
                        path: tracked.path.clone(),
                        destination: Some(path),
                        revision,
                        reason: ReviewReason::OutsideSourceScope,
                    };
                    if changes.kept.get(&blob.item) != Some(&revision)
                        && changes.reviews.get(&blob.item) != Some(&review)
                    {
                        changes.reviews.insert(blob.item, review);
                        dirty = true;
                    }
                }
                continue;
            }
            if changes.trash.get(&blob.item) == Some(&revision) {
                if vacant(&worker.root, &metadata.path) {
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
            let changed = changed_path(&worker.root, tracked, entries, &by_path);
            let outside = changed
                .as_ref()
                .is_some_and(|(path, _)| uploads::permit(binding, path).is_err());
            if outside || (changed.is_none() && vacant(&worker.root, &tracked.path)) {
                let review = Review {
                    revision,
                    path: tracked.path.clone(),
                    destination: changed.map(|(path, _)| path),
                    reason: if outside {
                        ReviewReason::OutsideUploadScope
                    } else {
                        ReviewReason::ExternalRemoval
                    },
                };
                if changes.kept.get(&blob.item) != Some(&revision)
                    && changes.reviews.get(&blob.item) != Some(&review)
                {
                    changes.reviews.insert(blob.item, review);
                    dirty = true;
                }
                continue;
            }
            if changes
                .reviews
                .get(&blob.item)
                .is_some_and(|r| r.revision == revision)
            {
                changes.reviews.remove(&blob.item);
                dirty = true;
            }
            let Some((path, file)) = changed else {
                if tracked.sha256.is_none()
                    && safe_bytes(&worker.root, &tracked.path, metadata.sha256).is_some()
                {
                    changes.tracked.get_mut(&blob.item).expect("tracked").sha256 =
                        Some(metadata.sha256);
                    dirty = true;
                }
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
                    sha256: Some(digest),
                    gone: false,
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
                        sha256: Some(metadata.sha256),
                        gone: false,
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
