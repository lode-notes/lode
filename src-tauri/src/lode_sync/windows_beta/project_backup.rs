#[cfg(desktop)]
use super::project::{local, recovery_parent};
use super::{
    attachment::Metadata,
    credentials, crypto,
    pull::counter,
    record::{path_key, relative_path_ok, FileKind, Record},
    Api, ApiError, Session, STATE,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
#[cfg(desktop)]
use std::io::{self, ErrorKind};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::Write,
    path::Path,
};
#[cfg(desktop)]
use tauri::WebviewWindow;
#[cfg(desktop)]
use tauri_plugin_dialog::DialogExt;
use uuid::Uuid;
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

type Result<T> = std::result::Result<T, String>;
const PAGE_SIZE: usize = 12;
const MAX_BYTES: usize = 1024 * 1024 * 1024;
#[cfg(mobile)]
const MAX_DEVICE_ENTRIES: usize = 20_000;
const INVALID: &str = "Lode Sync returned an incomplete or invalid project backup.";
const EXPIRED: &str =
    "This project copy has expired. Start a new download or choose another backup date.";

mod export;
pub(super) use export::{cancel, status, Export};
#[cfg(mobile)]
pub(super) use export::{session, Job};

#[derive(Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    id: Uuid,
    created_at: String,
    #[serde(flatten)]
    counts: Counts,
}

#[derive(Default, Deserialize, Serialize, PartialEq, Eq)]
struct Counts {
    notes: usize,
    attachments: usize,
    folders: usize,
}

