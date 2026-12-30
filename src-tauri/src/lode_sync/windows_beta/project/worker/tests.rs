use super::*;
use crate::lode_sync::windows_beta::ApiError;
use reqwest::{Client, Url};

pub(super) fn binding(project: Uuid) -> Binding {
    Binding {
        version: 1,
        origin: String::new(),
        account: Uuid::nil(),
        project,
        envelope: String::new(),
        selection: Selection {
            folders: vec![".".into()],
            excluded_notes: vec![],
            attachments: false,
            automatic_attachments: false,
            follow_attachment_changes: false,
        },
        excluded_note_ids: BTreeMap::new(),
        confirmed: true,
        linked: false,
        consent: Default::default(),
        local: Default::default(),
    }
}

fn open(root: &Path, dir: &Path, binding: &Binding) -> Worker {
    Worker::open(dunce::canonicalize(root).unwrap(), dir, binding.project).unwrap()
}

#[test]
fn project_settings_sync_only_at_the_root_and_preserve_competing_edits() {
    let sender = tempfile::tempdir().unwrap();
    let receiver = tempfile::tempdir().unwrap();
    let state = tempfile::tempdir().unwrap();
    let mut binding = binding(Uuid::new_v4());
    let key = zeroize::Zeroizing::new([17; 32]);
    let path = record::PROJECT_SETTINGS_PATH;
    let settings = |mode| json!({
        "format": "lode-project-settings", "version": 1, "settings": { "appearance": { "mode": mode } }
    }).to_string();
    fs::create_dir(sender.path().join("Notes")).unwrap();
    fs::write(sender.path().join("Notes").join(path), settings("light")).unwrap();
    fs::write(sender.path().join(path), "unrelated dotfile").unwrap();
    let sender_root = dunce::canonicalize(sender.path()).unwrap();
    let review = json!(consent::reviewed_entries(&sender_root, &binding.selection).unwrap());
    assert_eq!(review[0]["path"], path);
    assert_eq!(review[0]["blockedReason"], record::INVALID_PROJECT_SETTINGS);
    let initial_settings = format!("\u{feff}{}", settings("light"));
    fs::write(sender.path().join(path), &initial_settings).unwrap();
    let catalog = scan(sender.path()).unwrap();
    assert_eq!(catalog.iter().map(|entry| entry.path.as_str()).collect::<Vec<_>>(), [path, "Notes"]);
    binding.selection.folders = vec!["Notes".into()];
    assert!(!upload_entry_in_scope(&binding, &catalog[0]));
    binding.selection.folders = vec![".".into()];
    let mut source = open(sender.path(), &state.path().join("sender"), &binding);
    source.capture(catalog, &binding).unwrap();
    let (&id, initial) = source.journal.items.iter().find_map(|(id, item)| {
        let change = item.pending.as_ref()?;
        (change.path == path).then_some((id, change))
    }).unwrap();

    let mut peer = open(receiver.path(), &state.path().join("receiver"), &binding);
    peer.apply(row(binding.project, id, 1, &key, initial.record.clone()), &key, &binding, false).unwrap();
    assert_eq!(fs::read_to_string(receiver.path().join(path)).unwrap(), initial_settings);
    let local = settings("dark");
    fs::write(receiver.path().join(path), &local).unwrap();
    let remote = settings("light").replace("\"version\":1", "\"version\":2");
    peer.apply(row(binding.project, id, 2, &key, Some(note(path, &remote))), &key, &binding, false).unwrap();
    assert_eq!(fs::read_to_string(receiver.path().join(path)).unwrap(), remote);
    let saved = scan(receiver.path()).unwrap().into_iter()
        .find(|entry| entry.path.starts_with("Lode project settings (sync conflict")).unwrap();
    assert_eq!(fs::read_to_string(receiver.path().join(saved.path)).unwrap(), local);

    // A broken settings file should be reported without blocking ordinary notes
    // or treating the settings as a deletion.
    binding.consent = consent::Consent::allow_empty_link();
    fs::write(sender.path().join(path), "<<<<<<< HEAD").unwrap();
    fs::write(sender.path().join("Notes").join("New.md"), "# New").unwrap();
    let capture = source.capture(scan(sender.path()).unwrap(), &binding).unwrap();
    let activity = json!(source.activity(&binding, Some(&capture), None));
    assert_eq!(activity["localOnly"], json!([{"path": path, "reason": record::INVALID_PROJECT_SETTINGS}]));
    assert!(activity["uploads"].as_array().unwrap().contains(&json!("Notes/New.md")));
    assert!(capture.blocked.contains(&id));
}

#[test]
fn missing_excluded_project_settings_do_not_hold_note_uploads() {
    let project = tempfile::tempdir().unwrap();
    let state = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(project.path()).unwrap();
    let path = state.path().join("binding.json");
    let mut binding = binding(Uuid::new_v4());
    let settings_path = record::PROJECT_SETTINGS_PATH;
    binding.selection.excluded_notes = vec![settings_path.into()];
    binding.consent = consent::Consent::allow_empty_link();
    let settings = r#"{"format":"lode-project-settings","version":1,"settings":{}}"#;
    fs::write(root.join(settings_path), settings).unwrap();
    // Simulate a binding created before settings exclusions were path-only.
    binding.excluded_note_ids.insert(
        settings_path.into(),
        vault::note_identity(&root, settings_path).unwrap(),
    );
    save(&path, &binding, true).unwrap();
    fs::remove_file(root.join(settings_path)).unwrap();
    fs::write(root.join("Shared.md"), "share me").unwrap();

    let catalog = scan(&root).unwrap();
    exclusions::refresh(&root, &path, &catalog, &mut binding).unwrap();
    assert!(binding.excluded_note_ids.is_empty());
    assert_eq!(binding.selection.excluded_notes, [settings_path]);
    assert!(consent::missing_choices(&catalog, &binding.selection).is_empty());
    let mut worker = open(&root, state.path(), &binding);
    let capture = worker.capture(catalog, &binding).unwrap();
    assert!(!capture.missing_exclusion);
    assert_eq!(json!(worker.activity(&binding, Some(&capture), None))["uploads"], json!(["Shared.md"]));

    fs::write(root.join(settings_path), settings).unwrap();
    let catalog = scan(&root).unwrap();
    let entry = catalog.iter().find(|entry| entry.path == settings_path).unwrap();
    assert!(!upload_entry_in_scope(&binding, entry));
}

#[test]
fn oversized_new_files_stay_in_activity_until_they_fit_or_are_removed() {
    let project = tempfile::tempdir().unwrap();
    let state = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(project.path()).unwrap();
    let mut binding = binding(Uuid::new_v4());
    binding.selection.attachments = true;
    binding.selection.automatic_attachments = true;
    binding.consent = consent::Consent::allow_empty_link();
    let long_note = "é".repeat(record::MAX_NOTE / 2 + 1);
    fs::write(root.join("Long.md"), &long_note).unwrap();
    fs::File::create(root.join("Large.pdf"))
        .unwrap()
        .set_len(attachment::PLAINTEXT_LIMIT as u64 + 1)
        .unwrap();
    let mut worker = open(&root, state.path(), &binding);
    worker.capture(scan(&root).unwrap(), &binding).unwrap();
    assert!(worker.journal.items.is_empty());

    let mut worker = open(&root, state.path(), &binding);
    let activity = json!(worker.activity(&binding, None, None));
    assert_eq!(activity["localOnly"], json!([
        {"path": "Large.pdf", "reason": attachment::SIZE_LIMIT},
        {"path": "Long.md", "reason": record::NOTE_SIZE_LIMIT}
    ]));
    assert!(activity["uploads"].as_array().unwrap().is_empty());

    fs::remove_file(root.join("Large.pdf")).unwrap();
    fs::write(root.join("Long.md"), &long_note[..record::MAX_NOTE]).unwrap();
    let capture = worker.capture(scan(&root).unwrap(), &binding).unwrap();
    let activity = json!(worker.activity(&binding, Some(&capture), None));
    assert_eq!(activity["localOnly"], json!([]));
    assert_eq!(activity["uploads"], json!(["Long.md"]));
}

#[test]
fn exclusion_follows_external_note_and_folder_moves_after_reopening() {
    let project = tempfile::tempdir().unwrap();
    let state = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(project.path()).unwrap();
    let path = state.path().join("binding.json");
    let mut binding = binding(Uuid::new_v4());
    binding.selection.folders = vec!["Selected".into()];
    binding.selection.excluded_notes = vec!["Selected/Private.md".into()];
    fs::create_dir(root.join("Selected")).unwrap();
    fs::write(root.join("Selected/Private.md"), "private").unwrap();
    save(&path, &binding, true).unwrap();

    // Existing bindings learn the file ID when their old path still exists.
    let mut binding = load(&path).unwrap().unwrap();
    exclusions::refresh(&root, &path, &scan(&root).unwrap(), &mut binding).unwrap();
    fs::rename(root.join("Selected/Private.md"), root.join("Selected/Renamed.md")).unwrap();
    let catalog = scan(&root).unwrap();
    exclusions::refresh(&root, &path, &catalog, &mut binding).unwrap();
    assert_eq!(binding.selection.excluded_notes, ["Selected/Renamed.md"]);
    let mut worker = open(&root, state.path(), &binding);
    assert!(!worker.capture(catalog, &binding).unwrap().missing_exclusion);
    assert!(worker.journal.items.values().all(|item| item.kind != FileKind::Note));

    fs::rename(root.join("Selected"), root.join("Outside")).unwrap();
    fs::create_dir(root.join("Selected")).unwrap();
    fs::write(root.join("Selected/Shared.md"), "share me").unwrap();
    let mut binding = load(&path).unwrap().unwrap();
    let catalog = scan(&root).unwrap();
    exclusions::refresh(&root, &path, &catalog, &mut binding).unwrap();
    assert_eq!(binding.selection.excluded_notes, ["Outside/Renamed.md"]);
    assert!(preview(catalog.clone(), &binding.selection).unwrap().iter().any(|entry| entry.path == "Selected/Shared.md"));
    assert!(!worker.capture(catalog, &binding).unwrap().missing_exclusion);
    binding.selection.folders = vec![".".into()];
    worker.capture(scan(&root).unwrap(), &binding).unwrap();
    let notes: Vec<_> = worker.journal.items.values().filter(|item| item.kind == FileKind::Note)
        .filter_map(|item| item.pending.as_ref().map(|change| change.path.as_str())).collect();
    assert_eq!(notes, ["Selected/Shared.md"]);
}

