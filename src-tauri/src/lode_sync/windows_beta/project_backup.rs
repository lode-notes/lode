use super::{
    attachment::Metadata,
    crypto,
    pull::counter,
    record::{relative_path_ok, FileKind, Record},
    Api, ApiError, Session,
};
#[cfg(desktop)]
use super::{
    credentials,
    project::{local, recovery_parent},
    STATE,
};
use serde::Deserialize;
use serde_json::{json, Value};
#[cfg(desktop)]
use std::io::{self, ErrorKind};
use std::{
    collections::{BTreeMap, HashSet},
    fs,
    io::Write,
    path::Path,
};
#[cfg(desktop)]
use tauri::{Manager, WebviewWindow};
#[cfg(desktop)]
use tauri_plugin_dialog::DialogExt;
use uuid::Uuid;
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

type Result<T> = std::result::Result<T, String>;
const PAGE_SIZE: usize = 12;
const MAX_BYTES: usize = 1024 * 1024 * 1024;
const MAX_ENTRIES: usize = 20_000;
const INVALID: &str = "Lode Sync returned an incomplete or invalid project backup.";

#[derive(Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    id: Uuid,
    created_at: String,
    #[serde(flatten)]
    counts: Counts,
}

#[derive(Default, Deserialize, PartialEq, Eq)]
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

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Page {
    backup: Manifest,
    items: Vec<Value>,
    next_item: Option<Uuid>,
}

#[derive(Default)]
struct Layout {
    paths: BTreeMap<String, (String, bool)>,
    entries: HashSet<String>,
    bytes: usize,
}

impl Layout {
    fn add(&mut self, path: &str, directory: bool, bytes: usize) -> Result<()> {
        if !relative_path_ok(path) || !self.entries.insert(path.to_owned()) {
            return Err(format!("Invalid or duplicate project path: {path}"));
        }
        let mut partial = path;
        let mut is_directory = directory;
        loop {
            let key = partial.to_lowercase();
            if self
                .paths
                .get(&key)
                .is_some_and(|(previous, is_dir)| previous != partial || *is_dir != is_directory)
            {
                return Err(format!("Conflicting project paths at “{partial}”."));
            }
            self.paths
                .entry(key)
                .or_insert_with(|| (partial.to_owned(), is_directory));
            let Some((parent, _)) = partial.rsplit_once('/') else {
                break;
            };
            partial = parent;
            is_directory = true;
        }
        self.bytes += bytes;
        if self.paths.len() > MAX_ENTRIES || self.bytes > MAX_BYTES {
            return Err("The project backup exceeds 20,000 entries or 1 GiB.".into());
        }
        Ok(())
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
        return "This project copy has expired. Start the download again or choose another backup date.".into();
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
) -> Result<()> {
    let mut after = None;
    let mut manifest: Option<Manifest> = None;
    let mut layout = Layout::default();
    let mut copied = Counts::default();
    loop {
        let page: Page = api.post(
            "rest/v1/rpc/lode_sync_read_project_backup",
            Some(&session.access),
            json!({ "p_project_id": project, "p_backup_id": backup_id, "p_after_item": after, "p_limit": PAGE_SIZE }),
        ).await.map_err(request_error)?;
        if page.backup.id != backup_id
            || manifest.as_ref().is_some_and(|saved| saved != &page.backup)
            || page.items.len() > PAGE_SIZE
            || (page.next_item.is_some() && page.items.len() != PAGE_SIZE)
        {
            return Err(INVALID.into());
        }
        let expected = manifest.get_or_insert(page.backup);
        if expected.counts.len() > MAX_ENTRIES {
            return Err("The project backup exceeds 20,000 entries.".into());
        }
        for row in page.items {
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
                layout.add(&metadata.path, false, metadata.plaintext_bytes as usize)?;
                let data = blob
                    .download(api, session, key)
                    .await
                    .map_err(|error| format!("Could not include “{}”. {error}", metadata.path))?;
                destination.write(&metadata.path, Some(&data))?;
                copied.attachments += 1;
            } else {
                let kind = serde_json::from_value(row["kind"].clone()).map_err(|_| INVALID)?;
                let record = Record::from_row(project, item, kind, &row, key)
                    .map_err(|_| INVALID)?
                    .ok_or(INVALID)?;
                let bytes = record.text.as_deref().map(str::as_bytes);
                layout.add(
                    &record.path,
                    kind == FileKind::Folder,
                    bytes.map_or(0, <[u8]>::len),
                )?;
                destination.write(&record.path, bytes)?;
                match kind {
                    FileKind::Folder => copied.folders += 1,
                    FileKind::Note => copied.notes += 1,
                }
            }
        }
        match page.next_item {
            Some(next) if Some(next) == after && copied.len() < expected.counts.len() => continue,
            None if copied == expected.counts => return Ok(()),
            _ => return Err(INVALID.into()),
        }
    }
}

pub(super) fn zip_name(name: &str) -> String {
    let name = if crate::project_archive::portable_name(name) && name.len() <= 180 {
        name
    } else {
        "Lode project"
    };
    format!("{name}.zip")
}

