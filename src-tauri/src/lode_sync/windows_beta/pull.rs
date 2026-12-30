//! A single-writer pull checkpoint in the app-private binding directory.
//!
//! Before returning success from the callback, the worker must durably apply
//! the row and record its revision or save the row or write plan for retry.
//! A crash can replay already-saved rows, so application (including
//! conflict-copy creation) must be idempotent.

use super::{Api, Session};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    fs,
    io::{self, BufReader, Seek, Write},
    path::{Path, PathBuf},
};
use uuid::Uuid;

#[derive(Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
enum Page {
    Ok {
        changes: Vec<Value>,
        next_cursor: String,
        has_more: bool,
    },
    SnapshotRequired,
}

#[derive(Debug, PartialEq, Eq)]
pub(super) enum Outcome {
    Applied { has_more: bool },
    SnapshotRequired,
}

#[derive(Deserialize, Serialize)]
struct Saved {
    version: u8,
    project: Uuid,
    cursor: u64,
    #[serde(default)]
    rebuild: bool,
}

pub(super) struct Checkpoint {
    path: PathBuf,
    saved: Saved,
}

impl Checkpoint {
    // `binding_dir` belongs to the local vault, service origin, and account.
    pub(super) fn open(binding_dir: &Path, project: Uuid) -> io::Result<Self> {
        let path = binding_dir.join(format!("pull-{project}.json"));
        let saved: Saved = match fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes)?,
            Err(err) if err.kind() == io::ErrorKind::NotFound => Saved {
                version: 1,
                project,
                cursor: 0,
                rebuild: false,
            },
            Err(err) => return Err(err),
        };
        if saved.version != 1 || saved.project != project || saved.cursor > i64::MAX as u64 {
            return Err(invalid("Invalid saved Lode Sync pull checkpoint"));
        }
        Ok(Self { path, saved })
    }

    pub(super) fn cursor(&self) -> u64 {
        self.saved.cursor
    }

    pub(super) fn needs_rebuild(&self) -> bool {
        self.saved.rebuild
    }

    pub(super) fn request_rebuild(dir: &Path, project: Uuid) -> io::Result<()> {
        let checkpoint = Self {
            path: dir.join(format!("pull-{project}.json")),
            saved: Saved { version: 1, project, cursor: 0, rebuild: true },
        };
        checkpoint.persist(&checkpoint.saved)
    }

    pub(super) fn apply_page(
        &mut self,
        requested_after: u64,
        response: Value,
        mut apply: impl FnMut(u64, Value) -> io::Result<()>,
    ) -> io::Result<Outcome> {
        if requested_after != self.cursor() {
            return Err(invalid("Stale Lode Sync pull response"));
        }
        let Page::Ok {
            changes,
            next_cursor,
            has_more,
        } = serde_json::from_value(response)?
        else {
            return Ok(Outcome::SnapshotRequired);
        };
        // Above the server's floor, no revisions may be missing. Validate the
        // entire page before touching local data, including its advertised end.
        let mut end = self.cursor();
        if changes.len() > 32 || (has_more && changes.is_empty()) {
            return Err(invalid("Invalid Lode Sync pull page size"));
        }
        for change in &changes {
            let revision = counter(change["revision"].as_str().unwrap_or_default())?;
            if revision != end + 1 {
                return Err(invalid("Missing or out-of-order Lode Sync revision"));
            }
            end = revision;
        }
        if counter(&next_cursor)? != end {
            return Err(invalid("Lode Sync cursor does not match the applied page"));
        }
        for (i, change) in changes.into_iter().enumerate() {
            apply(requested_after + i as u64 + 1, change)?;
        }
        self.save_cursor(end)?;
        Ok(Outcome::Applied { has_more })
    }

    // Call after pull returns SnapshotRequired. If the watermark expires while
    // scanning, return SnapshotRequired again so the worker can retry with backoff.
    // The scan is live: apply each row against the local item revision, and resume
    // pull at the *first page's watermark*, not the largest staged revision.
    // Absence from the scan is not permission to delete a local file or mutation.
    pub(super) async fn recover_snapshot(
        &mut self,
        api: &Api,
        session: &Session,
        before_page: impl Fn() -> io::Result<()>,
        apply: impl FnMut(Value) -> io::Result<()>,
    ) -> io::Result<Outcome> {
        let dir = self
            .path
            .parent()
            .expect("checkpoint has a parent directory");
        fs::create_dir_all(dir)?;
        match Snapshot::fetch(api, session, self.saved.project, self.cursor(), tempfile::tempfile_in(dir)?, before_page).await? {
            Some(scan) => scan.commit(self, apply),
            None => Ok(Outcome::SnapshotRequired),
        }
    }

    fn save_cursor(&mut self, cursor: u64) -> io::Result<()> {
        if cursor == self.cursor() && !self.saved.rebuild {
            return Ok(());
        }
        let saved = Saved {
            cursor,
            rebuild: false,
            ..self.saved
        };
        self.persist(&saved)?;
        self.saved = saved;
        Ok(())
    }

    fn persist(&self, saved: &Saved) -> io::Result<()> {
        let dir = self
            .path
            .parent()
            .expect("checkpoint has a parent directory");
        fs::create_dir_all(dir)?;
        let mut temp = tempfile::NamedTempFile::new_in(dir)?;
        serde_json::to_writer(&mut temp, &saved)?;
        temp.as_file().sync_all()?;
        temp.persist(&self.path)?;
        Ok(())
    }
}

