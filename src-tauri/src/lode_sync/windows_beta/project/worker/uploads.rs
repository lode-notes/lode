//! A single durable, explicitly queued attachment per binding. The blob and
//! record are saved together before any reservation or upload is attempted.
use super::*;
use crate::lode_sync::windows_beta::{
    attachment::{Metadata, PLAINTEXT_LIMIT},
    attachment_upload::{Submission, Transfer, TransferProgress, Upload, TRANSFER_FILE},
};

const QUEUE: &str = "attachment-upload.json";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct QueuedUpload {
    operation_id: Uuid,
    pub(super) path: String,
    bytes: u64,
    pub(super) progress: Option<TransferProgress>,
    needs_review: bool,
    pub(super) resume_approval_id: Option<Uuid>,
}

impl QueuedUpload {
    fn new(binding: &Binding, upload: &Upload, metadata: Metadata, dir: &Path) -> Self {
        let approval = binding.consent.approval_id();
        let needs_review = !binding.consent.approved() || upload.approved_under != approval;
        let resume_approval_id = if needs_review && permit(binding, &metadata.path).is_ok() {
            approval
        } else {
            None
        };
        Self {
            operation_id: upload.operation,
            path: metadata.path,
            bytes: metadata.plaintext_bytes,
            progress: Transfer::read(&dir.join(TRANSFER_FILE)).ok().flatten()
                .filter(|state| state.belongs_to(upload)).map(Transfer::progress),
            needs_review,
            resume_approval_id,
        }
    }
}

fn read_upload(dir: &Path) -> Result<Option<Upload>> {
    match fs::File::open(dir.join(QUEUE)) {
        Ok(file) => serde_json::from_reader(io::BufReader::new(file))
            .map_err(io::Error::other)
            .map_err(local_error),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(local_error(e)),
    }
}

fn read_bound_upload(worker: &Worker, binding: &Binding) -> Result<Option<Upload>> {
    let upload = read_upload(worker.path.parent().unwrap())?;
    if upload.as_ref().is_some_and(|upload| upload.project != binding.project) {
        return Err("Invalid Lode Sync attachment queue binding.".into());
    }
    Ok(upload)
}

pub(super) fn queued_upload(
    worker: &Worker,
    binding: &Binding,
    key: &crypto::Key,
) -> Result<Option<QueuedUpload>> {
    let Some(upload) = read_bound_upload(worker, binding)? else {
        return Ok(None);
    };
    let (metadata, _) = upload.metadata(key)?;
    Ok(Some(QueuedUpload::new(binding, &upload, metadata, worker.path.parent().unwrap())))
}

pub(super) fn permit(binding: &Binding, path: &str) -> Result<()> {
    if !binding.consent.approved() || !binding.selection.attachments {
        return Err("Approve a sync selection that includes attachment uploads first.".into());
    }
    if !vault::attachment_path_ok(path) || !folder_scope(binding, path, false, false) {
        return Err("This attachment is outside the approved Lode Sync selection.".into());
    }
    Ok(())
}

pub(super) fn verify_review(worker: &Worker, binding: &Binding, path: &str, bytes: &[u8]) -> Result<()> {
    if binding.consent.needs_first_review(worker.journal.first_sent)
        && !consent::recheck_first_upload(&worker.root, binding)?
            .iter()
            .any(|entry| entry.matches_source(path, Kind::Attachment, Some(bytes)))
    {
        return Err("The queued attachment no longer matches the upload review.".into());
    }
    Ok(())
}

pub(super) fn write_upload(worker: &Worker, upload: &Upload) -> Result<()> {
    save_json(&worker.path.with_file_name(QUEUE), upload).map_err(local_error)
}

fn open_worker(root: PathBuf, path: &Path, binding: &Binding) -> Result<Worker> {
    folder_service_check(&root)?;
    Worker::open(root, &journal_dir(path, binding), binding.project).map_err(local_error)
}

pub(in crate::lode_sync::windows_beta::project) fn attachment_upload_catalog(
    root: PathBuf,
    path: &Path,
    binding: &Binding,
    key: &crypto::Key,
) -> Result<Value> {
    let worker = open_worker(root, path, binding)?;
    let queued = queued_upload(&worker, binding, key)?;
    let entries: Vec<_> = scan(&worker.root)?
        .into_iter()
        .filter(|entry| entry.kind == Kind::Attachment && permit(binding, &entry.path).is_ok())
        .collect();
    check_scan_limit(&worker.root, entries.iter())?;
    Ok(json!({"entries": entries, "queued": queued}))
}

