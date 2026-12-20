//! Stages and submits an immutable encrypted attachment on either client.
use super::{
    attachment::{Blob, Metadata},
    crypto,
    pull::counter,
    Api, ApiError, Session,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;
use zeroize::Zeroizing;

type Result<T> = std::result::Result<T, String>;
const CONFLICT: &str = "The cloud attachment changed. The upload is still queued. Refresh the cloud list before uploading again.";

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

    pub(super) async fn upload_blob(&self, api: &Api, session: &Session, bytes: Vec<u8>) -> bool {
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

    pub(super) async fn submit(
        &self,
        api: &Api,
        session: &Session,
        bytes: Vec<u8>,
    ) -> Result<Submission> {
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
                if counter(reply["revision"].as_str().unwrap_or_default()).map_err(|e| e.to_string())? <= self.base {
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

pub(super) enum Submission {
    Accepted,
    Expired,
}

fn reservation_unavailable(error: &ApiError) -> bool {
    error.postgres("P0001", "attachment reservation unavailable")
}
