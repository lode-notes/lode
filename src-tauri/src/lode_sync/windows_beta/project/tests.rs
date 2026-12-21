use super::*;
use crate::lode_sync::windows_beta::outbox::{Base, Kind as UploadKind, Outbox};
use crate::lode_sync::windows_beta::pull::{Checkpoint, Outcome};

fn selection() -> Selection {
    Selection {
        folders: vec!["Archive/Selected".into()],
        excluded_notes: vec!["Archive/Selected/Private.md".into()],
        attachments: true,
        automatic_attachments: false,
        follow_attachment_changes: false,
    }
}

fn fixture(root: &Path) -> std::io::Result<()> {
    fs::create_dir_all(root.join("Archive/Selected/Empty"))?;
    fs::create_dir_all(root.join(".lode"))?;
    for file in [
        "Archive/Selected/Read.md",
        "Archive/Selected/Private.md",
        "Archive/Outside.md",
        "Archive/Selected/image.png",
        "Archive/Selected/secrets.txt",
        ".lode/Plugin.md",
    ] {
        fs::write(root.join(file), b"disposable data")?;
    }
    Ok(())
}

#[test]
fn preview_limits_scope_and_rejects_competing_git() {
    let vault = tempfile::tempdir().unwrap();
    fixture(vault.path()).unwrap();
    let selected = preview(scan(vault.path()).unwrap(), &selection()).unwrap();
    assert_eq!(
        selected
            .iter()
            .map(|entry| entry.path.as_str())
            .collect::<Vec<_>>(),
        [
            "Archive",
            "Archive/Selected",
            "Archive/Selected/Empty",
            "Archive/Selected/Read.md",
            "Archive/Selected/image.png",
        ]
    );
    assert_eq!(
        fs::read(vault.path().join("Archive/Selected/Private.md")).unwrap(),
        b"disposable data"
    );
    let mut bad = selection();
    bad.folders.push("../Outside".into());
    assert!(preview(scan(vault.path()).unwrap(), &bad).is_err());
    fs::write(vault.path().join("Archive/.git"), "gitdir: somewhere").unwrap();
    let issue = scan(vault.path()).err().unwrap();
    assert!(issue.contains(&vault.path().join("Archive").display().to_string()));
    assert!(issue.contains(GIT_PROJECT));
    assert_eq!(
        scan(&vault.path().join("Archive/Selected"))
            .err()
            .as_deref(),
        Some(GIT_PROJECT)
    );
}

#[test]
fn link_requires_an_empty_vault_and_leaves_existing_content_alone() {
    let vault = tempfile::tempdir().unwrap();
    #[cfg(target_os = "macos")]
    fs::write(vault.path().join(".DS_Store"), b"Finder metadata").unwrap();
    assert!(check_link_destination(vault.path()).is_ok());
    let private = vault.path().join(".private");
    fs::write(&private, b"unchanged").unwrap();
    assert!(check_link_destination(vault.path()).is_err());
    assert_eq!(fs::read(private).unwrap(), b"unchanged");
    let repo = vault.path().join("repo");
    let empty = repo.join("empty");
    fs::create_dir_all(&empty).unwrap();
    fs::write(repo.join(".git"), "gitdir: somewhere").unwrap();
    assert_eq!(check_link_destination(&empty).unwrap_err(), GIT_PROJECT);
}

#[test]
fn one_drive_detection_blocks_descendants_but_not_siblings() {
    let profile = tempfile::tempdir().unwrap();
    let one_drive = profile.path().join("OneDrive - Test Org");
    let inside = one_drive.join("Documents/Vault");
    let outside = profile.path().join("OneDrive - Test Org Local/Vault");
    for vault in [&inside, &outside] {
        fs::create_dir_all(vault).unwrap();
    }
    let canonical = dunce::canonicalize(&inside).unwrap();
    let upper_case = canonical.to_string_lossy().to_uppercase();
    assert_eq!(
        check_one_drive_roots(Path::new(&upper_case), [&one_drive]).unwrap_err(),
        ONEDRIVE_PROJECT
    );
    assert!(check_one_drive_roots(&dunce::canonicalize(outside).unwrap(), [&one_drive]).is_ok());
}