pub(in crate::lode_sync::windows_beta::project) fn resume_attachment_upload(
    root: PathBuf,
    binding_path: &Path,
    binding: &Binding,
    key: &crypto::Key,
    operation_id: Uuid,
    approval_id: Uuid,
) -> Result<Value> {
    if !binding.consent.approved() || binding.consent.approval_id() != Some(approval_id) {
        return Err("The upload approval changed. Refresh the queue to review it again.".into());
    }
    let worker = open_worker(root, binding_path, binding)?;
    let mut upload = read_bound_upload(&worker, binding)?
        .filter(|upload| upload.operation == operation_id)
        .ok_or("The queued upload changed. Refresh the queue to review it again.")?;
    let (metadata, blob) = upload.metadata(key)?;
    permit(binding, &metadata.path)?;
    if upload.approved_under != Some(approval_id) {
        let ciphertext = STANDARD
            .decode(&upload.ciphertext)
            .map_err(io::Error::other)
            .map_err(local_error)?;
        let bytes = blob.verify(key, &ciphertext)?;
        let local_bytes = vault::read_attachment(&worker.root, &metadata.path, PLAINTEXT_LIMIT)
            .map_err(|_| "The local attachment could not be read. The upload is still queued.")?;
        if local_bytes.as_slice() != bytes.as_slice() {
            return Err("The local attachment differs from the queued version. The upload is still queued.".into());
        }
        verify_review(&worker, binding, &metadata.path, &bytes)?;
        // Retain the exact request so an upload with a lost acknowledgment can
        // still be replayed, including its original operation and blob IDs.
        upload.approved_under = Some(approval_id);
        write_upload(&worker, &upload)?;
    }
    Ok(json!(QueuedUpload::new(binding, &upload, metadata, worker.path.parent().unwrap())))
}

pub(in crate::lode_sync::windows_beta::project) fn cancel_attachment_upload(
    root: PathBuf,
    binding_path: &Path,
    binding: &Binding,
    operation_id: &str,
) -> Result<Value> {
    let worker = open_worker(root, binding_path, binding)?;
    let dir = worker.path.parent().unwrap();
    if read_upload(dir)?.is_some_and(|upload| upload.operation.to_string() == operation_id) {
        Transfer::clear(&dir.join(TRANSFER_FILE)).map_err(local_error)?;
        fs::remove_file(dir.join(QUEUE)).map_err(local_error)?;
    }
    Ok(Value::Null)
}

pub(in crate::lode_sync::windows_beta::project) async fn queue_attachment(
    root: PathBuf,
    binding_path: &Path,
    binding: &Binding,
    key: &crypto::Key,
    api: &Api,
    session: &Session,
    path: String,
) -> Result<Value> {
    permit(binding, &path)?;
    let bound = binding.clone();
    let local_key = key.clone();
    let binding_path = binding_path.to_owned();
    let (dir, item, base, metadata, bytes) = local(move || {
        let worker = open_worker(root, &binding_path, &bound)?;
        let dir = worker.path.parent().unwrap().to_owned();
        if dir.join(QUEUE).try_exists().map_err(local_error)? {
            return Err("An attachment is already queued. Let it finish or clear the queue first.".into());
        }
        let bytes = vault::read_attachment(&worker.root, &path, PLAINTEXT_LIMIT).map_err(local_error)?;
        verify_review(&worker, &bound, &path, &bytes)?;
        let metadata = Metadata { version: 1, path, plaintext_bytes: bytes.len() as u64, sha256: digest(&bytes) };
        let mut target = None;
        for (&id, row) in &worker.journal.deferred {
            if row["kind"] != "attachment" { continue; }
            let Some((current, _)) = downloads::scoped_attachment(row, id, &bound, &local_key)? else { continue };
            if folded(&current.path) != folded(&metadata.path) { continue; }
            if target.is_some() {
                return Err("Several cloud attachments have this path. Use a different local filename before uploading.".into());
            }
            if current.path == metadata.path && current.sha256 == metadata.sha256 && current.plaintext_bytes == metadata.plaintext_bytes {
                return Err("These attachment bytes are already in Lode Sync.".into());
            }
            target = Some((id, revision(&row["revision"]).map_err(local_error)?));
        }
        let (item, base) = target.unwrap_or_else(|| (Uuid::new_v4(), 0));
        Ok((dir, item, base, metadata, bytes))
    }).await?;
    let approval = binding.consent.approval_id().expect("approved binding");
    let upload = Upload::stage(
        api,
        session,
        key,
        binding.project,
        item,
        base,
        Some(approval),
        &metadata,
        &bytes,
    )
    .await?;
    let view = json!(QueuedUpload::new(binding, &upload, metadata, &dir));
    local(move || save_json(&dir.join(QUEUE), &upload).map_err(local_error)).await?;
    Ok(view)
}