pub(super) async fn build_zip(
    api: &Api,
    session: &Session,
    key: &crypto::Key,
    project: Uuid,
    file: fs::File,
) -> Result<fs::File> {
    let mut zip = Destination::Zip(ZipWriter::new(file));
    let manifest: Manifest = api
        .post(
            "rest/v1/rpc/lode_sync_begin_project_export",
            Some(&session.access),
            json!({ "p_project_id": project }),
        )
        .await
        .map_err(request_error)?;
    let result = materialize(api, session, key, project, manifest.id, &mut zip).await;
    // Maintenance also releases a lease if the app quits or the network drops.
    let _ = api
        .post::<Value>(
            "rest/v1/rpc/lode_sync_end_project_export",
            Some(&session.access),
            json!({ "p_project_id": project, "p_backup_id": manifest.id }),
        )
        .await;
    result?;
    let Destination::Zip(zip) = zip else {
        unreachable!()
    };
    zip.finish().map_err(file_error)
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
    materialize(api, session, key, project, backup_id, &mut destination).await
}

#[cfg(desktop)]
pub(super) async fn export(
    window: &WebviewWindow,
    api: &Api,
    project: Uuid,
    name: String,
) -> Result<Value> {
    let app_id = &window.config().identifier;
    let dialog_window = window.clone();
    let Some(destination) = local(move || {
        dialog_window
            .dialog()
            .file()
            .set_parent(&dialog_window)
            .set_title("Download whole project")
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

    let mut state = STATE.lock().await;
    if !state
        .restore(api, &credentials::target(app_id, &api.url))
        .await?
    {
        return Err("Sign in to Lode Sync to download this project.".into());
    }
    let session = state.session.as_ref().expect("restored session");
    let key = credentials::read_project(&credentials::project_target(
        app_id, &api.url, session.id, project,
    ))?
    .ok_or("Unlock the cloud project before downloading it.")?;
    let archive = build_zip(
        api,
        session,
        &key,
        project,
        file.reopen().map_err(file_error)?,
    )
    .await?;
    drop(state);
    archive.sync_all().map_err(file_error)?;
    drop(archive);
    if replace {
        file.persist(&destination).map_err(file_error)?;
    } else {
        file.persist_noclobber(&destination).map_err(file_error)?;
    }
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

    #[test]
    fn project_copies_include_verified_cloud_only_attachments() {
        tauri::async_runtime::block_on(async {
            let project = Uuid::new_v4();
            let backup = Uuid::new_v4();
            let attachment = Uuid::new_v4();
            let key = Zeroizing::new([42; 32]);
            let attachment_item = Uuid::from_u128(2);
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
                    path: "Notes/Trip.md".into(),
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
            let manifest = json!({"id":backup,"createdAt":"2026-12-20T12:00:00Z","notes":1,"attachments":1,"folders":1});
            let page = json!({ "backup": manifest, "items": [note, attachment_row, empty], "nextItem": null });
            let read = "/rest/v1/rpc/lode_sync_read_project_backup";
            let download = "/functions/v1/sync-download";
            let responses = [
                (
                    "/rest/v1/rpc/lode_sync_begin_project_export",
                    manifest.to_string().into_bytes(),
                ),
                (read, page.to_string().into_bytes()),
                (download, blob.to_vec()),
                (
                    "/rest/v1/rpc/lode_sync_end_project_export",
                    b"null".to_vec(),
                ),
                (read, page.to_string().into_bytes()),
                (download, blob.to_vec()),
            ];
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
            let url = format!("http://{}/", listener.local_addr().unwrap());
            let server = std::thread::spawn(move || {
                for (path, response) in responses {
                    let (mut socket, _) = listener.accept().unwrap();
                    socket
                        .set_read_timeout(Some(Duration::from_secs(5)))
                        .unwrap();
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
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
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
            let session = Session {
                access: "fixture".into(),
                id: Uuid::nil(),
                email: String::new(),
                expires_at: Instant::now(),
            };
            let file = build_zip(&api, &session, &key, project, tempfile::tempfile().unwrap())
                .await
                .unwrap();
            let mut zip = zip::ZipArchive::new(file).unwrap();
            let mut bytes = vec![];
            zip.by_name("Notes/Map.pdf")
                .unwrap()
                .read_to_end(&mut bytes)
                .unwrap();
            assert_eq!(bytes, b"%PDF\0");
            let mut text = String::new();
            zip.by_name("Notes/Trip.md")
                .unwrap()
                .read_to_string(&mut text)
                .unwrap();
            assert_eq!(text, "Flight notes\r\n");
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
                fs::read_to_string(folder.path().join("Notes/Trip.md")).unwrap(),
                text
            );
            assert!(folder.path().join("Empty").is_dir());
            server.join().unwrap();
        });
    }

    #[test]
    fn rejects_conflicting_and_duplicate_paths() {
        let mut layout = Layout::default();
        layout.add("Notes/One.md", false, 4).unwrap();
        layout.add("Notes", true, 0).unwrap();
        assert!(layout.add("Notes/One.md", false, 4).is_err());
        assert!(layout.add("notes/Two.md", false, 4).is_err());
        assert!(layout.add("Notes/One.md/Child.md", false, 4).is_err());
        assert!(layout.add("../Other.md", false, 4).is_err());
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
