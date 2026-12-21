use super::*;

#[derive(Serialize, Deserialize)]
pub(in crate::lode_sync::windows_beta) struct FolderEdit {
    pub item: Uuid,
    pub operation: Uuid,
    pub base: u64,
    pub path: Option<String>,
    pub ciphertext: Option<String>,
    #[serde(default)]
    next: Option<FolderNext>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    quota_retry_at: Option<u64>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quota_deferred_folder_does_not_hold_a_later_deletion() {
        let dir = tempfile::tempdir().unwrap();
        let key = Zeroizing::new([69; 32]);
        let store = Store::new(dir.path(), Uuid::new_v4(), &key);
        let rename = FolderEdit {
            item: Uuid::from_u128(1),
            operation: Uuid::new_v4(),
            base: 1,
            path: Some("Renamed".into()),
            ciphertext: None,
            next: None,
            quota_retry_at: None,
        };
        let deletion = FolderEdit {
            item: Uuid::from_u128(2),
            operation: Uuid::new_v4(),
            base: 2,
            path: None,
            ciphertext: None,
            next: None,
            quota_retry_at: None,
        };
        store.save_folder_edit(&rename).unwrap();
        store.save_folder_edit(&deletion).unwrap();
        let now = 10_000;
        assert_eq!(store.ready_folder_edit(now).unwrap().0.unwrap().item, rename.item);
        store.defer_folder_edit(rename.item, rename.operation, now + QUOTA_RETRY_MS).unwrap();
        let (next, deferred) = store.ready_folder_edit(now).unwrap();
        assert!(deferred);
        assert_eq!(next.unwrap().item, deletion.item);
    }

    #[test]
    fn empty_folder_round_trip_keeps_offline_rename_and_refuses_nonempty_removal() {
        let dir = tempfile::tempdir().unwrap();
        let key = Zeroizing::new([69; 32]);
        let project = Uuid::new_v4();
        let store = Store::new(dir.path(), project, &key);
        store.initialize().unwrap();
        store.change_folder(None, Some("Folder".into())).unwrap();
        let first = store.next_folder_edit().unwrap().unwrap();
        store
            .change_folder(Some("Folder".into()), Some("New folder".into()))
            .unwrap();
        assert_eq!(store.folders().unwrap(), ["New folder"]);
        let seal = |edit: &FolderEdit| {
            let record = Record {
                path: edit.path.clone().unwrap(),
                text: None,
            };
            let bytes = context(project, edit.item, edit.operation)
                .encrypt(&key, &record.encode().unwrap())
                .unwrap();
            STANDARD.encode(bytes)
        };
        let apply = |edit: &FolderEdit, revision: &str| {
            let ciphertext = seal(edit);
            store
                .seal_folder_edit(edit.item, edit.operation, ciphertext.clone())
                .unwrap();
            store.apply(json!({"item_id": edit.item, "operation_id": edit.operation,
                "kind": "folder", "revision": revision, "ciphertext": ciphertext, "attachment_id": null})).unwrap();
        };
        apply(&first, "1");
        let second = store.next_folder_edit().unwrap().unwrap();
        assert_eq!(second.item, first.item);
        assert_eq!(second.base, 1);
        apply(&second, "2");
        assert!(store.next_folder_edit().unwrap().is_none());
        let reopened = Store::new(dir.path(), project, &key);
        assert_eq!(reopened.folders().unwrap(), ["New folder"]);
        reopened
            .create_note(Uuid::new_v4(), "New folder/Note.md".into(), "text".into())
            .unwrap();
        assert!(reopened
            .change_folder(Some("New folder".into()), None)
            .is_err());
    }
}

#[derive(Serialize, Deserialize)]
struct FolderNext {
    operation: Uuid,
    path: Option<String>,
}

pub(in crate::lode_sync::windows_beta) fn context(
    project: Uuid,
    item: Uuid,
    operation: Uuid,
) -> Content {
    Content::Record {
        project,
        item,
        operation,
        kind: FileKind::Folder.crypto(),
        attachment: None,
    }
}