pub(super) async fn send(
    worker: &mut Worker,
    api: &Api,
    session: &Session,
    key: &crypto::Key,
    binding: &Binding,
) -> Result<bool> {
    if !binding.consent.approved() || !binding.selection.attachments {
        return Ok(false);
    }
    let Some(upload) = read_bound_upload(worker, binding)? else {
        return Ok(false);
    };
    let (metadata, blob) = upload.metadata(key)?;
    permit(binding, &metadata.path)?;
    if upload.approved_under != binding.consent.approval_id() {
        return Err("Review and resume the queued attachment under the current upload approval.".into());
    }
    let ciphertext = STANDARD
        .decode(&upload.ciphertext)
        .map_err(io::Error::other)
        .map_err(local_error)?;
    let bytes = blob.verify(key, &ciphertext)?;
    verify_review(worker, binding, &metadata.path, &bytes)?;
    folder_service_check(&worker.root)?;
    let queue = worker.path.with_file_name(QUEUE);
    let transfer = worker.path.with_file_name(TRANSFER_FILE);
    match upload.submit(api, session, ciphertext, &transfer).await? {
        Submission::Accepted(revision) => {
            worker.journal.first_sent = binding.consent.approval_id();
            if binding.selection.follow_attachment_changes {
                attachment_changes::record_upload(worker, upload.item, upload.base, revision, &metadata)?;
            }
            worker.save().map_err(local_error)?;
            Transfer::clear(&transfer).map_err(local_error)?;
            fs::remove_file(queue).map_err(local_error)?;
        }
        Submission::Expired => {
            // Never reuse the expired ID, nonce, or operation with a different
            // request. Keep the original until the replacement is durable.
            let replacement = Upload::stage(
                api,
                session,
                key,
                binding.project,
                upload.item,
                upload.base,
                upload.approved_under,
                &metadata,
                &bytes,
            )
            .await?;
            Transfer::clear(&transfer).map_err(local_error)?;
            local(move || save_json(&queue, &replacement).map_err(local_error)).await?;
        }
    }
    Ok(true)
}

pub(super) async fn queue_new(
    worker: &Worker,
    api: &Api,
    session: &Session,
    key: &crypto::Key,
    binding: &Binding,
    entries: &[Entry],
) -> Result<bool> {
    if entries.is_empty() || !binding.selection.automatic_attachments || !binding.consent.approved() {
        return Ok(false);
    }
    let mut paths = HashSet::new();
    let mut missing_hashes = HashSet::new();
    for (&id, row) in &worker.journal.deferred {
        if row["kind"] == "attachment" {
            if let Some((cloud, _)) = Metadata::from_row(binding.project, id, row, key)? {
                paths.insert(folded(&cloud.path));
                if vault::attachment_path_ok(&cloud.path)
                    && matches!(fs::symlink_metadata(worker.root.join(&cloud.path)), Err(err) if err.kind() == ErrorKind::NotFound)
                {
                    missing_hashes.insert(cloud.sha256);
                }
            }
        }
    }
    for entry in entries {
        if entry.size_block().is_some() || paths.contains(&folded(&entry.path))
            || worker.journal.attachment_changes.holds_path(&entry.path) || permit(binding, &entry.path).is_err() {
            continue;
        }
        let bytes = match vault::read_attachment(&worker.root, &entry.path, PLAINTEXT_LIMIT) {
            Ok(bytes) => bytes,
            Err(_) => continue, // A scan and a concurrent file save can overlap.
        };
        let sha256 = digest(&bytes);
        if missing_hashes.contains(&sha256) {
            // A missing cloud path with matching bytes may be a local move.
            // Keep it for review until the worker can track moves.
            continue;
        }
        verify_review(worker, binding, &entry.path, &bytes)?;
        let metadata = Metadata { version: 1, path: entry.path.clone(), plaintext_bytes: bytes.len() as u64, sha256 };
        let upload = Upload::stage(api, session, key, binding.project, Uuid::new_v4(), 0,
            binding.consent.approval_id(), &metadata, &bytes).await?;
        let path = worker.path.with_file_name(QUEUE);
        local(move || save_json(&path, &upload).map_err(local_error)).await?;
        return Ok(true);
    }
    Ok(false)
}