#[test]
fn exclusion_follows_verified_editor_move_after_atomic_save() {
    let project = tempfile::tempdir().unwrap();
    let state = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(project.path()).unwrap();
    let path = state.path().join("binding.json");
    let mut binding = binding(Uuid::new_v4());
    binding.selection.excluded_notes = vec!["Private.md".into()];
    fs::write(root.join("Private.md"), "previous").unwrap();
    exclusions::remember(&root, &mut binding).unwrap();
    save(&path, &binding, true).unwrap();

    replace_note(&root, "Private.md", "private replacement").unwrap();
    exclusions::track_move(&root, &path, &binding, "Private.md", "Renamed.md").unwrap();
    move_replacing_reservation(&root, "Private.md", "Renamed.md").unwrap();
    fs::write(root.join("Private.md"), "new note at the old path").unwrap();
    let catalog = scan(&root).unwrap();
    exclusions::refresh(&root, &path, &catalog, &mut binding).unwrap();
    assert_eq!(
        load(&path).unwrap().unwrap().selection.excluded_notes,
        ["Private.md", "Renamed.md"]
    );
    let mut worker = open(&root, state.path(), &binding);
    assert!(!worker.capture(catalog, &binding).unwrap().missing_exclusion);
    assert!(worker.journal.items.is_empty());
}

#[test]
fn missing_exclusion_holds_new_notes_and_allows_edits_to_known_files() {
    let project = tempfile::tempdir().unwrap();
    let state = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(project.path()).unwrap();
    let path = state.path().join("binding.json");
    let mut binding = binding(Uuid::new_v4());
    binding.selection.excluded_notes = vec!["Private.md".into()];
    fs::write(root.join("Private.md"), "private").unwrap();
    exclusions::remember(&root, &mut binding).unwrap();
    save(&path, &binding, true).unwrap();
    let mut worker = open(&root, state.path(), &binding);
    let item = Uuid::new_v4();
    let key = Zeroizing::new([17; 32]);
    worker.apply(row(binding.project, item, 1, &key, Some(note("Shared.md", "shared"))), &key, &binding, false).unwrap();

    replace_note(&root, "Private.md", "private replacement").unwrap();
    exclusions::track_move(&root, &path, &binding, "Private.md", "Unrelated.md").unwrap();
    fs::write(root.join("Unrelated.md"), "the intended destination was taken").unwrap();
    fs::rename(root.join("Private.md"), root.join("Unknown.md")).unwrap();
    fs::write(root.join("Shared.md"), "safe edit").unwrap();
    let catalog = scan(&root).unwrap();
    exclusions::refresh(&root, &path, &catalog, &mut binding).unwrap();
    assert_eq!(binding.selection.excluded_notes, ["Private.md"]);
    let capture = worker.capture(catalog, &binding).unwrap();
    assert!(capture.missing_exclusion);
    assert!(!capture.blocked.contains(&item));
    assert_eq!(worker.journal.items.len(), 1);
    assert_eq!(worker.journal.items[&item].pending.as_ref().unwrap().record, Some(note("Shared.md", "safe edit")));

    fs::write(root.join("Private.md"), "new note at the old path").unwrap();
    let mut binding = load(&path).unwrap().unwrap();
    consent::set_paused(&path, &mut binding, true).unwrap();
    consent::set_paused(&path, &mut binding, false).unwrap();
    let catalog = scan(&root).unwrap();
    exclusions::refresh(&root, &path, &catalog, &mut binding).unwrap();
    assert!(worker.capture(catalog, &binding).unwrap().missing_exclusion);
    assert_eq!(worker.journal.items.len(), 1);

    let mut selection = binding.selection.clone();
    selection.excluded_notes.push("Unknown.md".into());
    let review = consent::prepare(&root, path, binding, selection).unwrap();
    let binding = consent::confirm(&root, review).unwrap();
    assert!(!worker.capture(scan(&root).unwrap(), &binding).unwrap().missing_exclusion);
    let queued: HashSet<_> = worker.journal.items.values()
        .filter_map(|item| item.pending.as_ref().map(|change| change.path.as_str()))
        .collect();
    assert_eq!(queued, HashSet::from(["Shared.md", "Unrelated.md"]));
}

fn note(path: &str, text: &str) -> Record {
    Record {
        path: path.into(),
        text: Some(text.into()),
    }
}

// Match DesktopVault.save and moveNote: replace the source with a staged file,
// then replace a destination reservation. Don't scan between save and move.
fn replace_note(root: &Path, path: &str, text: &str) -> io::Result<()> {
    let staged = root.join(format!("lode-save-{}.tmp", Uuid::new_v4()));
    fs::write(&staged, text)?;
    fs::rename(staged, root.join(path))
}

fn move_replacing_reservation(root: &Path, from: &str, to: &str) -> io::Result<()> {
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(root.join(to))?
        .write_all(b"Lode file move fixture\n")?;
    fs::rename(root.join(from), root.join(to))
}

fn row(project: Uuid, id: Uuid, revision: u64, key: &crypto::Key, record: Option<Record>) -> Value {
    let operation = Uuid::new_v4();
    let ciphertext = record.map(|r| {
        STANDARD.encode(
            crypto::Content::Record {
                project,
                item: id,
                operation,
                kind: crypto::Kind::Note,
                attachment: None,
            }
            .encrypt_granted(
                crypto::EncryptionGrant::fixture(project),
                key,
                &r.encode().unwrap(),
            )
            .unwrap(),
        )
    });
    json!({"item_id": id, "operation_id": operation, "revision": revision.to_string(), "kind": "note", "ciphertext": ciphertext, "attachment_id": null})
}

#[test]
fn legacy_name_recovers_without_holding_the_cursor_and_can_be_renamed() {
    let root = tempfile::tempdir().unwrap();
    let state = tempfile::tempdir().unwrap();
    let binding = binding(Uuid::new_v4());
    let key = zeroize::Zeroizing::new([14; 32]);
    let item = Uuid::new_v4();
    let legacy = format!("{}/{}.md", "é".repeat(128), "🙂".repeat(64));
    let recovery = recover_path(&legacy, true).unwrap();
    let mut worker = open(root.path(), state.path(), &binding);
    let mut checkpoint = Checkpoint::open(state.path(), binding.project).unwrap();
    let changes = [
        row(binding.project, item, 1, &key, Some(note(&legacy, "legacy bytes"))),
        row(binding.project, Uuid::new_v4(), 2, &key, Some(note("Later.md", "later bytes"))),
    ];
    checkpoint.apply_page(0, json!({
        "status": "ok", "changes": changes, "next_cursor": "2", "has_more": false
    }), |_, row| worker.apply(row, &key, &binding, false)).unwrap();
    assert_eq!(Checkpoint::open(state.path(), binding.project).unwrap().cursor(), 2);
    assert_eq!(fs::read_to_string(root.path().join("Later.md")).unwrap(), "later bytes");
    assert_eq!(fs::read_to_string(root.path().join(&recovery)).unwrap(), "legacy bytes");

    let mut worker = open(root.path(), state.path(), &binding);
    let activity = json!(worker.activity(&binding, None, None));
    assert_eq!(activity["renamePaths"], json!([{
        "path": recovery, "originalPath": legacy, "kind": "note"
    }]));
    fs::rename(root.path().join(&recovery), root.path().join("Renamed.md")).unwrap();
    worker.capture(scan(root.path()).unwrap(), &binding).unwrap();
    let queued = worker.journal.items[&item].pending.as_ref().unwrap();
    assert_eq!(queued.record.as_ref(), Some(&note("Renamed.md", "legacy bytes")));
}

#[cfg(windows)]
#[test]
fn external_move_to_legacy_name_holds_the_cloud_item_until_renamed() {
    let root = tempfile::tempdir().unwrap();
    let state = tempfile::tempdir().unwrap();
    let binding = binding(Uuid::new_v4());
    let key = zeroize::Zeroizing::new([15; 32]);
    let item = Uuid::new_v4();
    let legacy = format!("{}.md", "é".repeat(127));
    let mut worker = open(root.path(), state.path(), &binding);
    worker.apply(row(binding.project, item, 1, &key, Some(note("Note.md", "original"))),
        &key, &binding, false).unwrap();
    fs::rename(root.path().join("Note.md"), root.path().join(&legacy)).unwrap();

    let capture = worker.capture(scan(root.path()).unwrap(), &binding).unwrap();
    assert!(capture.blocked.contains(&item));
    assert!(worker.journal.items[&item].pending.is_none());
    assert!(capture.rename_paths.contains_key(&legacy));

    fs::rename(root.path().join(&legacy), root.path().join("Shorter.md")).unwrap();
    worker.capture(scan(root.path()).unwrap(), &binding).unwrap();
    assert_eq!(worker.journal.items[&item].pending.as_ref().unwrap().record.as_ref(),
        Some(&note("Shorter.md", "original")));
}

#[test]
fn repair_reconnects_a_moved_folder_and_rebuilds_without_changing_its_queue() {
    let fixture = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(fixture.path()).unwrap();
    let original = base.join("original");
    let moved = base.join("moved");
    let unrelated = base.join("unrelated");
    fs::create_dir(&original).unwrap();
    fs::create_dir(&unrelated).unwrap();
    fs::write(unrelated.join("Keep.md"), "an unrelated note").unwrap();
    let profile = base.join("profile");
    let source = binding_path(&profile, &original).unwrap();
    let destination = binding_path(&profile, &moved).unwrap();
    let mut binding = binding(Uuid::new_v4());
    repair::identify(&original, &mut binding).unwrap();
    save(&source, &binding, true).unwrap();
    let state = journal_dir(&source, &binding);
    let key = zeroize::Zeroizing::new([27; 32]);
    let item = Uuid::new_v4();
    let mut worker = open(&original, &state, &binding);
    worker.apply(row(binding.project, item, 1, &key, Some(note("Keep.md", "cloud"))), &key, &binding, false).unwrap();
    fs::write(original.join("Keep.md"), "pending local edit").unwrap();
    worker.capture(scan(&original).unwrap(), &binding).unwrap();
    let journal = fs::read(&worker.path).unwrap();
    let cursor = state.join(format!("pull-{}.json", binding.project));
    fs::write(&cursor, "unreadable cursor").unwrap();
    drop(worker);

    let wrong = binding_path(&profile, &unrelated).unwrap();
    assert!(repair::move_binding(&unrelated, &wrong, &source, binding.clone()).is_err());
    assert!(source.exists());
    assert!(!wrong.exists());
    fs::rename(&original, &moved).unwrap();
    repair::move_binding(&moved, &destination, &source, binding).unwrap();
    assert!(!source.exists());
    let binding = load(&destination).unwrap().unwrap();
    assert_eq!(journal_dir(&destination, &binding), state);
    rebuild(moved.clone(), &destination, &binding).unwrap();
    assert!(Checkpoint::open(&state, binding.project).unwrap().needs_rebuild());
    let worker = open(&moved, &state, &binding);
    assert_eq!(fs::read(&worker.path).unwrap(), journal);
    assert_eq!(worker.journal.items[&item].pending.as_ref().unwrap().record, Some(note("Keep.md", "pending local edit")));
    assert_eq!(fs::read_to_string(moved.join("Keep.md")).unwrap(), "pending local edit");

    let mut recovery = binding.clone();
    recovery.local = repair::LocalBinding::recovery_copy();
    let recovery_state = journal_dir(&source, &recovery);
    assert_ne!(recovery_state, state);
    fs::create_dir(&original).unwrap();
    let recovery = open(&original, &recovery_state, &recovery);
    assert!(recovery.journal.items.is_empty());
}

