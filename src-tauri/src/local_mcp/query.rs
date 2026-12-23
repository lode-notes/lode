use super::{
    index::{in_folder, Note, Snapshot},
    retrieval::citation,
    tasks::{date, IndexedTask, TaskStatus},
    vault::{note_revision, Vault, LIST_DEFAULT, LIST_MAX},
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

#[derive(Deserialize, Serialize)]
struct Cursor {
    snapshot: Uuid,
    filter: String,
    path: String,
    line: usize,
    until: Option<String>,
}

struct Page {
    cursor: Cursor,
    limit: usize,
    rows: Vec<Value>,
    more: bool,
}

impl Page {
    fn new(
        snapshot: &Snapshot,
        scope: Value,
        cursor: Option<&str>,
        limit: Option<usize>,
    ) -> Result<Self, &'static str> {
        let limit = limit.unwrap_or(LIST_DEFAULT);
        if !(1..=LIST_MAX).contains(&limit) {
            return Err("Set the page limit between 1 and 100.");
        }
        let filter = note_revision(&scope.to_string());
        let cursor = if let Some(cursor) = cursor {
            let invalid = "Use nextCursor with the same tool and filters.";
            if cursor.len() > 4096 {
                return Err(invalid);
            }
            let data = URL_SAFE_NO_PAD.decode(cursor).map_err(|_| invalid)?;
            let cursor: Cursor = serde_json::from_slice(&data).map_err(|_| invalid)?;
            if cursor.filter != filter {
                return Err(invalid);
            }
            if cursor.snapshot != snapshot.id {
                return Err("Shared notes changed during pagination. Restart at the first page.");
            }
            cursor
        } else {
            Cursor {
                snapshot: snapshot.id,
                filter,
                path: String::new(),
                line: 0,
                until: None,
            }
        };
        Ok(Self {
            cursor,
            limit,
            rows: Vec::new(),
            more: false,
        })
    }

    fn after(&self, path: &str, line: usize) -> bool {
        (path, line) > (self.cursor.path.as_str(), self.cursor.line)
    }

    fn push(&mut self, path: &str, line: usize, row: impl FnOnce() -> Value) -> bool {
        if self.rows.len() == self.limit {
            self.more = true;
            return false;
        }
        self.rows.push(row());
        self.cursor.path = path.to_owned();
        self.cursor.line = line;
        true
    }

    fn result(self, key: &str, incomplete: bool) -> Value {
        let next = self
            .more
            .then(|| URL_SAFE_NO_PAD.encode(serde_json::to_vec(&self.cursor).unwrap()));
        json!({key:self.rows,"nextCursor":next,"incomplete":incomplete,"truncated":self.more || incomplete})
    }
}

fn property<'a>(note: &'a Note, name: &str) -> Option<&'a Value> {
    note.fields.get(name).or_else(|| {
        note.fields
            .iter()
            .find_map(|(key, value)| key.eq_ignore_ascii_case(name).then_some(value))
    })
}

fn normalized(text: &str) -> String {
    let text = text.trim();
    text.strip_prefix("[[")
        .and_then(|text| text.strip_suffix("]]"))
        .unwrap_or(text)
        .split('|')
        .next()
        .unwrap_or_default()
        .trim()
        .to_lowercase()
}

fn matches_value(value: &Value, needle: &str) -> bool {
    match value {
        Value::String(value) => normalized(value) == needle,
        Value::Array(values) => values.iter().any(|value| matches_value(value, needle)),
        Value::Bool(_) | Value::Number(_) => value.to_string() == needle,
        _ => false,
    }
}

fn matches_field(note: &Note, name: &str, inline: Option<&str>, filter: Option<&str>) -> bool {
    filter.is_none_or(|filter| {
        inline.map_or_else(
            || property(note, name).is_some_and(|value| matches_value(value, filter)),
            |inline| normalized(inline) == filter,
        )
    })
}