impl Counts {
    fn len(&self) -> usize {
        self.notes
            .saturating_add(self.attachments)
            .saturating_add(self.folders)
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Page {
    backup: Manifest,
    items: Vec<Value>,
    next_item: Option<Uuid>,
}

#[derive(Default)]
pub(super) struct Layout {
    occupied: HashSet<String>,
    // Remember a folder's exported spelling (or conflict name) for every descendant.
    directories: HashMap<String, String>,
    written_folders: HashSet<String>,
    bytes: usize,
    #[cfg(mobile)]
    mobile_zip: bool,
}

impl Layout {
    #[cfg(mobile)]
    pub(super) fn mobile_zip() -> Self {
        Self {
            mobile_zip: true,
            ..Self::default()
        }
    }

    pub(super) fn file(&mut self, item: Uuid, path: &str, bytes: usize) -> Result<String> {
        let recovered = super::record::recover_path(path, true);
        let path = recovered.as_deref().unwrap_or(path);
        self.validate(path, bytes)?;
        let (parent, name) = path.rsplit_once('/').unwrap_or(("", path));
        let folder = self.directory(parent)?;
        self.claim(&folder, name, Some(item))
    }

    pub(super) fn folder(&mut self, path: &str) -> Result<Option<String>> {
        let recovered = super::record::recover_path(path, false);
        let path = recovered.as_deref().unwrap_or(path);
        self.validate(path, 0)?;
        let folder = self.directory(path)?;
        Ok(self
            .written_folders
            .insert(folder.clone())
            .then_some(folder))
    }

    fn validate(&mut self, path: &str, bytes: usize) -> Result<()> {
        if !self.path_ok(path) {
            return Err(format!("Invalid project path: {path}"));
        }
        self.bytes = self.bytes.saturating_add(bytes);
        if self.bytes > MAX_BYTES {
            return Err("The project backup exceeds 1 GiB of file data.".into());
        }
        Ok(())
    }

    fn path_ok(&self, path: &str) -> bool {
        #[cfg(mobile)]
        if self.mobile_zip && !crate::export_archive::entry_path(path) {
            return false;
        }
        relative_path_ok(path)
    }

    fn directory(&mut self, path: &str) -> Result<String> {
        let mut source = String::new();
        let mut destination = String::new();
        for name in path.split('/').filter(|name| !name.is_empty()) {
            source = join_path(&source, name);
            let key = path_key(&source);
            destination = if let Some(saved) = self.directories.get(&key) {
                saved.clone()
            } else {
                let folder = self.claim(&destination, name, None)?;
                self.directories.insert(key, folder.clone());
                folder
            };
        }
        Ok(destination)
    }

    fn claim(&mut self, folder: &str, name: &str, item: Option<Uuid>) -> Result<String> {
        #[cfg(mobile)]
        if self.mobile_zip && self.occupied.len() >= MAX_DEVICE_ENTRIES {
            return Err("The device ZIP exceeds 20,000 entries.".into());
        }
        let path = join_path(folder, name);
        if self.path_ok(&path) && self.occupied.insert(path_key(&path)) {
            return Ok(path);
        }
        let (stem, extension) = if item.is_some() {
            name.rsplit_once('.')
                .map_or((name, String::new()), |(stem, ext)| {
                    (stem, format!(".{ext}"))
                })
        } else {
            (name, String::new())
        };
        let label = item.map(|id| id.to_string()[..8].to_owned());
        // Each valid suffix claims a distinct path, so only occupied paths can collide.
        for attempt in 1..=self.occupied.len().saturating_add(1) {
            let suffix = match (&label, attempt) {
                (Some(label), 1) => format!(" (sync conflict {label}){extension}"),
                (Some(label), _) => format!(" (sync conflict {label}-{attempt}){extension}"),
                (None, _) => format!(" (sync conflict {attempt})"),
            };
            let mut end = stem.len().min(240usize.saturating_sub(suffix.len()));
            while !stem.is_char_boundary(end) {
                end -= 1;
            }
            let name = format!("{}{suffix}", stem[..end].trim_end());
            let name = if self.path_ok(&name) {
                name
            } else {
                format!("Copy{suffix}")
            };
            let mut path = join_path(folder, &name);
            if !self.path_ok(&path) {
                path = name;
            }
            if self.path_ok(&path) && self.occupied.insert(path_key(&path)) {
                return Ok(path);
            }
        }
        Err("Could not assign a unique path in the project copy.".into())
    }
}

fn join_path(folder: &str, name: &str) -> String {
    if folder.is_empty() {
        name.to_owned()
    } else {
        format!("{folder}/{name}")
    }
}

enum Destination<'a> {
    Zip(ZipWriter<fs::File>),
    Folder(&'a Path),
}

impl Destination<'_> {
    fn write(&mut self, path: &str, data: Option<&[u8]>) -> Result<()> {
        match self {
            Self::Zip(zip) => {
                let options =
                    SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
                if let Some(data) = data {
                    zip.start_file(path, options).map_err(file_error)?;
                    zip.write_all(data).map_err(file_error)?;
                } else {
                    zip.add_directory(format!("{path}/"), options)
                        .map_err(file_error)?;
                }
            }
            Self::Folder(root) => {
                let destination = root.join(path);
                if let Some(data) = data {
                    fs::create_dir_all(destination.parent().expect("backup file has a parent"))
                        .map_err(file_error)?;
                    let mut file = fs::OpenOptions::new()
                        .create_new(true)
                        .write(true)
                        .open(destination)
                        .map_err(file_error)?;
                    file.write_all(data).map_err(file_error)?;
                    file.sync_all().map_err(file_error)?;
                } else {
                    fs::create_dir_all(destination).map_err(file_error)?;
                }
            }
        }
        Ok(())
    }
}

fn file_error(error: impl std::fmt::Display) -> String {
    format!("Could not write the project copy. {error}")
}

fn request_error(error: ApiError) -> String {
    if error.postgres("P0002", "project backup expired or unavailable") {
        return EXPIRED.into();
    }
    if error.postgres("P0001", "too many project exports in progress") {
        return "Several copies of this project are being prepared. Wait for an export to finish and try again.".into();
    }
    error.message()
}

pub(super) async fn list(api: &Api, session: &Session, project: Uuid) -> Result<Value> {
    api.post(
        "rest/v1/rpc/lode_sync_list_project_backups",
        Some(&session.access),
        json!({ "p_project_id": project }),
    )
    .await
    .map_err(request_error)
}

async fn materialize(
    api: &Api,
    session: &Session,
    key: &crypto::Key,
    project: Uuid,
    backup_id: Uuid,
    destination: &mut Destination<'_>,
    mut export: Option<&mut Export<'_>>,
) -> Result<()> {
    let mut after = None;
    let mut manifest: Option<Manifest> = None;
    let mut layout = Layout::default();
    let mut copied = Counts::default();
    loop {
        let page = match export.as_deref_mut() {
            Some(export) => export.page(after).await?,
            None => read_page(api, session, project, backup_id, after).await?,
        };
        if page.backup.id != backup_id
            || manifest.as_ref().is_some_and(|saved| saved != &page.backup)
            || export
                .as_deref()
                .is_some_and(|export| !export.matches(&page.backup))
            || page.items.len() > PAGE_SIZE
            || (page.next_item.is_some() && page.items.len() != PAGE_SIZE)
        {
            return Err(INVALID.into());
        }
        let expected = manifest.get_or_insert(page.backup);
        for row in page.items {
            if let Some(export) = export.as_deref() {
                export.check()?;
            }
            let item: Uuid = serde_json::from_value(row["item_id"].clone()).map_err(|_| INVALID)?;
            if after.is_some_and(|previous| previous >= item)
                || counter(row["revision"].as_str().ok_or(INVALID)?).map_err(|_| INVALID)? == 0
                || copied.len() >= expected.counts.len()
            {
                return Err(INVALID.into());
            }
            after = Some(item);
            if row["kind"] == "attachment" {
                let (metadata, blob) =
                    Metadata::from_row(project, item, &row, key)?.ok_or(INVALID)?;
                let path = layout.file(item, &metadata.path, metadata.plaintext_bytes as usize)?;
                let data = match export.as_deref_mut() {
                    Some(export) => {
                        export
                            .attachment(item, &metadata, &blob, key, layout.bytes)
                            .await?
                    }
                    None => blob.download(api, session, key).await.map_err(|error| {
                        format!("Could not include “{}”. {error}", metadata.path)
                    })?,
                };
                destination.write(&path, Some(&data))?;
                copied.attachments += 1;
            } else {
                let kind = serde_json::from_value(row["kind"].clone()).map_err(|_| INVALID)?;
                let record = Record::from_row(project, item, kind, &row, key)
                    .map_err(|_| INVALID)?
                    .ok_or(INVALID)?;
                match kind {
                    FileKind::Folder => {
                        if let Some(path) = layout.folder(&record.path)? {
                            destination.write(&path, None)?;
                        }
                        copied.folders += 1;
                    }
                    FileKind::Note => {
                        let bytes = record.text.as_deref().ok_or(INVALID)?.as_bytes();
                        let path = layout.file(item, &record.path, bytes.len())?;
                        destination.write(&path, Some(bytes))?;
                        copied.notes += 1;
                    }
                }
            }
            if let Some(export) = export.as_deref() {
                export.progress(&copied, layout.bytes);
            }
        }
        match page.next_item {
            Some(next) if Some(next) == after && copied.len() < expected.counts.len() => continue,
            None if copied == expected.counts => return Ok(()),
            _ => return Err(INVALID.into()),
        }
    }
}

async fn read_page(
    api: &Api,
    session: &Session,
    project: Uuid,
    backup: Uuid,
    after: Option<Uuid>,
) -> Result<Page> {
    api.post(
        "rest/v1/rpc/lode_sync_read_project_backup",
        Some(&session.access),
        json!({ "p_project_id": project, "p_backup_id": backup, "p_after_item": after, "p_limit": PAGE_SIZE }),
    ).await.map_err(request_error)
}

pub(super) fn zip_name(name: &str) -> String {
    let name = if crate::project_archive::portable_name(name) && name.len() <= 180 {
        name
    } else {
        "Lode project"
    };
    format!("{name}.zip")
}

pub(super) async fn write_folder(
    api: &Api,
    session: &Session,
    key: &crypto::Key,
    project: Uuid,
    backup_id: Uuid,
    staging: &Path,
) -> Result<()> {
    let mut destination = Destination::Folder(staging);
    materialize(
        api,
        session,
        key,
        project,
        backup_id,
        &mut destination,
        None,
    )
    .await
}

#[cfg(desktop)]
pub(super) async fn export(
    window: &WebviewWindow,
    api: &Api,
    project: Uuid,
    name: String,
) -> Result<Value> {
    use tauri::Manager;

    let job = export::Job::new(project)?;
    let dialog_window = window.clone();
    let Some(destination) = local(move || {
        dialog_window
            .dialog()
            .file()
            .set_parent(&dialog_window)
            .set_title("Download the current cloud copy")
            .set_file_name(zip_name(&name))
            .add_filter("ZIP archive", &["zip"])
            .blocking_save_file()
            .map(|destination| destination.into_path().map_err(file_error))
            .transpose()
    })
    .await?
    else {
        return Ok(Value::Null);
    };
    if !destination
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("zip"))
    {
        return Err("Choose a file name ending in .zip.".into());
    }
    let parent = destination.parent().ok_or("Choose a destination folder.")?;
    let replace = match fs::symlink_metadata(&destination) {
        Ok(metadata) if metadata.is_file() => true,
        Ok(_) => return Err("Choose a regular ZIP file.".into()),
        Err(error) if error.kind() == ErrorKind::NotFound => false,
        Err(error) => return Err(file_error(error)),
    };
    let file = tempfile::Builder::new()
        .prefix(".lode-export-")
        .tempfile_in(parent)
        .map_err(file_error)?;