#[test]
fn capture_keeps_identity_and_latest_offline_bytes_across_restart() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("vault");
    let state = dir.path().join("state");
    fs::create_dir(&root).unwrap();
    fs::write(root.join("Old.md"), "first").unwrap();
    let binding = binding(Uuid::new_v4());
    let mut worker = open(&root, &state, &binding);
    worker.capture(scan(&root).unwrap(), &binding).unwrap();
    let id = *worker.journal.items.keys().next().unwrap();
    let mut worker = open(&root, &state, &binding);
    assert!(worker.journal.items[&id].due > now_ms());
    fs::rename(root.join("Old.md"), root.join("New.md")).unwrap();
    fs::write(root.join("New.md"), "outside edit").unwrap();
    worker.capture(scan(&root).unwrap(), &binding).unwrap();
    let worker = open(&root, &state, &binding);
    assert_eq!(worker.journal.items.len(), 1);
    assert_eq!(
        worker.journal.items[&id].pending.as_ref().unwrap().record,
        Some(note("New.md", "outside edit"))
    );
}

#[test]
fn narrow_selection_syncs_with_a_large_excluded_folder_and_holds_moves_into_it() {
    let project = tempfile::tempdir().unwrap();
    let state = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(project.path()).unwrap();
    let selected = root.join("Selected");
    let archive = root.join("Archive");
    fs::create_dir(&selected).unwrap();
    fs::create_dir(&archive).unwrap();
    for number in 0..MAX_ENTRIES {
        fs::File::create(archive.join(format!("{number}.md"))).unwrap();
    }

    let mut binding = binding(Uuid::new_v4());
    binding.selection.folders = vec!["Selected".into()];
    let id = Uuid::new_v4();
    let key = Zeroizing::new([17; 32]);
    let mut worker = open(&root, state.path(), &binding);
    worker.apply(row(binding.project, id, 1, &key, Some(note("Selected/Shared.md", "cloud"))),
        &key, &binding, false).unwrap();
    fs::write(selected.join("Shared.md"), "local edit").unwrap();
    let reviewed = consent::reviewed_entries(&root, &binding.selection).unwrap();
    assert!(reviewed.iter().any(|entry| entry.matches_source(
        "Selected/Shared.md", Kind::Note, Some(b"local edit")
    )));
    worker.capture(scan(&root).unwrap(), &binding).unwrap();
    assert_eq!(worker.journal.items[&id].pending.as_ref().unwrap().record,
        Some(note("Selected/Shared.md", "local edit")));

    fs::rename(selected.join("Shared.md"), archive.join("Moved.md")).unwrap();
    let capture = worker.capture(scan(&root).unwrap(), &binding).unwrap();
    assert!(capture.blocked.contains(&id));
    assert!(worker.journal.items[&id].pending.as_ref().unwrap().record.is_some());

    fs::rename(archive.join("Moved.md"), selected.join("Renamed.md")).unwrap();
    let capture = worker.capture(scan(&root).unwrap(), &binding).unwrap();
    assert!(!capture.blocked.contains(&id));
    assert_eq!(worker.journal.items[&id].pending.as_ref().unwrap().record,
        Some(note("Selected/Renamed.md", "local edit")));

    binding.selection.folders = vec!["Archive".into()];
    let issue = consent::reviewed_entries(&root, &binding.selection).err().unwrap();
    assert!(issue.contains(&archive.display().to_string()));
    assert!(issue.contains("20,000 entries"));
    let issue = worker.capture(scan(&root).unwrap(), &binding).err().unwrap();
    assert!(issue.to_string().contains(&archive.display().to_string()));
}

#[test]
fn missing_exclusion_holds_a_first_upload_claim_across_restart() {
    let fixture = tempfile::tempdir().unwrap();
    let root = fixture.path().join("vault");
    let state = fixture.path().join("state");
    fs::create_dir(&root).unwrap();
    fs::write(root.join("PreviouslyQueued.md"), "local bytes").unwrap();
    let mut binding = binding(Uuid::new_v4());
    let mut worker = open(&root, &state, &binding);
    worker.capture(scan(&root).unwrap(), &binding).unwrap();
    let (&id, item) = worker.journal.items.iter_mut().next().unwrap();
    item.claimed = Some(Claimed {
        operation: Uuid::new_v4(),
        base: 0,
        source: item.pending.take().unwrap(),
        ciphertext: None,
    });
    worker.save().unwrap();

    // A legacy exclusion can have no saved identity, and the old path may
    // already have disappeared by the time the worker reopens.
    binding.selection.excluded_notes.push("Private.md".into());
    let mut worker = open(&root, &state, &binding);
    let capture = worker.capture(scan(&root).unwrap(), &binding).unwrap();
    assert!(capture.blocked.contains(&id));
    assert!(worker.journal.items[&id].claimed.is_some());
}

#[test]
fn editor_move_retains_synced_item_after_an_atomic_save_and_restart() {
    let fixture = tempfile::tempdir().unwrap();
    let root = fixture.path().join("vault");
    let binding_path = fixture.path().join("binding.json");
    fs::create_dir(&root).unwrap();
    let binding = binding(Uuid::new_v4());
    let state = journal_dir(&binding_path, &binding);
    let id = Uuid::new_v4();
    let mut worker = open(&root, &state, &binding);
    let key = zeroize::Zeroizing::new([18; 32]);
    worker
        .apply(
            row(binding.project, id, 1, &key, Some(note("Old.md", "original"))),
            &key,
            &binding,
            false,
        )
        .unwrap();
    replace_note(&root, "Old.md", "offline save\r\n").unwrap();
    let root = worker.root.clone();
    let replacement = vault::note_identity(&root, "Old.md").unwrap();
    assert_ne!(worker.journal.items[&id].identity, Some(replacement));
    track_note_move(root.clone(), &binding_path, &binding, "Old.md", "New.md").unwrap();
    drop(worker);

    move_replacing_reservation(&root, "Old.md", "New.md").unwrap();
    assert_eq!(vault::note_identity(&root, "New.md").unwrap(), replacement);
    let mut worker = open(&root, &state, &binding);
    worker.capture(scan(&root).unwrap(), &binding).unwrap();
    let reopened = open(&root, &state, &binding);
    assert_eq!(reopened.journal.items.len(), 1);
    let item = &reopened.journal.items[&id];
    assert_eq!(item.revision, 1);
    assert_eq!(item.baseline, Some(note("Old.md", "original").stamp()));
    assert_eq!(
        item.pending.as_ref().unwrap().record,
        Some(note("New.md", "offline save\r\n"))
    );
}

#[test]
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn posix_case_rename_and_unicode_preserve_worker_identity() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("vault");
    let state = dir.path().join("state");
    fs::create_dir(&root).unwrap();
    let binding = binding(Uuid::new_v4());
    let before = "Réunion 🗒.md";
    let after = "re\u{301}union 🗒.md";
    let bytes = "original bytes\r\n";
    let mut worker = open(&root, &state, &binding);
    let id = Uuid::new_v4();
    let key = Zeroizing::new([19; 32]);
    worker
        .apply(
            row(binding.project, id, 1, &key, Some(note(before, bytes))),
            &key,
            &binding,
            false,
        )
        .unwrap();
    fs::rename(root.join(before), root.join("intermediate.md")).unwrap();
    fs::rename(root.join("intermediate.md"), root.join(after)).unwrap();
    let mut worker = open(&root, &state, &binding);
    worker.capture(scan(&root).unwrap(), &binding).unwrap();
    assert_eq!(worker.journal.items.len(), 1);
    let item = &worker.journal.items[&id];
    assert_eq!(item.revision, 1);
    let record = item.pending.as_ref().unwrap().record.as_ref().unwrap();
    assert_eq!(unix::nfc(&record.path), "réunion 🗒.md");
    assert_eq!(record.text.as_deref(), Some(bytes));
    assert_eq!(folded(before), folded(after));
}

#[test]
#[cfg(target_os = "macos")]
fn macos_case_sensitive_volume_keeps_bindings_and_upload_scope_separate() {
    let base = std::env::var_os("LODE_SYNC_CASE_SENSITIVE_TEST_DIR");
    let root = match &base {
        Some(path) => tempfile::tempdir_in(path),
        None => tempfile::tempdir(),
    }.unwrap();
    fs::create_dir(root.path().join("Ideas")).unwrap();
    let other = root.path().join("ideas");
    match fs::create_dir(&other) {
        Err(error) if base.is_none() && error.kind() == ErrorKind::AlreadyExists => return,
        result => result.unwrap(),
    }
    assert_ne!(macos::binding_root(&root.path().join("Ideas")).unwrap().1, macos::binding_root(&other).unwrap().1);
    fs::write(other.join("private.md"), "outside selection").unwrap();
    fs::write(root.path().join("Ideas/approved.md"), "inside selection").unwrap();
    let mut binding = binding(Uuid::new_v4());
    binding.selection.folders = vec!["Ideas".into()];
    let state = tempfile::tempdir().unwrap();
    let mut worker = open(root.path(), state.path(), &binding);
    worker.capture(scan(root.path()).unwrap(), &binding).unwrap();
    let pending = worker.journal.items.values().filter_map(|item| item.pending.as_ref()).map(|change| change.path.as_str()).collect::<Vec<_>>();
    assert_eq!(pending, ["Ideas/approved.md"]);
}

#[test]
#[cfg(target_os = "linux")]
fn linux_upload_scope_keeps_local_spellings_separate() {
    let mut binding = binding(Uuid::new_v4());
    binding.selection.folders = vec!["Idées".into()];
    assert!(scope(&binding, "Idées/approved.md", FileKind::Note, false));
    assert!(!scope(&binding, "idées/private.md", FileKind::Note, false));
    assert!(!scope(&binding, "Ide\u{301}es/private.md", FileKind::Note, false));
}

#[test]
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn posix_vault_refuses_links_and_attachment_collisions() {
    use std::os::unix::fs::symlink;
    let root = tempfile::tempdir().unwrap();
    let outside = tempfile::tempdir().unwrap();
    let secret = outside.path().join("private.md");
    fs::write(&secret, "external").unwrap();
    symlink(outside.path(), root.path().join("alias")).unwrap();
    symlink(&secret, root.path().join("link.md")).unwrap();
    assert!(vault::observe(root.path(), "link.md", FileKind::Note).is_err());
    assert!(vault::observe(root.path(), "alias/private.md", FileKind::Note).is_err());
    let aliased_root = root.path().join("alias");
    assert!(vault::observe(&aliased_root, "private.md", FileKind::Note).is_err());
    assert!(vault::create(root.path(), &note("alias/new.md", "cloud")).is_err());
    assert!(vault::retire(root.path(), &note("alias/private.md", "external").stamp(), FileKind::Note).is_err());
    assert_eq!(fs::read_to_string(secret).unwrap(), "external");
    assert!(!outside.path().join("new.md").exists());
    assert!(scan(root.path()).unwrap().is_empty());

    let path = "Documents/Imagem é.png";
    vault::create_attachment(root.path(), path, b"downloaded").unwrap();
    assert_eq!(vault::read_attachment(root.path(), path, 10).unwrap().as_slice(), b"downloaded");
    assert_eq!(vault::create_attachment(root.path(), path, b"must not replace").unwrap_err().kind(), ErrorKind::AlreadyExists);
    assert_eq!(fs::read(root.path().join(path)).unwrap(), b"downloaded");
}

