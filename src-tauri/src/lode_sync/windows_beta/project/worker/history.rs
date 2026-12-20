use super::*;
use crate::lode_sync::windows_beta::attachment::Metadata;

const PAGE: usize = 12;
const QUEUE: &str = "history-restore.json";
const CHANGED: &str = "The cloud file changed. Refresh its history before restoring a version.";

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Kind {
    Note,
    Attachment,
}

impl Kind {
    fn label(self) -> &'static str {
        match self {
            Self::Note => "note",
            Self::Attachment => "attachment",
        }
    }

    fn in_scope(self, binding: &Binding, path: &str) -> bool {
        match self {
            Self::Note => {
                vault::path_ok(path, FileKind::Note) && scope(binding, path, FileKind::Note, true)
            }
            Self::Attachment => {
                vault::attachment_path_ok(path) && folder_scope(binding, path, false, true)
            }
        }
    }
}

enum Content {
    Note(Record),
    Attachment(Metadata, Uuid),
}

impl Content {
    fn path(&self) -> &str {
        match self {
            Self::Note(record) => &record.path,
            Self::Attachment(metadata, _) => &metadata.path,
        }
    }

    fn encode(&self) -> io::Result<(Vec<u8>, crypto::Kind, Option<Uuid>)> {
        Ok(match self {
            Self::Note(record) => (record.encode()?, crypto::Kind::Note, None),
            Self::Attachment(metadata, attachment) => (
                serde_json::to_vec(metadata)?,
                crypto::Kind::Attachment,
                Some(*attachment),
            ),
        })
    }
}

