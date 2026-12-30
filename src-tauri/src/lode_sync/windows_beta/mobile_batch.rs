use super::super::record::path_key;
use super::*;
use std::collections::BTreeMap;

const LIMIT: usize = 4 * 1024 * 1024;
const DEPTH: usize = 8;
const HISTORY_LIMIT: usize = 8 * 1024 * 1024;

#[derive(Deserialize)]
pub(crate) struct BatchInput {
    pub item: Uuid,
    pub path: String,
    pub previous: String,
    pub destination: Option<String>,
    pub markdown: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn change(item: Uuid, path: &str, previous: &str, after: Option<(&str, &str)>) -> BatchInput {
        BatchInput {
            item,
            path: path.into(),
            previous: previous.into(),
            destination: after.map(|(path, _)| path.into()),
            markdown: after.map(|(_, text)| text.into()),
        }
    }

    #[test]
    fn encrypted_batch_undo_restores_deleted_notes_and_rejects_later_edits() {
        let dir = tempfile::tempdir().unwrap();
        let key = Zeroizing::new([71; 32]);
        let project = Uuid::new_v4();
        let store = Store::new(dir.path(), project, &key);
        store.initialize().unwrap();
        let first = Uuid::new_v4();
        let second = Uuid::new_v4();
        store
            .create_note(first, "First.md".into(), "original draft".into())
            .unwrap();
        store
            .create_note(second, "Second.md".into(), "other text".into())
            .unwrap();
        assert!(store
            .apply_batch(
                "Move notes".into(),
                vec![
                    change(
                        first,
                        "First.md",
                        "original draft",
                        Some(("Moved.md", "new text"))
                    ),
                    change(second, "Second.md", "stale", None),
                ]
            )
            .is_err());
        assert_eq!(
            store.note(first, false).unwrap().unwrap().record.path,
            "First.md"
        );
        store
            .apply_batch(
                "Merge notes".into(),
                vec![
                    change(
                        first,
                        "First.md",
                        "original draft",
                        Some(("Moved.md", "new text")),
                    ),
                    change(second, "Second.md", "other text", None),
                ],
            )
            .unwrap();
        assert!(store.note(second, false).unwrap().is_none());
        let recovered = Store::new(dir.path(), project, &key);
        assert!(
            !fs::read_to_string(recovered.batch_dir().join(Uuid::nil().to_string()))
                .unwrap()
                .contains("original draft")
        );
        assert_eq!(
            recovered.undo_batch(false).unwrap().unwrap().moves,
            [("Moved.md".into(), "First.md".into())]
        );
        assert_eq!(
            recovered
                .note(second, false)
                .unwrap()
                .unwrap()
                .record
                .text
                .as_deref(),
            Some("other text")
        );
        assert!(recovered.undo_batch(true).unwrap().is_some());
        let current = recovered.note(first, false).unwrap().unwrap();
        recovered
            .save_edit(
                first,
                current.operation,
                current.record.path,
                "later change".into(),
            )
            .unwrap();
        assert!(recovered.undo_batch(false).is_err());
        assert!(recovered.note(second, false).unwrap().is_none());
    }

    #[test]
    fn interrupted_batch_replays_stable_operation_ids() {
        let dir = tempfile::tempdir().unwrap();
        let key = Zeroizing::new([72; 32]);
        let project = Uuid::new_v4();
        let first = Uuid::new_v4();
        let second = Uuid::new_v4();
        let store = Store::new(dir.path(), project, &key);
        store.initialize().unwrap();
        let note = |path: &str| Record {
            path: path.into(),
            text: Some("fixture".into()),
        };
        let first_edit = Capture::new(Uuid::new_v4(), note("First.md"), 0);
        let second_edit = Capture::new(Uuid::new_v4(), note("Second.md"), 0);
        let operations = (first_edit.operation, second_edit.operation);
        fs::File::create(store.dir.join("batch-pending")).unwrap();
        store
            .write_batch(&Journal {
                pending: vec![(first, first_edit), (second, second_edit)],
                ..Journal::default()
            })
            .unwrap();
        store
            .save_capture(first, &store.read_batch().unwrap().pending[0].1)
            .unwrap();
        let recovered = Store::new(dir.path(), project, &key);
        recovered.resume_batch().unwrap();
        recovered.resume_batch().unwrap();
        assert_eq!(
            recovered.note(first, false).unwrap().unwrap().operation,
            operations.0
        );
        assert_eq!(
            recovered.note(second, false).unwrap().unwrap().operation,
            operations.1
        );
        assert!(!recovered.dir.join("batch-pending").exists());
    }

