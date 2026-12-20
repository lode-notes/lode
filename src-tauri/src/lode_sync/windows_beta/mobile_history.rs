use super::*;
use crate::lode_sync::windows_beta::record::Record;

const PAGE_SIZE: usize = 12;
const CHANGED: &str = "The note changed. Sync your latest edits and open version history again.";

pub(super) async fn run(api: &Api, target: &credentials::Target, action: Action) -> Result<Value> {
    let (project, item) = match &action {
        Action::NoteHistory { project, item, .. }
        | Action::CompareNoteHistory { project, item, .. }
        | Action::RestoreNoteText { project, item, .. } => (*project, *item),
        _ => unreachable!("only note history actions reach this module"),
    };
    let mut state = STATE.lock().await;
    if !state.restore(api, target).await? {
        return Err("Sign in to view synced versions.".into());
    }
    let session = state.session.as_ref().expect("restored session");
    let key = target
        .project_key(session.id, project)?
        .ok_or("Unlock this project to view its history.")?;
    let account = target.account_dir(session.id)?;
    let store = Store::new(&account, project, &key);
    store.cloud_note_revision(item).map_err(local_error)?;

    match action {
        Action::NoteHistory { before, .. } => {
            let before = before.as_deref().map(parse_revision).transpose()?;
            let rows = api
                .history_rows(session, project, item, before, PAGE_SIZE)
                .await
                .map_err(|error| error.message())?;
            let more = (rows.len() == PAGE_SIZE).then(|| rows.last().unwrap()["revision"].clone());
            let mut versions = Vec::with_capacity(rows.len());
            for row in rows {
                let revision = note_revision(&row["revision"]).map_err(local_error)?;
                let note = content(&row, &key, project, item)?;
                versions.push(
                    json!({"revision": revision.to_string(), "recordedAt": row["recorded_at"],
                    "path": note.as_ref().map(|note| &note.path), "deleted": note.is_none()}),
                );
            }
            Ok(json!({"versions": versions, "before": more}))
        }
        Action::CompareNoteHistory { before, after, .. } => {
            let (before, after) = (parse_revision(&before)?, parse_revision(&after)?);
            if before >= after {
                return Err("Choose two different versions to compare.".into());
            }
            let left = selected(api, session, &key, project, item, before).await?;
            let right = selected(api, session, &key, project, item, after).await?;
            Ok(
                json!({"before": left.and_then(|note| note.text), "after": right.and_then(|note| note.text)}),
            )
        }
        Action::RestoreNoteText {
            revision,
            current_revision,
            ..
        } => {
            let (requested, expected) = (
                parse_revision(&revision)?,
                parse_revision(&current_revision)?,
            );
            let latest = api
                .history_rows(session, project, item, None, 1)
                .await
                .map_err(|error| error.message())?;
            if requested >= expected
                || latest.first().is_none_or(|row| {
                    note_revision(&row["revision"]).ok() != Some(expected)
                        || row["ciphertext"].is_null()
                })
            {
                return Err(CHANGED.into());
            }
            let text = selected(api, session, &key, project, item, requested)
                .await?
                .and_then(|note| note.text)
                .ok_or("Choose a version with note text to restore.")?;
            {
                let _lock = mobile_store::lock().map_err(local_error)?;
                store.resume_batch().map_err(local_error)?;
                store
                    .restore_note_text(item, expected, text)
                    .map_err(local_error)?;
            }
            #[cfg(target_os = "android")]
            target.schedule_sync();
            Ok(Value::Null)
        }
        _ => unreachable!("only note history actions reach this module"),
    }
}

fn parse_revision(value: &str) -> Result<u64> {
    note_revision(&json!(value)).map_err(local_error)
}

async fn selected(
    api: &Api,
    session: &Session,
    key: &crypto::Key,
    project: Uuid,
    item: Uuid,
    revision: u64,
) -> Result<Option<Record>> {
    let upper = revision
        .checked_add(1)
        .filter(|&next| next <= i64::MAX as u64);
    let rows = api
        .history_rows(session, project, item, upper, 1)
        .await
        .map_err(|error| error.message())?;
    let row = rows
        .first()
        .filter(|row| note_revision(&row["revision"]).ok() == Some(revision))
        .ok_or("This version is no longer available. Open version history again.")?;
    content(row, key, project, item)
}

fn content(row: &Value, key: &crypto::Key, project: Uuid, item: Uuid) -> Result<Option<Record>> {
    if row["kind"] != "note"
        || !row["attachment_id"].is_null()
        || row["item_id"]
            .as_str()
            .and_then(|id| Uuid::parse_str(id).ok())
            != Some(item)
    {
        return Err("Invalid synced note version.".into());
    }
    match row.get("ciphertext") {
        Some(Value::Null) => Ok(None),
        Some(Value::String(ciphertext)) => {
            let operation = serde_json::from_value(row["operation_id"].clone())
                .map_err(io::Error::other)
                .map_err(local_error)?;
            EncryptedNote {
                operation,
                ciphertext: ciphertext.clone(),
            }
            .open(project, item, key)
            .map(Some)
            .map_err(local_error)
        }
        _ => Err("Invalid synced note version.".into()),
    }
}
