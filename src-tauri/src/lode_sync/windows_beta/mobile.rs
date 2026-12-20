use super::{
    attachment_upload::{AttachmentEdit, EditReply, Submission, Upload},
    configured, credentials, crypto,
    mobile_store::{self, note_context, note_revision, EncryptedNote, Store},
    pull::{Checkpoint, Outcome},
    Api, Session, STATE,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::io;
use tauri::{async_runtime, AppHandle};
use uuid::Uuid;
use zeroize::Zeroizing;

type Result<T> = std::result::Result<T, String>;

#[cfg(target_os = "android")]
#[path = "mobile_job.rs"]
mod job;

#[derive(Deserialize)]
#[serde(
    tag = "type",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub(crate) enum Action {
    LocalProjects,
    CloudProjects,
    Unlock {
        project: Uuid,
        secret: Zeroizing<String>,
        recovery: bool,
        #[serde(default)]
        name: String,
    },
    NameProject {
        project: Uuid,
        name: String,
    },
    Notes {
        project: Uuid,
    },
    Attachments {
        project: Uuid,
    },
    QueueAttachment {
        project: Uuid,
        folder: String,
        name: String,
        base64: Zeroizing<String>,
        #[serde(default)]
        exact_folder: bool,
        replacement: Option<AttachmentVersion>,
    },
    EditAttachment {
        project: Uuid,
        item: Uuid,
        revision: String,
        path: Option<String>,
    },
    CancelAttachment {
        project: Uuid,
    },
    DownloadAttachment {
        project: Uuid,
        item: Uuid,
        revision: String,
    },
    Read {
        project: Uuid,
        item: Uuid,
        #[serde(default)]
        conflict: bool,
    },
    ConflictSource {
        project: Uuid,
        item: Uuid,
        operation: Uuid,
    },
    Save {
        project: Uuid,
        item: Uuid,
        operation: Uuid,
        path: String,
        text: String,
        original: Option<String>,
    },
    CreateNote {
        project: Uuid,
        item: Uuid,
        path: String,
        text: String,
    },
    RenameNote {
        project: Uuid,
        item: Uuid,
        operation: Uuid,
        path: String,
    },
    DeleteNote {
        project: Uuid,
        item: Uuid,
        operation: Uuid,
    },
    Recover {
        project: Uuid,
        item: Uuid,
        operation: Uuid,
    },
    Capture {
        project: Uuid,
        text: String,
    },
    Tick,
}

#[derive(Deserialize)]
pub(crate) struct AttachmentVersion {
    item: Uuid,
    revision: String,
}

pub(crate) async fn dispatch(app: AppHandle, action: Action) -> Result<Value> {
    let api = configured().ok_or("Lode Sync is not enabled in this build.")?;
    let target = credentials::target(&app, &api.url);
    match action {
        Action::Tick => Ok(json!(tick(api, &target).await?)),
        Action::CloudProjects => {
            let mut state = STATE.lock().await;
            if !state.restore(api, &target).await? {
                return Err("Sign in to list cloud projects.".into());
            }
            let projects = api
                .list_projects(state.session.as_ref().expect("restored session"))
                .await?;
            Ok(json!(projects
                .into_iter()
                .map(|remote| remote.project_id)
                .collect::<Vec<_>>()))
        }
        Action::Unlock {
            project,
            secret,
            recovery,
            name,
        } => {
            let mut state = STATE.lock().await;
            if !state.restore(api, &target).await? {
                return Err("Sign in to unlock this cloud project.".into());
            }
            let session = state.session.as_ref().expect("restored session");
            let remote = api
                .list_projects(session)
                .await?
                .into_iter()
                .find(|remote| remote.project_id == project)
                .ok_or("This cloud project is no longer available.")?;
            let user = session.id;
            async_runtime::spawn_blocking(move || {
                let via = if recovery {
                    crypto::Unlock::Recovery(&secret)
                } else {
                    crypto::Unlock::Passphrase(&secret)
                };
                let key = remote.unlock(via)?;
                if target
                    .project_key(user, project)?
                    .is_some_and(|saved| *saved != *key)
                {
                    return Err(
                        "This key does not match the saved key. No key was replaced.".into(),
                    );
                }
                if !name.trim().is_empty() {
                    target.save_project_name(user, project, &name)?;
                }
                target.save_project_key(user, project, &key)?;
                Store::new(&target.account_dir(user)?, project, &key)
                    .initialize()
                    .map_err(local_error)?;
                Ok(Value::Null)
            })
            .await
            .map_err(|_| "Could not unlock the Lode Sync project.")?
        }
        Action::DownloadAttachment {
            project,
            item,
            revision,
        } => {
            let mut state = STATE.lock().await;
            if !state.restore(api, &target).await? {
                return Err("Sign in to open this attachment.".into());
            }
            let session = state.session.as_ref().expect("restored session");
            let key = target
                .project_key(session.id, project)?
                .ok_or("Unlock this project first.")?;
            let account = target.account_dir(session.id)?;
            let revision = note_revision(&json!(revision)).map_err(local_error)?;
            let (saved, metadata, blob) = {
                let _lock = mobile_store::lock().map_err(local_error)?;
                Store::new(&account, project, &key)
                    .attachment(item, revision)
                    .map_err(local_error)?
            };
            let current: Vec<Value> = api
                .post(
                    "rest/v1/rpc/lode_sync_history",
                    Some(&session.access),
                    json!({"p_project_id": project, "p_item_id": item, "p_limit": 1}),
                )
                .await
                .map_err(|err| err.message())?;
            if current.first() != Some(&saved) {
                return Err("This attachment changed. Refresh the project and try again.".into());
            }
            let bytes = blob.download(api, session, &key).await?;
            Ok(json!({"path": metadata.path, "base64": STANDARD.encode(bytes.as_slice())}))
        }
        action @ Action::CancelAttachment { .. } => {
            // Hold the same lock as upload and sign-out while clearing the queue.
            let _state = STATE.lock().await;
            async_runtime::spawn_blocking(move || local(&target, action))
                .await.map_err(|_| "Could not clear the attachment queue.")?
        }
        action => async_runtime::spawn_blocking(move || {
            #[cfg(target_os = "android")]
            let writes = matches!(action, Action::Save { .. } | Action::CreateNote { .. }
                | Action::RenameNote { .. } | Action::DeleteNote { .. } | Action::Capture { .. }
                | Action::Recover { .. } | Action::QueueAttachment { .. } | Action::EditAttachment { .. });
            let result = local(&target, action);
            #[cfg(target_os = "android")]
            if writes && result.is_ok() { target.schedule_sync(); }
            result
        })
            .await
            .map_err(|_| "Could not complete the local Lode Sync action.")?,
    }
}

fn local(target: &credentials::Target, action: Action) -> Result<Value> {
    let Some(user) = credentials::identity(target)? else {
        return if matches!(action, Action::LocalProjects) { Ok(json!([])) }
            else { Err("Sign in to use this device's synced projects.".into()) };
    };
    let account = target.account_dir(user.id)?;
    let project = match action {
        Action::LocalProjects => {
            let projects = Store::projects(&account).map_err(local_error)?.into_iter().map(|id| {
                let name = target.project_name(user.id, id)?;
                Ok(json!({"id": id, "name": name.as_ref().map(|name| name.as_str())}))
            }).collect::<Result<Vec<_>>>()?;
            if credentials::identity(target)?.is_none_or(|current| current.id != user.id) {
                return Ok(json!([]));
            }
            return Ok(json!(projects));
        }
        Action::Notes { project }
        | Action::NameProject { project, .. }
        | Action::Attachments { project }
        | Action::QueueAttachment { project, .. }
        | Action::EditAttachment { project, .. }
        | Action::CancelAttachment { project }
        | Action::Read { project, .. }
        | Action::ConflictSource { project, .. }
        | Action::Save { project, .. }
        | Action::CreateNote { project, .. }
        | Action::RenameNote { project, .. }
        | Action::DeleteNote { project, .. }
        | Action::Recover { project, .. }
        | Action::Capture { project, .. } => project,
        _ => unreachable!("network actions are handled by dispatch"),
    };
    let key = target
        .project_key(user.id, project)?
        .ok_or("Unlock this project before using it offline.")?;
    let store = Store::new(&account, project, &key);
    if !store.dir.is_dir() {
        return Err("Unlock this project before using it offline.".into());
    }
    let _lock = mobile_store::lock().map_err(local_error)?;
    if credentials::identity(target)?.is_none_or(|current| current.id != user.id) {
        return Err("The Lode Sync account changed. Reopen the project.".into());
    }
    match action {
        Action::NameProject { name, .. } => {
            target.save_project_name(user.id, project, &name)?;
            Ok(Value::Null)
        }
        Action::Notes { .. } => Ok(json!(store.notes().map_err(local_error)?)),
        Action::Attachments { .. } => Ok(json!({
            "files": store.attachments().map_err(local_error)?,
            "pending": store.attachment_pending().map_err(local_error)?,
        })),
        Action::QueueAttachment { folder, name, base64, exact_folder, replacement, .. } => {
            let folder = if folder.is_empty() { "Attachments".into() }
                else if exact_folder { folder } else { format!("{folder}/Attachments") };
            let replacement = replacement.map(|version| {
                note_revision(&json!(version.revision)).map(|revision| (version.item, revision)).map_err(local_error)
            }).transpose()?;
            Ok(json!(store.queue_attachment(&folder, &name, &base64, replacement).map_err(local_error)?))
        }
        Action::EditAttachment { item, revision, path, .. } => {
            let revision = note_revision(&json!(revision)).map_err(local_error)?;
            store.queue_attachment_edit(item, revision, path).map_err(local_error)?;
            Ok(Value::Null)
        }
        Action::CancelAttachment { .. } => {
            store.clear_attachment_draft().map_err(local_error)?;
            store.clear_staged_attachment().map_err(local_error)?;
            Ok(Value::Null)
        }
        Action::Read { item, conflict, .. } => {
            Ok(json!(store.note(item, conflict).map_err(local_error)?))
        }
        Action::ConflictSource {
            item, operation, ..
        } => Ok(json!(store
            .conflict_source(item, operation)
            .map_err(local_error)?)),
        Action::Save {
            item,
            operation,
            path,
            text,
            original,
            ..
        } => {
            let conflict = store
                .save_edit_from(item, operation, path, text, original)
                .map_err(local_error)?;
            // The original draft is already durable. A failed copy can be retried by the worker.
            if conflict {
                let _ = store.recover_conflicts();
            }
            Ok(json!(conflict))
        }
        Action::CreateNote {
            item, path, text, ..
        } => {
            store.create_note(item, path, text).map_err(local_error)?;
            Ok(Value::Null)
        }
        Action::RenameNote {
            item,
            operation,
            path,
            ..
        } => {
            store
                .rename_note(item, operation, path)
                .map_err(local_error)?;
            Ok(Value::Null)
        }
        Action::DeleteNote {
            item, operation, ..
        } => {
            store.delete_note(item, operation).map_err(local_error)?;
            Ok(Value::Null)
        }
        Action::Recover {
            item, operation, ..
        } => {
            store
                .recover_to_inbox(item, operation)
                .map_err(local_error)?;
            Ok(Value::Null)
        }
        Action::Capture { text, .. } => Ok(json!(store.capture(text).map_err(local_error)?)),
        _ => unreachable!("only project actions reach this match"),
    }
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Tick {
    changed: bool,
    more: bool,
    issue: Option<String>,
    recovered: bool,
}

async fn tick(api: &Api, target: &credentials::Target) -> Result<Tick> {
    let mut result = Tick::default();
    if !target.active()? {
        return Ok(result);
    }
    let Some(user) = credentials::identity(target)? else {
        return Ok(result);
    };
    let account = target.account_dir(user.id)?;
    let projects = Store::projects(&account).map_err(local_error)?;
    if projects.is_empty() {
        return Ok(result);
    }
    // Serialize network sync with sign-in, unlock, and sign-out. Offline reads
    // and new capture files do not wait on a network request.
    let Ok(mut state) = STATE.try_lock() else {
        return Ok(result);
    };
    if credentials::identity(target)?.is_none_or(|current| current.id != user.id)
        || !target.active()?
    {
        return Ok(result);
    }
    if !state.restore(api, target).await? {
        result.issue = Some("Sign out and sign back in to resume syncing. Saved notes and changes stay on this device.".into());
        return Ok(result);
    }
    let session = state.session.as_ref().expect("restored session");
    if session.id != user.id {
        return Err("The Lode Sync account changed. Reopen the Sync view.".into());
    }
    for project in projects {
        if !target.active()? {
            break;
        }
        let round = async {
            let key = target
                .project_key(user.id, project)?
                .ok_or("Unlock this project again.")?;
            let store = Store::new(&account, project, &key);
            let recovered = {
                let _lock = mobile_store::lock().map_err(local_error)?;
                store.recover_conflicts().map_err(local_error)
            };
            if let Ok(recovered) = &recovered {
                result.changed |= *recovered;
                result.recovered |= *recovered;
            }
            // Keep pulling when the subscription or quota blocks uploads.
            let send = send_capture(api, session, target, &store, &key, &mut result).await;
            let send = match send {
                Ok(()) => send_attachment_edit(api, session, target, &store, &key, &mut result).await,
                error => error,
            };
            let send = match send {
                Ok(()) => send_attachment(api, session, target, &store, &key, &mut result).await,
                error => error,
            };
            let pull = pull_notes(api, session, target, &store, &mut result).await;
            send.and(pull).and(recovered.map(|_| ()))
        }
        .await;
        if let Err(error) = round {
            result
                .issue
                .get_or_insert_with(|| format!("{project}: {error}"));
        }
    }
    Ok(result)
}

async fn send_attachment_edit(
    api: &Api, session: &Session, target: &credentials::Target, store: &Store<'_>, key: &crypto::Key, result: &mut Tick,
) -> Result<()> {
    let pending = {
        let _lock = mobile_store::lock().map_err(local_error)?;
        store.next_attachment_edit().map_err(local_error)?
    };
    let Some(mut pending) = pending else { return Ok(()); };
    if !target.active()? { return Ok(()); }
    #[cfg(target_os = "ios")]
    let _transfer = target.begin_transfer();
    if pending.sealed_request.is_none() {
        let request = if let Some(path) = &pending.path {
            let attachment = {
                let _lock = mobile_store::lock().map_err(local_error)?;
                store.attachment(pending.item, pending.base)
            };
            let (_, mut metadata, blob) = match attachment {
                Ok(attachment) => attachment,
                Err(err) if err.kind() == io::ErrorKind::InvalidData => {
                    let _lock = mobile_store::lock().map_err(local_error)?;
                    store.clear_attachment_edit(pending.item).map_err(local_error)?;
                    result.changed = true;
                    return Err("The attachment changed on another device. Reopen it and try again.".into());
                }
                Err(err) => return Err(local_error(err)),
            };
            metadata.path = path.clone();
            AttachmentEdit::rename(api, session, key, &blob, pending.base, &metadata).await?
        } else {
            AttachmentEdit::delete(pending.item, pending.base)
        };
        let _lock = mobile_store::lock().map_err(local_error)?;
        pending.sealed_request = Some(request);
        store.save_attachment_edit(&pending).map_err(local_error)?;
    }
    let reply = pending.sealed_request.as_ref().unwrap().send(api, session, store.project).await?;
    let _lock = mobile_store::lock().map_err(local_error)?;
    store.clear_attachment_edit(pending.item).map_err(local_error)?;
    result.changed = true;
    result.more |= store.next_attachment_edit().map_err(local_error)?.is_some();
    match reply {
        EditReply::Accepted(_) => Ok(()),
        EditReply::Conflict => Err("The attachment changed on another device. Reopen it and try again.".into()),
    }
}

async fn send_attachment(
    api: &Api,
    session: &Session,
    target: &credentials::Target,
    store: &Store<'_>,
    key: &crypto::Key,
    result: &mut Tick,
) -> Result<()> {
    let (upload, draft) = {
        let _lock = mobile_store::lock().map_err(local_error)?;
        let upload = store.staged_attachment().map_err(local_error)?;
        let draft = if upload.is_none() { store.attachment_draft().map_err(local_error)? } else { None };
        (upload, draft)
    };
    if (upload.is_none() && draft.is_none()) || !target.active()? {
        return Ok(());
    }
    #[cfg(target_os = "ios")]
    let _transfer = target.begin_transfer();
    let upload = if let Some(upload) = upload {
        upload
    } else {
        let Some((item, base, metadata, bytes)) = draft else { return Ok(()); };
        let upload = Upload::stage(api, session, key, store.project, item, base, None, &metadata, &bytes).await?;
        let _lock = mobile_store::lock().map_err(local_error)?;
        store.stage_attachment(&upload).map_err(local_error)?;
        upload
    };
    if upload.project != store.project || upload.approved_under.is_some() {
        return Err("Invalid mobile attachment queue binding.".into());
    }
    if !target.active()? {
        return Ok(());
    }
    let (metadata, blob) = upload.metadata(key)?;
    let ciphertext = STANDARD.decode(&upload.ciphertext).map_err(io::Error::other).map_err(local_error)?;
    let bytes = blob.verify(key, &ciphertext)?;
    match upload.submit(api, session, ciphertext).await? {
        Submission::Accepted(_) => {
            let _lock = mobile_store::lock().map_err(local_error)?;
            // Keeping the exact request until last makes cleanup safe to retry.
            store.clear_attachment_draft().map_err(local_error)?;
            store.clear_staged_attachment().map_err(local_error)?;
            result.changed = true;
            result.more = true;
        }
        Submission::Expired => {
            let replacement = Upload::stage(api, session, key, store.project, upload.item, upload.base, None, &metadata, &bytes).await?;
            let _lock = mobile_store::lock().map_err(local_error)?;
            store.stage_attachment(&replacement).map_err(local_error)?;
            result.more = true;
        }
    }
    Ok(())
}

async fn send_capture(
    api: &Api,
    session: &Session,
    target: &credentials::Target,
    store: &Store<'_>,
    key: &crypto::Key,
    result: &mut Tick,
) -> Result<()> {
    let pending = {
        let _lock = mobile_store::lock().map_err(local_error)?;
        store.next_capture().map_err(local_error)?
    };
    let Some((item, mut capture)) = pending else {
        return Ok(());
    };
    if !target.active()? {
        return Ok(());
    }
    #[cfg(target_os = "ios")]
    let _transfer = target.begin_transfer();
    let project = store.project;
    if !capture.delete && capture.ciphertext.is_none() {
        let plaintext = Zeroizing::new(capture.record.encode().map_err(local_error)?);
        let grant = crypto::EncryptionGrant::request(api, session, project).await?;
        let context = note_context(project, item, capture.operation);
        let sealed = STANDARD.encode(context.encrypt_granted(grant, key, &plaintext)?);
        // A lost push response must replay the same operation and ciphertext.
        let _lock = mobile_store::lock().map_err(local_error)?;
        store
            .seal_capture(item, capture.operation, sealed.clone())
            .map_err(local_error)?;
        capture.ciphertext = Some(sealed);
    }
    if !target.active()? {
        return Ok(());
    }
    let reply: Value = api
        .post(
            "rest/v1/rpc/lode_sync_push",
            Some(&session.access),
            json!({
                "p_project_id": project, "p_item_id": item, "p_operation_id": capture.operation,
                "p_base_revision": capture.base_revision.to_string(), "p_kind": "note", "p_ciphertext": capture.ciphertext,
            }),
        )
        .await
        .map_err(|error| error.message())?;
    let _lock = mobile_store::lock().map_err(local_error)?;
    match reply["status"].as_str() {
        Some("accepted") => {
            let revision = note_revision(&reply["revision"]).map_err(local_error)?;
            if revision < capture.base_revision
                || (!capture.delete && revision == capture.base_revision)
            {
                return Err(
                    "Unexpected Lode Sync acknowledgment. The change is still queued.".into(),
                );
            }
            let note = capture.ciphertext.take().map(|ciphertext| EncryptedNote {
                operation: capture.operation,
                ciphertext,
            });
            store.cache(item, revision, note).map_err(local_error)?;
            store
                .acknowledge(item, revision, capture.operation)
                .map_err(local_error)?;
        }
        Some("conflict") => {
            let current = &reply["current"];
            if !current.is_null() {
                let current_item: Uuid = serde_json::from_value(current["item_id"].clone())
                    .map_err(io::Error::other).map_err(local_error)?;
                if current_item != item || current["kind"] != "note" {
                    return Err("Unexpected Lode Sync conflict acknowledgment.".into());
                }
                store.apply(current.clone()).map_err(local_error)?;
                store.reconcile(item, capture.operation).map_err(local_error)?;
            } else {
                store.conflict(item, capture.operation).map_err(local_error)?;
            }
            result.recovered |= store.recover_conflicts().map_err(local_error)?;
        }
        _ => return Err("Unexpected Lode Sync acknowledgment. The change is still queued.".into()),
    }
    result.changed = true;
    result.more |= store.next_capture().map_err(local_error)?.is_some();
    Ok(())
}

async fn pull_notes(
    api: &Api,
    session: &Session,
    target: &credentials::Target,
    store: &Store<'_>,
    result: &mut Tick,
) -> Result<()> {
    if !target.active()? {
        return Ok(());
    }
    // Earlier versions advanced the notes checkpoint past attachment rows.
    // Replay from a separate checkpoint to populate the attachment index.
    let mut checkpoint =
        Checkpoint::open(&store.dir.join("content-index"), store.project).map_err(local_error)?;
    let cursor = checkpoint.cursor();
    let reply = api
        .post(
            "rest/v1/rpc/lode_sync_pull",
            Some(&session.access),
            json!({
                "p_project_id": store.project, "p_after": cursor.to_string(),
            }),
        )
        .await
        .map_err(|error| error.message())?;
    let mut apply = |row| {
        let _lock = mobile_store::lock()?;
        result.changed |= store.apply(row)?;
        Ok(())
    };
    let mut outcome = checkpoint
        .apply_page(cursor, reply, |_, row| apply(row))
        .map_err(local_error)?;
    if outcome == Outcome::SnapshotRequired {
        outcome = checkpoint
            .recover_snapshot(
                api,
                session,
                || {
                    if target.active().map_err(io::Error::other)? {
                        Ok(())
                    } else {
                        Err(io::Error::other("Reopen Lode to resume syncing."))
                    }
                },
                apply,
            )
            .await
            .map_err(local_error)?;
        if outcome == Outcome::SnapshotRequired {
            return Err("The cloud snapshot expired during download. Lode will retry.".into());
        }
    }
    result.more |= outcome != (Outcome::Applied { has_more: false });
    Ok(())
}

fn local_error(error: io::Error) -> String {
    if error.kind() == io::ErrorKind::InvalidData || error.kind() == io::ErrorKind::Other {
        return error.to_string();
    }
    "Could not read or save Lode Sync data. Check available device storage and try again.".into()
}