#[test]
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn posix_retirement_recovers_writes_through_an_already_open_file() {
    let root = tempfile::tempdir().unwrap();
    let previous = note("note.md", "old");
    vault::create(root.path(), &previous).unwrap();
    let mut writer = fs::OpenOptions::new().append(true).open(root.path().join(&previous.path)).unwrap();
    vault::retire(root.path(), &previous.stamp(), FileKind::Note).unwrap();
    vault::create(root.path(), &note("note.md", "cloud")).unwrap();
    writer.write_all(b" with a late local edit").unwrap();
    let recovery = fs::read_dir(root.path().join(vault::RECOVERY)).unwrap().next().unwrap().unwrap();
    assert_eq!(fs::read_to_string(recovery.path().join("note.md")).unwrap(), "old with a late local edit");
    assert_eq!(fs::read_to_string(root.path().join("note.md")).unwrap(), "cloud");
    assert_eq!(scan(root.path()).unwrap().len(), 1);
}

#[test]
fn merged_note_is_requeued_against_the_remote_revision_and_keeps_its_id() {
    let root = tempfile::tempdir().unwrap();
    let state = tempfile::tempdir().unwrap();
    let mut binding = binding(Uuid::new_v4());
    binding.consent = consent::Consent::allow_empty_link();
    let key = Zeroizing::new([17; 32]);
    let item = Uuid::new_v4();
    let mut worker = open(root.path(), state.path(), &binding);
    let remote = note("Plan.md", "a\r\nb\r\nremote");
    let expected = note("Plan.md", "local\r\nb\r\nremote");
    worker.apply(row(binding.project, item, 1, &key, Some(note("Plan.md", "a\r\nb\r\nc"))), &key, &binding, false).unwrap();
    fs::write(root.path().join("Plan.md"), "local\r\nb\r\nc").unwrap();
    worker.capture(scan(root.path()).unwrap(), &binding).unwrap();
    let incoming = row(binding.project, item, 2, &key, Some(remote.clone()));
    worker.apply(incoming.clone(), &key, &binding, false).unwrap();

    let mut worker = open(root.path(), state.path(), &binding);
    worker.apply(incoming, &key, &binding, false).unwrap();
    worker.capture(scan(root.path()).unwrap(), &binding).unwrap();
    assert_eq!(worker.journal.items.len(), 1);
    assert_eq!(worker.journal.items[&item].revision, 2);
    assert_eq!(worker.journal.items[&item].baseline, Some(remote.stamp()));
    assert_eq!(worker.journal.items[&item].pending.as_ref().unwrap().record.as_ref(), Some(&expected));
    assert_eq!(fs::read_to_string(root.path().join("Plan.md")).unwrap(), expected.text.unwrap());
}

#[test]
fn download_first_adopts_matching_notes_and_preserves_collisions() {
    let root = tempfile::tempdir().unwrap();
    let state = tempfile::tempdir().unwrap();
    let mut binding = binding(Uuid::new_v4());
    binding.linked = true;
    binding.selection.folders.clear();
    let key = Zeroizing::new([17; 32]);
    let same = Uuid::new_v4();
    let different = Uuid::new_v4();
    fs::write(root.path().join("Same.md"), "same").unwrap();
    fs::write(root.path().join("Collision.md"), "local").unwrap();
    let mut worker = open(root.path(), state.path(), &binding);
    worker.apply(row(binding.project, same, 1, &key, Some(note("Same.md", "same"))), &key, &binding, false).unwrap();
    worker.apply(row(binding.project, different, 2, &key, Some(note("Collision.md", "cloud"))), &key, &binding, false).unwrap();
    let renamed = worker.journal.items[&different].baseline.as_ref().unwrap().path.clone();
    assert_ne!(renamed, "Collision.md");
    assert_eq!(worker.journal.items[&same].baseline, Some(note("Same.md", "same").stamp()));
    assert_eq!(fs::read_to_string(root.path().join(&renamed)).unwrap(), "cloud");
    assert_eq!(fs::read_to_string(root.path().join("Collision.md")).unwrap(), "local");

    binding.selection.folders = vec![".".into()];
    binding.consent = consent::Consent::allow_empty_link();
    worker.apply(row(binding.project, different, 3, &key, Some(note("Collision.md", "cloud updated"))), &key, &binding, false).unwrap();
    let catalog = scan(root.path()).unwrap();
    assert_eq!(catalog.len(), 3);
    worker.capture(catalog, &binding).unwrap();
    assert_eq!(worker.journal.items.len(), 2);
    assert_eq!(fs::read_to_string(root.path().join(&renamed)).unwrap(), "cloud updated");
    assert_eq!(fs::read_to_string(root.path().join("Collision.md")).unwrap(), "local");
}

#[test]
fn keep_both_resolves_a_dismissed_note_collision_at_separate_paths() {
    let root = tempfile::tempdir().unwrap();
    let state = tempfile::tempdir().unwrap();
    let mut binding = binding(Uuid::new_v4());
    binding.consent = consent::Consent::allow_empty_link();
    let binding_path = state.path().join("binding.json");
    let dir = journal_dir(&binding_path, &binding);
    let key = Zeroizing::new([17; 32]);
    let cloud_id = Uuid::new_v4();
    let original = "Collision.md";
    fs::write(root.path().join(original), "local").unwrap();
    let mut worker = open(root.path(), &dir, &binding);
    worker.capture(scan(&worker.root).unwrap(), &binding).unwrap();
    let local_id = *worker.journal.items.keys().next().unwrap();
    worker.apply(row(binding.project, cloud_id, 1, &key, Some(note(original, "cloud"))), &key, &binding, false).unwrap();
    let copy = worker.journal.items[&cloud_id].baseline.as_ref().unwrap().path.clone();
    assert_ne!(copy, original);
    let local = &worker.journal.items[&local_id];
    assert!(!worker.can_send(local_id, local, local.pending.as_ref().unwrap(), &binding, None));

    // Reopen a review an older client dismissed while the path was still blocked.
    worker.journal.note_reviews.clear();
    worker.save().unwrap();
    assert_eq!(json!(worker.activity(&binding, None, None))["noteReviews"], json!([copy]));
    let review = note_review(worker.root.clone(), &binding_path, &binding, &copy, false).unwrap();
    assert_eq!(review["collision"], true);
    assert_eq!(review["otherPath"], original);
    assert_eq!(review["other"], "local");
    assert_eq!(review["saved"], "cloud");

    let mut download_only = binding.clone();
    download_only.consent = Default::default();
    assert!(note_review(worker.root.clone(), &binding_path, &download_only, &copy, true).is_err());
    assert_eq!(
        note_review(worker.root.clone(), &binding_path, &binding, &copy, true).unwrap(),
        json!({"path": copy, "otherPath": original})
    );

    let mut worker = open(root.path(), &dir, &binding);
    let capture = worker.capture(scan(&worker.root).unwrap(), &binding).unwrap();
    let activity = json!(worker.activity(&binding, Some(&capture), None));
    assert_eq!(activity["noteReviews"], json!([]));
    assert_eq!(activity["uploads"], json!([copy]));
    assert_eq!(activity["blocked"], json!([original]));
    assert!(capture.blocked.contains(&local_id));

    // A newer revision still at the original cloud path updates the same
    // saved copy and leaves its rename queued.
    worker.apply(row(binding.project, cloud_id, 2, &key, Some(note(original, "cloud edit"))), &key, &binding, false).unwrap();
    let cloud = &worker.journal.items[&cloud_id];
    let rename = cloud.pending.clone().unwrap();
    assert_eq!(rename.record.as_ref(), Some(&note(&copy, "cloud edit")));
    assert!(worker.can_send(cloud_id, cloud, &rename, &binding, None));
    assert_eq!(fs::read_to_string(root.path().join(&copy)).unwrap(), "cloud edit");
    assert_eq!(fs::read_to_string(root.path().join(original)).unwrap(), "local");

    worker.journal.items.get_mut(&cloud_id).unwrap().pending = None;
    worker.acknowledge_upload(cloud_id, 3, &rename).unwrap();
    worker.save().unwrap();
    let mut worker = open(root.path(), &dir, &binding);
    let capture = worker.capture(scan(&worker.root).unwrap(), &binding).unwrap();
    let activity = json!(worker.activity(&binding, Some(&capture), None));
    assert_eq!(activity["noteReviews"], json!([]));
    assert_eq!(activity["blocked"], json!([]));
    assert_eq!(activity["uploads"], json!([original]));
    let local = &worker.journal.items[&local_id];
    assert!(worker.can_send(local_id, local, local.pending.as_ref().unwrap(), &binding, None));
    assert_eq!(worker.journal.items[&cloud_id].baseline, Some(note(&copy, "cloud edit").stamp()));
}

#[test]
fn note_conflicts_group_saved_copies_and_fence_keep_both() {
    let root = tempfile::tempdir().unwrap();
    let state = tempfile::tempdir().unwrap();
    let binding = binding(Uuid::new_v4());
    let binding_path = state.path().join("binding.json");
    let dir = journal_dir(&binding_path, &binding);
    let mut worker = open(root.path(), &dir, &binding);
    let original = "Plan.md";
    fs::write(root.path().join(original), "Peer").unwrap();
    for copy in ["First.md", "Second.md"] {
        fs::write(root.path().join(copy), copy).unwrap();
        worker.journal.note_reviews.insert(copy.into(), Some(original.into()));
    }
    worker.save().unwrap();
    assert_eq!(json!(worker.activity(&binding, None, None))["conflictNotes"], json!([original]));
    let review = note_conflicts(worker.root.clone(), &binding_path, &binding, original, None, &[]).unwrap();
    assert_eq!(review["copies"].as_array().unwrap().len(), 2);
    fs::write(root.path().join("First.md"), "Edited again").unwrap();
    assert!(note_conflicts(worker.root.clone(), &binding_path, &binding, original, review["revision"].as_str(), &[]).unwrap().is_null());
    let fresh = note_conflicts(worker.root.clone(), &binding_path, &binding, original, None, &[]).unwrap();
    note_conflicts(worker.root.clone(), &binding_path, &binding, original, fresh["revision"].as_str(), &[]).unwrap();
    assert!(note_conflicts(worker.root.clone(), &binding_path, &binding, original, None, &[]).unwrap().is_null());
    assert_eq!(fs::read_to_string(root.path().join("First.md")).unwrap(), "Edited again");
    assert_eq!(fs::read_to_string(root.path().join("Second.md")).unwrap(), "Second.md");
}