    let app_id = &window.config().identifier;
    let target = credentials::target(app_id, &api.url);
    let session = export::session(api, &target).await?;
    let key = credentials::read_project(&credentials::project_target(
        app_id, &api.url, session.id, project,
    ))?
    .ok_or("Unlock the cloud project before downloading it.")?;
    let mut export = Export::open(window.app_handle(), api, &target, session, job).await?;
    let Some(archive) = export
        .build_zip(&key, file.reopen().map_err(file_error)?)
        .await?
    else {
        return Ok(Value::Null);
    };
    archive.sync_all().map_err(file_error)?;
    drop(archive);
    if replace {
        file.persist(&destination).map_err(file_error)?;
    } else {
        file.persist_noclobber(&destination).map_err(file_error)?;
    }
    export.complete().await;
    Ok(json!(destination))
}

#[cfg(desktop)]
pub(super) async fn recover(
    window: &WebviewWindow,
    api: &Api,
    session: &Session,
    key: &crypto::Key,
    project: Uuid,
    backup_id: Uuid,
    parent: &str,
    name: &str,
) -> Result<Value> {
    if name.contains('/') || !relative_path_ok(name) {
        return Err("Choose a valid name for the recovered project folder.".into());
    }
    let parent = recovery_parent(window, parent)?;
    let root = parent.join(name);
    match fs::symlink_metadata(&root) {
        Ok(_) => {
            return Err(
                "A folder or file with that name already exists. Choose a different name.".into(),
            )
        }
        Err(error) if error.kind() == ErrorKind::NotFound => {}
        Err(error) => return Err(file_error(error)),
    }
    let staging = tempfile::Builder::new()
        .prefix(".lode-recovery-")
        .tempdir_in(&parent)
        .map_err(file_error)?;
    write_folder(api, session, key, project, backup_id, staging.path()).await?;
    publish_folder(staging.path(), &root).map_err(file_error)?;
    Ok(json!({ "root": root }))
}