#[test]
#[cfg(windows)]
#[ignore = "requires Git and a OneDrive root configured on this Windows host"]
fn lode_sync_windows_competing_services() {
    let scratch = tempfile::tempdir().unwrap();
    // A separate Git directory creates a real .git pointer file in the worktree.
    let repo = scratch.path().join("repo");
    fs::create_dir(&repo).unwrap();
    assert!(std::process::Command::new("git")
        .current_dir(&repo)
        .arg("init")
        .arg("--quiet")
        .arg("--separate-git-dir")
        .arg(scratch.path().join("repo-metadata"))
        .status()
        .expect("run Git")
        .success());
    let nested = repo.join("vault");
    fs::create_dir(&nested).unwrap();
    let nested = dunce::canonicalize(nested).unwrap();
    assert_eq!(scan(&nested).err().as_deref(), Some(GIT_PROJECT));
    assert_eq!(check_link_destination(&nested).unwrap_err(), GIT_PROJECT);
    let control = scratch.path().join("vault");
    fs::create_dir(&control).unwrap();
    let control = dunce::canonicalize(control).unwrap();
    assert!(scan(&control).unwrap().is_empty());
    check_link_destination(&control).unwrap();

    let one_drive = ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"]
        .into_iter()
        .filter_map(std::env::var_os)
        .map(PathBuf::from)
        .find(|path| path.is_dir())
        .expect("configure a OneDrive folder on the Windows test host");
    let vault = tempfile::Builder::new()
        .prefix("lode-sync-acceptance-")
        .tempdir_in(one_drive)
        .unwrap();
    let vault = dunce::canonicalize(vault.path()).unwrap();
    assert_eq!(scan(&vault).err().as_deref(), Some(ONEDRIVE_PROJECT));
    assert_eq!(
        check_link_destination(&vault).unwrap_err(),
        ONEDRIVE_PROJECT
    );
}

#[test]
#[cfg(windows)]
#[ignore = "requires hosted staging and a disposable paid account's access token"]
fn lode_sync_staging_windows_two_vaults() {
    staging_two_vaults();
}

#[test]
#[cfg(target_os = "macos")]
#[ignore = "requires hosted staging and a disposable paid account's access token"]
fn lode_sync_staging_macos_two_vaults() {
    staging_two_vaults();
}

#[test]
#[cfg(target_os = "linux")]
#[ignore = "requires hosted staging and a disposable paid account's access token"]
fn lode_sync_staging_linux_two_vaults() {
    staging_two_vaults();
}

fn staging_two_vaults() {
    async_runtime::block_on(async {
        let api =
            configured().expect("configure the staging URL and publishable key at build time");
        assert_eq!(
            api.url.as_str(),
            "https://aelsjqprekkxsbwlwewy.supabase.co/"
        );
        let access = std::env::var("LODE_SYNC_STAGING_TEST_TOKEN")
            .expect("disposable account token required");
        let body = api
            .client
            .get(api.url.join("auth/v1/user").unwrap())
            .header("apikey", &api.key)
            .bearer_auth(&access)
            .send()
            .await
            .expect("reach staging Auth")
            .error_for_status()
            .expect("authenticate disposable account")
            .bytes()
            .await
            .expect("read staging account response");
        let user: super::super::User = serde_json::from_slice(&body).expect("read staging account");
        assert!(
            user.email.starts_with("lode-staging-smoke-")
                && user.email.ends_with("@example.invalid")
        );
        assert!(
            api.status(&access)
                .await
                .expect("read staging entitlement")
                .can_write
        );
        let projects: Vec<Value> = api
            .post(
                "rest/v1/rpc/lode_sync_list_projects",
                Some(&access),
                json!({}),
            )
            .await
            .map_err(|e| e.message())
            .expect("list staging projects");
        assert!(projects.is_empty(), "use a fresh disposable account");
        let session = Session {
            access,
            id: user.id,
            email: user.email,
            expires_at: Instant::now(),
        };
        let expire_cursor = std::env::var("LODE_SYNC_STAGING_EXPIRE_CURSOR").as_deref() == Ok("1");
        let cursor_fixture = expire_cursor.then_some(worker::tests::CursorFixture::Staging);
        worker::tests::verify_two_vaults(api, &session, cursor_fixture)
            .await
            .unwrap();
    });
}