#[cfg(test)]
#[test]
fn paused_attachment_upload_resumes_with_the_same_request() {
    let dir = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(dir.path()).unwrap();
    let binding_path = root.join("state/binding.json");
    let root = root.join("vault");
    fs::create_dir_all(&root).unwrap();
    let path = "queued.png";
    let file = root.join(path);
    let bytes = b"queued attachment bytes";
    fs::write(&file, bytes).unwrap();

    let project = Uuid::new_v4();
    let item = Uuid::new_v4();
    let attachment = Uuid::new_v4();
    let operation = Uuid::new_v4();
    let key = Zeroizing::new([42; 32]);
    let mut binding = super::tests::binding(project);
    binding.selection.attachments = true;
    let approve = |binding: Binding| {
        let review = consent::prepare(
            &root,
            binding_path.clone(),
            binding.clone(),
            binding.selection,
        )
        .unwrap();
        consent::confirm(&root, review).unwrap()
    };
    binding = approve(binding);
    let old_approval = binding.consent.approval_id().unwrap();
    let metadata = Metadata {
        version: 1,
        path: path.into(),
        plaintext_bytes: bytes.len() as u64,
        sha256: digest(bytes),
    };
    let record = crypto::Content::Record {
        project,
        item,
        operation,
        kind: crypto::Kind::Attachment,
        attachment: Some(attachment),
    };
    let blob = crypto::Content::Blob { project, item, attachment };
    let mut staged = json!({
        "project": project,
        "item": item,
        "attachment": attachment,
        "operation": operation,
        "approved_under": old_approval,
        "base": 12,
        "record": STANDARD.encode(record.encrypt(&key, &serde_json::to_vec(&metadata).unwrap()).unwrap()),
        "ciphertext": STANDARD.encode(blob.encrypt(&key, bytes).unwrap()),
    });
    let worker = open_worker(root.clone(), &binding_path, &binding).unwrap();
    let queue = worker.path.with_file_name(QUEUE);
    write_upload(&worker, &serde_json::from_value(staged.clone()).unwrap()).unwrap();
    let original_queue = fs::read(&queue).unwrap();
    let resume = |binding: &Binding, operation, approval| {
        resume_attachment_upload(root.clone(), &binding_path, binding, &key, operation, approval)
    };

    consent::set_paused(&binding_path, &mut binding, true).unwrap();
    assert!(resume(&binding, operation, old_approval).is_err());
    consent::set_paused(&binding_path, &mut binding, false).unwrap();
    assert!(resume(&binding, operation, old_approval).is_err());

    binding = approve(binding);
    let approval = binding.consent.approval_id().unwrap();
    let activity = json!(worker.activity(&binding, None, Some(&key)));
    assert_eq!(activity["attachmentUploadReview"]["resumeApprovalId"], json!(approval));
    assert!(resume(&binding, operation, old_approval).is_err());
    assert!(resume(&binding, Uuid::new_v4(), approval).is_err());
    let mut excluded = binding.clone();
    excluded.selection.attachments = false;
    assert!(resume(&excluded, operation, approval).is_err());
    fs::write(&file, b"different attachment bytes").unwrap();
    assert!(resume(&binding, operation, approval).is_err_and(|error| error.contains("differs")));
    assert_eq!(fs::read(&queue).unwrap(), original_queue);

    fs::write(&file, bytes).unwrap();
    binding = approve(binding);
    let approval = binding.consent.approval_id().unwrap();
    let resumed = resume(&binding, operation, approval).unwrap();
    assert_eq!(resumed["operationId"], json!(operation));
    assert_eq!(resumed["needsReview"], false);
    staged["approved_under"] = json!(approval);
    assert_eq!(serde_json::from_slice::<Value>(&fs::read(&queue).unwrap()).unwrap(), staged);
    assert_eq!(fs::read(&file).unwrap(), bytes);
    assert!(json!(worker.activity(&binding, None, Some(&key)))["attachmentUploadReview"].is_null());
}