fn content(
    project: Uuid,
    item: Uuid,
    row: &Value,
    key: &crypto::Key,
    kind: Kind,
) -> Result<Option<Content>> {
    const INVALID: &str = "Invalid Lode Sync history record.";
    let uuid = |name: &str| {
        row[name]
            .as_str()
            .and_then(|s| Uuid::parse_str(s).ok())
            .ok_or(INVALID)
    };
    if row["kind"] != kind.label() || uuid("item_id")? != item {
        return Err(INVALID.into());
    }
    match kind {
        Kind::Attachment => Ok(Metadata::from_row(project, item, row, key)?
            .map(|(metadata, blob)| Content::Attachment(metadata, blob.attachment))),
        Kind::Note => {
            let operation = uuid("operation_id")?;
            if !row["attachment_id"].is_null() {
                return Err(INVALID.into());
            }
            let ciphertext = row.get("ciphertext").ok_or(INVALID)?;
            if ciphertext.is_null() {
                return Ok(None);
            }
            let ciphertext = ciphertext
                .as_str()
                .filter(|s| s.len() <= 524_288_usize.div_ceil(3) * 4)
                .ok_or(INVALID)?;
            let data = STANDARD.decode(ciphertext).map_err(|_| INVALID)?;
            if data.len() > 524_288 {
                return Err(INVALID.into());
            }
            let context = crypto::Content::Record {
                project,
                item,
                operation,
                kind: crypto::Kind::Note,
                attachment: None,
            };
            let plain = context.decrypt(key, &data)?;
            Ok(Some(Content::Note(
                Record::decode(&plain, FileKind::Note).map_err(local_error)?,
            )))
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Target {
    item_id: Uuid,
    path: String,
    kind: Kind,
    deleted: bool,
    #[serde(skip)]
    revision: u64,
}

fn target(
    worker: &Worker,
    item: Uuid,
    binding: &Binding,
    key: &crypto::Key,
) -> Result<Option<Target>> {
    if let Some(saved) = worker
        .journal
        .items
        .get(&item)
        .filter(|v| v.kind == FileKind::Note && v.revision > 0)
    {
        let path = saved
            .baseline
            .as_ref()
            .map(|s| &s.path)
            .or(saved.last_path.as_ref());
        return Ok(path
            .filter(|path| Kind::Note.in_scope(binding, path))
            .map(|path| Target {
                item_id: item,
                path: path.clone(),
                kind: Kind::Note,
                deleted: saved.baseline.is_none(),
                revision: saved.revision,
            }));
    }
    if let Some(row) = worker
        .journal
        .deferred
        .get(&item)
        .filter(|row| row["kind"] == "attachment")
    {
        if let Some((metadata, _)) = downloads::scoped_attachment(row, item, binding, key)? {
            return Ok(Some(Target {
                item_id: item,
                path: metadata.path,
                kind: Kind::Attachment,
                deleted: false,
                revision: revision(&row["revision"]).map_err(local_error)?,
            }));
        }
    }
    Ok(None)
}

fn open(root: PathBuf, path: &Path, binding: &Binding) -> Result<Worker> {
    if binding.consent.paused() || (!binding.linked && !binding.consent.approved()) {
        return Err("Start Lode Sync for this project before opening history.".into());
    }
    folder_service_check(&root)?;
    Worker::open(root, &journal_dir(path, binding), binding.project).map_err(local_error)
}

pub(in crate::lode_sync::windows_beta::project) fn history_items(
    root: PathBuf,
    path: &Path,
    binding: &Binding,
    key: &crypto::Key,
) -> Result<Value> {
    let worker = open(root, path, binding)?;
    let ids: HashSet<_> = worker
        .journal
        .items
        .keys()
        .chain(worker.journal.deferred.keys())
        .copied()
        .collect();
    let mut entries = Vec::new();
    for id in ids {
        if let Some(entry) = target(&worker, id, binding, key)? {
            entries.push(entry);
        }
    }
    entries.sort_unstable_by(|a, b| (&a.path, a.item_id).cmp(&(&b.path, b.item_id)));
    Ok(json!(entries))
}

pub(super) async fn rows(
    api: &Api,
    session: &Session,
    project: Uuid,
    item: Uuid,
    before: Option<u64>,
    limit: usize,
) -> Result<Vec<Value>> {
    api.history_rows(session, project, item, before, limit).await.map_err(|e| e.message())
}

fn parse_rev(text: &str) -> Result<u64> {
    revision(&json!(text)).map_err(local_error)
}

fn parse_item(text: &str) -> Result<Uuid> {
    Uuid::parse_str(text).map_err(|_| "Invalid Lode Sync history item ID.".into())
}

pub(in crate::lode_sync::windows_beta::project) async fn history_page(
    root: PathBuf,
    path: &Path,
    binding: &Binding,
    key: &crypto::Key,
    api: &Api,
    session: &Session,
    item_id: &str,
    before: Option<&str>,
) -> Result<Value> {
    let worker = open(root, path, binding)?;
    let item = parse_item(item_id)?;
    let target = target(&worker, item, binding, key)?.ok_or(CHANGED)?;
    let before = before.map(parse_rev).transpose()?;
    let rows = rows(api, session, binding.project, item, before, PAGE).await?;
    let mut versions = Vec::new();
    let next = (rows.len() == PAGE).then(|| rows.last().unwrap()["revision"].clone());
    for row in rows {
        let revision = revision(&row["revision"]).map_err(local_error)?;
        let entry = content(binding.project, item, &row, key, target.kind)?;
        if revision > target.revision
            || (revision == target.revision && target.deleted != entry.is_none())
        {
            return Err(CHANGED.into());
        }
        if entry
            .as_ref()
            .is_some_and(|v| !target.kind.in_scope(binding, v.path()))
        {
            continue;
        }
        let preview = match &entry {
            Some(Content::Note(record)) => record
                .text
                .as_ref()
                .map(|s| s.chars().take(240).collect::<String>()),
            _ => None,
        };
        versions.push(json!({"revision": revision.to_string(), "recordedAt": row["recorded_at"],
            "path": entry.as_ref().map(Content::path), "preview": preview, "deleted": entry.is_none()}));
    }
    Ok(
        json!({"versions": versions, "before": next, "currentRevision": target.revision.to_string()}),
    )
}

pub(in crate::lode_sync::windows_beta::project) async fn compare_history(
    root: PathBuf, path: &Path, binding: &Binding, key: &crypto::Key, api: &Api,
    session: &Session, item_id: &str, before: &str, after: &str,
) -> Result<Value> {
    let worker = open(root, path, binding)?;
    let item = parse_item(item_id)?;
    let target = target(&worker, item, binding, key)?
        .filter(|target| matches!(target.kind, Kind::Note))
        .ok_or("Select a synced note to compare its versions.")?;
    let before = parse_rev(before)?;
    let after = parse_rev(after)?;
    if before >= after || after > target.revision {
        return Err("Choose two different versions from this note's history.".into());
    }
    let load = |selected: u64| async move {
        let upper = (selected < i64::MAX as u64).then_some(selected + 1);
        let rows = rows(api, session, binding.project, item, upper, 1).await?;
        let row = rows.first().filter(|row| revision(&row["revision"]).ok() == Some(selected))
            .ok_or("This version is no longer available. Open version history again.")?;
        match content(binding.project, item, row, key, Kind::Note)? {
            Some(Content::Note(record)) if Kind::Note.in_scope(binding, &record.path) => Ok(record.text),
            None => Ok(None),
            _ => Err("This version is outside the current Sync selection.".to_owned()),
        }
    };
    let before = load(before).await?;
    let after = load(after).await?;
    Ok(json!({"before": before, "after": after}))
}

#[derive(Serialize, Deserialize)]
struct Restore {
    project: Uuid,
    item: Uuid,
    operation: Uuid,
    approval: Uuid,
    base: u64,
    kind: Kind,
    ciphertext: String,
    attachment: Option<Uuid>,
}

pub(in crate::lode_sync::windows_beta::project) async fn restore_revision(
    root: PathBuf,
    path: &Path,
    binding: &Binding,
    key: &crypto::Key,
    api: &Api,
    session: &Session,
    item_id: &str,
    requested_revision: &str,
    current_revision: &str,
) -> Result<Value> {
    let approval = binding
        .consent
        .approval_id()
        .filter(|_| binding.consent.approved())
        .ok_or("Approve uploads for this project before restoring a cloud version.")?;
    let worker = open(root, path, binding)?;
    let queue = worker.path.with_file_name(QUEUE);
    if queue.try_exists().map_err(local_error)? {
        return Err("A restore is already queued. Lode will retry it automatically.".into());
    }
    let item = parse_item(item_id)?;
    let target = target(&worker, item, binding, key)?.ok_or(CHANGED)?;
    let base = parse_rev(current_revision)?;
    let requested = parse_rev(requested_revision)?;
    if base != target.revision || requested >= base {
        return Err(CHANGED.into());
    }
    let latest = rows(api, session, binding.project, item, None, 1).await?;
    let latest = latest.first().ok_or(CHANGED)?;
    let latest_content = content(binding.project, item, latest, key, target.kind)?;
    if revision(&latest["revision"]).map_err(local_error)? != base
        || target.deleted != latest_content.is_none()
        || latest_content
            .as_ref()
            .is_some_and(|v| !target.kind.in_scope(binding, v.path()))
    {
        return Err(CHANGED.into());
    }
    let prior = rows(api, session, binding.project, item, Some(requested + 1), 1).await?;
    let prior = prior
        .first()
        .ok_or("This version is no longer retained by Lode Sync.")?;
    if revision(&prior["revision"]).map_err(local_error)? != requested {
        return Err("This version is no longer retained by Lode Sync.".into());
    }
    let source = content(binding.project, item, prior, key, target.kind)?
        .ok_or("Choose a version with file content to restore.")?;
    if !target.kind.in_scope(binding, source.path()) {
        return Err("The historical path is outside the current Lode Sync selection.".into());
    }
    if binding.consent.needs_first_review(worker.journal.first_sent) {
        consent::recheck_first_upload(&worker.root, binding)?;
    }
    let operation = Uuid::new_v4();
    let (plaintext, kind, attachment) = source.encode().map_err(local_error)?;
    let grant = crypto::EncryptionGrant::request(api, session, binding.project).await?;
    let context = crypto::Content::Record {
        project: binding.project,
        item,
        operation,
        kind,
        attachment,
    };
    let ciphertext =
        STANDARD.encode(context.encrypt_granted(grant, key, &Zeroizing::new(plaintext))?);
    save_json(
        &queue,
        &Restore {
            project: binding.project,
            item,
            operation,
            approval,
            base,
            kind: target.kind,
            ciphertext,
            attachment,
        },
    )
    .map_err(local_error)?;
    send(&worker, api, session, key, binding).await?;
    Ok(Value::Null)
}

pub(super) async fn send(
    worker: &Worker,
    api: &Api,
    session: &Session,
    key: &crypto::Key,
    binding: &Binding,
) -> Result<()> {
    if !binding.consent.approved() {
        return Ok(());
    }
    let path = worker.path.with_file_name(QUEUE);
    let restore: Restore = match fs::File::open(&path) {
        Ok(file) => serde_json::from_reader(io::BufReader::new(file))
            .map_err(io::Error::other)
            .map_err(local_error)?,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(local_error(e)),
    };
    if restore.project != binding.project || Some(restore.approval) != binding.consent.approval_id()
    {
        fs::remove_file(path).map_err(local_error)?;
        return Err(
            "The sync selection changed. Review history to request the restore again.".into(),
        );
    }
    folder_service_check(&worker.root)?;
    if binding.consent.needs_first_review(worker.journal.first_sent) {
        consent::recheck_first_upload(&worker.root, binding)?;
    }
    let row = json!({"item_id": restore.item, "operation_id": restore.operation, "kind": restore.kind,
        "ciphertext": restore.ciphertext, "attachment_id": restore.attachment});
    let source = content(binding.project, restore.item, &row, key, restore.kind)?
        .ok_or("Invalid queued Lode Sync restore.")?;
    if !restore.kind.in_scope(binding, source.path()) {
        return Err("The queued restore is outside the current selection.".into());
    }
    let reply: Value = api.post("rest/v1/rpc/lode_sync_push", Some(&session.access), json!({
        "p_project_id": restore.project, "p_item_id": restore.item, "p_operation_id": restore.operation,
        "p_base_revision": restore.base.to_string(), "p_kind": restore.kind, "p_ciphertext": restore.ciphertext,
        "p_attachment_id": restore.attachment,
    })).await.map_err(|e| e.message())?;
    match reply["status"].as_str() {
        Some("accepted") if revision(&reply["revision"]).map_err(local_error)? > restore.base => {
            fs::remove_file(path).map_err(local_error)?;
            Ok(())
        }
        Some("conflict") => {
            fs::remove_file(path).map_err(local_error)?;
            Err(CHANGED.into())
        }
        _ => Err("Unexpected Lode Sync restore response.".into()),
    }
}
