use super::*;
use std::io::{Seek, Write};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

pub(super) async fn export_cloud(
    app: AppHandle,
    api: &Api,
    target: &credentials::Target,
    project: Uuid,
    name: &str,
) -> Result<Value> {
    use super::super::project_backup;
    let job = project_backup::Job::new(project)?;
    let session = project_backup::session(api, target).await?;
    let key = target.project_key(session.id, project)?.ok_or("Unlock this project first.")?;
    let file = tempfile::tempfile().map_err(local_error)?;
    let mut export = project_backup::Export::open(&app, api, target, session, job).await?;
    let Some(mut zip) = export.build_zip(&key, file).await? else {
        return Ok(Value::Null);
    };
    zip.rewind().map_err(local_error)?;
    let filename = project_backup::zip_name(name);
    let saved = async_runtime::spawn_blocking(move || {
        crate::mobile_projects::save_copy(&app, &filename, zip)
    }).await.map_err(|_| "Could not save the project ZIP.")??;
    if saved.is_some() {
        export.complete().await;
    }
    Ok(json!(saved))
}

pub(super) async fn recover(
    app: AppHandle,
    api: &Api,
    target: &credentials::Target,
    project: Uuid,
    backup_id: Uuid,
    name: &str,
) -> Result<Value> {
    use super::super::project_backup;
    let mut state = STATE.lock().await;
    if !state.restore(api, target).await? {
        return Err("Sign in to Lode Sync to recover this project.".into());
    }
    let session = state.session.as_ref().expect("restored session");
    let key = target.project_key(session.id, project)?.ok_or("Unlock this project first.")?;
    let staging = crate::mobile_projects::stage_recovery(&app, name)?;
    project_backup::write_folder(api, session, &key, project, backup_id, staging.path()).await?;
    crate::mobile_projects::finish_recovery(&app, name, staging).map(|root| json!(root))
}

pub(super) async fn export_device(
    app: AppHandle,
    target: credentials::Target,
    project: Uuid,
    name: String,
) -> Result<Value> {
    use super::super::project_backup;
    async_runtime::spawn_blocking(move || {
        let user = credentials::identity(&target)?.ok_or("Sign in to export this project.")?;
        let key = target
            .project_key(user.id, project)?
            .ok_or("Unlock this project first.")?;
        let account = target.account_dir(user.id)?;
        let store = Store::new(&account, project, &key);
        let snapshot = {
            let _lock = mobile_store::lock().map_err(local_error)?;
            if credentials::identity(&target)?.is_none_or(|current| current.id != user.id) {
                return Err("The Lode Sync account changed. Reopen the project.".into());
            }
            if !store.dir.is_dir() {
                return Err("Open the project before exporting.".into());
            }
            store.resume_batch().map_err(local_error)?;
            (
                store.export_notes().map_err(local_error)?,
                store.folders().map_err(local_error)?,
                store.attachments(),
                store.export_queued_attachment(),
            )
        };
        let (notes, folders, attachments, queued) = snapshot;
        let mut warnings = Vec::new();
        let queued = queued.unwrap_or_else(|_| {
            warnings.push("The queued attachment could not be read from this device.");
            None
        });
        let attachments = attachments.unwrap_or_else(|_| {
            warnings.push("The list of cloud attachments saved on this device could not be read.");
            Vec::new()
        });
        let mut unavailable: Vec<&str> = Vec::new();

        let mut layout = project_backup::Layout::mobile_zip();
        let file = tempfile::tempfile().map_err(local_error)?;
        let mut zip = ZipWriter::new(file);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        let zip_error = |err: zip::result::ZipError| err.to_string();
        for folder in folders {
            if let Some(folder) = layout.folder(&folder)? {
                zip.add_directory(format!("{folder}/"), options)
                    .map_err(zip_error)?;
            }
        }
        for (item, path, text) in notes {
            let path = layout.file(item, &path, text.len())?;
            zip.start_file(path, options).map_err(zip_error)?;
            zip.write_all(text.as_bytes()).map_err(local_error)?;
        }
        if let Some((item, path, data)) = &queued {
            if crate::export_archive::entry_path(path) {
                let name = layout.file(*item, path, data.len())?;
                zip.start_file(name, options).map_err(zip_error)?;
                zip.write_all(data).map_err(local_error)?;
            } else {
                unavailable.push(path);
            }
        }
        for entry in &attachments {
            let Some(path) = entry["path"].as_str() else { continue };
            if queued.as_ref().is_some_and(|(item, draft_path, _)| entry["item"] == json!(item) && path == draft_path) {
                continue;
            }
            if entry["availableOffline"] != true || !crate::export_archive::entry_path(path) {
                unavailable.push(path);
                continue;
            }
            let item: Uuid = serde_json::from_value(entry["item"].clone()).map_err(io::Error::other).map_err(local_error)?;
            let revision = note_revision(&entry["revision"]).map_err(local_error)?;
            // Read one verified blob at a time so large projects don't load all
            // their attachments into memory. Skip revisions that changed during export.
            let bytes = {
                let _lock = mobile_store::lock().map_err(local_error)?;
                if credentials::identity(&target)?.is_none_or(|current| current.id != user.id) {
                    return Err("The Lode Sync account changed. Reopen the project.".into());
                }
                store.attachment(item, revision).and_then(|(_, _, blob)| store.read_offline_attachment(&blob))
            };
            if let Ok(Some(bytes)) = bytes {
                let name = layout.file(item, path, bytes.len())?;
                zip.start_file(name, options).map_err(zip_error)?;
                zip.write_all(&bytes).map_err(local_error)?;
            } else {
                unavailable.push(path);
            }
        }
        unavailable.sort_unstable();
        unavailable.dedup();
        if !unavailable.is_empty() || !warnings.is_empty() {
            let report = ["Attachments not included in this device export:", ""]
                .into_iter()
                .chain(unavailable.iter().copied())
                .chain(warnings.iter().copied())
                .collect::<Vec<_>>()
                .join("\n");
            let path = layout.file(Uuid::nil(), "Unavailable attachments.txt", report.len())?;
            zip.start_file(path, options).map_err(zip_error)?;
            zip.write_all(report.as_bytes()).map_err(local_error)?;
        }
        let mut file = zip.finish().map_err(zip_error)?;
        file.rewind().map_err(local_error)?;
        if credentials::identity(&target)?.is_none_or(|current| current.id != user.id) {
            return Err("The Lode Sync account changed. Reopen the project.".into());
        }
        let filename = project_backup::zip_name(&name);
        let Some(saved) = crate::mobile_projects::save_copy(&app, &filename, file)? else {
            return Ok(Value::Null);
        };
        Ok(json!({
            "saved": saved,
            "unavailableAttachments": unavailable,
            "attachmentWarnings": warnings,
        }))
    })
    .await
    .map_err(|_| "Could not save the project ZIP.")?
}