#[cfg(test)]
pub(in crate::lode_sync::windows_beta::project) async fn verify_upload(
    api: &Api,
    session: &Session,
    key: &crypto::Key,
    binding: &Binding,
    backend: &Path,
    attachment_ids: &mut Vec<Uuid>,
) -> Result<()> {
    let dir = tempfile::tempdir().map_err(local_error)?;
    let root = dir.path().join("vault");
    fs::create_dir_all(root.join("Media")).map_err(local_error)?;
    let root = dunce::canonicalize(root).map_err(local_error)?;
    let binding_path = dir.path().join("binding.json");
    let path = "Media/fixture.png";
    let file = root.join(path);
    let mut binding = binding.clone();
    binding.confirmed = true;
    binding.selection = Selection {
        folders: vec![".".into()],
        excluded_notes: vec![],
        attachments: true,
        automatic_attachments: false,
        follow_attachment_changes: false,
    };
    let approve = |binding: Binding| {
        let review = consent::prepare(
            &root,
            binding_path.clone(),
            binding.clone(),
            binding.selection,
        )?;
        consent::confirm(&root, review)
    };
    fs::File::create(&file)
        .and_then(|file| file.set_len(PLAINTEXT_LIMIT as u64 + 1))
        .map_err(local_error)?;
    binding = approve(binding)?;
    if !queue_attachment(
        root.clone(),
        &binding_path,
        &binding,
        key,
        api,
        session,
        path.into(),
    )
    .await
    .is_err_and(|e| e.contains("25 MiB"))
    {
        return Err("Oversize attachment was not rejected before queuing.".into());
    }
    let bytes = b"disposable attachment\0\xff";
    fs::write(&file, bytes).map_err(local_error)?;
    binding = approve(binding)?;
    queue_attachment(
        root.clone(),
        &binding_path,
        &binding,
        key,
        api,
        session,
        path.into(),
    )
    .await?;
    let journal = journal_dir(&binding_path, &binding);
    let upload = read_upload(&journal)?.ok_or("Missing durable attachment upload.")?;
    attachment_ids.push(upload.attachment);
    verify_quota(
        backend,
        api,
        session,
        key,
        &binding,
        root.clone(),
        &binding_path,
        &file,
        bytes,
    )
    .await?;
    let ciphertext = STANDARD
        .decode(&upload.ciphertext)
        .map_err(|e| e.to_string())?;
    upload
        .reserve(api, session, ciphertext.len())
        .await
        .map_err(|e| e.message())?;
    if upload.upload_blob(api, session, ciphertext.clone()).await.is_err() {
        return Err("Could not stage the lost Storage acknowledgment fixture.".into());
    }
    if upload
        .metadata(key)?
        .1
        .download(api, session, key)
        .await
        .is_ok()
    {
        return Err("Unlinked attachment could be downloaded.".into());
    }
    // The second Storage POST will find the immutable blob already exists.
    // Let push commit, but simulate losing its ACK by retaining the queue.
    if !matches!(
        upload.submit(api, session, ciphertext, &journal.join(TRANSFER_FILE)).await?,
        Submission::Accepted(_)
    ) {
        return Err(
            "Retry after losing the Storage acknowledgment did not link the attachment.".into(),
        );
    }
    consent::set_paused(&binding_path, &mut binding, true)?;
    consent::set_paused(&binding_path, &mut binding, false)?;
    binding = approve(binding)?;
    let approval = binding.consent.approval_id().expect("approved binding");
    resume_attachment_upload(root.clone(), &binding_path, &binding, key, upload.operation, approval)?;
    let mut reopened = open_worker(root.clone(), &binding_path, &binding)?;
    send(&mut reopened, api, session, key, &binding).await?;
    let history: Vec<Value> = api
        .post(
            "rest/v1/rpc/lode_sync_history",
            Some(&session.access),
            json!({"p_project_id": binding.project, "p_item_id": upload.item}),
        )
        .await
        .map_err(|e| e.message())?;
    if read_upload(&journal)?.is_some() || history.len() != 1 {
        return Err(
            "Restart after losing the push acknowledgment did not clear the queue exactly once."
                .into(),
        );
    }
    let pull: Value = api
        .post(
            "rest/v1/rpc/lode_sync_pull",
            Some(&session.access),
            json!({"p_project_id": binding.project, "p_after": "0"}),
        )
        .await
        .map_err(|e| e.message())?;
    let row = pull["changes"]
        .as_array()
        .and_then(|rows| rows.iter().find(|row| row == &&history[0]))
        .ok_or("The accepted attachment was missing in pull.")?;
    reopened
        .apply(row.clone(), key, &binding, false)
        .map_err(local_error)?;
    let first = row["revision"]
        .as_str()
        .ok_or("Missing first attachment revision.")?;
    fs::write(&file, b"new attachment bytes").map_err(local_error)?;
    queue_attachment(
        root.clone(),
        &binding_path,
        &binding,
        key,
        api,
        session,
        path.into(),
    )
    .await?;
    let newer = read_upload(&journal)?.ok_or("Missing second attachment upload.")?;
    attachment_ids.push(newer.attachment);
    send(&mut reopened, api, session, key, &binding).await?;
    let fetch_history = || {
        api.post::<Vec<Value>>(
            "rest/v1/rpc/lode_sync_history",
            Some(&session.access),
            json!({"p_project_id": binding.project, "p_item_id": upload.item}),
        )
    };
    let second_history = fetch_history().await.map_err(|e| e.message())?;
    reopened
        .apply(second_history[0].clone(), key, &binding, false)
        .map_err(local_error)?;
    let item = upload.item.to_string();
    let page = history::history_page(
        root.clone(),
        &binding_path,
        &binding,
        key,
        api,
        session,
        &item,
        None,
    )
    .await?;
    let second = page["currentRevision"]
        .as_str()
        .ok_or("Missing latest attachment revision.")?;
    if page["versions"].as_array().is_none_or(|v| v.len() != 2) || first == second {
        return Err("History did not show both versions of the same attachment.".into());
    }
    history::restore_revision(
        root.clone(),
        &binding_path,
        &binding,
        key,
        api,
        session,
        &item,
        first,
        second,
    )
    .await?;
    let restored_history = fetch_history().await.map_err(|e| e.message())?;
    if restored_history.len() != 3
        || restored_history[0]["attachment_id"] != upload.attachment.to_string()
        || fs::read(&file).map_err(local_error)? != b"new attachment bytes"
    {
        return Err(
            "Restoring history did not reuse the old blob or changed the local file.".into(),
        );
    }
    if history::restore_revision(
        root,
        &binding_path,
        &binding,
        key,
        api,
        session,
        &item,
        first,
        second,
    )
    .await
    .is_ok()
    {
        return Err(
            "A stale history view was allowed to restore over a newer cloud revision.".into(),
        );
    }
    binding.linked = true;
    binding.selection.folders.clear();
    downloads::verify_download(
        api,
        session,
        key,
        &binding,
        restored_history[0].clone(),
        path,
        bytes,
    )
    .await
}

