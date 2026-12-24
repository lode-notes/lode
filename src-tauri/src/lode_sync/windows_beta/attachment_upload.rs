//! Stages and submits an immutable encrypted attachment on either client.
use super::{
    attachment::{Blob, Metadata},
    crypto,
    pull::counter,
    Api, ApiError, Session, STORAGE_QUOTA_MESSAGE,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;
use zeroize::Zeroizing;

type Result<T> = std::result::Result<T, String>;
const CONFLICT: &str = "The cloud attachment changed. The upload is still queued. Refresh the cloud list before uploading again.";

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
        let response = crate::offline::online(request.send())
            .await
            .map_err(|_| ApiError::Offline)?
            .map_err(|_| ApiError::Offline)?;
        let status = response.status();
        if status.is_success() {
            Ok(())
        } else {
            Err(ApiError::Rejected(status, Default::default()))
        }
    }

    pub(super) async fn submit(
        &self,
        api: &Api,
        session: &Session,
        bytes: Vec<u8>,
    ) -> std::result::Result<Submission, UploadError> {
        let upload = match self.reserve(api, session, bytes.len()).await {
            Ok(response) if response["object_name"] == self.attachment.to_string() => {
                match response["state"].as_str() {
                    Some("linked") => Ok(()),
                    Some("reserved") => self.upload_blob(api, session, bytes).await,
                    _ => return Err("Unexpected Lode Sync attachment reservation state.".into()),
                }
            }
            // Still try the exact push: a previously accepted operation can
            // be replayed without re-uploading the blob.
            Err(e) if reservation_unavailable(&e) => Err(e),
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
            Err(e) if upload.is_err() && e.postgres("P0001", "attachment upload missing or wrong size") => {
                let message = "Could not finish the Lode Sync attachment upload. It will retry automatically.";
                if upload.is_err_and(|error| error.retryable()) {
                    Err(UploadError::Retryable(message.into()))
                } else {
                    Err(message.into())
                }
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
    use reqwest::StatusCode;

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