fn enrolled_binding() -> Binding {
    Binding {
        version: 1,
        origin: "https://example.supabase.co".into(),
        account: Uuid::new_v4(),
        project: Uuid::new_v4(),
        envelope: "fixture".into(),
        selection: selection(),
        excluded_note_ids: BTreeMap::new(),
        confirmed: true,
        linked: false,
        consent: Default::default(),
        local: Default::default(),
    }
}

#[test]
fn upload_review_preflights_selected_file_contents_and_limits() {
    let vault = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(vault.path()).unwrap();
    fixture(&root).unwrap();
    let folder = root.join("Archive/Selected");
    let at_limit = "é".repeat(record::MAX_NOTE / 2);
    fs::write(folder.join("Read.md"), &at_limit).unwrap();
    fs::write(folder.join("Large.md"), format!("{at_limit}x")).unwrap();
    fs::write(folder.join("Invalid.md"), [0xff]).unwrap();
    fs::File::create(folder.join("image.png"))
        .unwrap()
        .set_len(attachment::PLAINTEXT_LIMIT as u64 + 1)
        .unwrap();

    let entries = consent::reviewed_entries(&root, &selection()).unwrap();
    let view = json!(entries);
    let find = |name| {
        view.as_array()
            .unwrap()
            .iter()
            .find(|entry| entry["path"] == format!("Archive/Selected/{name}"))
            .unwrap()
    };
    assert!(find("Read.md")["blockedReason"].is_null());
    assert_eq!(find("Large.md")["blockedReason"], record::NOTE_SIZE_LIMIT);
    assert_eq!(find("image.png")["blockedReason"], attachment::SIZE_LIMIT);
    assert_eq!(find("Invalid.md")["blockedReason"], record::NOTE_ENCODING);
    assert!(find("Read.md").get("sha256").is_none());
    assert!(entries.iter().any(|entry| entry.matches_source(
        "Archive/Selected/Read.md", Kind::Note, Some(at_limit.as_bytes())
    )));
    assert!(!entries.iter().any(|entry| entry.matches_source(
        "Archive/Selected/Invalid.md", Kind::Note, Some(&[0xff])
    )));
}