#[derive(Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
enum SnapshotPage {
    Ok {
        items: Vec<Value>,
        watermark: String,
        next_item: Option<Uuid>,
        has_more: bool,
    },
    SnapshotRequired,
}

#[derive(Debug, Eq, PartialEq)]
enum SnapshotProgress {
    More,
    Complete,
    Expired,
}

// Spool opaque rows to a private temporary file so even a large project doesn't
// have to fit in memory. The spool is disposable; a crash restarts the scan.
struct Snapshot {
    rows: fs::File,
    watermark: Option<u64>,
    after_item: Option<Uuid>,
    complete: bool,
}

impl Snapshot {
    fn new(rows: fs::File) -> Self {
        Self {
            rows,
            watermark: None,
            after_item: None,
            complete: false,
        }
    }

    async fn fetch(
        api: &Api,
        session: &Session,
        project: Uuid,
        cursor: u64,
        rows: fs::File,
        before_page: impl Fn() -> io::Result<()>,
    ) -> io::Result<Option<Self>> {
        let mut scan = Self::new(rows);
        loop {
            before_page()?;
            let response = api
                .post("rest/v1/rpc/lode_sync_snapshot", Some(&session.access), scan.request(project))
                .await
                .map_err(io::Error::other)?;
            match scan.stage_page(response, cursor)? {
                SnapshotProgress::More => continue,
                SnapshotProgress::Expired => return Ok(None),
                SnapshotProgress::Complete => return Ok(Some(scan)),
            }
        }
    }

    fn request(&self, project: Uuid) -> Value {
        json!({
            "p_project_id": project,
            "p_watermark": self.watermark.map(|value| value.to_string()),
            "p_after_item": self.after_item,
        })
    }