fn validate_filters(filters: &[Option<&str>]) -> Result<(), &'static str> {
    if filters
        .iter()
        .flatten()
        .any(|value| value.trim().is_empty() || value.len() > 512)
    {
        return Err("Use nonempty filters of up to 512 UTF-8 bytes.");
    }
    Ok(())
}

fn optional_date(value: Option<&str>) -> Result<Option<NaiveDate>, &'static str> {
    value
        .map(|value| date(value).ok_or("Enter dates as YYYY-MM-DD."))
        .transpose()
}

struct DateRange {
    from: Option<NaiveDate>,
    to: Option<NaiveDate>,
}

impl DateRange {
    fn new(from: Option<&str>, to: Option<&str>) -> Result<Self, &'static str> {
        let (from, to) = (optional_date(from)?, optional_date(to)?);
        if from.zip(to).is_some_and(|(from, to)| from > to) {
            return Err("The start date must be on or before the end date.");
        }
        Ok(Self { from, to })
    }

    fn matches(&self, value: Option<NaiveDate>) -> bool {
        (self.from.is_none() && self.to.is_none())
            || value.is_some_and(|value| {
                self.from.is_none_or(|from| value >= from) && self.to.is_none_or(|to| value <= to)
            })
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Properties {
    folder: Option<String>,
    owner: Option<String>,
    project: Option<String>,
    status: Option<String>,
    property: Option<String>,
    value: Option<String>,
    date_field: Option<String>,
    date_from: Option<String>,
    date_to: Option<String>,
    cursor: Option<String>,
    limit: Option<usize>,
}

impl Properties {
    pub fn run(self, vault: &Vault) -> Result<String, &'static str> {
        let folder = self.folder.as_deref();
        validate_filters(&[
            self.owner.as_deref(),
            self.project.as_deref(),
            self.status.as_deref(),
            self.property.as_deref(),
            self.value.as_deref(),
            self.date_field.as_deref(),
        ])?;
        if self.value.is_some() && self.property.is_none() {
            return Err("Set property when filtering by its value.");
        }
        let dates = DateRange::new(self.date_from.as_deref(), self.date_to.as_deref())?;
        let (owner, project, status, value) = (
            self.owner.as_deref().map(normalized),
            self.project.as_deref().map(normalized),
            self.status.as_deref().map(normalized),
            self.value.as_deref().map(normalized),
        );
        let date_field = self.date_field.as_deref().unwrap_or("date");
        let snapshot = vault.index.snapshot(vault, folder)?;
        let mut page = Page::new(
            &snapshot,
            json!([
                "properties",
                folder,
                owner,
                project,
                status,
                self.property,
                value,
                date_field,
                self.date_from,
                self.date_to
            ]),
            self.cursor.as_deref(),
            self.limit,
        )?;
        for (path, note) in &snapshot.notes {
            if !page.after(path, 0)
                || !in_folder(path, folder)
                || note.fields.is_empty()
                || !matches_field(note, "owner", None, owner.as_deref())
                || !matches_field(note, "project", None, project.as_deref())
                || !matches_field(note, "status", None, status.as_deref())
                || self.property.as_deref().is_some_and(|key| {
                    property(note, key).is_none_or(|property| {
                        value
                            .as_deref()
                            .is_some_and(|value| !matches_value(property, value))
                    })
                })
                || !dates.matches(
                    property(note, date_field)
                        .and_then(Value::as_str)
                        .and_then(date),
                )
                || !vault.note_is_current(path, &note.stamp)
            {
                continue;
            }
            if !page.push(path, 0, || {
                json!({"path":path,"properties":note.fields,
                "revision":note.revision,"citation":citation(vault, path, &note.headings, 1, 1)})
            }) {
                break;
            }
        }
        Ok(page.result("notes", snapshot.incomplete).to_string())
    }
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum TaskDate {
    Due,
    Scheduled,
    Start,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Tasks {
    folder: Option<String>,
    status: Option<TaskStatus>,
    contains: Option<String>,
    owner: Option<String>,
    project: Option<String>,
    due_by: Option<String>,
    date_field: Option<TaskDate>,
    date_from: Option<String>,
    date_to: Option<String>,
    cursor: Option<String>,
    limit: Option<usize>,
}

fn task_row(vault: &Vault, path: &str, note: &Note, task: &IndexedTask) -> Value {
    json!({"path":path,"line":task.line,"revision":note.revision,"done":task.done,
        "text":note.source[task.text.clone()].chars().take(500).collect::<String>(),
        "owner":task.owner.as_ref().map(|value| json!(value)).or_else(|| property(note, "owner").cloned()),
        "project":task.project.as_ref().map(|value| json!(value)).or_else(|| property(note, "project").cloned()),
        "due":task.due.map(|date| date.to_string()),"scheduled":task.scheduled.map(|date| date.to_string()),
        "start":task.start.map(|date| date.to_string()),"citation":citation(vault, path, &note.headings, task.line, task.line)})
}

impl Tasks {
    pub fn run(self, vault: &Vault) -> Result<String, &'static str> {
        let folder = self.folder.as_deref();
        validate_filters(&[self.owner.as_deref(), self.project.as_deref()])?;
        if self.contains.as_ref().is_some_and(|text| text.len() > 512) {
            return Err("Use a task text filter of up to 512 UTF-8 bytes.");
        }
        let status = self.status.unwrap_or(TaskStatus::Open);
        let date_field = self.date_field.unwrap_or(TaskDate::Due);
        let due_by = optional_date(self.due_by.as_deref())?;
        let dates = DateRange::new(self.date_from.as_deref(), self.date_to.as_deref())?;
        let contains = self.contains.as_deref().map(str::to_lowercase);
        let (owner, project) = (
            self.owner.as_deref().map(normalized),
            self.project.as_deref().map(normalized),
        );
        let snapshot = vault.index.snapshot(vault, folder)?;
        let mut page = Page::new(
            &snapshot,
            json!([
                "tasks",
                folder,
                status,
                contains,
                owner,
                project,
                self.due_by,
                date_field,
                self.date_from,
                self.date_to
            ]),
            self.cursor.as_deref(),
            self.limit,
        )?;
        'notes: for (path, note) in &snapshot.notes {
            if !in_folder(path, folder) || path < &page.cursor.path {
                continue;
            }
            let mut current = None;
            for task in &note.tasks {
                let when = match date_field {
                    TaskDate::Due => task.due,
                    TaskDate::Scheduled => task.scheduled,
                    TaskDate::Start => task.start,
                };
                if !page.after(path, task.line)
                    || (status != TaskStatus::All && (status == TaskStatus::Done) != task.done)
                    || due_by.is_some_and(|through| task.due.is_none_or(|date| date > through))
                    || !dates.matches(when)
                    || !matches_field(note, "owner", task.owner.as_deref(), owner.as_deref())
                    || !matches_field(note, "project", task.project.as_deref(), project.as_deref())
                    || contains.as_ref().is_some_and(|value| {
                        !note.source[task.text.clone()]
                            .to_lowercase()
                            .contains(value)
                    })
                {
                    continue;
                }
                if !*current.get_or_insert_with(|| vault.note_is_current(path, &note.stamp)) {
                    break;
                }
                if !page.push(path, task.line, || task_row(vault, path, note, task)) {
                    break 'notes;
                }
            }
        }
        Ok(page.result("tasks", snapshot.incomplete).to_string())
    }
}

