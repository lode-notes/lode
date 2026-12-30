use super::{
    attachment_upload::{AttachmentEdit, EditReply, Submission, Transfer, Upload, UploadError},
    configured, credentials, crypto,
    mobile_store::{self, note_context, note_revision, quota_retry_at, upload_time, EncryptedNote, Store},
    pull::{self, Checkpoint, Outcome},
    Api, ApiError, Session, STATE, STORAGE_QUOTA_MESSAGE,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::io;
use tauri::{async_runtime, AppHandle};
use uuid::Uuid;
use zeroize::Zeroizing;

type Result<T> = std::result::Result<T, String>;
type UploadResult = std::result::Result<(), UploadError>;

#[cfg(target_os = "android")]
#[path = "mobile_job.rs"]
mod job;
#[path = "mobile_zip.rs"]
mod archive;
#[path = "mobile_history.rs"]
mod history;

#[derive(Deserialize)]
#[serde(
    tag = "type",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub(crate) enum Action {
    PairDevice {
        project: Uuid,
        pairing: crate::lode_sync::PairingAction,
    },
    LocalProjects,
    LocalChanges,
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
    QueuedEdits {
        project: Uuid,
    },
    Folders {
        project: Uuid,
    },
    ChangeFolder {
        project: Uuid,
        from: Option<String>,
        to: Option<String>,
    },
    ExportProject {
        project: Uuid,
        name: String,
    },
    ExportCloudProject {
        project: Uuid,
        name: String,
    },
    CloudExportStatus { project: Uuid },
    CancelCloudExport { project: Uuid },
    ListProjectBackups {
        project: Uuid,
    },
    OpenProjectBackup {
        project: Uuid,
        backup_id: Uuid,
        name: String,
    },
    BatchNotes {
        project: Uuid,
        title: String,
        changes: Vec<mobile_store::BatchInput>,
    },
    UndoBatch {
        project: Uuid,
        redo: bool,
    },
    Attachments {
        project: Uuid,
    },
    AttachmentProgress {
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
    RenameAttachmentDraft {
        project: Uuid,
        path: String,
    },
    DownloadAttachment {
        project: Uuid,
        item: Uuid,
        revision: String,
        #[serde(default)]
        keep_offline: bool,
        #[serde(default)]
        offline: bool,
    },
    RemoveOfflineAttachment {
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
    NoteConflicts { project: Uuid, item: Uuid },
    ResolveConflicts { project: Uuid, item: Uuid, revision: String, keep_both: bool, text: Option<String> },
    ConflictTrash { project: Uuid },
    RestoreConflictTrash { project: Uuid, item: Uuid, path: String },
    NoteHistory { project: Uuid, item: Uuid, before: Option<String> },
    CompareNoteHistory { project: Uuid, item: Uuid, before: String, after: String },
    RestoreNoteText { project: Uuid, item: Uuid, revision: String, current_revision: String },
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
    VerifySync { project: Uuid },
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
        Action::PairDevice { project, pairing } => {
            let mut state = STATE.lock().await;
            if !state.restore(api, &target).await? { return Err("Sign in to pair this device.".into()); }
            let session = state.session.as_ref().expect("restored session");
            let user = session.id;
            super::pairing::run(api, session, project, pairing,
                || target.project_key(user, project),
                |key, name| {
                    target.save_project_key(user, project, key)?;
                    if let Some(name) = name { target.save_project_name(user, project, &name)?; }
                    Store::new(&target.account_dir(user)?, project, key).initialize().map_err(local_error)
                },
            ).await
        }
        Action::Tick => Ok(json!(tick(api, &target).await?)),
        Action::VerifySync { project } => verify_sync(api, &target, project).await,
        action @ (Action::NoteHistory { .. } | Action::CompareNoteHistory { .. } | Action::RestoreNoteText { .. }) => {
            history::run(api, &target, action).await
        }
        Action::ExportProject { project, name } => archive::export_device(app, target, project, name).await,
        Action::ExportCloudProject { project, name } => archive::export_cloud(app, api, &target, project, &name).await,
        Action::CloudExportStatus { project } => super::project_backup::status(&app, api, project).await,
        Action::CancelCloudExport { project } => Ok(super::project_backup::cancel(project)),
        Action::ListProjectBackups { project } => {
            let mut state = STATE.lock().await;
            if !state.restore(api, &target).await? {
                return Err("Sign in to see project backups.".into());
            }
            super::project_backup::list(api, state.session.as_ref().expect("restored session"), project).await
        }
        Action::OpenProjectBackup { project, backup_id, name } => {
            archive::recover(app, api, &target, project, backup_id, &name).await
        }
        Action::CloudProjects => {
            let mut state = STATE.lock().await;
            if !state.restore(api, &target).await? {
                return Err("Sign in to list cloud projects.".into());
            }
            let projects = api
                .list_projects(state.session.as_ref().expect("restored session"))
                .await?;
            let user = state.session.as_ref().expect("restored session").id;
            for remote in &projects {
                if let Some(key) = target.project_key(user, remote.project_id)? {
                    if let Some(name) = remote.name(&key).ok().flatten() {
                        if target.project_name(user, remote.project_id)?.as_deref().map(String::as_str) != Some(name.as_str()) {
                            target.save_project_name(user, remote.project_id, &name)?;
                        }
                    }
                }
            }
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
                let name = remote.name(&key).ok().flatten().unwrap_or(name);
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
        Action::NameProject { project, name } => {
            let mut state = STATE.lock().await;
            if !state.restore(api, &target).await? {
                return Err("Sign in to share the project name.".into());
            }
            let session = state.session.as_ref().expect("restored session");
            let key = target.project_key(session.id, project)?.ok_or("Unlock this project first.")?;
            let remote = api.list_projects(session).await?.into_iter()
                .find(|remote| remote.project_id == project)
                .ok_or("This cloud project is no longer available.")?;
            remote.share_name(api, session, &key, &name).await?;
            target.save_project_name(session.id, project, &name)?;
            Ok(Value::Null)
        }
        Action::DownloadAttachment {
            project,
            item,
            revision,
            keep_offline,
            offline,
        } => {
            let Some(user) = credentials::identity(&target)? else {
                return Err("Sign in to open this attachment.".into());
            };
            let key = target
                .project_key(user.id, project)?
                .ok_or("Unlock this project first.")?;
            let account = target.account_dir(user.id)?;
            let store = Store::new(&account, project, &key);
            let revision = note_revision(&json!(revision)).map_err(local_error)?;
            let (saved, metadata, blob) = {
                let _lock = mobile_store::lock().map_err(local_error)?;
                if credentials::identity(&target)?.is_none_or(|current| current.id != user.id) {
                    return Err("The Lode Sync account changed. Reopen the project.".into());
                }
                let (saved, metadata, blob) = store.attachment(item, revision).map_err(local_error)?;
                match store.read_offline_attachment(&blob) {
                    Ok(Some(bytes)) => return Ok(if keep_offline { Value::Null }
                        else { json!({"path": metadata.path, "base64": STANDARD.encode(bytes.as_slice())}) }),
                    Ok(None) => {}
                    Err(err) if err.kind() == io::ErrorKind::InvalidData => {
                        store.remove_offline_attachment(item).map_err(local_error)?;
                    }
                    Err(err) => return Err(local_error(err)),
                }
                (saved, metadata, blob)
            };
            if crate::offline::enabled() {
                return Err(crate::offline::PAUSED.into());
            }
            if offline {
                return Err("This attachment needs internet. Connect to download it.".into());
            }
            let mut state = STATE.lock().await;
            if credentials::identity(&target)?.is_none_or(|current| current.id != user.id)
                || !state.restore(api, &target).await?
            {
                return Err("Sign in to download this attachment.".into());
            }
            let session = state.session.as_ref().expect("restored session");
            if session.id != user.id {
                return Err("The Lode Sync account changed. Reopen the project.".into());
            }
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
            if keep_offline {
                let ciphertext = blob.download_encrypted(api, session, |_| {}).await?;
                let _lock = mobile_store::lock().map_err(local_error)?;
                store.attachment(item, revision).map_err(local_error)?;
                store.keep_attachment_offline(&blob, &ciphertext).map_err(local_error)?;
                Ok(Value::Null)
            } else {
                let bytes = blob.download(api, session, &key).await?;
                Ok(json!({"path": metadata.path, "base64": STANDARD.encode(bytes.as_slice())}))
            }
        }
        action @ (Action::CancelAttachment { .. } | Action::RenameAttachmentDraft { .. } | Action::RemoveOfflineAttachment { .. }) => {
            // Hold the same lock as upload and sign-out while changing the queue.
            let _state = STATE.lock().await;
            async_runtime::spawn_blocking(move || local(&target, action))
                .await.map_err(|_| "Could not update the attachment queue.")?
        }
        action => async_runtime::spawn_blocking(move || {
            #[cfg(target_os = "android")]
            let writes = matches!(action, Action::Save { .. } | Action::CreateNote { .. }
                | Action::RenameNote { .. } | Action::DeleteNote { .. } | Action::Capture { .. }
                | Action::Recover { .. } | Action::QueueAttachment { .. } | Action::EditAttachment { .. }
                | Action::ChangeFolder { .. } | Action::BatchNotes { .. } | Action::UndoBatch { .. });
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
        return if matches!(action, Action::LocalProjects | Action::LocalChanges) { Ok(json!([])) }
            else { Err("Sign in to use this device's synced projects.".into()) };
    };
    let account = target.account_dir(user.id)?;
    let project = match action {
        Action::LocalProjects => {
            let projects = Store::projects(&account).map_err(local_error)?.into_iter().map(|id| {
                let name = target.project_name(user.id, id)?;
                let last_sync = Store::last_sync(&account, id).ok().flatten();
                Ok(json!({"id": id, "name": name.as_ref().map(|name| name.as_str()), "lastSync": last_sync}))
            }).collect::<Result<Vec<_>>>()?;
            if credentials::identity(target)?.is_none_or(|current| current.id != user.id) {
                return Ok(json!([]));
            }
            return Ok(json!(projects));
        }
        Action::LocalChanges => {
            let _lock = mobile_store::lock().map_err(local_error)?;
            if credentials::identity(target)?.is_none_or(|current| current.id != user.id) {
                return Err("The Lode Sync account changed. Reopen Sync.".into());
            }
            let projects = Store::projects(&account).map_err(local_error)?.into_iter().map(|id| {
                let name = target.project_name(user.id, id)?;
                let key = target.project_key(user.id, id)?.ok_or("Unlock each project before reviewing local changes.")?;
                let store = Store::new(&account, id, &key);
                store.resume_batch().map_err(local_error)?;
                let changes = store.local_change_count().map_err(local_error)?;
                Ok(json!({"id": id, "name": name.as_ref().map(|name| name.as_str()), "changes": changes}))
            }).collect::<Result<Vec<_>>>()?;
            return Ok(json!(projects));
        }
        Action::Notes { project }
        | Action::QueuedEdits { project }
        | Action::Folders { project }
        | Action::ChangeFolder { project, .. }
        | Action::BatchNotes { project, .. }
        | Action::UndoBatch { project, .. }
        | Action::Attachments { project }
        | Action::AttachmentProgress { project }
        | Action::QueueAttachment { project, .. }
        | Action::EditAttachment { project, .. }
        | Action::CancelAttachment { project }
        | Action::RenameAttachmentDraft { project, .. }
        | Action::RemoveOfflineAttachment { project, .. }
        | Action::Read { project, .. }
        | Action::ConflictSource { project, .. }
        | Action::NoteConflicts { project, .. }
        | Action::ResolveConflicts { project, .. }
        | Action::ConflictTrash { project, .. }
        | Action::RestoreConflictTrash { project, .. }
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
    if matches!(action, Action::AttachmentProgress { .. }) {
        return Ok(json!(Transfer::read(&store.attachment_transfer()).map_err(local_error)?.map(Transfer::progress)));
    }
    store.resume_batch().map_err(local_error)?;
    match action {
        Action::Notes { .. } => Ok(json!(store.notes().map_err(local_error)?)),
        Action::QueuedEdits { .. } => Ok(json!(store.queued_edit_paths().map_err(local_error)?)),
        Action::Folders { .. } => Ok(json!(store.folders().map_err(local_error)?)),
        Action::ChangeFolder { from, to, .. } => {
            store.change_folder(from, to).map_err(local_error)?;
            Ok(Value::Null)
        }
        Action::BatchNotes { title, changes, .. } => Ok(json!(store.apply_batch(title, changes).map_err(local_error)?)),
        Action::UndoBatch { redo, .. } => Ok(json!(store.undo_batch(redo).map_err(local_error)?)),
        Action::Attachments { .. } => {
            let upload = store.queued_attachment_path().map_err(local_error)?.map(|path| {
                json!({"renamePath": super::record::recover_path(&path, true), "path": path})
            });
            Ok(json!({"files": store.attachments().map_err(local_error)?, "upload": upload}))
        }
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
        Action::RenameAttachmentDraft { path, .. } => {
            store.rename_attachment_draft(&path).map_err(local_error)?;
            #[cfg(target_os = "android")]
            target.schedule_sync();
            Ok(Value::Null)
        }
        Action::RemoveOfflineAttachment { item, revision, .. } => {
            let revision = note_revision(&json!(revision)).map_err(local_error)?;
            store.attachment(item, revision).map_err(local_error)?;
            store.remove_offline_attachment(item).map_err(local_error)?;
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
        Action::NoteConflicts { item, .. } => store.note_conflicts(item).map_err(local_error),
        Action::ResolveConflicts { item, revision, keep_both, text, .. } => {
            let applied = store.resolve_conflicts(item, &revision, keep_both, text).map_err(local_error)?;
            #[cfg(target_os = "android")]
            if applied { target.schedule_sync(); }
            Ok(json!(applied))
        }
        Action::ConflictTrash { .. } => Ok(json!(store.conflict_trash().map_err(local_error)?)),
        Action::RestoreConflictTrash { item, path, .. } => {
            store.restore_conflict_trash(item, path).map_err(local_error)?;
            #[cfg(target_os = "android")]
            target.schedule_sync();
            Ok(Value::Null)
        }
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
    projects: Vec<ProjectSync>,
    #[serde(skip_serializing_if = "Option::is_none")]
    realtime_projects: Option<Vec<Uuid>>,
    #[serde(skip)]
    quota_blocked: bool,
    #[serde(skip)]
    retry: bool,
}

impl Tick {
    fn eligible_upload<T>(&mut self, (next, deferred): (Option<T>, bool)) -> Option<T> {
        self.quota_blocked |= deferred;
        next
    }

    fn more_uploads<T>(&mut self, queue: (Option<T>, bool)) {
        let next = self.eligible_upload(queue);
        self.more |= next.is_some();
    }

    fn continue_uploads(&mut self, result: UploadResult) -> Result<()> {
        match result {
            Err(UploadError::Quota) => {
                self.quota_blocked = true;
                Ok(())
            }
            Err(UploadError::Retryable(message)) => {
                self.retry = true;
                Err(message)
            }
            other => other.map_err(String::from),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProjectSync {
    id: Uuid,
    last_sync: Option<u64>,
    more: bool,
    issue: Option<String>,
    attachment_issue: Option<String>,
}

async fn verify_sync(api: &Api, target: &credentials::Target, project: Uuid) -> Result<Value> {
    let active = || {
        if target.active().map_err(io::Error::other)? {
            Ok(())
        } else {
            Err(io::Error::other("Reopen Lode to resume syncing."))
        }
    };
    let mut state = STATE.lock().await;
    active().map_err(local_error)?;
    if !state.restore(api, target).await? {
        return Err("Sign in to Lode Sync to continue.".into());
    }
    let session = state.session.as_ref().expect("restored session");
    let account = target.account_dir(session.id)?;
    let key = target.project_key(session.id, project)?.ok_or("Unlock this project again.")?;
    let store = Store::new(&account, project, &key);
    let index = {
        let _lock = mobile_store::lock().map_err(local_error)?;
        store.resume_batch().map_err(local_error)?;
        store.verification_index().map_err(local_error)?
    };
    let report = pull::verify(api, session, project, index, active, |row| {
        let _lock = mobile_store::lock()?;
        store.resume_batch()?;
        store.apply(row)?;
        Ok(())
    }).await.map_err(local_error)?;
    let _lock = mobile_store::lock().map_err(local_error)?;
    store.recover_conflicts().map_err(local_error)?;
    Ok(json!(report))
}

async fn tick(api: &Api, target: &credentials::Target) -> Result<Tick> {
    let mut result = Tick::default();
    if !target.active()? {
        return Ok(result);
    }
    let Some(user) = credentials::identity(target)? else {
        result.realtime_projects = Some(Vec::new());
        return Ok(result);
    };
    let account = target.account_dir(user.id)?;
    let projects = Store::projects(&account).map_err(local_error)?;
    if projects.is_empty() {
        result.realtime_projects = Some(Vec::new());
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
        result.realtime_projects = Some(Vec::new());
        result.issue = Some("Sign out and sign back in to resume syncing. Saved notes and changes stay on this device.".into());
        return Ok(result);
    }
    let session = state.session.as_ref().expect("restored session");
    if session.id != user.id {
        return Err("The Lode Sync account changed. Reopen the Sync view.".into());
    }
    let mut realtime_projects = Vec::new();
    for project in projects {
        if !target.active()? {
            break;
        }
        let mut progress = Tick::default();
        let mut attachment_issue = None;
        let mut last_sync = Store::last_sync(&account, project).ok().flatten();
        let round = async {
            let key = target
                .project_key(user.id, project)?
                .ok_or("Unlock this project again.")?;
            realtime_projects.push(project);
            let store = Store::new(&account, project, &key);
            let recovered = {
                let _lock = mobile_store::lock().map_err(local_error)?;
                store.resume_batch().map_err(local_error)?;
                store.recover_conflicts().map_err(local_error)
            };
            if let Ok(recovered) = &recovered {
                progress.changed |= *recovered;
                progress.recovered |= *recovered;
            }
            let send = async {
                let sent = send_capture(api, session, target, &store, &key, &mut progress).await;
                progress.continue_uploads(sent)?;
                let sent = send_folder(api, session, target, &store, &key, &mut progress).await;
                progress.continue_uploads(sent)?;
                let sent = send_attachment_edit(api, session, target, &store, &key, &mut progress).await;
                progress.continue_uploads(sent)?;
                let send = send_attachment(api, session, target, &store, &key, &mut progress).await;
                attachment_issue = send.as_ref().err().map(|error| error.message().into());
                progress.continue_uploads(send)
            }.await;
            // Keep pulling even when uploads are blocked.
            let pull = pull_notes(api, session, target, &store, &mut progress).await;
            send.and(pull).and(recovered.map(|_| ()))?;
            if !progress.more && !progress.quota_blocked && target.active()? {
                let now = upload_time();
                let _ = store.record_sync(now);
                last_sync = Some(now);
            }
            Ok::<(), String>(())
        }
        .await;
        let issue = round.err();
        if let Some(error) = &issue { result.issue.get_or_insert_with(|| error.clone()); }
        result.changed |= progress.changed;
        result.more |= progress.more;
        result.recovered |= progress.recovered;
        result.retry |= progress.retry;
        let issue = issue.or_else(|| progress.quota_blocked.then(|| STORAGE_QUOTA_MESSAGE.into()));
        result.projects.push(ProjectSync { id: project, last_sync, more: progress.more, issue, attachment_issue });
    }
    result.realtime_projects = Some(realtime_projects);
    Ok(result)
}

async fn send_folder(
    api: &Api, session: &Session, target: &credentials::Target, store: &Store<'_>,
    key: &crypto::Key, result: &mut Tick,
) -> UploadResult {
    let edit = {
        let _lock = mobile_store::lock().map_err(local_error)?;
        result.eligible_upload(store.ready_folder_edit(upload_time()).map_err(local_error)?)
    };
    let Some(mut edit) = edit else { return Ok(()) };
    if !target.active()? { return Ok(()) }
    #[cfg(target_os = "ios")]
    let _transfer = target.begin_transfer();
    let project = store.project;
    if let Some(path) = edit.path.as_ref().filter(|_| edit.ciphertext.is_none()) {
        let record = super::record::Record { path: path.clone(), text: None };
        let body = Zeroizing::new(record.encode().map_err(local_error)?);
        let grant = crypto::EncryptionGrant::request(api, session, project).await?;
        let sealed = mobile_store::folder_context(project, edit.item, edit.operation).encrypt_granted(grant, key, &body)?;
        let ciphertext = STANDARD.encode(sealed);
        let _lock = mobile_store::lock().map_err(local_error)?;
        store.seal_folder_edit(edit.item, edit.operation, ciphertext.clone()).map_err(local_error)?;
        edit.ciphertext = Some(ciphertext);
    }
    if !target.active()? { return Ok(()) }
    let reply = api.post::<Value>("rest/v1/rpc/lode_sync_push", Some(&session.access), json!({
        "p_project_id": project, "p_item_id": edit.item, "p_operation_id": edit.operation,
        "p_base_revision": edit.base.to_string(), "p_kind": "folder", "p_ciphertext": edit.ciphertext,
    })).await.map_err(UploadError::from);
    let _lock = mobile_store::lock().map_err(local_error)?;
    if matches!(reply, Err(UploadError::Quota)) {
        store.defer_folder_edit(edit.item, edit.operation, quota_retry_at()).map_err(local_error)?;
        result.more_uploads(store.ready_folder_edit(upload_time()).map_err(local_error)?);
    }
    let reply = reply?;
    match reply["status"].as_str() {
        Some("accepted") => {
            let revision = note_revision(&reply["revision"]).map_err(local_error)?;
            if revision < edit.base || (edit.path.is_some() && revision == edit.base) {
                return Err("Unexpected Lode Sync acknowledgment. The folder change is still queued.".into());
            }
            store.apply(json!({
                "item_id": edit.item, "operation_id": edit.operation, "kind": "folder",
                "revision": revision.to_string(), "ciphertext": edit.ciphertext, "attachment_id": null,
            })).map_err(local_error)?;
        }
        Some("conflict") => {
            let current = reply.get("current").ok_or("Unexpected Lode Sync folder conflict acknowledgment.")?;
            let reconciled = store.reconcile_folder_conflict(edit.item, edit.operation, current)
                .map_err(local_error)?;
            result.changed = true;
            if !reconciled {
                return Err("An empty folder changed on another device. Review the folder and try again.".into());
            }
        }
        _ => return Err("Unexpected Lode Sync acknowledgment. The folder change is still queued.".into()),
    }
    result.changed = true;
    result.more_uploads(store.ready_folder_edit(upload_time()).map_err(local_error)?);
    Ok(())
}

async fn send_attachment_edit(
    api: &Api, session: &Session, target: &credentials::Target, store: &Store<'_>, key: &crypto::Key, result: &mut Tick,
) -> UploadResult {
    let pending = {
        let _lock = mobile_store::lock().map_err(local_error)?;
        result.eligible_upload(store.ready_attachment_edit(upload_time()).map_err(local_error)?)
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
                Err(err) => return Err(local_error(err).into()),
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
    let reply = pending.sealed_request.as_ref().unwrap().send(api, session, store.project).await;
    let _lock = mobile_store::lock().map_err(local_error)?;
    if matches!(reply, Err(UploadError::Quota)) {
        pending.quota_retry_at = Some(quota_retry_at());
        store.save_attachment_edit(&pending).map_err(local_error)?;
        result.more_uploads(store.ready_attachment_edit(upload_time()).map_err(local_error)?);
    }
    let reply = reply?;
    store.clear_attachment_edit(pending.item).map_err(local_error)?;
    result.changed = true;
    result.more_uploads(store.ready_attachment_edit(upload_time()).map_err(local_error)?);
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
) -> UploadResult {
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
    if !super::record::relative_path_ok(&metadata.path) {
        return Err(super::record::PORTABLE_NAME_ERROR.into());
    }
    let ciphertext = STANDARD.decode(&upload.ciphertext).map_err(io::Error::other).map_err(local_error)?;
    let bytes = blob.verify(key, &ciphertext)?;
    match upload.submit(api, session, ciphertext, &store.attachment_transfer()).await? {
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
) -> UploadResult {
    let pending = {
        let _lock = mobile_store::lock().map_err(local_error)?;
        store.resume_batch().map_err(local_error)?;
        result.eligible_upload(store.ready_capture(upload_time()).map_err(local_error)?)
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
        store.resume_batch().map_err(local_error)?;
        store
            .seal_capture(item, capture.operation, sealed.clone())
            .map_err(local_error)?;
        capture.ciphertext = Some(sealed);
    }
    if !target.active()? {
        return Ok(());
    }
    let reply = api
        .post::<Value>(
            "rest/v1/rpc/lode_sync_push",
            Some(&session.access),
            json!({
                "p_project_id": project, "p_item_id": item, "p_operation_id": capture.operation,
                "p_base_revision": capture.base_revision.to_string(), "p_kind": "note", "p_ciphertext": capture.ciphertext,
            }),
        )
        .await
        .map_err(UploadError::from);
    let _lock = mobile_store::lock().map_err(local_error)?;
    store.resume_batch().map_err(local_error)?;
    if matches!(reply, Err(UploadError::Quota)) {
        store.defer_capture(item, capture.operation, quota_retry_at()).map_err(local_error)?;
        result.more_uploads(store.ready_capture(upload_time()).map_err(local_error)?);
    }
    let reply = reply?;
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
    result.more_uploads(store.ready_capture(upload_time()).map_err(local_error)?);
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
    // Older clients advanced past folders. Upgrade with a current snapshot
    // instead of transferring every retained version a second time.
    let mut checkpoint =
        Checkpoint::open(&store.dir.join("content-index-folders"), store.project).map_err(local_error)?;
    let cursor = checkpoint.cursor();
    let upgrade = cursor == 0 &&
        Checkpoint::open(&store.dir.join("content-index"), store.project).map_err(local_error)?.cursor() != 0;
    let mut apply = |row| {
        let _lock = mobile_store::lock()?;
        store.resume_batch()?;
        result.changed |= store.apply(row)?;
        Ok(())
    };
    let mut outcome = if upgrade {
        Outcome::SnapshotRequired
    } else {
        let reply = api.post("rest/v1/rpc/lode_sync_pull", Some(&session.access), json!({
            "p_project_id": store.project, "p_after": cursor.to_string(),
        })).await.map_err(|error| {
            result.retry |= error.retryable();
            error.message()
        })?;
        checkpoint.apply_page(cursor, reply, |_, row| apply(row)).map_err(local_error)?
    };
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
            .map_err(|error| {
                result.retry |= error
                    .get_ref()
                    .and_then(|source| source.downcast_ref::<ApiError>())
                    .is_some_and(ApiError::retryable);
                local_error(error)
            })?;
        if outcome == Outcome::SnapshotRequired {
            result.retry = true;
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
