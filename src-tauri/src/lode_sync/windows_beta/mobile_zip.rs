use super::*;
use std::{
    collections::BTreeSet,
    io::{Seek, Write},
};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

pub(super) async fn export_cloud(
    app: AppHandle,
    api: &Api,
    target: &credentials::Target,
    project: Uuid,
    name: &str,
) -> Result<Value> {
    use super::super::project_backup;
    let mut state = STATE.lock().await;
    if !state.restore(api, target).await? {
        return Err("Sign in to Lode Sync to download this project.".into());
    }
    let session = state.session.as_ref().expect("restored session");
    let key = target.project_key(session.id, project)?.ok_or("Unlock this project first.")?;
    let file = tempfile::tempfile().map_err(local_error)?;
    let mut zip = project_backup::build_zip(api, session, &key, project, file).await?;
    drop(state);
    zip.rewind().map_err(local_error)?;
    let filename = project_backup::zip_name(name);
    async_runtime::spawn_blocking(move || {
        crate::mobile_projects::save_copy(&app, &filename, zip).map(|saved| json!(saved))
    }).await.map_err(|_| "Could not save the project ZIP.")?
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

pub(super) async fn export(
    app: AppHandle,
    api: &Api,
    target: &credentials::Target,
    project: Uuid,
    name: &str,
) -> Result<Value> {
    use super::super::attachment::Blob;
    let mut state = STATE.lock().await;
    let user = credentials::identity(target)?.ok_or("Sign in to export this project.")?;
    let key = target
        .project_key(user.id, project)?
        .ok_or("Unlock this project first.")?;
    let account = target.account_dir(user.id)?;
    let store = Store::new(&account, project, &key);
    if !store.dir.is_dir() {
        return Err("Open the project before exporting.".into());
    }
    let (notes, folders, attachments) = {
        let _lock = mobile_store::lock().map_err(local_error)?;
        store.resume_batch().map_err(local_error)?;
        store.recover_conflicts().map_err(local_error)?;
        if store.attachment_pending().map_err(local_error)? {
            return Err("Let the queued attachment upload finish before exporting.".into());
        }
        let mut blobs: Vec<(String, Blob)> = Vec::new();
        for entry in store.attachments().map_err(local_error)? {
            let item =
                serde_json::from_value(entry["item"].clone()).map_err(|err| err.to_string())?;
            let rev = note_revision(&entry["revision"]).map_err(local_error)?;
            let (_, meta, blob) = store.attachment(item, rev).map_err(local_error)?;
            let path = entry["path"].as_str().unwrap_or(&meta.path).to_owned();
            blobs.push((path, blob));
        }
        (
            store.export_notes().map_err(local_error)?,
            store.folders().map_err(local_error)?,
            blobs,
        )
    };
    if !attachments.is_empty() && !state.restore(api, target).await? {
        return Err("Connect to Lode Sync to include cloud attachments in the ZIP.".into());
    }
    let mut directory = BTreeSet::new();
    let mut files = BTreeSet::new();
    let entry = |path: &str| {
        if crate::export_archive::entry_path(path) {
            Ok(path.to_lowercase())
        } else {
            Err(format!("The ZIP cannot include the path “{path}”."))
        }
    };
    for folder in &folders {
        directory.insert(entry(folder)?);
    }
    for path in notes
        .iter()
        .map(|(path, _)| path)
        .chain(attachments.iter().map(|(path, _)| path))
    {
        if !files.insert(entry(path)?) || directory.contains(&path.to_lowercase()) {
            return Err(format!(
                "More than one synced entry uses “{path}”. Resolve the duplicate before exporting."
            ));
        }
        let mut parent = path.as_str();
        while let Some((next, _)) = parent.rsplit_once('/') {
            directory.insert(next.to_lowercase());
            parent = next;
        }
    }
    if files.iter().any(|path| directory.contains(path)) || files.len() + directory.len() > 20_000 {
        return Err("The project has conflicting archive paths or exceeds 20,000 entries.".into());
    }
    let mut file = tempfile::tempfile().map_err(local_error)?;
    let mut zip = ZipWriter::new(&mut file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let zip_error = |err: zip::result::ZipError| err.to_string();
    let mut included = BTreeSet::new();
    for folder in folders {
        if included.insert(folder.to_lowercase()) {
            zip.add_directory(format!("{folder}/"), options)
                .map_err(zip_error)?;
        } else {
            return Err(format!("More than one synced folder uses “{folder}”."));
        }
    }
    let mut size = 0;
    for (path, text) in notes {
        size += text.len();
        zip.start_file(path, options).map_err(zip_error)?;
        zip.write_all(text.as_bytes()).map_err(local_error)?;
    }
    for (path, blob) in attachments {
        let session = state
            .session
            .as_ref()
            .filter(|session| session.id == user.id)
            .ok_or("The Lode Sync account changed. Reopen the project.")?;
        let data = blob
            .download(api, session, &key)
            .await
            .map_err(|error| format!("Could not include “{path}” in the ZIP. {error}"))?;
        size += data.len();
        if size > 256 * 1024 * 1024 {
            return Err("The project exceeds the 256 MiB ZIP export limit.".into());
        }
        zip.start_file(path, options).map_err(zip_error)?;
        zip.write_all(&data).map_err(local_error)?;
    }
    zip.finish().map_err(zip_error)?;
    file.rewind().map_err(local_error)?;
    drop(state);
    let name = if crate::project_archive::portable_name(name) && name.len() <= 180 {
        name
    } else {
        "Lode project"
    };
    let filename = format!("{name}.zip");
    tauri::async_runtime::spawn_blocking(move || {
        crate::mobile_projects::save_copy(&app, &filename, file).map(|saved| json!(saved))
    })
    .await
    .map_err(|_| "Could not save the project ZIP.")?
}