#[derive(Clone, Copy, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
enum ChangeKind {
    Note,
    Decision,
    Commitment,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Changes {
    since: String,
    folder: Option<String>,
    kind: Option<ChangeKind>,
    cursor: Option<String>,
    limit: Option<usize>,
}

fn review_heading(title: &str, kind: &str) -> bool {
    let plural = format!("{kind}s");
    title
        .split(|ch: char| !ch.is_alphanumeric())
        .any(|word| word.eq_ignore_ascii_case(kind) || word.eq_ignore_ascii_case(&plural))
}

fn review_kind(note: &Note, kind: &str) -> bool {
    ["kind", "type", "tags"]
        .iter()
        .any(|name| property(note, name).is_some_and(|value| matches_value(value, kind)))
        || note.tags.contains(kind)
        || note
            .headings
            .iter()
            .any(|heading| review_heading(&heading.title, kind))
}

fn timestamp(value: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value)
        .ok()
        .map(|time| time.with_timezone(&Utc))
        .or_else(|| date(value)?.and_hms_opt(0, 0, 0).map(|time| time.and_utc()))
}

impl Changes {
    pub fn run(self, vault: &Vault) -> Result<String, &'static str> {
        let since = timestamp(&self.since)
            .ok_or("Enter since as an RFC 3339 timestamp or YYYY-MM-DD (UTC).")?;
        let folder = self.folder.as_deref();
        let (snapshot, indexed_at) = vault.index.snapshot_at(vault, folder)?;
        let mut page = Page::new(
            &snapshot,
            json!(["changes", since.to_rfc3339(), folder, self.kind]),
            self.cursor.as_deref(),
            self.limit,
        )?;
        let until = match &page.cursor.until {
            Some(until) => timestamp(until)
                .filter(|until| {
                    *until >= since && *until <= DateTime::<Utc>::from(indexed_at).max(since)
                })
                .ok_or("Use nextCursor with the same change window.")?,
            None => DateTime::<Utc>::from(indexed_at).max(since),
        };
        let checkpoint = until.to_rfc3339();
        page.cursor.until = Some(checkpoint.clone());
        for (path, note) in &snapshot.notes {
            let Some(updated) = note.stamp.modified.map(DateTime::<Utc>::from) else {
                continue;
            };
            if updated <= since
                || updated > until
                || !page.after(path, 0)
                || !in_folder(path, folder)
            {
                continue;
            }
            let decision = review_kind(note, "decision");
            let commitment = !note.tasks.is_empty() || review_kind(note, "commitment");
            if self.kind == Some(ChangeKind::Decision) && !decision
                || self.kind == Some(ChangeKind::Commitment) && !commitment
                || !vault.note_is_current(path, &note.stamp)
            {
                continue;
            }
            if !page.push(path, 0, || {
                let mut kinds = vec!["note"];
                if decision { kinds.push("decision"); }
                if commitment { kinds.push("commitment"); }
                let sections: Vec<_> = note.headings.iter().filter(|heading| {
                    review_heading(&heading.title, "decision") || review_heading(&heading.title, "commitment")
                }).take(12).map(|heading| citation(vault, path, &note.headings, heading.line, heading.line)).collect();
                let tasks: Vec<_> = note.tasks.iter().take(12).map(|task| task_row(vault, path, note, task)).collect();
                let line = note.headings.first().map_or(1, |heading| heading.line);
                json!({"path":path,"revision":note.revision,"updatedAt":updated.to_rfc3339(),"kinds":kinds,
                    "citation":citation(vault, path, &note.headings, line, line),"sections":sections,
                    "tasks":tasks,"taskCount":note.tasks.len()})
            }) { break; }
        }
        let mut result = page.result("changes", snapshot.incomplete);
        result["checkpoint"] = json!(checkpoint);
        Ok(result.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, time::SystemTime};

