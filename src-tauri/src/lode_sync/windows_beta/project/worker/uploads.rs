//! A single durable, explicitly queued attachment per binding. The blob and
//! record are saved together before any reservation or upload is attempted.
use super::*;
use crate::lode_sync::windows_beta::{
    attachment::{Blob, Metadata, PLAINTEXT_LIMIT},
    ApiError,
};

const QUEUE: &str = "attachment-upload.json";
const CONFLICT: &str = "The cloud attachment changed. The upload is still queued and the local file is unchanged. Clear the queue, refresh the cloud list, and review before uploading again.";

#[derive(Deserialize, Serialize)]
struct Upload {
    project: Uuid,
    item: Uuid,
    attachment: Uuid,
    operation: Uuid,
    approved_under: Uuid,
    base: u64,
    record: String,
    ciphertext: String,
}

impl Upload {
    fn read(dir: &Path) -> Result<Option<Self>> {
        match fs::File::open(dir.join(QUEUE)) {
            Ok(file) => serde_json::from_reader(io::BufReader::new(file))
                .map_err(io::Error::other)
                .map_err(local_error),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
            Err(e) => Err(local_error(e)),
        }
    }

    async fn stage(
        api: &Api,
        session: &Session,
        key: &crypto::Key,
        project: Uuid,
        item: Uuid,
        base: u64,
        approved_under: Uuid,
        metadata: &Metadata,
        bytes: &[u8],
    ) -> Result<Self> {
        let attachment = Uuid::new_v4();
        let operation = Uuid::new_v4();
        let blob = crypto::Content::Blob {
            project,
            item,
            attachment,
        };
        let record = crypto::Content::Record {
            project,
            item,
            operation,
            kind: crypto::Kind::Attachment,
            attachment: Some(attachment),
        };
        let encoded = Zeroizing::new(
            serde_json::to_vec(metadata)
                .map_err(io::Error::other)
                .map_err(local_error)?,
        );
        let grant = crypto::EncryptionGrant::request(api, session, project).await?;
        let ciphertext = STANDARD.encode(blob.encrypt_granted(grant, key, bytes)?);
        let grant = crypto::EncryptionGrant::request(api, session, project).await?;
        let record = STANDARD.encode(record.encrypt_granted(grant, key, &encoded)?);
        Ok(Self {
            project,
            item,
            attachment,
            operation,
            approved_under,
            base,
            record,
            ciphertext,
        })
    }

    fn metadata(&self, key: &crypto::Key) -> Result<(Metadata, Blob)> {
        Metadata::from_row(
            self.project,
            self.item,
            &json!({
                "item_id": self.item, "operation_id": self.operation, "kind": "attachment",
                "ciphertext": self.record, "attachment_id": self.attachment,
            }),
            key,
        )?
        .ok_or_else(|| "Invalid queued Lode Sync attachment.".into())
    }

    async fn push(&self, api: &Api, session: &Session) -> std::result::Result<Value, ApiError> {
        api.post("rest/v1/rpc/lode_sync_push", Some(&session.access), json!({
            "p_project_id": self.project, "p_item_id": self.item, "p_operation_id": self.operation,
            "p_base_revision": self.base.to_string(), "p_kind": "attachment",
            "p_ciphertext": self.record, "p_attachment_id": self.attachment,
        })).await
    }

    async fn reserve(
        &self,
        api: &Api,
        session: &Session,
        size: usize,
    ) -> std::result::Result<Value, ApiError> {
        api.post(
            "rest/v1/rpc/lode_sync_reserve_attachment", Some(&session.access), json!({
                "p_project_id": self.project, "p_item_id": self.item, "p_attachment_id": self.attachment,
                "p_encrypted_bytes": size,
            }),
        ).await
    }

    async fn upload_blob(&self, api: &Api, session: &Session, bytes: Vec<u8>) -> bool {
        api.client
            .post(
                api.url
                    .join(&format!("storage/v1/object/lode-sync/{}", self.attachment,))
                    .expect("Storage path with UUID"),
            )
            .header("apikey", &api.key)
            .bearer_auth(&session.access)
            .header("Content-Type", "application/octet-stream")
            .body(bytes)
            .send()
            .await
            .is_ok_and(|r| r.status().is_success())
    }

    async fn submit(&self, api: &Api, session: &Session, bytes: Vec<u8>) -> Result<Submission> {
        let uploaded = match self.reserve(api, session, bytes.len()).await {
            Ok(response) if response["object_name"] == self.attachment.to_string() => {
                match response["state"].as_str() {
                    Some("linked") => true,
                    Some("reserved") => self.upload_blob(api, session, bytes).await,
                    _ => return Err("Unexpected Lode Sync attachment reservation state.".into()),
                }
            }
            // Still try the exact push: a previously accepted operation can
            // be replayed without re-uploading the blob.
            Err(e) if reservation_unavailable(&e) => false,
            Err(e) => return Err(e.message()),
            Ok(_) => return Err("Unexpected Lode Sync attachment reservation.".into()),
        };
        match self.push(api, session).await {
            Ok(reply) if reply["status"] == "accepted" => {
                if revision(&reply["revision"]).map_err(local_error)? <= self.base {
                    return Err("Unexpected Lode Sync attachment acknowledgment.".into());
                }
                Ok(Submission::Accepted)
            }
            Ok(reply) if reply["status"] == "conflict" => Err(CONFLICT.into()),
            Ok(_) => Err("Unexpected Lode Sync attachment upload response.".into()),
            Err(e) if reservation_unavailable(&e) => Ok(Submission::Expired),
            // Includes a lost Storage ACK and a duplicate response. The push
            // above checks the stored size; only retry when it cannot link it.
            Err(e) if !uploaded && e.postgres("P0001", "attachment upload missing or wrong size") => {
                Err("Could not finish the Lode Sync attachment upload. It will retry automatically.".into())
            }
            Err(e) => Err(e.message()),
        }
    }
}