    #[test]
    fn duplicate_note_paths_can_be_resolved_by_item_and_restored_by_undo() {
        let dir = tempfile::tempdir().unwrap();
        let key = Zeroizing::new([73; 32]);
        let store = Store::new(dir.path(), Uuid::new_v4(), &key);
        store.initialize().unwrap();
        let first = Uuid::new_v4();
        let second = Uuid::new_v4();
        let third = Uuid::new_v4();
        for (item, path) in [
            (first, "Café.md"),
            (second, "Café.md"),
            (third, "Cafe\u{301}.md"),
        ] {
            let record = Record {
                path: path.into(),
                text: Some("same text".into()),
            };
            store
                .save_capture(item, &Capture::new(Uuid::new_v4(), record, 0))
                .unwrap();
        }
        assert!(store
            .apply_batch(
                "Still occupied".into(),
                vec![change(
                    second,
                    "Café.md",
                    "same text",
                    Some(("CAFÉ.md", "same text"))
                ),]
            )
            .is_err());
        store
            .apply_batch(
                "Rename second copy".into(),
                vec![change(
                    second,
                    "Café.md",
                    "same text",
                    Some(("Second.md", "edited second copy")),
                )],
            )
            .unwrap();
        assert_eq!(
            store.note(first, false).unwrap().unwrap().record.path,
            "Café.md"
        );
        assert_eq!(
            store.note(second, false).unwrap().unwrap().record.path,
            "Second.md"
        );
        assert_eq!(
            store.note(third, false).unwrap().unwrap().record.path,
            "Cafe\u{301}.md"
        );
        store.undo_batch(false).unwrap().unwrap();
        assert_eq!(
            store.note(second, false).unwrap().unwrap().record.path,
            "Café.md"
        );
    }
}

#[derive(Deserialize, Serialize)]
struct Step {
    item: Uuid,
    before: Record,
    after: Option<Record>,
}

#[derive(Deserialize, Serialize)]
struct Batch {
    title: String,
    steps: Vec<Step>,
    #[serde(default)]
    path_peers: BTreeMap<String, BTreeSet<Uuid>>,
}

#[derive(Default, Deserialize, Serialize)]
struct Journal {
    undo: Vec<Batch>,
    redo: Vec<Batch>,
    pending: Vec<(Uuid, Capture)>,
    #[serde(default)]
    remove_conflicts: Vec<Uuid>,
    #[serde(default)]
    trash_conflicts: Vec<(Uuid, Capture)>,
}

#[derive(Serialize)]
pub(in crate::lode_sync::windows_beta) struct BatchReport {
    title: String,
    moves: Vec<(String, String)>,
}

impl Batch {
    fn bytes(&self) -> usize {
        self.steps
            .iter()
            .map(|step| {
                step.before.text.as_ref().map_or(0, String::len)
                    + step
                        .after
                        .as_ref()
                        .and_then(|record| record.text.as_ref())
                        .map_or(0, String::len)
            })
            .sum()
    }

    fn report(&self, undo: bool) -> BatchReport {
        let moves = self
            .steps
            .iter()
            .filter_map(|step| {
                let to = &step.after.as_ref()?.path;
                let from = &step.before.path;
                (from != to).then(|| {
                    if undo {
                        (to.clone(), from.clone())
                    } else {
                        (from.clone(), to.clone())
                    }
                })
            })
            .collect();
        BatchReport {
            title: self.title.clone(),
            moves,
        }
    }
}