#[test]
fn pull_replay_and_both_directions_of_delete_conflict_preserve_local_data() {
    let root = tempfile::tempdir().unwrap();
    let state = tempfile::tempdir().unwrap();
    let binding = binding(Uuid::new_v4());
    let key = zeroize::Zeroizing::new([17; 32]);
    let id = Uuid::new_v4();
    let binding_path = state.path().join("binding.json");
    let dir = journal_dir(&binding_path, &binding);
    let mut worker = open(root.path(), &dir, &binding);
    worker
        .apply(
            row(
                binding.project,
                id,
                1,
                &key,
                Some(note("a.md", "remote original")),
            ),
            &key,
            &binding,
            false,
        )
        .unwrap();
    fs::write(root.path().join("a.md"), "local edit").unwrap();
    let delete = row(binding.project, id, 2, &key, None);
    worker.apply(delete.clone(), &key, &binding, false).unwrap();
    let mut worker = open(root.path(), &dir, &binding);
    worker.apply(delete, &key, &binding, false).unwrap();
    assert!(!root.path().join("a.md").exists());
    let files = scan(root.path()).unwrap();
    assert_eq!(files.len(), 1);
    assert_eq!(fs::read_to_string(root.path().join(&files[0].path)).unwrap(), "local edit");
    let review = note_review(worker.root.clone(), &binding_path, &binding, &files[0].path, false).unwrap();
    assert_eq!(review["saved"], "local edit");
    assert!(review["other"].is_null());

    // Older journals have the saved copy but don't yet have the review index.
    worker.journal.note_reviews.clear();
    worker.journal.note_reviews_indexed = false;
    worker.capture(files.clone(), &binding).unwrap();
    assert!(worker.journal.note_reviews.contains_key(&files[0].path));
    note_review(worker.root.clone(), &binding_path, &binding, &files[0].path, true).unwrap();
    let mut worker = open(root.path(), &dir, &binding);
    worker.capture(files.clone(), &binding).unwrap();
    assert!(worker.journal.note_reviews.is_empty());
    assert_eq!(fs::read_to_string(root.path().join(&files[0].path)).unwrap(), "local edit");

    worker
        .apply(
            row(binding.project, id, 3, &key, Some(note("a.md", "restored"))),
            &key,
            &binding,
            false,
        )
        .unwrap();
    fs::remove_file(root.path().join("a.md")).unwrap();
    worker
        .capture(scan(root.path()).unwrap(), &binding)
        .unwrap();
    worker
        .apply(
            row(
                binding.project,
                id,
                4,
                &key,
                Some(note("a.md", "remote edit")),
            ),
            &key,
            &binding,
            false,
        )
        .unwrap();
    assert!(!root.path().join("a.md").exists());
    let stamp = worker.journal.items[&id].baseline.as_ref().unwrap();
    assert_eq!(
        fs::read_to_string(root.path().join(&stamp.path)).unwrap(),
        "remote edit"
    );
}

#[test]
fn oversized_note_does_not_hold_pull_cursor_and_retries_after_restart() {
    let root = tempfile::tempdir().unwrap();
    let state = tempfile::tempdir().unwrap();
    let binding = binding(Uuid::new_v4());
    let key = Zeroizing::new([17; 32]);
    let item = Uuid::new_v4();
    let next = Uuid::new_v4();
    let mut worker = open(root.path(), state.path(), &binding);
    let mut checkpoint = Checkpoint::open(state.path(), binding.project).unwrap();
    let original = row(binding.project, item, 1, &key, Some(note("Large.md", "original")));
    checkpoint.apply_page(0, json!({
        "status": "ok", "changes": [original], "next_cursor": "1", "has_more": false
    }), |_, row| worker.apply(row, &key, &binding, false)).unwrap();

    let oversized = vec![b'x'; super::super::super::record::MAX_NOTE + 1];
    fs::write(root.path().join("Large.md"), &oversized).unwrap();
    let incoming = row(binding.project, item, 2, &key, Some(note("Large.md", "cloud edit")));
    let later = row(binding.project, next, 3, &key, Some(note("Later.md", "later change")));
    checkpoint.apply_page(1, json!({
        "status": "ok", "changes": [incoming, later], "next_cursor": "3", "has_more": false
    }), |_, row| worker.apply(row, &key, &binding, false)).unwrap();

    let mut worker = open(root.path(), state.path(), &binding);
    assert_eq!(Checkpoint::open(state.path(), binding.project).unwrap().cursor(), 3);
    assert_eq!(fs::read(root.path().join("Large.md")).unwrap(), oversized);
    assert_eq!(fs::read_to_string(root.path().join("Later.md")).unwrap(), "later change");
    assert_eq!(worker.journal.items[&item].revision, 1);
    assert_eq!(worker.journal.deferred[&item], incoming);
    let activity = json!(worker.activity(&binding, None, None));
    assert_eq!(activity["failedDownloads"], json!([{
        "path": "Large.md", "reason": super::super::super::record::NOTE_SIZE_LIMIT
    }]));
    assert!(!worker.retry_downloads(&key, &binding).unwrap());

    fs::write(root.path().join("Large.md"), "local edit").unwrap();
    assert!(worker.retry_downloads(&key, &binding).unwrap());
    let worker = open(root.path(), state.path(), &binding);
    assert_eq!(fs::read_to_string(root.path().join("Large.md")).unwrap(), "cloud edit");
    let copy = conflict_copy(note("Large.md", "local edit"), item, 2, "local");
    assert_eq!(fs::read_to_string(root.path().join(copy.path)).unwrap(), "local edit");
    assert!(worker.journal.deferred.is_empty());
    assert!(worker.journal.download_failures.is_empty());
}

#[test]
fn failed_conflict_copy_keeps_its_write_plan_and_allows_another_download() {
    let root = tempfile::tempdir().unwrap();
    let state = tempfile::tempdir().unwrap();
    let binding = binding(Uuid::new_v4());
    let key = Zeroizing::new([17; 32]);
    let item = Uuid::new_v4();
    let mut worker = open(root.path(), state.path(), &binding);
    worker.apply(row(binding.project, item, 1, &key, Some(note("Edit.md", "base"))), &key, &binding, false).unwrap();
    let local = note("Edit.md", "local edit");
    fs::write(root.path().join(&local.path), "local edit").unwrap();
    let copy = conflict_copy(local, item, 2, "local");
    fs::write(root.path().join(&copy.path), "occupied").unwrap();

    worker.apply(row(binding.project, item, 2, &key, Some(note("Edit.md", "cloud edit"))), &key, &binding, false).unwrap();
    worker.apply(row(binding.project, Uuid::new_v4(), 3, &key, Some(note("Other.md", "other"))), &key, &binding, false).unwrap();
    let mut worker = open(root.path(), state.path(), &binding);
    assert_eq!(fs::read_to_string(root.path().join("Edit.md")).unwrap(), "local edit");
    assert_eq!(fs::read_to_string(root.path().join("Other.md")).unwrap(), "other");
    assert_eq!(worker.journal.download_failures[&item].path, copy.path);
    assert_eq!(worker.journal.pending_applies[&item].revision, 2);
    worker.capture(scan(root.path()).unwrap(), &binding).unwrap();
    assert_eq!(worker.journal.items.len(), 2);
    fs::rename(root.path().join(&copy.path), root.path().join("Moved.md")).unwrap();
    worker.resume_applies(&binding).unwrap();
    assert_eq!(fs::read_to_string(root.path().join("Edit.md")).unwrap(), "cloud edit");
    assert_eq!(fs::read_to_string(root.path().join(&copy.path)).unwrap(), "local edit");
    assert_eq!(fs::read_to_string(root.path().join("Moved.md")).unwrap(), "occupied");
    assert!(worker.journal.pending_applies.is_empty());
    assert!(worker.journal.download_failures.is_empty());
}

#[test]
fn expired_snapshot_reports_retry_and_preserves_the_pull_cursor() {
    async_runtime::block_on(async {
        let root = tempfile::tempdir().unwrap();
        let state = tempfile::tempdir().unwrap();
        let binding = binding(Uuid::new_v4());
        let key = Zeroizing::new([17; 32]);
        let mut worker = open(root.path(), state.path(), &binding);
        let item = Uuid::new_v4();
        let partial = row(binding.project, item, 2, &key, Some(note("Cloud.md", "partial")));
        let latest = row(binding.project, item, 3, &key, Some(note("Cloud.md", "latest")));
        let pull = json!({"p_project_id": binding.project, "p_after": "0"});
        let snapshot = json!({"p_project_id": binding.project, "p_watermark": null, "p_after_item": null});
        let required = json!({"status": "snapshot_required"});
        let (api, session, server) = serve_sync_requests(vec![
            ("pull", pull.clone(), "200 OK", required.clone()),
            ("snapshot", snapshot.clone(), "200 OK", json!({
                "status": "ok", "items": [partial], "watermark": "2", "next_item": item, "has_more": true
            })),
            ("snapshot", json!({"p_project_id": binding.project, "p_watermark": "2", "p_after_item": item}),
                "200 OK", required.clone()),
            ("pull", pull, "200 OK", required),
            ("snapshot", snapshot, "200 OK", json!({
                "status": "ok", "items": [latest], "watermark": "3", "next_item": null, "has_more": false
            })),
        ]);
        let capture = Capture::default();
        let result = round(&mut worker, state.path(), &api, &session, &key, &binding, &capture).await;
        assert_eq!(result.unwrap_err(), "The cloud snapshot expired during download. Lode will retry.");
        assert_eq!(Checkpoint::open(state.path(), binding.project).unwrap().cursor(), 0);
        assert!(!root.path().join("Cloud.md").exists());

        let reply = round(&mut worker, state.path(), &api, &session, &key, &binding, &capture).await.unwrap();
        assert_eq!(reply["changed"], true);
        assert_eq!(reply["more"], true);
        assert!(reply["issue"].is_null());
        assert_eq!(Checkpoint::open(state.path(), binding.project).unwrap().cursor(), 3);
        assert_eq!(fs::read_to_string(root.path().join("Cloud.md")).unwrap(), "latest");
        server.join().unwrap();
    });
}

#[test]
fn failed_upload_retry_still_pulls_and_reuses_the_saved_request() {
    check_upload_retry(false);
}

#[test]
fn quota_blocked_upload_retry_allows_pull_and_a_queued_deletion() {
    check_upload_retry(true);
}

