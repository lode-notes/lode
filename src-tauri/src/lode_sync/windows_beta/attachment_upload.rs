//! Stages and submits an immutable encrypted attachment on either client.
use super::{
    attachment::{Blob, Metadata},
    crypto,
    pull::counter,
    Api, ApiError, Session, STORAGE_QUOTA_MESSAGE,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{Method, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{fs, io, path::Path, time::Duration};
use uuid::Uuid;
use zeroize::Zeroizing;

type Result<T> = std::result::Result<T, String>;
const CONFLICT: &str = "The cloud attachment changed. The upload is still queued. Refresh the cloud list before uploading again.";
const RETRY_UPLOAD: &str = "Could not finish the Lode Sync attachment upload. It will retry automatically.";
const CHUNK_BYTES: usize = 6 * 1024 * 1024;
const TUS_PATH: &str = "/storage/v1/upload/resumable";
pub(super) const TRANSFER_FILE: &str = "attachment-transfer.json";

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Transfer {
    attachment: Uuid,
    resource: String,
    #[serde(flatten)]
    progress: TransferProgress,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct TransferProgress {
    uploaded_bytes: usize,
    total_bytes: usize,
}

impl Transfer {
    pub(super) fn read(path: &Path) -> io::Result<Option<Self>> {
        match fs::File::open(path) {
            Ok(file) => Ok(Some(serde_json::from_reader(file)?)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error),
        }
    }

    fn save(&self, path: &Path) -> io::Result<()> {
        // Keep progress separate so each acknowledgment doesn't rewrite the blob.
        let mut file = tempfile::NamedTempFile::new_in(path.parent().unwrap())?;
        serde_json::to_writer(&mut file, self)?;
        file.as_file().sync_all()?;
        file.persist(path)?;
        Ok(())
    }

    pub(super) fn clear(path: &Path) -> io::Result<()> {
        match fs::remove_file(path) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
            result => result,
        }
    }

    pub(super) fn belongs_to(&self, upload: &Upload) -> bool {
        self.attachment == upload.attachment
    }

    pub(super) fn progress(self) -> TransferProgress {
        self.progress
    }
}

fn resource_id(path: &str) -> Option<&str> {
    let (prefix, id) = path.rsplit_once('/')?;
    (matches!(prefix, TUS_PATH | "/upload/resumable")
        && !id.is_empty()
        && id.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_')))
        .then_some(id)
}

fn offset(response: &reqwest::Response) -> Option<usize> {
    response.headers().get("Upload-Offset")?.to_str().ok()?.parse().ok()
}

fn transfer_journal_error(_: io::Error) -> ApiError {
    ApiError::Invalid
}

fn chunk_error(error: ApiError) -> UploadError {
    if matches!(error, ApiError::Rejected(
        StatusCode::NOT_FOUND | StatusCode::GONE | StatusCode::CONFLICT | StatusCode::LOCKED, _
    )) {
        UploadError::Retryable(RETRY_UPLOAD.into())
    } else {
        error.into()
    }
}

async fn storage_response(request: reqwest::RequestBuilder) -> std::result::Result<reqwest::Response, ApiError> {
    let response = crate::offline::online(request.send())
        .await
        .map_err(|_| ApiError::Offline)?
        .map_err(|_| ApiError::Offline)?;
    if response.status().is_success() {
        Ok(response)
    } else {
        Err(ApiError::Rejected(response.status(), Default::default()))
    }
}

#[derive(Debug)]
pub(super) enum UploadError {
    Quota,
    Retryable(String),
    Other(String),
}

#[cfg(mobile)]
impl UploadError {
    pub(super) fn message(&self) -> &str {
        match self {
            Self::Quota => STORAGE_QUOTA_MESSAGE,
            Self::Retryable(message) | Self::Other(message) => message,
        }
    }
}

impl From<ApiError> for UploadError {
    fn from(error: ApiError) -> Self {
        if error.storage_quota_exceeded() {
            Self::Quota
        } else if error.retryable() {
            Self::Retryable(error.message())
        } else {
            Self::Other(error.message())
        }
    }
}

impl From<String> for UploadError {
    fn from(message: String) -> Self {
        Self::Other(message)
    }
}

impl From<&str> for UploadError {
    fn from(message: &str) -> Self {
        Self::Other(message.into())
    }
}

impl From<UploadError> for String {
    fn from(error: UploadError) -> Self {
        match error {
            UploadError::Quota => STORAGE_QUOTA_MESSAGE.into(),
            UploadError::Retryable(message) | UploadError::Other(message) => message,
        }
    }
}

#[derive(Deserialize, Serialize)]
pub(super) struct Upload {
    pub(super) project: Uuid,
    pub(super) item: Uuid,
    pub(super) attachment: Uuid,
    pub(super) operation: Uuid,
    pub(super) approved_under: Option<Uuid>,
    pub(super) base: u64,
    record: String,
    pub(super) ciphertext: String,
}

impl Upload {
    pub(super) async fn stage(
        api: &Api,
        session: &Session,
        key: &crypto::Key,
        project: Uuid,
        item: Uuid,
        base: u64,
        approved_under: Option<Uuid>,
        metadata: &Metadata,
        bytes: &[u8],
    ) -> std::result::Result<Self, UploadError> {
        if !super::record::relative_path_ok(&metadata.path) {
            return Err(super::record::PORTABLE_NAME_ERROR.into());
        }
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
        let encoded = Zeroizing::new(serde_json::to_vec(metadata).map_err(|e| e.to_string())?);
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

    pub(super) fn metadata(&self, key: &crypto::Key) -> Result<(Metadata, Blob)> {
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

    pub(super) async fn reserve(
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

    #[cfg(test)]
    pub(super) async fn upload_blob(
        &self,
        api: &Api,
        session: &Session,
        bytes: Vec<u8>,
    ) -> std::result::Result<(), ApiError> {
        let request = api
            .client
            .post(
                api.url
                    .join(&format!("storage/v1/object/lode-sync/{}", self.attachment,))
                    .expect("Storage path with UUID"),
            )
            .header("apikey", &api.key)
            .bearer_auth(&session.access)
            .header("Content-Type", "application/octet-stream")
            .body(bytes);
        storage_response(request).await.map(|_| ())
    }

    async fn upload_chunks(
        &self,
        api: &Api,
        session: &Session,
        bytes: &[u8],
        journal: &Path,
    ) -> std::result::Result<(), UploadError> {
        let endpoint = api.url.join(TUS_PATH).expect("TUS endpoint");
        let request = |method, url| {
            api.client.request(method, url)
                .header("apikey", &api.key)
                .bearer_auth(&session.access)
                .header("Tus-Resumable", "1.0.0")
                .timeout(Duration::from_secs(120))
        };
        let saved = Transfer::read(journal).map_err(transfer_journal_error)?
            .filter(|state| state.belongs_to(self));
        let resume = saved.is_some();
        let mut state = if let Some(state) = saved {
            if state.progress.total_bytes != bytes.len() {
                return Err(ApiError::Invalid.into());
            }
            state
        } else {
            let metadata = format!(
                "bucketName {},objectName {},contentType {}",
                STANDARD.encode("lode-sync"),
                STANDARD.encode(self.attachment.to_string()),
                STANDARD.encode("application/octet-stream"),
            );
            let response = storage_response(request(Method::POST, endpoint.clone())
                .header("Upload-Length", bytes.len())
                .header("Upload-Metadata", metadata)
                .header("Content-Length", 0)).await?;
            let location = response.headers().get("Location")
                .and_then(|value| value.to_str().ok())
                .ok_or(ApiError::Invalid)?;
            let location = endpoint.join(location).map_err(|_| ApiError::Invalid)?;
            let resource = resource_id(location.path()).ok_or(ApiError::Invalid)?.to_owned();
            let state = Transfer {
                attachment: self.attachment,
                resource,
                progress: TransferProgress { uploaded_bytes: 0, total_bytes: bytes.len() },
            };
            state.save(journal).map_err(transfer_journal_error)?;
            state
        };
        // Only use the opaque ID from Location, always on the configured API origin.
        let path = format!("{TUS_PATH}/{}", state.resource);
        resource_id(&path).ok_or(ApiError::Invalid)?;
        let url = api.url.join(&path).map_err(|_| ApiError::Invalid)?;
        if resume {
            let response = match storage_response(request(Method::HEAD, url.clone())).await {
                Err(ApiError::Rejected(StatusCode::NOT_FOUND | StatusCode::GONE, _)) => {
                    Transfer::clear(journal).map_err(transfer_journal_error)?;
                    // Try linking first: a fully uploaded object may outlive its TUS URL.
                    return Err(UploadError::Retryable(RETRY_UPLOAD.into()));
                }
                result => result.map_err(chunk_error)?,
            };
            let length = response.headers().get("Upload-Length")
                .and_then(|value| value.to_str().ok()?.parse::<usize>().ok());
            state.progress.uploaded_bytes = offset(&response)
                .filter(|&offset| length == Some(bytes.len()) && offset <= bytes.len())
                .ok_or(ApiError::Invalid)?;
            state.save(journal).map_err(transfer_journal_error)?;
        }
        while state.progress.uploaded_bytes < bytes.len() {
            let start = state.progress.uploaded_bytes;
            let end = (start + CHUNK_BYTES).min(bytes.len());
            let response = storage_response(request(Method::PATCH, url.clone())
                .header("Content-Type", "application/offset+octet-stream")
                .header("Upload-Offset", start)
                .body(bytes[start..end].to_vec())).await.map_err(chunk_error)?;
            if offset(&response) != Some(end) {
                return Err(ApiError::Invalid.into());
            }
            state.progress.uploaded_bytes = end;
            state.save(journal).map_err(transfer_journal_error)?;
        }
        Ok(())
    }

    pub(super) async fn submit(
        &self,
        api: &Api,
        session: &Session,
        bytes: Vec<u8>,
        journal: &Path,
    ) -> std::result::Result<Submission, UploadError> {
        let upload = match self.reserve(api, session, bytes.len()).await {
            Ok(response) if response["object_name"] == self.attachment.to_string() => {
                match response["state"].as_str() {
                    Some("linked") => Ok(()),
                    Some("reserved") => self.upload_chunks(api, session, &bytes, journal).await,
                    _ => return Err("Unexpected Lode Sync attachment reservation state.".into()),
                }
            }
            // Still try the exact push: a previously accepted operation can
            // be replayed without re-uploading the blob.
            Err(e) if reservation_unavailable(&e) => Err(e.into()),
            Err(e) => return Err(e.into()),
            Ok(_) => return Err("Unexpected Lode Sync attachment reservation.".into()),
        };
        match self.push(api, session).await {
            Ok(reply) if reply["status"] == "accepted" => {
                let revision = counter(reply["revision"].as_str().unwrap_or_default()).map_err(|e| e.to_string())?;
                if revision <= self.base {
                    return Err("Unexpected Lode Sync attachment acknowledgment.".into());
                }
                Ok(Submission::Accepted(revision))
            }
            Ok(reply) if reply["status"] == "conflict" => Err(CONFLICT.into()),
            Ok(_) => Err("Unexpected Lode Sync attachment upload response.".into()),
            Err(e) if reservation_unavailable(&e) => Ok(Submission::Expired),
            // Includes a lost Storage ACK and a duplicate response. The push
            // above checks the stored size; only retry when it cannot link it.
            Err(e) if e.postgres("P0001", "attachment upload missing or wrong size") => {
                upload?;
                // An older Storage server can report the final offset even if
                // finalization failed. The RPC is authoritative about the object.
                Transfer::clear(journal).map_err(transfer_journal_error)?;
                Err(UploadError::Retryable(RETRY_UPLOAD.into()))
            }
            Err(e) => Err(e.into()),
        }
    }
}

pub(super) enum Submission {
    Accepted(#[cfg_attr(mobile, allow(dead_code))] u64),
    Expired,
}

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct AttachmentEdit {
    pub(super) item: Uuid,
    pub(super) base: u64,
    pub(super) operation: Uuid,
    attachment: Option<Uuid>,
    ciphertext: Option<String>,
}

pub(super) enum EditReply {
    Accepted(#[cfg_attr(mobile, allow(dead_code))] u64),
    Conflict,
}

impl AttachmentEdit {
    pub(super) fn delete(item: Uuid, base: u64) -> Self {
        Self {
            item,
            base,
            operation: Uuid::new_v4(),
            attachment: None,
            ciphertext: None,
        }
    }

    pub(super) async fn rename(
        api: &Api,
        session: &Session,
        key: &crypto::Key,
        blob: &Blob,
        base: u64,
        metadata: &Metadata,
    ) -> std::result::Result<Self, UploadError> {
        let grant = crypto::EncryptionGrant::request(api, session, blob.project).await?;
        Ok(Self::seal_rename(grant, key, blob, base, metadata)?)
    }

    fn seal_rename(
        grant: crypto::EncryptionGrant,
        key: &crypto::Key,
        blob: &Blob,
        base: u64,
        metadata: &Metadata,
    ) -> Result<Self> {
        if !super::record::relative_path_ok(&metadata.path) {
            return Err(super::record::PORTABLE_NAME_ERROR.into());
        }
        let operation = Uuid::new_v4();
        let encoded = Zeroizing::new(serde_json::to_vec(metadata).map_err(|err| err.to_string())?);
        let ciphertext = crypto::Content::Record {
            project: blob.project,
            item: blob.item,
            operation,
            kind: crypto::Kind::Attachment,
            attachment: Some(blob.attachment),
        }
        .encrypt_granted(grant, key, &encoded)?;
        Ok(Self {
            item: blob.item,
            base,
            operation,
            attachment: Some(blob.attachment),
            ciphertext: Some(STANDARD.encode(ciphertext)),
        })
    }

    fn body(&self, project: Uuid) -> Value {
        json!({"p_project_id": project, "p_item_id": self.item, "p_operation_id": self.operation,
            "p_base_revision": self.base.to_string(), "p_kind": "attachment",
            "p_ciphertext": self.ciphertext, "p_attachment_id": self.attachment})
    }

    pub(super) async fn send(
        &self,
        api: &Api,
        session: &Session,
        project: Uuid,
    ) -> std::result::Result<EditReply, UploadError> {
        let reply: Value = api
            .post(
                "rest/v1/rpc/lode_sync_push",
                Some(&session.access),
                self.body(project),
            )
            .await?;
        match reply["status"].as_str() {
            Some("accepted") => {
                let revision = counter(reply["revision"].as_str().unwrap_or_default())
                    .map_err(|err| err.to_string())?;
                if revision < self.base || (revision == self.base && self.attachment.is_some()) {
                    return Err("Unexpected Lode Sync attachment acknowledgment.".into());
                }
                Ok(EditReply::Accepted(revision))
            }
            Some("conflict") => Ok(EditReply::Conflict),
            _ => Err("Unexpected Lode Sync attachment response.".into()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::ErrorBody;
    use std::{
        io::{BufRead, BufReader, Read, Write},
        net::TcpListener,
        time::Instant,
    };

    #[test]
    fn attachment_upload_resumes_after_a_lost_chunk_acknowledgment() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let api = Api {
            url: format!("http://{}/", listener.local_addr().unwrap()).parse().unwrap(),
            key: "fixture".into(),
            client: reqwest::Client::builder().no_proxy().build().unwrap(),
        };
        let session = Session {
            access: "fixture".into(),
            id: Uuid::nil(),
            email: String::new(),
            expires_at: Instant::now() + Duration::from_secs(3600),
        };
        let total = 2 * CHUNK_BYTES + 19;
        let start = format!("POST {TUS_PATH}");
        let patch = format!("PATCH {TUS_PATH}/fixture");
        let head = format!("HEAD {TUS_PATH}/fixture");
        let created = "201 Created\r\nLocation: https://storage.invalid/upload/resumable/fixture";
        let first_ack = format!("204 No Content\r\nUpload-Offset: {CHUNK_BYTES}");
        let resumed = format!("200 OK\r\nUpload-Length: {total}\r\nUpload-Offset: {}", 2 * CHUNK_BYTES);
        let final_ack = format!("204 No Content\r\nUpload-Offset: {total}");
        let server = std::thread::spawn(move || {
            for (request_line, upload_offset, size, fill, reply) in [
                (&start, None, 0, 0, Some(created)),
                (&patch, Some(0), CHUNK_BYTES, 1, Some(first_ack.as_str())),
                (&patch, Some(CHUNK_BYTES), CHUNK_BYTES, 2, None),
                (&head, None, 0, 0, Some(resumed.as_str())),
                (&patch, Some(2 * CHUNK_BYTES), 19, 3, Some(final_ack.as_str())),
            ] {
                let (mut socket, _) = listener.accept().unwrap();
                socket.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
                let mut request = BufReader::new(&mut socket);
                let mut line = String::new();
                request.read_line(&mut line).unwrap();
                assert_eq!(line.trim_end(), format!("{request_line} HTTP/1.1"));
                let mut headers = std::collections::HashMap::new();
                loop {
                    line.clear();
                    assert_ne!(request.read_line(&mut line).unwrap(), 0);
                    if line == "\r\n" {
                        break;
                    }
                    let (name, value) = line.trim_end().split_once(':').unwrap();
                    headers.insert(name.to_ascii_lowercase(), value.trim().to_owned());
                }
                assert_eq!(headers["tus-resumable"], "1.0.0");
                assert_eq!(headers.get("upload-offset").map(|value| value.parse().unwrap()), upload_offset);
                assert_eq!(headers.get("content-length").map_or(0, |value| value.parse().unwrap()), size);
                let mut body = vec![0; size];
                request.read_exact(&mut body).unwrap();
                assert!(body.iter().all(|&byte| byte == fill));
                if let Some(reply) = reply {
                    write!(socket, "HTTP/1.1 {reply}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").unwrap();
                }
            }
        });
        let dir = tempfile::tempdir().unwrap();
        let journal = dir.path().join(TRANSFER_FILE);
        let upload = Upload {
            attachment: Uuid::new_v4(), project: Uuid::new_v4(), item: Uuid::new_v4(),
            operation: Uuid::new_v4(), approved_under: None, base: 0,
            record: String::new(), ciphertext: String::new(),
        };
        let mut bytes = vec![1; total];
        bytes[CHUNK_BYTES..2 * CHUNK_BYTES].fill(2);
        bytes[2 * CHUNK_BYTES..].fill(3);
        tauri::async_runtime::block_on(async {
            assert!(matches!(upload.upload_chunks(&api, &session, &bytes, &journal).await, Err(UploadError::Retryable(_))));
            assert_eq!(Transfer::read(&journal).unwrap().unwrap().progress.uploaded_bytes, CHUNK_BYTES);
            let reopened: Upload = serde_json::from_slice(&serde_json::to_vec(&upload).unwrap()).unwrap();
            reopened.upload_chunks(&api, &session, &bytes, &journal).await.unwrap();
            assert_eq!(Transfer::read(&journal).unwrap().unwrap().progress.uploaded_bytes, total);
        });
        server.join().unwrap();
    }

    #[test]
    fn upload_errors_preserve_retryability() {
        for error in [
            ApiError::Offline,
            ApiError::Rejected(StatusCode::REQUEST_TIMEOUT, Default::default()),
            ApiError::Rejected(StatusCode::TOO_MANY_REQUESTS, Default::default()),
            ApiError::Rejected(StatusCode::SERVICE_UNAVAILABLE, Default::default()),
        ] {
            let message = error.message();
            assert!(
                matches!(UploadError::from(error), UploadError::Retryable(text) if text == message)
            );
        }
        for error in [
            ApiError::Invalid,
            ApiError::Rejected(StatusCode::FORBIDDEN, Default::default()),
            ApiError::GrantDenied("Encryption budget exhausted"),
        ] {
            assert!(matches!(UploadError::from(error), UploadError::Other(_)));
        }
        let quota = ApiError::Rejected(StatusCode::BAD_REQUEST, ErrorBody {
            code: Some("P0001".into()),
            message: Some("storage quota exceeded".into()),
            ..ErrorBody::default()
        });
        assert!(matches!(UploadError::from(quota), UploadError::Quota));
    }

    #[test]
    fn attachment_rename_reuses_its_blob_and_replays_the_same_request() {
        let key = Zeroizing::new([7; 32]);
        let metadata = Metadata {
            version: 1,
            path: "New/Diagram.png".into(),
            plaintext_bytes: 12,
            sha256: [1; 32],
        };
        let blob = Blob {
            project: Uuid::new_v4(),
            item: Uuid::new_v4(),
            attachment: Uuid::new_v4(),
            plaintext_bytes: metadata.plaintext_bytes,
            sha256: metadata.sha256,
        };
        let grant = crypto::EncryptionGrant::fixture(blob.project);
        let renamed = AttachmentEdit::seal_rename(grant, &key, &blob, 17, &metadata).unwrap();
        let body = renamed.body(blob.project);
        assert_eq!(body["p_attachment_id"], json!(blob.attachment));
        assert_eq!(body["p_item_id"], json!(blob.item));
        assert_eq!(body["p_base_revision"], "17");
        let row = json!({"item_id": blob.item, "kind": "attachment", "operation_id": renamed.operation,
            "attachment_id": blob.attachment, "ciphertext": body["p_ciphertext"]});
        let (decoded, _) = Metadata::from_row(blob.project, blob.item, &row, &key)
            .unwrap()
            .unwrap();
        assert_eq!(decoded.path, metadata.path);
        assert_eq!(decoded.sha256, metadata.sha256);
        let saved = serde_json::to_vec(&renamed).unwrap();
        assert_eq!(
            serde_json::from_slice::<AttachmentEdit>(&saved)
                .unwrap()
                .body(blob.project),
            body
        );
        let deleted = AttachmentEdit::delete(blob.item, 18).body(blob.project);
        assert_eq!(deleted["p_base_revision"], "18");
        assert!(deleted["p_ciphertext"].is_null() && deleted["p_attachment_id"].is_null());
    }
}

fn reservation_unavailable(error: &ApiError) -> bool {
    error.postgres("P0001", "attachment reservation unavailable")
}