impl Store<'_> {
    fn batch_dir(&self) -> PathBuf {
        self.dir.join("batch")
    }

    fn read_batch(&self) -> io::Result<Journal> {
        let item = Uuid::nil();
        let Some(saved) = read_json::<String>(&self.batch_dir(), item)? else {
            return Ok(Journal::default());
        };
        let data = STANDARD.decode(saved).map_err(io::Error::other)?;
        let body =
            mobile_queue::decode(self.key, self.project, item, &data).map_err(io::Error::other)?;
        Ok(serde_json::from_slice(&body)?)
    }

    fn write_batch(&self, journal: &Journal) -> io::Result<()> {
        let item = Uuid::nil();
        let body = Zeroizing::new(serde_json::to_vec(journal)?);
        let data =
            mobile_queue::encode(self.key, self.project, item, &body).map_err(io::Error::other)?;
        write_json(&self.batch_dir(), item, &STANDARD.encode(data))
    }

    fn complete_batch(&self, journal: &mut Journal) -> io::Result<()> {
        if journal.pending.is_empty() && journal.remove_conflicts.is_empty() && journal.trash_conflicts.is_empty() {
            return Ok(());
        }
        for (item, capture) in &journal.trash_conflicts {
            self.write_capture(&self.trash_dir(), *item, capture)?;
        }
        for (item, capture) in &journal.pending {
            self.save_capture(*item, capture)?;
        }
        for &item in &journal.remove_conflicts {
            if self.queued(item)?.is_some_and(|copy| copy.conflict) {
                self.remove_capture(item)?;
            }
        }
        journal.pending.clear();
        journal.remove_conflicts.clear();
        journal.trash_conflicts.clear();
        self.write_batch(journal)
    }

    pub(in crate::lode_sync::windows_beta) fn resume_batch(&self) -> io::Result<()> {
        // The marker is present only until the exact planned operations are durable.
        if self.dir.join("batch-pending").try_exists()? {
            self.complete_batch(&mut self.read_batch()?)?;
            let path = self.dir.join("batch-pending");
            fs::remove_file(path)?;
            sync_dir(&self.dir)?;
        }
        Ok(())
    }

    fn commit_batch(&self, journal: &Journal) -> io::Result<()> {
        let marker = self.dir.join("batch-pending");
        fs::File::create(&marker)?.sync_all()?;
        sync_dir(&self.dir)?;
        self.write_batch(journal)?;
        self.resume_batch()
    }

    pub(super) fn commit_conflict_resolution(
        &self, pending: Vec<(Uuid, Capture)>, remove_conflicts: Vec<Uuid>, trash_conflicts: Vec<(Uuid, Capture)>,
    ) -> io::Result<()> {
        let mut journal = self.read_batch()?;
        journal.pending = pending;
        journal.remove_conflicts = remove_conflicts;
        journal.trash_conflicts = trash_conflicts;
        self.commit_batch(&journal)
    }

    pub(in crate::lode_sync::windows_beta) fn apply_batch(
        &self,
        title: String,
        inputs: Vec<BatchInput>,
    ) -> io::Result<BatchReport> {
        if title.is_empty()
            || title.len() > 240
            || inputs.is_empty()
            || inputs.len() > 1000
            || inputs
                .iter()
                .map(|input| input.previous.len() + input.markdown.as_ref().map_or(0, String::len))
                .sum::<usize>()
                > LIMIT
        {
            return Err(invalid(
                "Choose up to 1,000 notes and 4 MiB of changes per operation.",
            ));
        }
        let notes = self.notes()?;
        let mut by_path: BTreeMap<String, BTreeSet<Uuid>> = BTreeMap::new();
        for note in notes.iter().filter(|note| note.state != "conflict") {
            by_path
                .entry(path_key(&note.path))
                .or_default()
                .insert(note.item);
        }
        let mut steps = Vec::new();
        let mut path_peers = BTreeMap::new();
        for input in inputs {
            let before = Record {
                path: input.path,
                text: Some(input.previous),
            };
            let after = match (input.destination, input.markdown) {
                (Some(path), Some(text))
                    if super::super::record::path_ok(&path, FileKind::Note)
                        && text.len() <= MAX_NOTE =>
                {
                    Some(Record {
                        path,
                        text: Some(text),
                    })
                }
                (None, None) => None,
                _ => {
                    return Err(invalid(
                        "A change contains an invalid note path or exceeds 360 KiB.",
                    ))
                }
            };
            if after.as_ref().is_none_or(|after| after.path != before.path) {
                let key = path_key(&before.path);
                if let Some(peers) = by_path.remove(&key).filter(|peers| peers.len() > 1) {
                    path_peers.insert(key, peers);
                }
            }
            steps.push(Step {
                item: input.item,
                before,
                after,
            });
        }
        let batch = Batch {
            title,
            steps,
            path_peers,
        };
        let mut journal = self.read_batch()?;
        journal.pending = self.plan_batch(&batch, false, &notes)?;
        let report = batch.report(false);
        journal.redo.clear();
        journal.undo.push(batch);
        let mut total = journal.undo.iter().map(Batch::bytes).sum::<usize>();
        while journal.undo.len() > DEPTH || total > HISTORY_LIMIT {
            total -= journal.undo.remove(0).bytes();
        }
        self.commit_batch(&journal)?;
        Ok(report)
    }

    pub(in crate::lode_sync::windows_beta) fn undo_batch(
        &self,
        redo: bool,
    ) -> io::Result<Option<BatchReport>> {
        let mut journal = self.read_batch()?;
        let stack = if redo {
            &mut journal.redo
        } else {
            &mut journal.undo
        };
        let Some(batch) = stack.pop() else {
            return Ok(None);
        };
        journal.pending = self.plan_batch(&batch, !redo, &self.notes()?)?;
        let report = batch.report(!redo);
        if redo {
            journal.undo.push(batch);
        } else {
            journal.redo.push(batch);
        }
        self.commit_batch(&journal)?;
        Ok(Some(report))
    }

    fn plan_batch(
        &self,
        batch: &Batch,
        undo: bool,
        notes: &[NoteSummary],
    ) -> io::Result<Vec<(Uuid, Capture)>> {
        let moved: BTreeSet<_> = batch.steps.iter().map(|step| step.item).collect();
        if moved.len() != batch.steps.len() {
            return Err(invalid("A note appears twice in this operation."));
        }
        let mut files: BTreeMap<String, Vec<Uuid>> = BTreeMap::new();
        for note in notes
            .iter()
            .filter(|note| note.state != "conflict" && !moved.contains(&note.item))
        {
            files
                .entry(path_key(&note.path))
                .or_default()
                .push(note.item);
        }
        for file in self.attachments()? {
            if let Some(path) = file["path"].as_str() {
                let item = serde_json::from_value(file["item"].clone())?;
                files.entry(path_key(path)).or_default().push(item);
            }
        }
        let folders: Vec<_> = self.folders()?.into_iter().map(|p| path_key(&p)).collect();
        let mut directories: BTreeSet<_> = folders.iter().cloned().collect();
        // Pre-existing collisions must not block other changes, or edits to a
        // copy whose path stays the same. Check only new destinations.
        for step in &batch.steps {
            let (before, after) = if undo {
                (step.after.as_ref(), Some(&step.before))
            } else {
                (Some(&step.before), step.after.as_ref())
            };
            if let Some(after) =
                after.filter(|after| before.is_some_and(|before| before.path == after.path))
            {
                files
                    .entry(path_key(&after.path))
                    .or_default()
                    .push(step.item);
            }
        }
        for path in files.keys().chain(&folders) {
            directories.extend(ancestors(path).map(str::to_owned));
        }
        let mut pending = Vec::new();
        for step in &batch.steps {
            let (before, after) = if undo {
                (step.after.as_ref(), Some(&step.before))
            } else {
                (Some(&step.before), step.after.as_ref())
            };
            let current = self.note(step.item, false)?;
            if current.as_ref().map(|note| &note.record) != before
                || self
                    .queued(step.item)?
                    .is_some_and(|change| change.conflict)
            {
                return Err(invalid("A note changed after this operation was reviewed. Its current edits were kept."));
            }
            if let Some(after) =
                after.filter(|after| before.is_none_or(|before| before.path != after.path))
            {
                let path = path_key(&after.path);
                // Undo may restore a collision the user just resolved, as long
                // as no new item has claimed the old name in the meantime.
                let claimed = files.get(&path).is_some_and(|items| {
                    !undo
                        || batch
                            .path_peers
                            .get(&path)
                            .is_none_or(|peers| items.iter().any(|item| !peers.contains(item)))
                });
                if directories.contains(&path)
                    || claimed
                    || ancestors(&path).any(|parent| files.contains_key(parent))
                {
                    return Err(invalid(
                        "A destination already has a project file or folder.",
                    ));
                }
                directories.extend(ancestors(&path).map(str::to_owned));
                files.entry(path).or_default().push(step.item);
            }
            let record = after
                .or(before)
                .expect("a batch step has a source or destination")
                .clone();
            let operation = Uuid::new_v4();
            let delete = after.is_none();
            let capture = if let Some(mut queued) = self.queued(step.item)? {
                queued.next = Some(Edit {
                    operation,
                    record,
                    delete,
                });
                queued
            } else {
                let cached = read_json::<CachedNote>(&self.notes_dir(), step.item)?
                    .ok_or_else(|| invalid("A note is no longer available to undo."))?;
                let mut capture = Capture::new(operation, record, cached.revision);
                capture.delete = delete;
                capture.base = before.cloned();
                capture
            };
            pending.push((step.item, capture));
        }
        Ok(pending)
    }
}

fn ancestors(mut path: &str) -> impl Iterator<Item = &str> {
    std::iter::from_fn(move || {
        path = path.rsplit_once('/')?.0;
        Some(path)
    })
}