fn check_upload_retry(quota_blocked: bool) {
    async_runtime::block_on(async {
        let root = tempfile::tempdir().unwrap();
        let state = tempfile::tempdir().unwrap();
        let mut binding = binding(Uuid::new_v4());
        binding.consent = consent::Consent::allow_empty_link();
        let key = Zeroizing::new([17; 32]);
        let mut worker = open(root.path(), state.path(), &binding);
        fs::write(root.path().join("Local.md"), "queued edit").unwrap();
        let deleted_item = Uuid::new_v4();
        let mut pulled_rows = Vec::new();
        if quota_blocked {
            let previous = row(binding.project, deleted_item, 1, &key, Some(note("Deleted.md", "old")));
            worker.apply(previous.clone(), &key, &binding, false).unwrap();
            fs::remove_file(root.path().join("Deleted.md")).unwrap();
            pulled_rows.push(previous);
        }
        let capture = worker.capture(scan(root.path()).unwrap(), &binding).unwrap();
        let (&item, queued) = worker.journal.items.iter_mut().find(|(id, _)| **id != deleted_item).unwrap();
        let encoded = row(binding.project, item, 1, &key, Some(note("Local.md", "queued edit")));
        let claim = Claimed {
            operation: serde_json::from_value(encoded["operation_id"].clone()).unwrap(),
            base: 0,
            source: queued.pending.take().unwrap(),
            ciphertext: Some(encoded["ciphertext"].as_str().unwrap().into()),
        };
        queued.claimed = Some(claim.clone());
        if quota_blocked {
            worker.journal.items.get_mut(&deleted_item).unwrap().due = 0;
        }
        worker.save().unwrap();

        let push = claim.body(binding.project, item, FileKind::Note);
        let pull = json!({"p_project_id": binding.project, "p_after": "0"});
        let cursor = if quota_blocked { 2 } else { 1 };
        pulled_rows.push(row(binding.project, Uuid::new_v4(), cursor, &key, Some(note("Later.md", "downloaded"))));
        let (status, failure, reason) = if quota_blocked {
            ("400 Bad Request", json!({"code": "P0001", "message": "storage quota exceeded"}), "cloud storage limit")
        } else {
            ("422 Unprocessable Content", json!({}), "HTTP 422")
        };
        let mut replies = vec![
            ("push", push.clone(), status, failure),
            ("pull", pull, "200 OK", json!({
                "status": "ok", "changes": pulled_rows, "next_cursor": cursor.to_string(), "has_more": false
            })),
        ];
        if quota_blocked {
            replies.push(("push", json!({
                "p_project_id": binding.project, "p_item_id": deleted_item, "p_base_revision": "1",
                "p_kind": "note", "p_ciphertext": null
            }), "200 OK", json!({"status": "accepted", "revision": "3"})));
        }
        let uploaded_revision = if quota_blocked { "4" } else { "2" };
        replies.push(("push", push, "200 OK", json!({"status": "accepted", "revision": uploaded_revision})));
        let (api, session, server) = serve_sync_requests(replies);
        let reply = round(&mut worker, state.path(), &api, &session, &key, &binding, &capture).await.unwrap();
        assert_eq!(reply["changed"], true);
        let mut worker = open(root.path(), state.path(), &binding);
        assert_eq!(Checkpoint::open(state.path(), binding.project).unwrap().cursor(), cursor);
        assert_eq!(fs::read_to_string(root.path().join("Local.md")).unwrap(), "queued edit");
        assert_eq!(fs::read_to_string(root.path().join("Later.md")).unwrap(), "downloaded");
        if quota_blocked {
            let deleted = &worker.journal.items[&deleted_item];
            assert_eq!(deleted.revision, 3);
            assert!(deleted.baseline.is_none() && deleted.claimed.is_none() && deleted.pending.is_none());
        }
        let activity = json!(worker.activity(&binding, None, None));
        assert_eq!(activity["failedUploads"][0]["path"], "Local.md");
        assert!(activity["failedUploads"][0]["reason"].as_str().unwrap().contains(reason));
        round(&mut worker, state.path(), &api, &session, &key, &binding, &capture).await.unwrap();
        assert!(worker.journal.items[&item].claimed.is_none());
        assert!(worker.journal.upload_failures.is_empty());
        server.join().unwrap();
    });
}

#[test]
fn upload_batch_replays_exact_claims_after_restart_and_handles_mixed_results() {
    async_runtime::block_on(async {
        let root = tempfile::tempdir().unwrap();
        let state = tempfile::tempdir().unwrap();
        let mut binding = binding(Uuid::new_v4());
        let key = Zeroizing::new([17; 32]);
        for path in ["Accepted.md", "Conflict.md", "Quota.md"] {
            let mut file = fs::File::create(root.path().join(path)).unwrap();
            file.write_all(b"reviewed local edit").unwrap();
            file.sync_all().unwrap();
            // Consent fingerprints include timestamps. Keep this transport fixture's
            // modification time fixed while Windows finalizes its write metadata.
            let modified = std::time::UNIX_EPOCH + Duration::from_secs(1_700_000_000);
            file.set_times(fs::FileTimes::new().set_modified(modified)).unwrap();
        }
        binding.consent = consent::Consent::approve(
            &consent::reviewed_entries(root.path(), &binding.selection).unwrap(),
        );
        let mut worker = open(root.path(), state.path(), &binding);
        let capture = worker.capture(scan(root.path()).unwrap(), &binding).unwrap();
        let mut operations = Vec::new();
        let mut results = Vec::new();
        let mut accepted = Uuid::nil();
        let mut conflicted = Uuid::nil();
        let mut rejected = Uuid::nil();
        for (&id, item) in &mut worker.journal.items {
            let source = item.pending.take().unwrap();
            let encoded = row(binding.project, id, 1, &key, source.record.clone());
            let claim = Claimed {
                operation: serde_json::from_value(encoded["operation_id"].clone()).unwrap(),
                base: 0,
                ciphertext: Some(encoded["ciphertext"].as_str().unwrap().into()),
                source,
            };
            let operation = claim.operation;
            results.push(match claim.source.path.as_str() {
                "Accepted.md" => {
                    accepted = id;
                    json!({"operation_id": operation, "status": "accepted", "revision": "2"})
                }
                "Conflict.md" => {
                    conflicted = id;
                    let remote = row(binding.project, id, 1, &key, Some(note("Conflict.md", "cloud edit")));
                    json!({"operation_id": operation, "status": "conflict", "current": remote})
                }
                "Quota.md" => {
                    rejected = id;
                    json!({"operation_id": operation, "status": "rejected", "code": "storage_quota_exceeded"})
                }
                path => panic!("unexpected path {path}"),
            });
            operations.push(claim.operation_body(id, item.kind));
            item.claimed = Some(claim);
        }
        worker.save().unwrap();
        let batch = json!({"p_project_id": binding.project, "p_operations": operations});
        let (api, session, server) = serve_sync_requests(vec![
            ("push_batch", batch.clone(), "", Value::Null),
            ("push_batch", batch, "200 OK", json!(results)),
        ]);
        let first_send = worker.send(&api, &session, &key, &binding, &capture, true).await;
        assert!(matches!(first_send, Ok(false)), "first batch send returned {first_send:?}");
        assert!(worker.journal.first_sent.is_none());
        let mut worker = open(root.path(), state.path(), &binding);
        assert!(matches!(worker.send(&api, &session, &key, &binding, &capture, true).await, Ok(true)));
        assert_eq!(worker.journal.first_sent, binding.consent.approval_id());
        assert_eq!(worker.journal.items[&accepted].revision, 2);
        assert!(worker.journal.items[&accepted].claimed.is_none());
        assert_eq!(worker.journal.items[&conflicted].revision, 1);
        assert_eq!(fs::read_to_string(root.path().join("Conflict.md")).unwrap(), "cloud edit");
        assert!(worker.journal.items[&rejected].claimed.is_some());
        assert_eq!(worker.journal.upload_failures.len(), 1);
        assert!(worker.journal.upload_failures[&rejected].issue.reason.contains("cloud storage limit"));
        server.join().unwrap();
    });
}

fn serve_sync_requests(
    replies: Vec<(&'static str, Value, &'static str, Value)>,
) -> (Api, Session, std::thread::JoinHandle<()>) {
    use std::io::{BufRead, Read};
    use std::net::TcpListener;

    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let server = std::thread::spawn(move || {
        for (rpc, request, status, response) in replies {
            let (mut socket, _) = listener.accept().unwrap();
            socket.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
            let mut reader = io::BufReader::new(&mut socket);
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            assert!(line.starts_with(&format!("POST /rest/v1/rpc/lode_sync_{rpc} ")));
            let mut length = None;
            loop {
                line.clear();
                assert_ne!(reader.read_line(&mut line).unwrap(), 0);
                if line == "\r\n" { break; }
                if let Some(value) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                    length = Some(value.trim().parse().unwrap());
                }
            }
            let mut body = vec![0; length.unwrap()];
            reader.read_exact(&mut body).unwrap();
            let mut actual: Value = serde_json::from_slice(&body).unwrap();
            if rpc == "push" && request.get("p_operation_id").is_none() {
                let operation = actual.as_object_mut().unwrap().remove("p_operation_id").unwrap();
                assert!(!serde_json::from_value::<Uuid>(operation).unwrap().is_nil());
            }
            assert_eq!(actual, request);
            if status.is_empty() {
                continue; // Drop the connection after reading the exact request.
            }
            let response = response.to_string();
            write!(socket, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{response}", response.len()).unwrap();
        }
    });
    let api = Api {
        url: Url::parse(&format!("http://{address}/")).unwrap(),
        key: "fixture".into(),
        client: Client::builder().timeout(Duration::from_secs(5)).no_proxy().build().unwrap(),
    };
    let session = Session {
        access: "fixture".into(),
        id: Uuid::nil(),
        email: String::new(),
        expires_at: Instant::now(),
    };
    (api, session, server)
}

#[test]
fn unsafe_windows_paths_are_rejected_and_journal_replays_after_retirement() {
    for path in [
        "../note.md",
        "C:/note.md",
        "NUL.md",
        "COM¹.md",
        "folder /a.md",
        "folder\\a.md",
        "Lode Trash/a.md",
        "a.md:stream",
    ] {
        assert!(!vault::path_ok(path, FileKind::Note), "{path}");
    }
    let root = tempfile::tempdir().unwrap();
    let state = tempfile::tempdir().unwrap();
    let binding = binding(Uuid::new_v4());
    let mut worker = open(root.path(), state.path(), &binding);
    let id = Uuid::new_v4();
    let before = note("old.md", "old");
    let after = note("new.md", "new");
    vault::create(&worker.root, &before).unwrap();
    worker.journal.applying = Some(Apply {
        item: id,
        revision: 3,
        kind: FileKind::Note,
        retire: Some(before.stamp()),
        write: Some(after.clone()),
        preserve: vec![],
        policy_paths: vec![before.path.clone(), after.path.clone()],
        last_path: Some(after.path.clone()),
        merge_base: None,
        collision_path: None,
        copied_from: None,
        recovered_from: None,
    });
    worker.save().unwrap();
    vault::retire(&worker.root, &before.stamp(), FileKind::Note).unwrap();
    let mut worker = open(root.path(), state.path(), &binding);
    worker.resume_applies(&binding).unwrap();
    assert_eq!(
        fs::read_to_string(root.path().join(after.path)).unwrap(),
        "new"
    );
    assert_eq!(worker.journal.items[&id].revision, 3);
}