#[test]
fn upload_review_is_separate_and_rechecks_selected_files_and_competing_services() {
    let vault_dir = tempfile::tempdir().unwrap();
    // Match project_paths; Windows TEMP can use a short path or different casing.
    let vault = dunce::canonicalize(vault_dir.path()).unwrap();
    let profile = tempfile::tempdir().unwrap();
    let path = profile.path().join("binding.json");
    fixture(&vault).unwrap();
    // A metadata-only approval from a previous build must not grant consent.
    let mut legacy = serde_json::to_value(enrolled_binding()).unwrap();
    legacy["consent"] = json!({"paused": false, "first_upload": vec![0u8; 32]});
    fs::write(&path, serde_json::to_vec(&legacy).unwrap()).unwrap();
    let binding = load(&path).unwrap().unwrap();
    assert!(consent::recheck_first_upload(&vault, &binding).is_err());
    let review = || consent::prepare(&vault, path.clone(), binding.clone(), selection()).unwrap();

    let stale = review();
    let note = vault.join("Archive/Selected/Read.md");
    let modified = fs::metadata(&note).unwrap().modified().unwrap();
    fs::write(&note, b"new edited data").unwrap(); // same size
    fs::File::options()
        .write(true)
        .open(&note)
        .unwrap()
        .set_modified(modified)
        .unwrap();
    assert_eq!(fs::metadata(&note).unwrap().modified().unwrap(), modified);
    fs::write(vault.join("Archive/Selected/Added.md"), b"new note").unwrap();
    let image = vault.join("Archive/Selected/image.png");
    fs::remove_file(&image).unwrap();
    fs::write(vault.join("Archive/Outside.md"), b"out of scope").unwrap();
    let failure = stale.confirm(&vault, &binding).unwrap().err().unwrap();
    assert_eq!(failure["state"], "review_stale");
    assert_eq!(
        failure["changes"],
        json!({
            "Archive/Selected/Added.md": "added",
            "Archive/Selected/Read.md": "modified",
            "Archive/Selected/image.png": "removed",
        })
    );
    assert!(!load(&path).unwrap().unwrap().consent.approved());
    fs::remove_file(vault.join("Archive/Selected/Added.md")).unwrap();
    fs::write(image, b"disposable data").unwrap();

    let current = review();
    fs::write(
        vault.join("Archive/Selected/Private.md"),
        b"private and edited",
    )
    .unwrap();
    consent::confirm(&vault, current).unwrap();
    let approved = load(&path).unwrap().unwrap();
    let entries = consent::recheck_first_upload(&vault, &approved).unwrap();
    let note_path = "Archive/Selected/Read.md";
    let matches = |path, kind, bytes: Option<&[u8]>| {
        entries
            .iter()
            .any(|entry| entry.matches_source(path, kind, bytes))
    };
    assert!(matches(note_path, Kind::Note, Some(b"new edited data")));
    assert!(!matches(note_path, Kind::Note, Some(b"disposable data")));
    assert!(!matches(
        note_path,
        Kind::Attachment,
        Some(b"new edited data")
    ));
    assert!(!matches(
        "Archive/Selected/Private.md",
        Kind::Note,
        Some(b"private and edited")
    ));
    assert!(matches("Archive/Selected", Kind::Folder, Some(b"")));
    assert!(!matches("Archive/Selected", Kind::Folder, None));
    fs::write(&note, b"disposable data").unwrap();
    fs::File::options()
        .write(true)
        .open(&note)
        .unwrap()
        .set_modified(modified)
        .unwrap();
    assert!(consent::recheck_first_upload(&vault, &approved).is_err());
    fs::write(&note, b"new edited data").unwrap();
    fs::File::options()
        .write(true)
        .open(&note)
        .unwrap()
        .set_modified(modified)
        .unwrap();
    assert!(consent::recheck_first_upload(&vault, &approved).is_ok());
    fs::write(vault.join("Archive/Selected/Added.md"), b"not reviewed").unwrap();
    assert!(consent::recheck_first_upload(&vault, &approved).is_err());
    fs::write(vault.join("Archive/.git"), b"gitdir: elsewhere").unwrap();
    let issue = consent::recheck_first_upload(&vault, &approved).err().unwrap();
    assert!(issue.contains(&vault.join("Archive").display().to_string()));
    assert!(issue.contains(GIT_PROJECT));
}

#[cfg(windows)]
#[test]
fn sync_state_persists_under_a_long_portable_profile_path() {
    let temp = tempfile::tempdir().unwrap();
    let profile = temp
        .path()
        .join("portable".repeat(16))
        .join("nested".repeat(16))
        .join("Lode-data");
    let binding = enrolled_binding();
    let path = sync_state_dir(&profile)
        .unwrap()
        .join(format!("{}.json", "a".repeat(64)));
    assert!(path.as_os_str().len() > 260);
    save(&path, &binding, true).unwrap();
    save(&path, &binding, false).unwrap();
    assert!(load(&path).unwrap().is_some_and(|saved| saved == binding));
}