    fn stage_page(&mut self, response: Value, cursor: u64) -> io::Result<SnapshotProgress> {
        let SnapshotPage::Ok {
            items,
            watermark,
            next_item,
            has_more,
        } = serde_json::from_value(response)?
        else {
            return Ok(SnapshotProgress::Expired);
        };
        let watermark = counter(&watermark)?;
        if self.complete || watermark < cursor || self.watermark.is_some_and(|v| v != watermark) {
            return Err(invalid("Invalid Lode Sync snapshot watermark"));
        }
        if items.len() > 32 || (has_more && items.is_empty()) {
            return Err(invalid("Invalid Lode Sync snapshot page size"));
        }
        let mut last = self.after_item;
        for item in &items {
            let id: Uuid = serde_json::from_value(item["item_id"].clone())?;
            if last.is_some_and(|previous| previous >= id)
                || counter(item["revision"].as_str().unwrap_or_default())? == 0
                || !matches!(item.get("ciphertext"), Some(Value::Null))
                    && item["ciphertext"].as_str().is_none_or(str::is_empty)
            {
                return Err(invalid("Invalid Lode Sync snapshot item"));
            }
            last = Some(id);
        }
        if next_item != if has_more { last } else { None } {
            return Err(invalid("Invalid Lode Sync snapshot continuation"));
        }
        for item in items {
            serde_json::to_writer(&mut self.rows, &item)?;
            self.rows.write_all(b"\n")?;
        }
        self.watermark = Some(watermark);
        self.after_item = next_item;
        self.complete = !has_more;
        Ok(if has_more {
            SnapshotProgress::More
        } else {
            SnapshotProgress::Complete
        })
    }

    fn commit(
        self,
        checkpoint: &mut Checkpoint,
        apply: impl FnMut(Value) -> io::Result<()>,
    ) -> io::Result<Outcome> {
        let watermark = self
            .watermark
            .filter(|&w| self.complete && w >= checkpoint.cursor())
            .ok_or_else(|| invalid("Incomplete or stale Lode Sync snapshot"))?;
        self.visit(apply)?;
        checkpoint.save_cursor(watermark)?;
        // Always check pull once more. Rows committed during the live scan may
        // already be included; skip only revisions the durable index already
        // contains or supersedes for the same item.
        Ok(Outcome::Applied { has_more: true })
    }

    fn visit(mut self, mut visit: impl FnMut(Value) -> io::Result<()>) -> io::Result<()> {
        self.rows.rewind()?;
        for row in serde_json::Deserializer::from_reader(BufReader::new(self.rows)).into_iter() {
            visit(row?)?;
        }
        Ok(())
    }
}

#[cfg(desktop)]
pub(super) async fn read_snapshot(
    api: &Api,
    session: &Session,
    project: Uuid,
    visit: impl FnMut(Value) -> io::Result<()>,
) -> io::Result<u64> {
    let scan = Snapshot::fetch(api, session, project, 0, tempfile::tempfile()?, || Ok(())).await?
        .ok_or_else(|| invalid("The cloud project changed during the preview. Try again."))?;
    let watermark = scan.watermark.expect("a complete scan has a watermark");
    scan.visit(visit)?;
    Ok(watermark)
}

#[cfg(desktop)]
pub(super) async fn snapshot_watermark(api: &Api, session: &Session, project: Uuid) -> io::Result<u64> {
    let page = api
        .post("rest/v1/rpc/lode_sync_snapshot", Some(&session.access), json!({"p_project_id": project, "p_limit": 1}))
        .await
        .map_err(|err| io::Error::other(err.message()))?;
    match page {
        SnapshotPage::Ok { watermark, .. } => counter(&watermark),
        SnapshotPage::SnapshotRequired => Err(invalid("The cloud project changed during the preview. Try again.")),
    }
}

pub(super) fn counter(value: &str) -> io::Result<u64> {
    value
        .parse::<u64>()
        .ok()
        .filter(|number| *number <= i64::MAX as u64 && value == number.to_string())
        .ok_or_else(|| invalid("Invalid Lode Sync cursor or revision"))
}

