use super::*;

impl Capture {
    pub(super) fn source(&self, item: Uuid) -> Option<Uuid> {
        self.conflict_source.or_else(|| (self.base_revision != 0).then_some(item))
    }
}

pub(super) fn recovered_path(record: &Record, operation: Uuid) -> String {
    let (folder, file) = record.path.rsplit_once('/').unwrap_or(("", &record.path));
    let stem = if record.path == super::super::record::PROJECT_SETTINGS_PATH {
        super::super::record::PROJECT_SETTINGS_TITLE
    } else {
        file.rsplit_once('.').map_or(file, |(stem, _)| stem)
    };
    let stem: String = stem.chars().take(42).collect();
    let name = format!("{stem} (Recovered {operation}).md");
    let path = if folder.is_empty() { name } else { format!("{folder}/{name}") };
    if super::super::record::path_ok(&path, FileKind::Note) {
        path
    } else {
        format!("Inbox/Recovered {operation}.md")
    }
}

#[cfg(any(mobile, test))]
struct Review {
    original: EditableNote,
    copies: Vec<(Uuid, EditableNote)>,
    revision: String,
}

impl Store<'_> {
    pub(super) fn reviewable_conflict(&self, capture: &Capture) -> bool {
        capture.latest().1.path != super::super::record::PROJECT_SETTINGS_PATH
    }

    // Older queues can use the original ID for the draft. Make room for
    // ordinary saves without discarding the draft or its source relation.
    pub(super) fn detach_conflict(&self, item: Uuid) -> io::Result<()> {
        let Some(mut copy) = self.queued(item)?.filter(|copy| copy.conflict) else {
            return Ok(());
        };
        let id = copy.latest().0;
        if id == item {
            return Err(invalid("Resolve the saved conflict before editing this note."));
        }
        copy.conflict_source = copy.source(item);
        let pending = if self.queued(id)?.is_none() && self.cached(id)?.is_none() {
            vec![(id, copy)]
        } else {
            Vec::new()
        };
        self.commit_conflict_resolution(pending, vec![item], Vec::new())
    }

    #[cfg(any(mobile, test))]
    fn review_conflicts(&self, source: Uuid) -> io::Result<Option<Review>> {
        let Some(original) = self.note(source, false)?
            .filter(|note| note.record.path != super::super::record::PROJECT_SETTINGS_PATH)
        else {
            return Ok(None);
        };
        let mut copies = Vec::new();
        for item in ids(&self.queue_dir(), false)? {
            let Some(copy) = self.queued(item)?.filter(|copy| {
                copy.conflict && copy.source(item) == Some(source) && self.reviewable_conflict(copy)
            }) else {
                continue;
            };
            let (operation, record) = copy.latest();
            copies.push((item, EditableNote { operation, record: record.clone() }));
        }
        if copies.is_empty() {
            return Ok(None);
        }
        copies.sort_by_key(|(id, _)| *id);
        let revision = read_json::<CachedNote>(&self.notes_dir(), source)?.map(|cached| cached.revision);
        let draft_operations: Vec<_> = copies.iter().map(|(id, note)| (id, note.operation)).collect();
        let revision = STANDARD.encode(super::super::record::digest(
            &serde_json::to_vec(&(source, revision, original.operation, draft_operations))?,
        ));
        Ok(Some(Review { original, copies, revision }))
    }

    #[cfg(any(mobile, test))]
    pub(in crate::lode_sync::windows_beta) fn note_conflicts(&self, source: Uuid) -> io::Result<Value> {
        Ok(self.review_conflicts(source)?.map_or(Value::Null, |review| json!({
            "original": review.original.record,
            "copies": review.copies.into_iter().map(|(_, note)| json!({
                "path": recovered_path(&note.record, note.operation), "text": note.record.text,
            })).collect::<Vec<_>>(),
            "revision": review.revision,
        })))
    }

    #[cfg(any(mobile, test))]
    pub(in crate::lode_sync::windows_beta) fn resolve_conflicts(
        &self, source: Uuid, revision: &str, keep_both: bool, text: Option<String>,
    ) -> io::Result<bool> {
        let Some(review) = self.review_conflicts(source)?.filter(|review| review.revision == revision) else {
            return Ok(false);
        };
        let mut pending = Vec::new();
        let mut trash = Vec::new();
        let mut remove = Vec::new();
        let original = review.original;
        if let Some(text) = text.filter(|text| !keep_both && original.record.text.as_ref() != Some(text)) {
            if text.len() > MAX_NOTE {
                return Err(invalid("Enter a note of up to 360 KiB of Markdown with a valid path."));
            }
            let record = Record { path: original.record.path.clone(), text: Some(text) };
            let operation = Uuid::new_v4();
            let capture = if let Some(mut capture) = self.queued(source)?.filter(|copy| !copy.conflict) {
                capture.next = Some(Edit { operation, record, delete: false });
                capture
            } else {
                let revision = self.cloud_note_revision(source)?;
                let mut capture = Capture::new(operation, record, revision);
                capture.base = Some(original.record.clone());
                capture
            };
            pending.push((source, capture));
            let path = recovered_path(&original.record, original.operation);
            trash.push((original.operation, Record { path, text: original.record.text }));
        }
        for (item, note) in review.copies {
            let path = recovered_path(&note.record, note.operation);
            let record = Record { path, text: note.record.text };
            if keep_both {
                self.check_file_destination(note.operation, &record.path)?;
                if (item != note.operation && self.queued(note.operation)?.is_some())
                    || self.cached(note.operation)?.is_some()
                {
                    return Err(invalid("A synced note already uses that name."));
                }
                pending.push((note.operation, Capture::new(Uuid::new_v4(), record, 0)));
            } else {
                trash.push((note.operation, record));
            }
            remove.push(item);
        }
        let trash = trash.into_iter().map(|(id, record)| (id, Capture::new(id, record, 0))).collect();
        self.commit_conflict_resolution(pending, remove, trash)?;
        Ok(true)
    }

    pub(super) fn trash_dir(&self) -> PathBuf {
        self.dir.join("note-trash")
    }

    #[cfg(any(mobile, test))]
    pub(in crate::lode_sync::windows_beta) fn conflict_trash(&self) -> io::Result<Vec<Value>> {
        let dir = self.trash_dir();
        let mut entries = Vec::new();
        for item in ids(&dir, false)? {
            if let Some(capture) = self.read_capture(&dir, item)? {
                let path = capture.record.path;
                let name = path.rsplit('/').next().unwrap_or(&path);
                entries.push(json!({"stored": format!("Lode Trash/{item}/{name}"), "name": name, "original": path}));
            }
        }
        Ok(entries)
    }

    #[cfg(any(mobile, test))]
    pub(in crate::lode_sync::windows_beta) fn restore_conflict_trash(&self, item: Uuid, path: String) -> io::Result<()> {
        let dir = self.trash_dir();
        let capture = self.read_capture(&dir, item)?
            .ok_or_else(|| invalid("This item is no longer in Lode Trash."))?;
        self.create_note(item, path, capture.record.text.unwrap_or_default())?;
        fs::remove_file(dir.join(item.to_string()))?;
        sync_dir(&dir)
    }
}