#[cfg(test)]
async fn verify_quota(
    backend: &Path,
    api: &Api,
    session: &Session,
    key: &crypto::Key,
    binding: &Binding,
    root: PathBuf,
    binding_path: &Path,
    file: &Path,
    bytes: &[u8],
) -> Result<()> {
    if api.url.as_str() != "http://127.0.0.1:54321/"
        || !session.email.starts_with("lode-windows-check-")
        || !session.email.ends_with("@example.com")
    {
        return Err("Quota checks require a disposable local account.".into());
    }
    let usage = api.status(&session.access).await?;
    if usage.bytes_limit != 250_000_000
        || usage.attachment_bytes_limit != 25 * 1024 * 1024
    {
        return Err("The local fixture returned unexpected Lode Sync limits.".into());
    }
    let set_usage = |amount: u64| -> Result<()> {
        let sql = format!(
            "update lode_sync.accounts set bytes_used = {amount} where user_id = '{}'",
            session.id
        );
        let result = std::process::Command::new("supabase")
            .arg("--workdir")
            .arg(backend)
            .args(["db", "query", "--local", &sql])
            .output()
            .map_err(local_error)?;
        if !result.status.success() {
            return Err("Could not set the local quota fixture.".into());
        }
        Ok(())
    };
    let mut worker = open_worker(root, binding_path, binding)?;
    let dir = worker.path.parent().unwrap().to_owned();
    let before = fs::read(dir.join(QUEUE)).map_err(local_error)?;
    for available in [0, usage.attachment_bytes_limit - 1] {
        set_usage(usage.bytes_limit - available)?;
        let blocked = send(&mut worker, api, session, key, binding).await;
        set_usage(usage.bytes_used)?;
        if !blocked.is_err_and(|error| error.contains("cloud storage limit"))
            || fs::read(dir.join(QUEUE)).map_err(local_error)? != before
            || fs::read(file).map_err(local_error)? != bytes
        {
            return Err(format!("Quota with {available} bytes free did not preserve the local file and queued upload."));
        }
    }
    Ok(())
}