    fn run<T: serde::de::DeserializeOwned>(
        args: Value,
        query: impl FnOnce(T) -> Result<String, &'static str>,
    ) -> Value {
        let result = query(serde_json::from_value(args).unwrap()).unwrap();
        serde_json::from_str(&result).unwrap()
    }

    #[test]
    fn local_mcp_query_filters_properties_and_paginates_tasks_with_inherited_fields() {
        let temp = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(temp.path()).unwrap();
        fs::create_dir(root.join("Shared")).unwrap();
        let source = "---\nowner:\n  - '[[Ada]]'\nproject: Alpha\nstatus: active\ndate: 2026-12-20\npoints: 3\n---\n# Plan\n- [ ] First ⏳ 2026-12-22\n- [ ] Second ⏳ 2026-12-23\n- [x] Closed ⏳ 2026-12-23\n- [ ] Another owner [owner:: Bea] ⏳ 2026-12-23\n";
        fs::write(root.join("Shared/A.md"), source).unwrap();
        fs::write(
            root.join("Shared/B.md"),
            "owner:: Bea\nproject:: Alpha\nstatus:: active\n",
        )
        .unwrap();
        fs::write(root.join("Private.md"), source).unwrap();
        let vault = Vault::open(&root, "Shared".into()).unwrap();
        let results = run(
            json!({"owner":"ada","project":"alpha","status":"active","date_from":"2026-12-20","property":"points","value":"3"}),
            |query: Properties| query.run(&vault),
        );
        assert_eq!(results["notes"].as_array().unwrap().len(), 1);
        assert_eq!(results["notes"][0]["properties"]["points"], 3);
        assert_eq!(results["notes"][0]["path"], "Shared/A.md");
        let inline = run(
            json!({"owner":"bea","project":"alpha"}),
            |query: Properties| query.run(&vault),
        );
        assert_eq!(inline["notes"][0]["properties"]["status"], "active");
        let mut args = json!({"owner":"Ada","project":"Alpha","date_field":"scheduled","date_from":"2026-12-22","date_to":"2026-12-23","limit":1});
        let first = run(args.clone(), |query: Tasks| query.run(&vault));
        assert_eq!(first["tasks"][0]["line"], 10);
        assert_eq!(first["tasks"][0]["citation"]["heading"], "Plan");
        args["cursor"] = first["nextCursor"].clone();
        let second = run(args.clone(), |query: Tasks| query.run(&vault));
        assert_eq!(second["tasks"][0]["line"], 11);
        assert!(second["nextCursor"].is_null());
        args["owner"] = json!("Bea");
        assert!(serde_json::from_value::<Tasks>(args)
            .unwrap()
            .run(&vault)
            .is_err());
    }