#[test]
fn folder_move_does_not_remove_unsynced_children() {
    let root = tempfile::tempdir().unwrap();
    let state = tempfile::tempdir().unwrap();
    let binding = binding(Uuid::new_v4());
    let mut worker = open(root.path(), state.path(), &binding);
    let previous = Record {
        path: "old".into(),
        text: None,
    };
    let next = Record {
        path: "new".into(),
        text: None,
    };
    vault::create(&worker.root, &previous).unwrap();
    fs::write(root.path().join("old/local.pdf"), "not synced").unwrap();
    let item = Uuid::new_v4();
    worker.journal.pending_applies.insert(item, Apply {
        item,
        revision: 1,
        kind: FileKind::Folder,
        retire: Some(previous.stamp()),
        write: Some(next),
        preserve: vec![],
        policy_paths: vec!["old".into(), "new".into()],
        last_path: None,
        merge_base: None,
        collision_path: None,
        copied_from: None,
        recovered_from: None,
    });
    worker.save().unwrap();
    worker.resume_applies(&binding).unwrap();
    worker.clean_retired_folders(&binding).unwrap();
    assert!(root.path().join("new").is_dir());
    assert_eq!(
        fs::read_to_string(root.path().join("old/local.pdf")).unwrap(),
        "not synced"
    );
    fs::remove_file(root.path().join("old/local.pdf")).unwrap();
    worker.clean_retired_folders(&binding).unwrap();
    assert!(!root.path().join("old").exists());
}

async fn sweep(
    root: &Path,
    dir: &Path,
    binding: &Binding,
    api: &Api,
    session: &Session,
    key: &crypto::Key,
) -> Result<()> {
    let mut worker = open(root, dir, binding);
    if binding.consent.paused() {
        return Ok(());
    }
    worker.resume_applies(binding).map_err(local_error)?;
    let capture = worker.capture(scan(root)?, binding).map_err(local_error)?;
    // No fake clocks for the debounce unit test. Here, make queued work due
    // immediately so the test can use the actual PostgREST worker round.
    for item in worker.journal.items.values_mut() {
        item.due = 0;
    }
    round(&mut worker, dir, api, session, key, binding, &capture).await?;
    Ok(())
}

pub(in crate::lode_sync::windows_beta::project) enum CursorFixture<'a> {
    Local(&'a Path),
    Staging,
}