enum Submission {
    Accepted,
    Expired,
}

fn reservation_unavailable(error: &ApiError) -> bool {
    error.postgres("P0001", "attachment reservation unavailable")
}

fn permit(binding: &Binding, path: &str) -> Result<()> {
    if !binding.consent.approved() || !binding.selection.attachments {
        return Err("Approve a sync selection that includes attachment uploads first.".into());
    }
    if !vault::attachment_path_ok(path) || !folder_scope(binding, &folded(path), false, false) {
        return Err("This attachment is outside the approved Lode Sync selection.".into());
    }
    Ok(())
}

fn verify_review(worker: &Worker, binding: &Binding, path: &str, bytes: &[u8]) -> Result<()> {
    if worker.journal.first_sent != binding.consent.approval_id()
        && !consent::recheck_first_upload(&worker.root, binding)?
            .iter()
            .any(|entry| entry.matches_source(path, Kind::Attachment, Some(bytes)))
    {
        return Err("The queued attachment no longer matches the upload review.".into());
    }
    Ok(())
}

fn open_worker(root: PathBuf, path: &Path, binding: &Binding) -> Result<Worker> {
    folder_service_check(&root)?;
    Worker::open(root, &journal_dir(path, binding.project), binding.project).map_err(local_error)
}

pub(in crate::lode_sync::windows_beta::project) fn attachment_upload_catalog(
    root: PathBuf,
    path: &Path,
    binding: &Binding,
    key: &crypto::Key,
) -> Result<Value> {
    let worker = open_worker(root, path, binding)?;
    let dir = worker.path.parent().unwrap();
    let queued = if let Some(upload) = Upload::read(dir)? {
        if upload.project != binding.project {
            return Err("Invalid Lode Sync attachment queue binding.".into());
        }
        let (metadata, _) = upload.metadata(key)?;
        Some(json!({"operationId": upload.operation, "path": metadata.path}))
    } else {
        None
    };
    let entries: Vec<_> = scan(&worker.root)?
        .into_iter()
        .filter(|entry| entry.kind == Kind::Attachment && permit(binding, &entry.path).is_ok())
        .collect();
    Ok(json!({"entries": entries, "queued": queued}))
}

pub(in crate::lode_sync::windows_beta::project) fn cancel_attachment_upload(
    root: PathBuf,
    binding_path: &Path,
    binding: &Binding,
    operation_id: &str,
) -> Result<Value> {
    let worker = open_worker(root, binding_path, binding)?;
    let dir = worker.path.parent().unwrap();
    if Upload::read(dir)?.is_some_and(|upload| upload.operation.to_string() == operation_id) {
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
        approval,
        &metadata,
        &bytes,
    )
    .await?;
    let view = json!({"operationId": upload.operation, "path": metadata.path});
    local(move || save_json(&dir.join(QUEUE), &upload).map_err(local_error)).await?;
    Ok(view)
}

pub(super) async fn send(
    worker: &mut Worker,
    api: &Api,
    session: &Session,
    key: &crypto::Key,
    binding: &Binding,
) -> Result<()> {
    if !binding.consent.approved() || !binding.selection.attachments {
        return Ok(());
    }
    let dir = worker.path.parent().unwrap().to_owned();
    let Some(upload) = Upload::read(&dir)? else {
        return Ok(());
    };
    if upload.project != binding.project {
        return Err("Invalid Lode Sync attachment queue binding.".into());
    }
    if Some(upload.approved_under) != binding.consent.approval_id() {
        return Err("The upload selection changed. Clear the queued attachment and queue it again under the new approval.".into());
    }
    let (metadata, blob) = upload.metadata(key)?;
    permit(binding, &metadata.path)?;
    let ciphertext = STANDARD
        .decode(&upload.ciphertext)
        .map_err(io::Error::other)
        .map_err(local_error)?;
    let bytes = blob.verify(key, &ciphertext)?;
    verify_review(worker, binding, &metadata.path, &bytes)?;
    folder_service_check(&worker.root)?;
    let queue = dir.join(QUEUE);
    match upload.submit(api, session, ciphertext).await? {
        Submission::Accepted => {
            worker.journal.first_sent = binding.consent.approval_id();
            worker.save().map_err(local_error)?;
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
            local(move || save_json(&queue, &replacement).map_err(local_error)).await?;
        }
    }
    Ok(())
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
    let journal = journal_dir(&binding_path, binding.project);
    let upload = Upload::read(&journal)?.ok_or("Missing durable attachment upload.")?;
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
    if !upload.upload_blob(api, session, ciphertext.clone()).await {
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
        upload.submit(api, session, ciphertext).await?,
        Submission::Accepted
    ) {
        return Err(
            "Retry after losing the Storage acknowledgment did not link the attachment.".into(),
        );
    }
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
    if Upload::read(&journal)?.is_some() || history.len() != 1 {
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
    let newer = Upload::read(&journal)?.ok_or("Missing second attachment upload.")?;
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
    if usage.bytes_limit != 5 * 1024 * 1024 * 1024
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