    #[test]
    fn local_mcp_query_changes_reuse_the_window_until_the_checkpoint() {
        let temp = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(temp.path()).unwrap();
        for (path, content, updated) in [
            ("A.md", "# Decisions\nUse a local index.", "2026-01-02"),
            ("B.md", "# Work\n- [ ] Follow up", "2026-01-03"),
            ("Old.md", "# Old notes", "2025-12-30"),
        ] {
            fs::write(root.join(path), content).unwrap();
            fs::File::options()
                .write(true)
                .open(root.join(path))
                .unwrap()
                .set_modified(SystemTime::from(timestamp(updated).unwrap()))
                .unwrap();
        }
        let vault = Vault::open(&root, String::new()).unwrap();
        let first = run(json!({"since":"2026-01-01","limit":1}), |query: Changes| {
            query.run(&vault)
        });
        assert_eq!(first["changes"][0]["kinds"], json!(["note", "decision"]));
        assert_eq!(first["changes"][0]["sections"][0]["url"], "A.md#decisions");
        let second = run(
            json!({"since":"2026-01-01","cursor":first["nextCursor"]}),
            |query: Changes| query.run(&vault),
        );
        assert_eq!(second["changes"][0]["kinds"], json!(["note", "commitment"]));
        assert_eq!(second["changes"][0]["tasks"][0]["text"], "Follow up");
        assert_eq!(first["checkpoint"], second["checkpoint"]);
        assert!(second["nextCursor"].is_null());
        let after = run(json!({"since":second["checkpoint"]}), |query: Changes| {
            query.run(&vault)
        });
        assert_eq!(after["changes"], json!([]));
    }
}
