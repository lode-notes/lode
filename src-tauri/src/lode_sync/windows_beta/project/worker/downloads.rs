use super::*;
use crate::lode_sync::windows_beta::attachment::{has_supported_extension, Blob, Metadata};

fn active(binding: &Binding) -> Result<()> {
    if binding.consent.paused() || (!binding.linked && !binding.consent.approved()) {
        return Err("Start Lode Sync for this project before accessing cloud attachments.".into());
    }
    Ok(())
}

pub(super) fn scoped_attachment(
    row: &Value,
    item: Uuid,
    binding: &Binding,
    key: &crypto::Key,
) -> Result<Option<(Metadata, Blob)>> {
    Ok(
        Metadata::from_row(binding.project, item, row, key)?.filter(|(metadata, _)| {
            legacy_path_ok(&metadata.path)
                && has_supported_extension(&metadata.path)
                && folder_scope(binding, &metadata.path, false, true)
        }),
    )
}

pub(in crate::lode_sync::windows_beta::project) fn list_attachments(
    root: PathBuf,
    path: &Path,
    binding: &Binding,
    key: &crypto::Key,
) -> Result<Value> {
    active(binding)?;
    folder_service_check(&root)?;
    let worker =
        Worker::open(root, &journal_dir(path, binding), binding.project).map_err(local_error)?;
    attachment_list(&worker, binding, key)
}

fn attachment_list(worker: &Worker, binding: &Binding, key: &crypto::Key) -> Result<Value> {
    let mut entries = Vec::new();
    for (&item, row) in &worker.journal.deferred {
        if row["kind"] != "attachment" {
            continue;
        }
        if let Some((metadata, _)) = scoped_attachment(row, item, binding, key)? {
            revision(&row["revision"]).map_err(local_error)?;
            let recovered = recover_path(&metadata.path, true);
            entries.push((
                recovered.clone().unwrap_or_else(|| metadata.path.clone()),
                item,
                &row["revision"],
                metadata.plaintext_bytes,
                recovered.map(|_| metadata.path),
            ));
        }
    }
    entries.sort_unstable_by(|a, b| (&a.0, a.1).cmp(&(&b.0, b.1)));
    Ok(json!(entries
        .into_iter()
        .map(|(path, id, rev, bytes, original)| {
            json!({"itemId": id, "revision": rev, "path": path, "bytes": bytes, "originalPath": original})
        })
        .collect::<Vec<_>>()))
}

pub(in crate::lode_sync::windows_beta::project) fn known_cloud_attachments(
    root: &Path,
    path: &Path,
    binding: &Binding,
    key: &crypto::Key,
) -> Result<Vec<String>> {
    let worker = Worker::open(
        root.to_owned(),
        &journal_dir(path, binding),
        binding.project,
    )
    .map_err(local_error)?;
    let list = attachment_list(&worker, binding, key)?;
    Ok(list
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|entry| entry["path"].as_str().map(str::to_owned))
        .collect())
}

pub(in crate::lode_sync::windows_beta::project) async fn download_attachment(
    root: PathBuf,
    path: &Path,
    binding: &Binding,
    key: &crypto::Key,
    api: &Api,
    session: &Session,
    item_id: &str,
    requested_revision: &str,
) -> Result<Value> {
    active(binding)?;
    folder_service_check(&root)?;
    let item = Uuid::parse_str(item_id).map_err(|_| "Invalid Lode Sync attachment ID.")?;
    let rev = revision(&json!(requested_revision)).map_err(local_error)?;
    let mut worker =
        Worker::open(root, &journal_dir(path, binding), binding.project).map_err(local_error)?;
    let saved = worker
        .journal
        .deferred
        .get(&item)
        .filter(|row| row["kind"] == "attachment" && revision(&row["revision"]).ok() == Some(rev))
        .ok_or(CHANGED)?;
    // Check the server's latest version before materializing a cached row. A
    // rename or deletion may have occurred since the last worker tick.
    let rows: Vec<Value> = api
        .post(
            "rest/v1/rpc/lode_sync_history",
            Some(&session.access),
            json!({"p_project_id": binding.project, "p_item_id": item, "p_limit": 1}),
        )
        .await
        .map_err(|e| e.message())?;
    let current = rows.first().filter(|r| r == &saved).ok_or(CHANGED)?;
    let (mut metadata, blob) = scoped_attachment(current, item, binding, key)?.ok_or(CHANGED)?;
    if let Some(path) = recover_path(&metadata.path, true) {
        metadata.path = path;
    }
    if attachment_changes::record_download(&mut worker, item, rev, &metadata)? {
        return Ok(json!({"path": metadata.path}));
    }
    let result = materialize(worker.root.clone(), &metadata, &blob, api, session, key).await?;
    attachment_changes::record_download(&mut worker, item, rev, &metadata)?;
    Ok(result)
}

const CHANGED: &str = "This cloud attachment changed or is no longer selected. Refresh the attachment list and try again.";

async fn materialize(
    root: PathBuf,
    metadata: &Metadata,
    blob: &Blob,
    api: &Api,
    session: &Session,
    key: &crypto::Key,
) -> Result<Value> {
    let bytes = blob.download(api, session, key).await?;
    let path = metadata.path.clone();
    local(move || {
        folder_service_check(&root)?;
        vault::create_attachment(&root, &path, &bytes).map_err(|e| {
            if e.kind() == ErrorKind::AlreadyExists {
                "A local file already exists at this attachment path. It was not overwritten."
                    .into()
            } else {
                local_error(e)
            }
        })?;
        Ok(json!({"path": path}))
    })
    .await
}

#[cfg(test)]
pub(in crate::lode_sync::windows_beta::project) async fn verify_download(
    api: &Api,
    session: &Session,
    key: &crypto::Key,
    binding: &Binding,
    row: Value,
    path: &str,
    bytes: &[u8],
) -> Result<()> {
    let dir = tempfile::tempdir().map_err(local_error)?;
    let root = dir.path().join("vault");
    fs::create_dir(&root).map_err(local_error)?;
    let root = dunce::canonicalize(root).map_err(local_error)?;
    let binding_path = dir.path().join("binding.json");
    let item: Uuid = serde_json::from_value(row["item_id"].clone()).map_err(|e| e.to_string())?;
    let requested_revision = row["revision"].as_str().ok_or(CHANGED)?.to_owned();
    let mut worker = Worker::open(
        root.clone(),
        &journal_dir(&binding_path, binding),
        binding.project,
    )
    .map_err(local_error)?;
    worker
        .apply(row, key, binding, false)
        .map_err(local_error)?;
    drop(worker);
    let list = list_attachments(root.clone(), &binding_path, binding, key)?;
    if list
        != json!([{"itemId": item, "revision": requested_revision, "path": path, "bytes": bytes.len()}])
        || root.join(path).exists()
    {
        return Err("Attachment pull did not persist metadata without writing the blob.".into());
    }
    let item = item.to_string();
    let download = || {
        download_attachment(
            root.clone(),
            &binding_path,
            binding,
            key,
            api,
            session,
            &item,
            &requested_revision,
        )
    };
    if download().await? != json!({"path": path})
        || fs::read(root.join(path)).map_err(local_error)? != bytes
    {
        return Err("The local project did not receive the verified attachment bytes.".into());
    }
    fs::write(root.join(path), b"local edit").map_err(local_error)?;
    if download().await.is_ok() || fs::read(root.join(path)).map_err(local_error)? != b"local edit"
    {
        return Err("An on-demand download did not protect an existing local attachment.".into());
    }
    Ok(())
}