#[cfg(all(desktop, unix))]
fn publish_folder(from: &Path, to: &Path) -> io::Result<()> {
    use rustix::fs::{renameat_with, RenameFlags, CWD};
    renameat_with(CWD, from, CWD, to, RenameFlags::NOREPLACE)?;
    Ok(())
}

#[cfg(all(desktop, windows))]
fn publish_folder(from: &Path, to: &Path) -> io::Result<()> {
    use windows::{
        core::HSTRING,
        Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_WRITE_THROUGH},
    };
    let from = HSTRING::from(from.as_os_str());
    let to = HSTRING::from(to.as_os_str());
    unsafe { MoveFileExW(&from, &to, MOVEFILE_WRITE_THROUGH) }.map_err(io::Error::other)
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::{engine::general_purpose::STANDARD, Engine};
    use std::{
        io::{BufRead, BufReader, Read},
        net::{Ipv4Addr, TcpListener},
        time::{Duration, Instant},
    };
    use zeroize::Zeroizing;

    fn backup_service(
        responses: impl IntoIterator<Item = (&'static str, &'static str, Vec<u8>)> + Send + 'static,
    ) -> (Api, std::thread::JoinHandle<()>) {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            for (path, status, response) in responses {
                let (mut socket, _) = listener.accept().unwrap();
                socket.set_nodelay(true).unwrap();
                socket.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
                let mut request = BufReader::new(&mut socket);
                let mut line = String::new();
                request.read_line(&mut line).unwrap();
                assert_eq!(line.trim_end(), format!("POST {path} HTTP/1.1"));
                loop {
                    line.clear();
                    assert_ne!(request.read_line(&mut line).unwrap(), 0);
                    if line == "\r\n" {
                        break;
                    }
                }
                write!(
                    socket,
                    "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    response.len()
                )
                .unwrap();
                socket.write_all(&response).unwrap();
            }
        });
        let api = Api {
            url: url.parse().unwrap(),
            key: "fixture".into(),
            client: reqwest::Client::builder()
                .timeout(Duration::from_secs(5))
                .no_proxy()
                .build()
                .unwrap(),
        };
        (api, server)
    }

    fn backup_session() -> Session {
        Session {
            access: "fixture".into(),
            id: Uuid::nil(),
            email: String::new(),
            expires_at: Instant::now() + Duration::from_secs(3600),
        }
    }

    #[test]
    fn project_copies_include_verified_cloud_only_attachments() {
        tauri::async_runtime::block_on(async {
            let project = Uuid::new_v4();
            let backup = Uuid::new_v4();
            let attachment = Uuid::new_v4();
            let key = Zeroizing::new([42; 32]);
            let attachment_item = Uuid::from_u128(2);
            let second_item = Uuid::from_u128(5);
            let second_attachment = Uuid::new_v4();
            let record = |item, revision, kind, label, attachment, plain: Vec<u8>| {
                let operation = Uuid::new_v4();
                let sealed = crypto::Content::Record {
                    project,
                    item,
                    operation,
                    kind,
                    attachment,
                }
                .encrypt(&key, &plain)
                .unwrap();
                json!({ "item_id": item, "operation_id": operation, "revision": revision,
                    "kind": label, "attachment_id": attachment, "ciphertext": STANDARD.encode(sealed) })
            };
            let note = record(
                Uuid::from_u128(1),
                "1",
                crypto::Kind::Note,
                "note",
                None,
                Record {
                    path: "Notes/Café.md".into(),
                    text: Some("Flight notes\r\n".into()),
                }
                .encode()
                .unwrap(),
            );
            let metadata = Metadata {
                version: 1,
                path: "Notes/Map.pdf".into(),
                plaintext_bytes: 5,
                sha256: super::super::record::digest(b"%PDF\0"),
            };
            let attachment_row = record(
                attachment_item,
                "2",
                crypto::Kind::Attachment,
                "attachment",
                Some(attachment),
                serde_json::to_vec(&metadata).unwrap(),
            );
            let empty = record(
                Uuid::from_u128(3),
                "3",
                crypto::Kind::Folder,
                "folder",
                None,
                Record {
                    path: "Empty".into(),
                    text: None,
                }
                .encode()
                .unwrap(),
            );
            let blob = crypto::Content::Blob {
                project,
                item: attachment_item,
                attachment,
            }
            .encrypt(&key, b"%PDF\0")
            .unwrap();
            let duplicate = record(
                Uuid::from_u128(4),
                "4",
                crypto::Kind::Note,
                "note",
                None,
                Record {
                    path: "notes/Cafe\u{301}.md".into(),
                    text: Some("Other device's flight notes".into()),
                }
                .encode()
                .unwrap(),
            );
            let second_row = record(
                second_item,
                "5",
                crypto::Kind::Attachment,
                "attachment",
                Some(second_attachment),
                serde_json::to_vec(&Metadata {
                    path: "Second.pdf".into(),
                    ..metadata
                })
                .unwrap(),
            );
            let second_blob = crypto::Content::Blob {
                project,
                item: second_item,
                attachment: second_attachment,
            }
            .encrypt(&key, b"%PDF\0")
            .unwrap();
            let manifest = json!({"id":backup,"createdAt":"2026-12-20T12:00:00Z","notes":2,"attachments":2,"folders":1});
            let page = json!({ "backup": manifest, "items": [note, attachment_row, empty, duplicate, second_row], "nextItem": null });
            let read = "/rest/v1/rpc/lode_sync_read_project_backup";
            let download = "/functions/v1/sync-download";
            let responses = [
                (
                    "/rest/v1/rpc/lode_sync_begin_project_export",
                    "200 OK",
                    manifest.to_string().into_bytes(),
                ),
                (read, "200 OK", page.to_string().into_bytes()),
                (download, "200 OK", blob.to_vec()),
                (download, "503 Service Unavailable", vec![]),
                (
                    "/rest/v1/rpc/lode_sync_renew_project_export",
                    "204 No Content",
                    vec![],
                ),
                (download, "200 OK", second_blob.to_vec()),
                (
                    "/rest/v1/rpc/lode_sync_end_project_export",
                    "200 OK",
                    b"null".to_vec(),
                ),
                (read, "200 OK", page.to_string().into_bytes()),
                (download, "200 OK", blob.to_vec()),
                (download, "200 OK", second_blob.to_vec()),
            ];
            let (api, server) = backup_service(responses);
            let session = backup_session();
            let staging = tempfile::tempdir().unwrap();
            let dir = staging.path().join("checkpoint");
            let start = || {
                Export::open_in(
                    dir.clone(),
                    &api,
                    "fixture",
                    session.clone(),
                    export::Job::new(project).unwrap(),
                )
            };
            let mut export = start().await.unwrap();
            assert!(export
                .build_zip(&key, tempfile::tempfile().unwrap())
                .await
                .is_err());
            drop(export);

            // A fresh run uses the same snapshot, cached page, and completed
            // attachment. It requests only the attachment that was interrupted.
            let mut export = start().await.unwrap();
            let file = export
                .build_zip(&key, tempfile::tempfile().unwrap())
                .await
                .unwrap()
                .unwrap();
            export.complete().await;
            assert!(!dir.exists());
            let mut zip = zip::ZipArchive::new(file).unwrap();
            let mut bytes = vec![];
            zip.by_name("Notes/Map.pdf")
                .unwrap()
                .read_to_end(&mut bytes)
                .unwrap();
            assert_eq!(bytes, b"%PDF\0");
            assert_eq!(zip.by_name("Second.pdf").unwrap().size(), 5);
            let mut text = String::new();
            zip.by_name("Notes/Café.md")
                .unwrap()
                .read_to_string(&mut text)
                .unwrap();
            assert_eq!(text, "Flight notes\r\n");
            let copy_path = "Notes/Cafe\u{301} (sync conflict 00000000).md";
            let mut copy = String::new();
            zip.by_name(copy_path)
                .unwrap()
                .read_to_string(&mut copy)
                .unwrap();
            assert_eq!(copy, "Other device's flight notes");
            assert!(zip.by_name("Empty/").unwrap().is_dir());

            let folder = tempfile::tempdir().unwrap();
            write_folder(&api, &session, &key, project, backup, folder.path())
                .await
                .unwrap();
            assert_eq!(
                fs::read(folder.path().join("Notes/Map.pdf")).unwrap(),
                b"%PDF\0"
            );
            assert_eq!(
                fs::read_to_string(folder.path().join("Notes/Café.md")).unwrap(),
                text
            );
            assert_eq!(
                fs::read_to_string(folder.path().join(copy_path)).unwrap(),
                copy
            );
            assert!(folder.path().join("Empty").is_dir());
            server.join().unwrap();
        });
    }

    #[test]
    fn exports_and_recovers_a_snapshot_with_more_than_20_000_notes() {
        tauri::async_runtime::block_on(async {
            const NOTES: usize = 20_001;
            let project = Uuid::new_v4();
            let backup = Uuid::new_v4();
            let key = Zeroizing::new([42; 32]);
            let manifest = json!({"id": backup, "createdAt": "2026-12-20T12:00:00Z",
                "notes": NOTES, "attachments": 0, "folders": 0});
            let pages: Vec<_> = (1..=NOTES)
                .step_by(PAGE_SIZE)
                .map(|first| {
                    let last = (first + PAGE_SIZE - 1).min(NOTES);
                    let items: Vec<_> = (first..=last)
                        .map(|number| {
                            let item = Uuid::from_u128(number as u128);
                            let operation = Uuid::new_v4();
                            let record = Record {
                                path: format!("Notes/Note {number}.md"),
                                text: Some(format!("Note {number}")),
                            };
                            let sealed = crypto::Content::Record {
                                project, item, operation, kind: crypto::Kind::Note, attachment: None,
                            }.encrypt(&key, &record.encode().unwrap()).unwrap();
                            json!({"item_id": item, "operation_id": operation, "kind": "note",
                                "revision": number.to_string(), "attachment_id": null,
                                "ciphertext": STANDARD.encode(sealed)})
                        })
                        .collect();
                    let next = (last < NOTES).then(|| Uuid::from_u128(last as u128));
                    let body = json!({"backup": manifest, "items": items, "nextItem": next});
                    ("/rest/v1/rpc/lode_sync_read_project_backup", "200 OK", body.to_string().into_bytes())
                })
                .collect();
            let mut responses = vec![("/rest/v1/rpc/lode_sync_begin_project_export", "200 OK",
                manifest.to_string().into_bytes())];
            responses.extend(pages.iter().cloned());
            responses.push(("/rest/v1/rpc/lode_sync_end_project_export", "204 No Content", vec![]));
            responses.extend(pages);
            let (api, server) = backup_service(responses);
            let session = backup_session();
            let staging = tempfile::tempdir().unwrap();
            let mut export = Export::open_in(
                staging.path().join("checkpoint"), &api, "fixture", session.clone(),
                export::Job::new(project).unwrap(),
            ).await.unwrap();
            let file = export.build_zip(&key, tempfile::tempfile().unwrap()).await.unwrap().unwrap();
            export.complete().await;
            let last_note = format!("Notes/Note {NOTES}.md");
            let expected = format!("Note {NOTES}");
            let mut archive = zip::ZipArchive::new(file).unwrap();
            assert_eq!(archive.len(), NOTES);
            let mut text = String::new();
            archive.by_name(&last_note).unwrap().read_to_string(&mut text).unwrap();
            assert_eq!(text, expected);

            let folder = tempfile::tempdir().unwrap();
            write_folder(&api, &session, &key, project, backup, folder.path()).await.unwrap();
            assert_eq!(fs::read_dir(folder.path().join("Notes")).unwrap().count(), NOTES);
            assert_eq!(fs::read_to_string(folder.path().join(last_note)).unwrap(), expected);
            server.join().unwrap();
        });
    }

    #[test]
    fn allocates_distinct_paths_without_losing_directories_or_file_extensions() {
        let mut layout = Layout::default();
        let item = Uuid::nil();
        assert_eq!(
            layout.file(item, "Notes/One.pdf", 4).unwrap(),
            "Notes/One.pdf"
        );
        assert_eq!(layout.folder("notes").unwrap().as_deref(), Some("Notes"));
        assert_eq!(
            layout.file(item, "notes/One.pdf", 4).unwrap(),
            "Notes/One (sync conflict 00000000).pdf"
        );
        assert_eq!(
            layout.file(item, "Notes/One.pdf", 4).unwrap(),
            "Notes/One (sync conflict 00000000-2).pdf"
        );
        assert_eq!(
            layout.file(item, "notes/one.pdf/Child.md", 4).unwrap(),
            "Notes/one.pdf (sync conflict 1)/Child.md"
        );
        assert!(layout.file(item, "../Other.md", 4).is_err());
    }

    #[test]
    #[cfg(desktop)]
    fn recovered_project_never_replaces_an_existing_directory() {
        let parent = tempfile::tempdir().unwrap();
        let staged = parent.path().join("staged");
        let root = parent.path().join("Recovered");
        fs::create_dir(&staged).unwrap();
        fs::write(staged.join("Note.md"), "recovered").unwrap();
        fs::create_dir(&root).unwrap();
        assert!(publish_folder(&staged, &root).is_err());
        assert!(!root.join("Note.md").exists());
        fs::remove_dir(&root).unwrap();
        publish_folder(&staged, &root).unwrap();
        assert_eq!(
            fs::read_to_string(root.join("Note.md")).unwrap(),
            "recovered"
        );
    }
}