#[test]
fn pause_resume_and_narrowing_scope_preserve_vault_and_outbox() {
    let vault_dir = tempfile::tempdir().unwrap();
    let vault = dunce::canonicalize(vault_dir.path()).unwrap();
    let profile = tempfile::tempdir().unwrap();
    let path = profile.path().join("binding.json");
    fixture(&vault).unwrap();
    let mut binding = enrolled_binding();
    binding.selection = Selection {
        folders: vec![".".into()],
        excluded_notes: vec![],
        attachments: true,
        automatic_attachments: false,
        follow_attachment_changes: false,
    };
    save(&path, &binding, true).unwrap();
    let requested = binding.selection.clone();
    let initial = consent::prepare(&vault, path.clone(), binding, requested).unwrap();
    let mut binding = consent::confirm(&vault, initial).unwrap();
    let now = Instant::now();
    let ready = now + Duration::from_secs(3);
    let mut outbox = Outbox::open(profile.path(), binding.project, now).unwrap();
    let item = Uuid::new_v4();
    outbox
        .stage(
            item,
            Uuid::new_v4(),
            UploadKind::Note,
            Base::Revision(1),
            Some(&[b"LDSC\x01".as_slice(), &[0; 28]].concat()),
            now,
        )
        .unwrap();
    let request = outbox.claim(item, ready).unwrap().unwrap().body();

    consent::set_paused(&path, &mut binding, true).unwrap();
    let mut binding = load(&path).unwrap().unwrap(); // reopening the app
    assert!(binding.consent.paused());
    assert!(consent::recheck_first_upload(&vault, &binding).is_err());
    assert!(consent::prepare(&vault, path.clone(), binding.clone(), selection()).is_err());
    consent::set_paused(&path, &mut binding, false).unwrap();
    assert!(consent::recheck_first_upload(&vault, &binding).is_err());

    let narrowed = consent::prepare(&vault, path, binding, selection()).unwrap();
    let binding = consent::confirm(&vault, narrowed).unwrap();
    let entries = consent::recheck_first_upload(&vault, &binding).unwrap();
    for excluded in ["Archive/Outside.md", "Archive/Selected/Private.md"] {
        assert!(!entries.iter().any(|entry| entry.entry.path == excluded));
        assert_eq!(
            fs::read(vault.join(excluded)).unwrap(),
            b"disposable data"
        );
    }
    assert_eq!(outbox.items().unwrap(), [item]);
    assert_eq!(outbox.claim(item, ready).unwrap().unwrap().body(), request);
}

#[test]
fn upload_review_cannot_be_reused_or_confirmed_for_a_different_binding() {
    async_runtime::block_on(async {
        let vault_dir = tempfile::tempdir().unwrap();
        let vault = dunce::canonicalize(vault_dir.path()).unwrap();
        let profile = tempfile::tempdir().unwrap();
        let path = profile.path().join("binding.json");
        fixture(&vault).unwrap();
        let binding = enrolled_binding();
        let review = consent::prepare(&vault, path.clone(), binding.clone(), selection()).unwrap();
        let offered = consent::offer(review).await;
        let id = offered["draftId"].as_str().unwrap();
        let other_path = profile.path().join("different.json");
        let other_review =
            consent::prepare(&vault, other_path.clone(), binding.clone(), selection()).unwrap();
        let other_offer = consent::offer(other_review).await;
        let other_id = other_offer["draftId"].as_str().unwrap();
        assert!(consent::take(&other_path, &binding, id).await.is_err());
        let mut other_account = binding.clone();
        other_account.account = Uuid::new_v4();
        assert!(consent::take(&path, &other_account, id).await.is_err());
        assert!(consent::take(&path, &binding, id).await.is_ok());
        assert!(consent::take(&path, &binding, id).await.is_err());
        assert!(consent::take(&other_path, &binding, other_id).await.is_ok());
    });
}

struct TemporaryKeys(Vec<String>);

impl Drop for TemporaryKeys {
    fn drop(&mut self) {
        for target in &self.0 {
            let _ = credentials::write_project(target, None);
        }
    }
}