pub(in crate::lode_sync::windows_beta::project) async fn verify_two_vaults(
    api: &Api,
    session: &Session,
    cursor_fixture: Option<CursorFixture<'_>>,
) -> Result<()> {
    let id = Uuid::new_v4();
    let (key, envelope, _) = crypto::new_project(id, "two disposable windows vaults")?;
    api.post::<Value>(
        "rest/v1/rpc/lode_sync_create_project",
        Some(&session.access),
        json!({"p_project_id": id, "p_key_envelope": STANDARD.encode(envelope)}),
    )
    .await
    .map_err(|e| e.message())?;
    let result = async {
        let dir = tempfile::tempdir().map_err(local_error)?;
        let a = dir.path().join("a");
        let b = dir.path().join("b");
        let pa = dir.path().join("a.json");
        let pb = dir.path().join("b.json");
        let sa = journal_dir(&pa, &binding(id));
        let sb = journal_dir(&pb, &binding(id));
        fs::create_dir(&a).map_err(local_error)?;
        fs::create_dir(&b).map_err(local_error)?;
        fs::write(a.join("a.md"), "start").map_err(local_error)?;
        let a0 = binding(id);
        let sel = a0.selection.clone();
        let a_policy = consent::confirm(&a, consent::prepare(&a, pa.clone(), a0, sel.clone())?)?;
        let mut b0 = binding(id);
        b0.linked = true;
        b0.selection.folders.clear();
        // Hold a loopback port without serving HTTP to force a transport failure.
        // Both the first upload and a later rename must survive worker restarts.
        let disconnected =
            std::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)).map_err(local_error)?;
        let address = disconnected.local_addr().map_err(local_error)?;
        let offline = Api {
            url: Url::parse(&format!("http://{address}/")).map_err(|e| e.to_string())?,
            key: String::new(),
            client: Client::builder()
                .timeout(Duration::from_millis(500))
                .no_proxy()
                .build()
                .map_err(|e| e.to_string())?,
        };
        let offline_session = Session {
            access: "test-placeholder".into(),
            id: session.id,
            email: String::new(),
            expires_at: Instant::now(),
        };
        let failure = sweep(&a, &sa, &a_policy, &offline, &offline_session, &key).await;
        let offline_error = ApiError::Offline.message();
        if failure.err().as_deref() != Some(offline_error.as_str())
            || !open(&a, &sa, &a_policy)
                .journal
                .items
                .values()
                .any(|item| {
                    item.pending.as_ref().and_then(|op| op.record.as_ref())
                        == Some(&note("a.md", "start"))
                })
        {
            return Err("Transport failure did not preserve the queued edit across restart".into());
        }
        sweep(&a, &sa, &a_policy, api, session, &key).await?;
        sweep(&b, &sb, &b0, api, session, &key).await?;
        if fs::read_to_string(b.join("a.md")).map_err(local_error)? != "start" {
            return Err("Initial pull mismatch".into());
        }
        let mut b_policy = consent::confirm(&b, consent::prepare(&b, pb.clone(), b0, sel)?)?;
        let original_item = open(&a, &sa, &a_policy)
            .journal
            .items
            .into_keys()
            .next()
            .ok_or("Missing original synced note")?;
        let edited = "edited in Lode while offline\r\n";
        replace_note(&a, "a.md", edited).map_err(local_error)?;
        track_note_move(
            dunce::canonicalize(&a).map_err(local_error)?,
            &pa,
            &a_policy,
            "a.md",
            "moved.md",
        )?;
        move_replacing_reservation(&a, "a.md", "moved.md").map_err(local_error)?;
        let failure = sweep(&a, &sa, &a_policy, &offline, &offline_session, &key).await;
        drop(disconnected);
        let reopened = open(&a, &sa, &a_policy);
        if failure.err().as_deref() != Some(offline_error.as_str())
            || reopened.journal.items.len() != 1
            || reopened
                .journal
                .items
                .get(&original_item)
                .and_then(|item| item.pending.as_ref().and_then(|op| op.record.as_ref()))
                != Some(&note("moved.md", edited))
        {
            return Err("Offline rename and edit did not survive restart as one item".into());
        }
        sweep(&a, &sa, &a_policy, api, session, &key).await?;
        sweep(&b, &sb, &b_policy, api, session, &key).await?;
        if scan(&b)?.len() != 1
            || fs::read_to_string(b.join("moved.md")).map_err(local_error)? != edited
        {
            return Err("Peer did not receive exactly one renamed note with the latest bytes".into());
        }
        let history = history::history_page(
            dunce::canonicalize(&b).map_err(local_error)?,
            &pb,
            &b_policy,
            &key,
            api,
            session,
            &original_item.to_string(),
            None,
        )
        .await?;
        let versions = history["versions"].as_array().ok_or("Missing note history")?;
        if versions.len() != 2
            || versions[0]["path"] != "moved.md"
            || versions[0]["preview"] != edited
            || versions[1]["path"] != "a.md"
            || versions[1]["preview"] != "start"
        {
            return Err("The original sync item did not retain both note versions".into());
        }
        // Refresh B's still-unused first-upload review after the incoming rename.
        fs::write(b.join("moved.md"), "edit on B").map_err(local_error)?;
        let sel = b_policy.selection.clone();
        b_policy = consent::confirm(&b, consent::prepare(&b, pb.clone(), b_policy, sel)?)?;
        fs::write(a.join("moved.md"), "edit on A").map_err(local_error)?;
        let mut writer = open(&a, &sa, &a_policy);
        writer.capture(scan(&a)?, &a_policy).map_err(local_error)?;
        let (&item, queued) = writer
            .journal
            .items
            .iter()
            .find(|(_, item)| item.pending.is_some())
            .ok_or("Missing queued edit on A")?;
        let kind = queued.kind;
        let source = queued.pending.clone().unwrap();
        let claim = writer.claim(api, session, &key, item, source).await.map_err(|error| match error {
            SendError::Failed(message) | SendError::WriteBlocked(message) => message,
            SendError::Journal(error) => local_error(error),
        })?;
        let committed: Value = api
            .post(
                "rest/v1/rpc/lode_sync_push",
                Some(&session.access),
                claim.body(id, item, kind),
            )
            .await
            .map_err(|e| e.message())?;
        // Lose the acknowledgment and reopen the worker. Its retry must use
        // the same operation ID and must not append another server revision.
        drop(writer);
        sweep(&a, &sa, &a_policy, api, session, &key).await?;
        let recovered = open(&a, &sa, &a_policy);
        let saved = &recovered.journal.items[&item];
        if saved.claimed.is_some()
            || saved.revision != revision(&committed["revision"]).map_err(local_error)?
        {
            return Err("Committed edit did not replay against its original revision".into());
        }
        sweep(&b, &sb, &b_policy, api, session, &key).await?;
        let b_contents = scan(&b)?
            .into_iter()
            .filter(|entry| entry.kind == Kind::Note)
            .map(|entry| fs::read_to_string(b.join(entry.path)))
            .collect::<io::Result<HashSet<_>>>()
            .map_err(local_error)?;
        if b_contents != HashSet::from(["edit on A".into(), "edit on B".into()]) {
            return Err("Competing notes were not both preserved".into());
        }

        // Exercise the actual worker and server in both orderings: the device
        // that reconnects second has either a pending delete or a pending edit.
        for (name, local_delete) in [("local-delete.md", true), ("local-edit.md", false)] {
            fs::write(a.join(name), "common baseline").map_err(local_error)?;
            sweep(&a, &sa, &a_policy, api, session, &key).await?;
            sweep(&b, &sb, &b_policy, api, session, &key).await?;
            if fs::read_to_string(b.join(name)).map_err(local_error)? != "common baseline" {
                return Err(format!("Missing shared baseline for {name}"));
            }
            let expected = if local_delete {
                fs::remove_file(b.join(name)).map_err(local_error)?;
                fs::write(a.join(name), "remote edit versus local delete").map_err(local_error)?;
                "remote edit versus local delete"
            } else {
                fs::write(b.join(name), "pending edit versus tombstone").map_err(local_error)?;
                fs::remove_file(a.join(name)).map_err(local_error)?;
                "pending edit versus tombstone"
            };
            open(&b, &sb, &b_policy)
                .capture(scan(&b)?, &b_policy)
                .map_err(local_error)?;
            sweep(&a, &sa, &a_policy, api, session, &key).await?;
            let before = Checkpoint::open(&sb, id).map_err(local_error)?.cursor();
            if let (false, Some(fixture)) = (local_delete, &cursor_fixture) {
                expire_fixture_cursor(fixture, api, session, id, before).await?;
            }
            sweep(&b, &sb, &b_policy, api, session, &key).await?;
            let recovered = fs::read_dir(&b)
                .map_err(local_error)?
                .filter_map(|entry| entry.ok())
                .find(|entry| {
                    entry.file_name().to_string_lossy().starts_with(&format!(
                        "{} (sync conflict ",
                        name.trim_end_matches(".md")
                    ))
                })
                .ok_or_else(|| format!("No recovery copy for {name}"))?;
            let checkpoint = Checkpoint::open(&sb, id).map_err(local_error)?.cursor();
            if b.join(name).exists()
                || fs::read_to_string(recovered.path()).map_err(local_error)? != expected
                || checkpoint <= before
            {
                return Err(format!("The delete or edited bytes did not survive for {name}"));
            }
            if !local_delete {
                sweep(&b, &sb, &b_policy, api, session, &key).await?;
                sweep(&a, &sa, &a_policy, api, session, &key).await?;
                if fs::read_to_string(a.join(recovered.file_name())).map_err(local_error)?
                    != expected
                {
                    return Err("Recovered pending edit did not sync back to the peer".into());
                }
            }
        }

        fs::create_dir(a.join("kept")).map_err(local_error)?;
        sweep(&a, &sa, &a_policy, api, session, &key).await?;
        sweep(&b, &sb, &b_policy, api, session, &key).await?;
        if !b.join("kept").is_dir() {
            return Err("The included folder did not sync to the peer".into());
        }
        // Pause and narrowing must both fence an existing durable upload.
        let cloud = |after: String| {
            api.post::<Value>(
                "rest/v1/rpc/lode_sync_pull",
                Some(&session.access),
                json!({"p_project_id": id, "p_after": after}),
            )
        };
        let after = Checkpoint::open(&sb, id).map_err(local_error)?.cursor().to_string();
        fs::write(b.join("moved.md"), "queued on B").map_err(local_error)?;
        let has_queued_edit = |policy: &Binding| {
            open(&b, &sb, policy).journal.items.values().any(|item| {
                item.pending.as_ref().and_then(|op| op.record.as_ref())
                    == Some(&note("moved.md", "queued on B"))
            })
        };
        open(&b, &sb, &b_policy)
            .capture(scan(&b)?, &b_policy)
            .map_err(local_error)?;
        consent::set_paused(&pb, &mut b_policy, true)?;
        sweep(&b, &sb, &b_policy, api, session, &key).await?;
        if !has_queued_edit(&b_policy)
            || cloud(after.clone()).await.map_err(|e| e.message())?["changes"] != json!([])
        {
            return Err("Pause sent or discarded a queued edit".into());
        }
        consent::set_paused(&pb, &mut b_policy, false)?;

        // A narrower approval neither emits a deletion nor sends the queued
        // edit. Later edits to the now-excluded note also stay local.
        let mut narrow = b_policy.selection.clone();
        narrow.excluded_notes.push("moved.md".into());
        b_policy = consent::confirm(&b, consent::prepare(&b, pb.clone(), b_policy, narrow)?)?;
        sweep(&b, &sb, &b_policy, api, session, &key).await?;
        if !has_queued_edit(&b_policy) {
            return Err("Excluding the note discarded its queued edit".into());
        }
        fs::write(b.join("moved.md"), "excluded local edit").map_err(local_error)?;
        sweep(&b, &sb, &b_policy, api, session, &key).await?;
        let later = cloud(after).await.map_err(|e| e.message())?;
        if later["changes"].as_array().is_none_or(|rows| {
            rows.iter()
                .any(|row| row["item_id"] == json!(item) || row["ciphertext"].is_null())
        }) || fs::read_to_string(b.join("moved.md")).map_err(local_error)? != "excluded local edit"
        {
            return Err("Narrowing the selection removed a local or cloud note".into());
        }
        let after = later["next_cursor"].as_str().ok_or("Missing scope cursor")?;
        let mut narrow = b_policy.selection.clone();
        narrow.folders = vec!["kept".into()];
        narrow.excluded_notes.clear();
        b_policy = consent::confirm(&b, consent::prepare(&b, pb.clone(), b_policy, narrow)?)?;
        sweep(&b, &sb, &b_policy, api, session, &key).await?;
        sweep(&a, &sa, &a_policy, api, session, &key).await?;
        if cloud(after.into()).await.map_err(|e| e.message())?["changes"] != json!([])
            || fs::read_to_string(a.join("moved.md")).map_err(local_error)? != "edit on A"
            || fs::read_to_string(b.join("moved.md")).map_err(local_error)? != "excluded local edit"
        {
            return Err("Narrowing folder scope changed local or cloud notes".into());
        }
        consent::set_paused(&pb, &mut b_policy, true)?;
        fs::remove_file(a.join("moved.md")).map_err(local_error)?;
        sweep(&a, &sa, &a_policy, api, session, &key).await?;
        sweep(&b, &sb, &b_policy, api, session, &key).await?;
        if fs::read_to_string(b.join("moved.md")).map_err(local_error)? != "excluded local edit" {
            return Err("Pause applied an incoming tombstone".into());
        }
        let a_root = dunce::canonicalize(&a).map_err(local_error)?;
        let items = history::history_items(a_root.clone(), &pa, &a_policy, &key)?;
        if !items.as_array().is_some_and(|items| items.iter().any(|entry| {
            entry["itemId"] == json!(item) && entry["deleted"] == true && entry["path"] == "moved.md"
        })) {
            return Err("History omitted a synced note after its deletion".into());
        }
        let item_id = item.to_string();
        let page = history::history_page(a_root.clone(), &pa, &a_policy, &key, api, session, &item_id, None).await?;
        let current = page["currentRevision"].as_str().ok_or("Missing tombstone revision")?;
        let prior = page["versions"].as_array().and_then(|versions| versions.iter().find(|version| {
            version["path"] == "a.md" && version["preview"] == "start"
        })).and_then(|version| version["revision"].as_str()).ok_or("Missing original note version")?;
        history::restore_revision(a_root, &pa, &a_policy, &key, api, session, &item_id, prior, current).await?;
        sweep(&a, &sa, &a_policy, api, session, &key).await?;
        if a.join("moved.md").exists() || fs::read_to_string(a.join("a.md")).map_err(local_error)? != "start" {
            return Err("Restoring a deleted note did not recreate its historical path and contents".into());
        }
        // Local only: expire access with both vaults open, then run another
        // worker pass. Deadline denial must never be interpreted as deletions.
        if let Some(CursorFixture::Local(backend)) = cursor_fixture.as_ref() {
            let owner = session.id;
            let set_access = |access: &str| {
                let sql = format!(
                    "update lode_sync.accounts set {access}
                     where user_id = '{owner}' and exists (select 1 from lode_sync.projects
                     where id = '{id}' and owner_id = '{owner}')"
                );
                std::process::Command::new("supabase").arg("--workdir").arg(backend)
                    .args(["db", "query", "--local", &sql]).output().map_err(local_error)
                    .and_then(|out| out.status.success().then_some(()).ok_or("Could not set local expiry fixture.".into()))
            };
            consent::set_paused(&pb, &mut b_policy, false)?;
            for root in [&a, &b] {
                fs::write(root.join("kept.pdf"), b"local attachment\0").map_err(local_error)?;
            }
            set_access("retain_until = now(), paid_until = null")?;
            let swept_a = sweep(&a, &sa, &a_policy, api, session, &key).await;
            let swept_b = sweep(&b, &sb, &b_policy, api, session, &key).await;
            let missing = cloud("0".into()).await;
            set_access("retain_until = null, paid_until = '2099-01-01T00:00:00Z'")?;
            if swept_a.is_ok() || swept_b.is_ok() || !missing.is_err_and(|error| error.project_missing())
                || fs::read(a.join("a.md")).map_err(local_error)? != b"start"
                || fs::read(b.join("moved.md")).map_err(local_error)? != b"excluded local edit"
            {
                return Err("Cloud expiry did not preserve worker notes on both vaults".into());
            }
            for root in [&a, &b] {
                if fs::read(root.join("kept.pdf")).map_err(local_error)? != b"local attachment\0" {
                    return Err("Cloud expiry did not preserve a local attachment".into());
                }
            }
        }
        Ok(())
    }
    .await;
    let cleanup = api
        .post::<Value>(
            "rest/v1/rpc/lode_sync_delete_project",
            Some(&session.access),
            json!({"p_project_id": id}),
        )
        .await;
    result.and_then(|_| cleanup.map(|_| ()).map_err(|e| e.message()))
}

async fn expire_fixture_cursor(
    fixture: &CursorFixture<'_>,
    api: &Api,
    session: &Session,
    project: Uuid,
    cursor: u64,
) -> Result<()> {
    let owner = session.id;
    let mut query = std::process::Command::new("supabase");
    let fixture_guard = match fixture {
        CursorFixture::Local(backend) if api.url.as_str() == "http://127.0.0.1:54321/" => {
            query
                .arg("--workdir")
                .arg(backend)
                .args(["db", "query", "--local"]);
            ""
        }
        CursorFixture::Staging if api.url.as_str() == "https://aelsjqprekkxsbwlwewy.supabase.co/" => {
            query.args([
                "db", "query", "--linked", "--project-ref", "aelsjqprekkxsbwlwewy",
            ]);
            "and exists (select 1 from auth.users u where u.id = p.owner_id
                         and u.email ~ '^lode-staging-smoke-[a-f0-9-]+@example[.]invalid$'
                         and u.created_at > now() - interval '1 hour')"
        }
        _ => return Err("Cursor expiry requires the configured fixture stack".into()),
    };
    // Advance only the fresh test project's floor, and only when the head is
    // a current note tombstone. The UPDATE leaves the tombstone intact.
    let sql = format!("update lode_sync.projects p set floor = p.head
        where p.id = '{project}' and p.owner_id = '{owner}' and p.deleted_at is null
        and p.floor <= {cursor} and p.head > {cursor} {fixture_guard}
        and exists (select 1 from lode_sync.items i
            join lode_sync.versions v on v.project_id = i.project_id and v.revision = i.revision
            where i.project_id = p.id and i.revision = p.head
            and v.kind = 'note' and v.ciphertext is null and v.attachment_id is null)");
    let query = query.arg(sql).output().map_err(local_error)?;
    if !query.status.success() {
        return Err(format!(
            "Could not expire the fixture cursor: {}",
            String::from_utf8_lossy(&query.stderr).trim()
        ));
    }
    let response: Value = api
        .post(
            "rest/v1/rpc/lode_sync_pull",
            Some(&session.access),
            json!({"p_project_id": project, "p_after": cursor.to_string()}),
        )
        .await
        .map_err(|e| e.message())?;
    if response["status"] != "snapshot_required" {
        return Err("The test server did not expire the fixture cursor".into());
    }
    Ok(())
}