impl Store<'_> {
    fn folder_dir(&self) -> PathBuf {
        self.dir.join("folders")
    }

    pub(super) fn folder_queue(&self) -> PathBuf {
        self.dir.join("folder-queue")
    }

    #[cfg(mobile)]
    pub(super) fn queued_folder_paths(&self) -> io::Result<BTreeSet<String>> {
        let mut paths = BTreeSet::new();
        for item in ids(&self.folder_queue(), false)? {
            let Some(edit) = self.folder_edit(item)? else { continue };
            if let Some(path) = edit.next.map_or(edit.path, |next| next.path) {
                paths.insert(path);
            } else if let Some(row) = read_json::<Value>(&self.folder_dir(), item)? {
                paths.extend(self.folder_row(&row, item)?);
            }
        }
        Ok(paths)
    }

    fn folder_row(&self, row: &Value, item: Uuid) -> io::Result<Option<String>> {
        if !row["attachment_id"].is_null() {
            return Err(invalid("Invalid synced folder kind"));
        }
        let sealed = match row.get("ciphertext") {
            Some(Value::Null) => return Ok(None),
            Some(Value::String(value)) if value.len() <= 48 * 1024 => value,
            _ => return Err(invalid("Invalid synced folder ciphertext")),
        };
        let operation = serde_json::from_value(row["operation_id"].clone())?;
        let data = STANDARD.decode(sealed).map_err(io::Error::other)?;
        let body = context(self.project, item, operation)
            .decrypt(self.key, &data)
            .map_err(io::Error::other)?;
        Ok(Some(Record::decode(&body, FileKind::Folder)?.path))
    }

    pub(super) fn apply_folder(&self, row: Value) -> io::Result<bool> {
        let item = serde_json::from_value(row["item_id"].clone())?;
        let revision = note_revision(&row["revision"])?;
        let directory = self.folder_dir();
        let old = read_json::<Value>(&directory, item)?;
        if old
            .as_ref()
            .is_some_and(|row| note_revision(&row["revision"]).is_ok_and(|old| old > revision))
        {
            return Ok(false);
        }
        let changed = old.as_ref() != Some(&row);
        if changed {
            self.folder_row(&row, item)?;
            write_json(&directory, item, &row)?;
        }
        if let Some(edit) = self.folder_edit(item)? {
            if row["operation_id"] == json!(edit.operation)
                && row["ciphertext"] == json!(edit.ciphertext)
            {
                if let Some(next) = edit.next {
                    self.save_folder_edit(&FolderEdit {
                        item,
                        operation: next.operation,
                        base: revision,
                        path: next.path,
                        ciphertext: None,
                        next: None,
                        quota_retry_at: None,
                    })?;
                } else {
                    self.finish_folder_edit(item)?;
                }
                return Ok(true);
            }
        }
        Ok(changed)
    }

    fn folder_edit(&self, item: Uuid) -> io::Result<Option<FolderEdit>> {
        let Some(sealed) = read_json::<String>(&self.folder_queue(), item)? else {
            return Ok(None);
        };
        let data = STANDARD.decode(sealed).map_err(io::Error::other)?;
        let body =
            mobile_queue::decode(self.key, self.project, item, &data).map_err(io::Error::other)?;
        let edit: FolderEdit = serde_json::from_slice(&body)?;
        if edit.item != item {
            return Err(invalid("Invalid queued folder change"));
        }
        Ok(Some(edit))
    }

    fn save_folder_edit(&self, edit: &FolderEdit) -> io::Result<()> {
        let body = Zeroizing::new(serde_json::to_vec(edit)?);
        let data = mobile_queue::encode(self.key, self.project, edit.item, &body)
            .map_err(io::Error::other)?;
        write_json(&self.folder_queue(), edit.item, &STANDARD.encode(data))
    }

    pub(in crate::lode_sync::windows_beta) fn seal_folder_edit(
        &self,
        item: Uuid,
        operation: Uuid,
        ciphertext: String,
    ) -> io::Result<()> {
        let mut edit = self
            .folder_edit(item)?
            .filter(|edit| edit.operation == operation)
            .ok_or_else(|| invalid("The folder change is no longer queued."))?;
        edit.ciphertext = Some(ciphertext);
        self.save_folder_edit(&edit)
    }

    #[cfg(test)]
    fn next_folder_edit(&self) -> io::Result<Option<FolderEdit>> {
        Ok(self.ready_folder_edit(upload_time())?.0)
    }

    pub(in crate::lode_sync::windows_beta) fn ready_folder_edit(
        &self, now: u64,
    ) -> io::Result<(Option<FolderEdit>, bool)> {
        next_ready_upload(&self.folder_queue(), now, |item| {
            let Some(mut edit) = self.folder_edit(item)? else { return Ok(None) };
            if edit.path.as_ref().is_some_and(|path| !super::super::record::path_ok(path, FileKind::Folder)) {
                let Some(next) = edit.next.take() else { return Ok(None) };
                edit.operation = next.operation;
                edit.path = next.path;
                edit.ciphertext = None;
                edit.quota_retry_at = None;
                self.save_folder_edit(&edit)?;
            }
            let retry_at = edit.quota_retry_at;
            Ok(Some((edit, retry_at)))
        })
    }

    pub(in crate::lode_sync::windows_beta) fn defer_folder_edit(
        &self, item: Uuid, operation: Uuid, retry_at: u64,
    ) -> io::Result<()> {
        if let Some(mut edit) = self.folder_edit(item)?.filter(|edit| edit.operation == operation) {
            edit.quota_retry_at = Some(retry_at);
            self.save_folder_edit(&edit)?;
        }
        Ok(())
    }

    pub(in crate::lode_sync::windows_beta) fn finish_folder_edit(
        &self,
        item: Uuid,
    ) -> io::Result<()> {
        let directory = self.folder_queue();
        match fs::remove_file(directory.join(item.to_string())) {
            Ok(()) => sync_dir(&directory),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error),
        }
    }

    fn folder_entries(&self) -> io::Result<Vec<(Uuid, String, u64)>> {
        let directory = self.folder_dir();
        let items: BTreeSet<_> = ids(&directory, false)?
            .into_iter()
            .chain(ids(&self.folder_queue(), false)?)
            .collect();
        let mut entries = Vec::new();
        for item in items {
            let row = read_json::<Value>(&directory, item)?;
            let base = row
                .as_ref()
                .map(|row| note_revision(&row["revision"]))
                .transpose()?
                .unwrap_or(0);
            let path = match self.folder_edit(item)?.filter(|edit| edit.base == base) {
                Some(edit) => match edit.next {
                    Some(next) => next.path,
                    None => edit.path,
                },
                None => row
                    .as_ref()
                    .map(|row| self.folder_row(row, item))
                    .transpose()?
                    .flatten(),
            };
            if let Some(path) = path {
                entries.push((item, path, base));
            }
        }
        Ok(entries)
    }

    pub(in crate::lode_sync::windows_beta) fn folders(&self) -> io::Result<Vec<String>> {
        Ok(self
            .folder_entries()?
            .into_iter()
            .map(|(_, path, _)| path)
            .collect())
    }

    pub(in crate::lode_sync::windows_beta) fn change_folder(
        &self,
        from: Option<String>,
        to: Option<String>,
    ) -> io::Result<()> {
        if from.is_none() && to.is_none()
            || from.as_ref().is_some_and(|path| !super::super::record::legacy_path_ok(path))
            || to.as_ref().is_some_and(|path| !super::super::record::path_ok(path, FileKind::Folder))
        {
            return Err(invalid(super::super::record::PORTABLE_NAME_ERROR));
        }
        let folders = self.folder_entries()?;
        let files: Vec<String> = self
            .notes()?
            .into_iter()
            .filter(|note| note.state != "conflict")
            .map(|note| note.path)
            .chain(
                self.attachments()?
                    .iter()
                    .filter_map(|file| file["path"].as_str().map(str::to_owned)),
            )
            .collect();
        let (item, base) = if let Some(from) = &from {
            let child = format!("{}/", from.to_lowercase());
            if folders
                .iter()
                .map(|(_, path, _)| path)
                .chain(&files)
                .any(|path| path.to_lowercase().starts_with(&child))
            {
                return Err(invalid(
                    "Move the folder’s contents before renaming or deleting it.",
                ));
            }
            let mut matches = folders.iter().filter(|(_, path, _)| path == from);
            let (item, _, base) = matches
                .next()
                .filter(|_| matches.next().is_none())
                .ok_or_else(|| invalid("This empty folder changed. Refresh the project."))?;
            (*item, *base)
        } else {
            (Uuid::new_v4(), 0)
        };
        if let Some(path) = &to {
            let lower = path.to_lowercase();
            if folders
                .iter()
                .any(|(id, path, _)| *id != item && path.to_lowercase() == lower)
                || files.iter().any(|file| {
                    let file = file.to_lowercase();
                    lower == file
                        || lower
                            .strip_prefix(&file)
                            .is_some_and(|tail| tail.starts_with('/'))
                })
                || from.as_ref().is_some_and(|from| {
                    lower
                        .strip_prefix(&from.to_lowercase())
                        .is_some_and(|tail| tail.starts_with('/'))
                })
            {
                return Err(invalid(
                    "The destination conflicts with a project file or folder.",
                ));
            }
        }
        let operation = Uuid::new_v4();
        if let Some(mut edit) = self.folder_edit(item)?.filter(|edit| edit.base == base) {
            edit.next = Some(FolderNext {
                operation,
                path: to,
            });
            self.save_folder_edit(&edit)
        } else {
            self.save_folder_edit(&FolderEdit {
                item,
                base,
                operation,
                path: to,
                ciphertext: None,
                next: None,
                quota_retry_at: None,
            })
        }
    }
}