async fn verify_upload_replay(
    api: &Api,
    session: &Session,
    project: Uuid,
    key: &crypto::Key,
) -> Result<()> {
    let run = async {
        let profile = tempfile::tempdir()?;
        let item = Uuid::new_v4();
        let operation = Uuid::new_v4();
        let ciphertext = crypto::Content::Record {
            project,
            item,
            operation,
            kind: crypto::Kind::Note,
            attachment: None,
        }
        .encrypt(key, b"disposable note")?;
        let now = Instant::now();
        let ready = now + Duration::from_secs(3);
        let mut outbox = Outbox::open(profile.path(), project, now)?;
        outbox.stage(
            item,
            operation,
            UploadKind::Note,
            Base::Revision(0),
            Some(&ciphertext),
            now,
        )?;
        let claimed = outbox.claim(item, ready)?.ok_or("missing claimed upload")?;
        let push =
            |body| api.post::<Value>("rest/v1/rpc/lode_sync_push", Some(&session.access), body);
        let first = push(claimed.body()).await.map_err(|e| e.message())?;
        if first["status"] != "accepted" {
            return Err("The first queued upload was not accepted.".into());
        }

        // Simulate losing the accepted response before persisting its revision locally.
        drop(outbox);
        let outbox = Outbox::open(profile.path(), project, ready)?;
        let replay = outbox
            .claim(item, ready)?
            .ok_or("missing recovered upload")?;
        let second = push(replay.body()).await.map_err(|e| e.message())?;
        let page: Value = api
            .post(
                "rest/v1/rpc/lode_sync_pull",
                Some(&session.access),
                json!({
                    "p_project_id": project, "p_after": "0"
                }),
            )
            .await
            .map_err(|e| e.message())?;
        if first != second
            || page["changes"].as_array().map(Vec::len) != Some(1)
            || page["changes"][0]["operation_id"] != json!(operation)
            || page["next_cursor"] != first["revision"]
        {
            return Err("Replaying the recovered request did not return the same revision.".into());
        }
        let receiver = tempfile::tempdir()?;
        let mut checkpoint = Checkpoint::open(receiver.path(), project)?;
        let file = receiver.path().join("saved-note.md");
        let save_note = |change: Value| {
            if change["item_id"] != json!(item) || change["operation_id"] != json!(operation) {
                return Err(std::io::Error::other("unexpected note identity"));
            }
            let ciphertext = STANDARD
                .decode(change["ciphertext"].as_str().unwrap_or_default())
                .map_err(std::io::Error::other)?;
            let plaintext = crypto::Content::Record {
                project,
                item,
                operation,
                kind: crypto::Kind::Note,
                attachment: None,
            }
            .decrypt(key, &ciphertext)
            .map_err(std::io::Error::other)?;
            let mut note = fs::File::create(&file)?;
            note.write_all(&plaintext)?;
            note.sync_all()
        };
        let outcome = checkpoint.apply_page(0, page, |_, change| save_note(change))?;
        if outcome != (Outcome::Applied { has_more: false })
            || Checkpoint::open(receiver.path(), project)?.cursor() != 1
            || fs::read(&file)? != b"disposable note"
        {
            return Err("Pulled content or its checkpoint did not survive reopening.".into());
        }
        let recovery = tempfile::tempdir()?;
        fs::remove_file(&file)?;
        let mut recovered = Checkpoint::open(recovery.path(), project)?;
        if recovered.recover_snapshot(api, session, || Ok(()), save_note).await?
            != (Outcome::Applied { has_more: true })
            || Checkpoint::open(recovery.path(), project)?.cursor() != 1
            || fs::read(&file)? != b"disposable note"
        {
            return Err("Snapshot recovery did not save the note and its watermark.".into());
        }
        Ok::<_, Box<dyn std::error::Error>>(())
    };
    run.await.map_err(|error| error.to_string())
}