fn invalid(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

#[derive(Deserialize)]
struct IndexItem {
    item_id: Uuid,
    revision: String,
}

#[derive(Deserialize)]
struct IndexPage {
    items: Vec<IndexItem>,
    next_item: Option<Uuid>,
    has_more: bool,
}

impl IndexPage {
    fn compare(
        &self,
        after: Option<Uuid>,
        local: &mut BTreeMap<Uuid, u64>,
    ) -> io::Result<Vec<(Uuid, u64)>> {
        if self.items.len() > 256 || (self.has_more && self.items.len() != 256) {
            return Err(invalid("Invalid Lode Sync verification page size"));
        }
        let mut last = after;
        let mut stale = Vec::new();
        for item in &self.items {
            let revision = counter(&item.revision)?;
            if revision == 0 || last.is_some_and(|id| id >= item.item_id) {
                return Err(invalid("Invalid Lode Sync verification item"));
            }
            last = Some(item.item_id);
            if local.remove(&item.item_id).unwrap_or(0) < revision {
                stale.push((item.item_id, revision));
            }
        }
        if self.next_item != if self.has_more { last } else { None } {
            return Err(invalid("Invalid Lode Sync verification continuation"));
        }
        Ok(stale)
    }
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Verification {
    checked: usize,
    fetched: usize,
    local_only: usize,
}

// This is a live scan. It never writes the pull checkpoint: normal pull still
// processes concurrent changes and retries any rows staged by the applier.
pub(super) async fn verify(
    api: &Api,
    session: &Session,
    project: Uuid,
    mut local: BTreeMap<Uuid, u64>,
    check_active: impl Fn() -> io::Result<()>,
    mut apply: impl FnMut(Value) -> io::Result<()>,
) -> io::Result<Verification> {
    let mut result = Verification::default();
    let mut after = None;
    loop {
        check_active()?;
        let page: IndexPage = api.post("rest/v1/rpc/lode_sync_verify_index", Some(&session.access),
            json!({"p_project_id": project, "p_after_item": after})).await.map_err(io::Error::other)?;
        let stale = page.compare(after, &mut local)?;
        result.checked += page.items.len();
        for batch in stale.chunks(16) {
            check_active()?;
            let ids: Vec<_> = batch.iter().map(|(id, _)| id).collect();
            let rows: Vec<Value> = api.post("rest/v1/rpc/lode_sync_verify_records", Some(&session.access),
                json!({"p_project_id": project, "p_items": ids})).await.map_err(io::Error::other)?;
            if rows.len() != batch.len() {
                return Err(invalid("The cloud index changed during verification. Try again."));
            }
            for (row, &(id, revision)) in rows.iter().zip(batch) {
                if row["item_id"] != json!(id)
                    || counter(row["revision"].as_str().unwrap_or_default())? < revision
                {
                    return Err(invalid("Invalid Lode Sync verification record"));
                }
            }
            for row in rows {
                check_active()?;
                apply(row)?;
                result.fetched += 1;
            }
        }
        after = page.next_item;
        if after.is_none() {
            result.local_only = local.len();
            return Ok(result);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn verification_only_fetches_newer_or_missing_records_and_leaves_unlisted_ids() {
        let id = Uuid::from_u128;
        let mut local = BTreeMap::from([(id(1), 4), (id(2), 7), (id(3), 3), (id(5), 6)]);
        let page: IndexPage = serde_json::from_value(json!({
            "items": [
                {"item_id": id(1), "revision": "4"},
                {"item_id": id(2), "revision": "6"},
                {"item_id": id(3), "revision": "8"},
                {"item_id": id(4), "revision": "9"},
            ],
            "next_item": null,
            "has_more": false
        })).unwrap();
        assert_eq!(page.compare(None, &mut local).unwrap(), [(id(3), 8), (id(4), 9)]);
        assert_eq!(local, BTreeMap::from([(id(5), 6)]));
        assert!(page.compare(Some(id(1)), &mut local).is_err());
    }

    fn page(revisions: &[&str], next: &str, more: bool) -> Value {
        json!({
            "status": "ok", "next_cursor": next, "has_more": more,
            "changes": revisions.iter().map(|rev| json!({"revision": rev})).collect::<Vec<_>>()
        })
    }

    #[test]
    fn failed_apply_replays_from_last_durable_cursor() {
        let dir = tempfile::tempdir().unwrap();
        let id = Uuid::new_v4();
        let mut checkpoint = Checkpoint::open(dir.path(), id).unwrap();
        checkpoint
            .apply_page(0, page(&["1"], "1", true), |_, _| Ok(()))
            .unwrap();
        let reply = page(&["2", "3"], "3", false);
        let mut attempts = vec![];
        assert!(checkpoint
            .apply_page(1, reply.clone(), |revision, _| {
                attempts.push(revision);
                if revision == 3 {
                    Err(io::Error::other("simulated disk failure"))
                } else {
                    Ok(())
                }
            })
            .is_err());
        assert_eq!(checkpoint.cursor(), 1);

        let mut reopened = Checkpoint::open(dir.path(), id).unwrap();
        assert_eq!(reopened.cursor(), 1);
        reopened
            .apply_page(1, reply, |revision, _| {
                attempts.push(revision);
                Ok(())
            })
            .unwrap();
        assert_eq!(attempts, [2, 3, 2, 3]);
        assert_eq!(Checkpoint::open(dir.path(), id).unwrap().cursor(), 3);
    }

    #[test]
    fn failed_checkpoint_write_leaves_cursor_unchanged() {
        let dir = tempfile::tempdir().unwrap();
        let id = Uuid::new_v4();
        let state_dir = dir.path().join("binding");
        let mut checkpoint = Checkpoint::open(&state_dir, id).unwrap();
        // Simulate a failure creating the private directory after the file save.
        fs::write(&state_dir, b"not a directory").unwrap();
        let mut applied = false;
        assert!(checkpoint
            .apply_page(0, page(&["1"], "1", false), |_, _| {
                applied = true;
                Ok(())
            })
            .is_err());
        assert!(applied);
        assert_eq!(checkpoint.cursor(), 0);
        fs::remove_file(&state_dir).unwrap();
        assert_eq!(Checkpoint::open(&state_dir, id).unwrap().cursor(), 0);
    }

    #[test]
    fn rejects_invalid_pages_without_applying_any_rows() {
        let dir = tempfile::tempdir().unwrap();
        let mut checkpoint = Checkpoint::open(dir.path(), Uuid::new_v4()).unwrap();
        for response in [
            page(&["1", "3"], "3", false),
            page(&["1"], "2", false),
            page(&[], "0", true),
        ] {
            assert!(checkpoint
                .apply_page(0, response, |_, _| panic!("invalid page applied"))
                .is_err());
        }
        assert!(checkpoint
            .apply_page(1, page(&["2"], "2", false), |_, _| panic!(
                "stale page applied"
            ))
            .is_err());
        assert_eq!(
            checkpoint
                .apply_page(0, json!({"status": "snapshot_required"}), |_, _| panic!(
                    "snapshot applied"
                ))
                .unwrap(),
            Outcome::SnapshotRequired,
        );
        assert_eq!(checkpoint.cursor(), 0);
        assert!(!checkpoint.path.exists());
    }

    fn snapshot(items: &[(Uuid, &str)], watermark: &str, next: Option<Uuid>) -> Value {
        json!({
            "status": "ok", "watermark": watermark, "next_item": next, "has_more": next.is_some(),
            "items": items.iter().map(|(id, rev)| json!({
                "item_id": id, "revision": rev, "ciphertext": "opaque"
            })).collect::<Vec<_>>()
        })
    }

    #[test]
    fn snapshot_stages_pages_and_resumes_at_first_watermark() {
        let dir = tempfile::tempdir().unwrap();
        let project = Uuid::new_v4();
        let first = Uuid::from_u128(1);
        let second = Uuid::from_u128(2);
        let mut checkpoint = Checkpoint::open(dir.path(), project).unwrap();
        let make_scan = || {
            let mut scan = Snapshot::new(tempfile::tempfile_in(dir.path()).unwrap());
            assert_eq!(
                scan.request(project),
                json!({
                    "p_project_id": project, "p_watermark": null, "p_after_item": null
                })
            );
            assert_eq!(
                scan.stage_page(snapshot(&[(first, "3")], "4", Some(first)), 0)
                    .unwrap(),
                SnapshotProgress::More
            );
            assert_eq!(
                scan.request(project),
                json!({
                    "p_project_id": project, "p_watermark": "4", "p_after_item": first
                })
            );
            // The live scan may see an item written after the first page.
            assert_eq!(
                scan.stage_page(snapshot(&[(second, "6")], "4", None), 0)
                    .unwrap(),
                SnapshotProgress::Complete
            );
            scan
        };

        assert!(make_scan()
            .commit(&mut checkpoint, |_| Err(io::Error::other(
                "simulated file write failure"
            )))
            .is_err());
        assert_eq!(Checkpoint::open(dir.path(), project).unwrap().cursor(), 0);
        let mut applied = vec![];
        assert_eq!(
            make_scan()
                .commit(&mut checkpoint, |row| {
                    applied.push(row["item_id"].clone());
                    Ok(())
                })
                .unwrap(),
            Outcome::Applied { has_more: true }
        );
        assert_eq!(applied, [json!(first), json!(second)]);

        let mut reopened = Checkpoint::open(dir.path(), project).unwrap();
        assert_eq!(reopened.cursor(), 4);
        reopened
            .apply_page(4, page(&["5", "6"], "6", false), |_, _| Ok(()))
            .unwrap();
        assert_eq!(reopened.cursor(), 6);
    }

    #[test]
    fn rebuild_survives_failure_until_the_snapshot_is_committed() {
        let dir = tempfile::tempdir().unwrap();
        let project = Uuid::new_v4();
        let item = Uuid::new_v4();
        Checkpoint::request_rebuild(dir.path(), project).unwrap();
        let mut checkpoint = Checkpoint::open(dir.path(), project).unwrap();
        assert!(checkpoint.needs_rebuild());
        let snapshot_at_four = || {
            let mut scan = Snapshot::new(tempfile::tempfile_in(dir.path()).unwrap());
            scan.stage_page(snapshot(&[(item, "3")], "4", None), 0).unwrap();
            scan
        };
        assert!(snapshot_at_four().commit(&mut checkpoint, |_| Err(invalid("interrupted"))).is_err());
        let mut checkpoint = Checkpoint::open(dir.path(), project).unwrap();
        assert!(checkpoint.needs_rebuild());
        snapshot_at_four().commit(&mut checkpoint, |_| Ok(())).unwrap();
        let checkpoint = Checkpoint::open(dir.path(), project).unwrap();
        assert!(!checkpoint.needs_rebuild());
        assert_eq!(checkpoint.cursor(), 4);
    }

    #[test]
    fn snapshot_expiry_or_invalid_continuation_cannot_advance_the_cursor() {
        let dir = tempfile::tempdir().unwrap();
        let project = Uuid::new_v4();
        let mut checkpoint = Checkpoint::open(dir.path(), project).unwrap();
        checkpoint
            .apply_page(0, page(&["1"], "1", false), |_, _| Ok(()))
            .unwrap();
        let first = Uuid::from_u128(1);
        let second = Uuid::from_u128(2);
        let mut scan = Snapshot::new(tempfile::tempfile_in(dir.path()).unwrap());
        assert!(scan.stage_page(snapshot(&[], "0", None), 1).is_err());
        assert!(scan
            .stage_page(snapshot(&[(first, "2")], "3", Some(second)), 1)
            .is_err());
        scan.stage_page(snapshot(&[(first, "2")], "3", Some(first)), 1)
            .unwrap();
        assert!(scan
            .stage_page(snapshot(&[(first, "2")], "3", None), 1)
            .is_err());
        assert!(scan
            .stage_page(snapshot(&[(second, "3")], "4", None), 1)
            .is_err());
        assert_eq!(
            scan.stage_page(json!({"status": "snapshot_required"}), 1)
                .unwrap(),
            SnapshotProgress::Expired
        );
        assert!(scan
            .commit(&mut checkpoint, |_| panic!("incomplete snapshot applied"))
            .is_err());
        assert_eq!(Checkpoint::open(dir.path(), project).unwrap().cursor(), 1);
    }
}