pub(in crate::lode_sync::windows_beta) async fn verify_enrollment(
    api: &Api,
    session: &Session,
    admin: &str,
    local_backend: &Path,
) -> Result<()> {
    let customer = format!("cus_local{}", Uuid::new_v4().simple());
    let admin_rpc = |name, body: Value| {
        api.client
            .post(api.url.join(&format!("rest/v1/rpc/{name}")).unwrap())
            .header("apikey", admin)
            .bearer_auth(admin)
            .header("Content-Type", "application/json")
            .body(body.to_string())
    };
    let mut attachments = Vec::new();
    let id = Uuid::new_v4();
    let pass = "disposable fox train valley";
    let (key, envelope, recovery) = crypto::new_project(id, pass)?;
    let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
    let path = dir.path().join("profile/binding.json");
    let vault = tempfile::tempdir().map_err(|e| e.to_string())?;
    fixture(vault.path()).map_err(|e| e.to_string())?;
    let binding = Binding {
        version: 1,
        origin: origin(api),
        account: session.id,
        project: id,
        envelope: STANDARD.encode(envelope),
        selection: selection(),
        excluded_note_ids: BTreeMap::new(),
        confirmed: false,
        linked: false,
        consent: Default::default(),
        local: Default::default(),
    };
    let keys = TemporaryKeys(
        (1..=3)
            .map(|device| {
                credentials::project_target(
                    &format!("app.lode.test.{id}.{device}"),
                    &api.url,
                    session.id,
                    id,
                )
            })
            .collect(),
    );
    let result = async {
        if create(api, session, &path, binding.clone()).await.is_ok() {
            return Err("Enrollment succeeded without an entitlement.".into());
        }
        let reply = |request: reqwest::RequestBuilder| async move {
            let result = request.send().await.and_then(|r| r.error_for_status()).map_err(|e| format!("Could not seed the local entitlement: {e}"))?;
            Ok::<_, String>(result.bytes().await.map_err(|_| "Could not read the entitlement fixture.")?)
        };
        reply(admin_rpc("lode_billing_customer", json!({"p_user_id": session.id, "p_customer": customer}))).await?;
        let ticket: Value = serde_json::from_slice(&reply(admin_rpc("lode_billing_begin_refresh", json!({"p_customer": customer}))).await?).map_err(|e| e.to_string())?;
        reply(admin_rpc("lode_billing_finish_refresh", json!({"p_customer": customer, "p_ticket": ticket, "p_paid_until": "2099-01-01T00:00:00Z"}))).await?;

        let initial = preview(scan(vault.path())?, &binding.selection)?;
        stage(&path, &binding, &keys.0[0], &key)?;
        let saved = load(&path)?.ok_or("Missing pending enrollment.")?;
        // Simulate a committed create whose response is lost, then retry from disk.
        api.post::<Value>("rest/v1/rpc/lode_sync_create_project", Some(&session.access),
            json!({"p_project_id": id, "p_key_envelope": binding.envelope})).await.map_err(|e| e.message())?;
        if create(api, session, &path, saved).await?["projectId"] != json!(id)
            || !load(&path)?.is_some_and(|value| value.confirmed) {
            return Err("Enrollment did not recover the same cloud project.".into());
        }
        let cloud = list(api, session).await?;
        if cloud.len() != 1 || cloud[0].project_id != id || cloud[0].key_envelope != binding.envelope {
            return Err("The first upload did not consist of the expected envelope.".into());
        }
        let pull: Value = api.post("rest/v1/rpc/lode_sync_pull", Some(&session.access), json!({"p_project_id": id, "p_after": "0"})).await.map_err(|e| e.message())?;
        if pull["changes"] != json!([]) || api.status(&session.access).await?.bytes_used != 0 || preview(scan(vault.path())?, &binding.selection)? != initial {
            return Err("Enrollment changed vault files or uploaded an item.".into());
        }
        let destination = tempfile::tempdir().map_err(|e| e.to_string())?;
        let second = dir.path().join("second-profile/binding.json");
        let remote = || RemoteProject { project_id: id, key_envelope: binding.envelope.clone(), name_operation: None, name_ciphertext: None };
        if link(destination.path(), &second, api, session, remote(), &keys.0[1], LinkMode::ExistingFolder).is_ok() || second.exists() {
            return Err("Linking without an unlocked project created a binding.".into());
        }
        for (index, via) in [(1, crypto::Unlock::Passphrase(pass)), (2, crypto::Unlock::Recovery(&recovery))] {
            let remote = list(api, session).await?.pop().ok_or("Missing remote project.")?;
            unlock_remote(remote, via, &keys.0[index])?;
        }
        for target in &keys.0 {
            if !credentials::read_project(target)?.is_some_and(|saved| *saved == *key) {
                return Err("The OS did not store the expected project key.".into());
            }
        }
        let linked = link(destination.path(), &second, api, session, remote(), &keys.0[1], LinkMode::ExistingFolder)?;
        let retry = link(destination.path(), &second, api, session, remote(), &keys.0[1], LinkMode::ExistingFolder)?;
        let duplicate = dir.path().join("second-profile/duplicate.json");
        if linked != json!({"state": "linked", "projectId": id, "paused": false, "uploadApproved": false}) || retry != linked
            || !load(&second)?.is_some_and(|saved| saved.linked && saved.selection.folders.is_empty())
            || link(destination.path(), &duplicate, api, session, remote(), &keys.0[1], LinkMode::ExistingFolder).is_ok()
            || api.status(&session.access).await?.bytes_used != 0 {
            return Err("Second-device linking did not preserve its saved association or prevent a duplicate.".into());
        }
        check_link_destination(destination.path())?;
        verify_upload_replay(api, session, id, &key).await.map_err(|e| format!("Upload replay: {e}"))?;
        worker::verify_attachment_upload(api, session, &key, &binding, local_backend, &mut attachments).await.map_err(|e| format!("Attachment: {e}"))?;
        worker::tests::verify_two_vaults(
            api,
            session,
            Some(worker::tests::CursorFixture::Local(local_backend)),
        )
        .await
        .map_err(|e| format!("Worker: {e}"))?;

        let cloud_id = id.to_string();
        if delete_cloud_project(api, session, &cloud_id, "wrong project").await.is_ok()
            || disconnect_missing_project(api, session, &path, id).await.is_ok()
            || list(api, session).await?.iter().all(|project| project.project_id != id)
            || load(&path)?.is_none()
        {
            return Err("An unconfirmed deletion or disconnect changed an active project.".into());
        }
        let ticket: Value = serde_json::from_slice(&reply(admin_rpc("lode_billing_begin_refresh", json!({"p_customer": customer}))).await?).map_err(|e| e.to_string())?;
        reply(admin_rpc("lode_billing_finish_refresh", json!({"p_customer": customer, "p_ticket": ticket, "p_paid_until": "2000-01-01T00:00:00Z"}))).await?;
        if api.status(&session.access).await?.can_write {
            return Err("Deletion fixture still had a write entitlement.".into());
        }
        let peer_note = destination.path().join("copied.md");
        fs::write(&peer_note, b"local copy").map_err(|e| e.to_string())?;
        delete_cloud_project(api, session, &cloud_id, &cloud_id).await?;
        delete_cloud_project(api, session, &cloud_id, &cloud_id).await?; // lost ACK replay
        if list(api, session).await?.iter().any(|project| project.project_id == id) {
            return Err("Deleted cloud project was still listed.".into());
        }
        match api.post::<Value>("rest/v1/rpc/lode_sync_pull", Some(&session.access), json!({"p_project_id": id, "p_after": "0"})).await {
            Err(error) if error.project_missing() => {}
            Err(error) => return Err(format!("Unexpected read error after deletion: {}", error.message())),
            Ok(_) => return Err("Deleted cloud project was still readable.".into()),
        }
        disconnect_missing_project(api, session, &path, id).await?;
        disconnect_missing_project(api, session, &second, id).await?;
        if path.exists() || second.exists()
            || preview(scan(vault.path())?, &binding.selection)? != initial
            || fs::read(&peer_note).map_err(|e| e.to_string())? != b"local copy"
        {
            return Err("Disconnect did not preserve local files on both vaults.".into());
        }
        Ok(())
    }.await;
    let _ = api
        .post::<Value>(
            "rest/v1/rpc/lode_sync_delete_project",
            Some(&session.access),
            json!({"p_project_id": id}),
        )
        .await;
    if !attachments.is_empty() {
        let removed = api
            .client
            .delete(api.url.join("storage/v1/object/lode-sync").unwrap())
            .header("apikey", admin)
            .bearer_auth(admin)
            .header("Content-Type", "application/json")
            .body(json!({"prefixes": attachments}).to_string())
            .send()
            .await
            .and_then(|r| r.error_for_status());
        if result.is_ok() {
            removed.map_err(|e| format!("Could not remove local attachment fixture: {e}"))?;
        }
    }
    result
}
