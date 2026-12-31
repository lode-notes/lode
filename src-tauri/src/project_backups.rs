use crate::project_archive::{inspect, open_project_dir, pack_with_report, publish_new};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs::{self, File},
    io::{self, Seek, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::FsExt;
use uuid::Uuid;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;
const DAY: u64 = 86_400;
const RETRY: u64 = 300;

fn include_attachments_by_default() -> bool {
    true
}

#[derive(Default)]
pub struct Backups {
    storage: Mutex<()>,
    job: Mutex<()>,
    preview: Mutex<HashMap<String, Arc<Mutex<File>>>>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Archive {
    path: PathBuf,
    at: u64,
    #[serde(default = "include_attachments_by_default")]
    include_attachments: bool,
    excluded: Vec<String>,
    excluded_count: usize,
    #[serde(default)]
    cloud_only: Vec<String>,
    #[serde(default)]
    cloud_report_error: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Schedule {
    id: Uuid,
    source: PathBuf,
    destination: PathBuf,
    active: bool,
    days: u64,
    keep: usize,
    #[serde(default = "include_attachments_by_default")]
    include_attachments: bool,
    next: u64,
    retry: Option<u64>,
    missed: u64,
    #[serde(default)]
    last_attempt: Option<u64>,
    error: Option<String>,
    cleanup_error: Option<String>,
    archives: Vec<Archive>,
}

impl Schedule {
    fn ready(&self, at: u64) -> bool {
        self.active && (at >= self.retry.unwrap_or(self.next))
    }

    fn record_due(&mut self, at: u64, success: bool) {
        if at >= self.next {
            let interval = self.days * DAY;
            let due = (at - self.next) / interval + 1;
            self.next += due * interval;
            self.missed += due - u64::from(success);
        }
    }
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn storage<T>(
    app: &AppHandle,
    update: bool,
    action: impl FnOnce(&mut Vec<Schedule>) -> Result<T>,
) -> Result<T> {
    let state = app.state::<Backups>();
    let _lock = state
        .storage
        .lock()
        .map_err(|_| "Backup settings are unavailable.")?;
    let directory = app.path().app_local_data_dir()?;
    let path = directory.join("project-backups.json");
    let mut schedules = match fs::read(&path) {
        Ok(bytes) => serde_json::from_slice(&bytes)?,
        Err(error) if error.kind() == io::ErrorKind::NotFound => Vec::new(),
        Err(error) => return Err(error.into()),
    };
    let value = action(&mut schedules)?;
    if update {
        fs::create_dir_all(&directory)?;
        let mut file = tempfile::NamedTempFile::new_in(directory)?;
        serde_json::to_writer(&mut file, &schedules)?;
        file.flush()?;
        file.as_file().sync_all()?;
        file.persist(path)?;
    }
    Ok(value)
}

fn destination_for(parent: &Path, source: &Path, id: Uuid) -> Result<PathBuf> {
    if parent.starts_with(source) {
        return Err("Choose a backup destination outside the project folder.".into());
    }
    open_project_dir(parent)?;
    let destination = parent.join(format!("{} - Lode Backups - {id}", project_name(source)));
    fs::create_dir(&destination)?;
    Ok(destination)
}

fn project_name(source: &Path) -> &str {
    source
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| name.len() <= 64 && crate::project_archive::portable_name(name))
        .unwrap_or("Project")
}

fn destination_available(schedule: &Schedule) -> Result<()> {
    open_project_dir(&schedule.destination).map_err(|error| {
        format!(
            "Cannot open backup destination {}: {error}",
            schedule.destination.display()
        )
    })?;
    Ok(())
}

fn archive(
    schedule: &Schedule,
    at: u64,
    known_cloud: std::result::Result<Vec<String>, String>,
) -> Result<Archive> {
    destination_available(schedule)?;
    let source = open_project_dir(&schedule.source).map_err(|error| {
        format!(
            "Cannot open project folder {}: {error}",
            schedule.source.display()
        )
    })?;
    let mut temp = tempfile::Builder::new()
        .prefix(".lode-backup-")
        .suffix(".tmp")
        .tempfile_in(&schedule.destination)?;
    let mut excluded = Vec::new();
    let mut excluded_count = 0;
    pack_with_report(
        source,
        temp.as_file_mut(),
        |path, is_file| {
            Ok(schedule.include_attachments
                || !is_file
                || path.to_ascii_lowercase().ends_with(".md"))
        },
        |path| {
            excluded_count += 1;
            if excluded.len() < 20_000 {
                excluded.push(path.to_owned());
            }
        },
    )?;
    temp.as_file().sync_all()?;
    let paths = inspect(temp.reopen()?, None)?;
    let (cloud_only, cloud_report_error) = if schedule.include_attachments {
        match known_cloud {
            Ok(mut known) => {
                known.retain(|path| paths.binary_search(path).is_err());
                known.sort_unstable();
                known.dedup();
                (known, None)
            }
            Err(error) => (Vec::new(), Some(error)),
        }
    } else {
        (Vec::new(), None)
    };
    let time = DateTime::<Utc>::from_timestamp(at as i64, 0).ok_or("Invalid backup date.")?;
    let file_name = format!(
        "{}-{}-{}Z-{}.zip",
        project_name(&schedule.source),
        time.format("%Y-%m-%d"),
        time.format("%H%M%S"),
        Uuid::new_v4()
    );
    let path = schedule.destination.join(file_name);
    destination_available(schedule)?;
    publish_new(&temp.into_temp_path(), &path)?;
    excluded.sort_unstable();
    Ok(Archive {
        path,
        at,
        include_attachments: schedule.include_attachments,
        excluded,
        excluded_count,
        cloud_only,
        cloud_report_error,
    })
}

fn prune(schedule: &mut Schedule) -> Result<()> {
    destination_available(schedule)?;
    let mut remaining = schedule
        .archives
        .iter()
        .filter(|archive| archive.path.parent() == Some(schedule.destination.as_path()))
        .count();
    let mut index = schedule.archives.len();
    while remaining > schedule.keep && index > 0 {
        index -= 1;
        let path = &schedule.archives[index].path;
        if path.parent() != Some(schedule.destination.as_path()) {
            continue;
        }
        match fs::remove_file(path) {
            Ok(()) => {}
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => {
                return Err(format!("Cannot remove old backup {}: {error}", path.display()).into())
            }
        }
        schedule.archives.remove(index);
        remaining -= 1;
    }
    Ok(())
}

fn schedule_mut(schedules: &mut [Schedule], id: Uuid) -> Result<&mut Schedule> {
    schedules
        .iter_mut()
        .find(|schedule| schedule.id == id)
        .ok_or_else(|| "Backup schedule not found.".into())
}

// The caller holds the job lock across creation and retention. List and preview stay responsive.
fn run(app: &AppHandle, schedule: Schedule) -> Result<()> {
    let at = now();
    let known_cloud = if schedule.include_attachments {
        crate::lode_sync::known_cloud_attachments(app, &schedule.source)
    } else {
        Ok(Vec::new())
    };
    let result = archive(&schedule, at, known_cloud);
    storage(app, true, |schedules| {
        let current = schedule_mut(schedules, schedule.id)?;
        current.record_due(at, result.is_ok());
        current.last_attempt = Some(at);
        current.retry = result.is_err().then(|| now() + RETRY);
        current.error = result.as_ref().err().map(ToString::to_string);
        if let Ok(archive) = result {
            current.archives.insert(0, archive);
        }
        Ok(())
    })?;
    // Save the new verified archive before deleting anything.
    let mut current = storage(app, false, |schedules| {
        Ok(schedule_mut(schedules, schedule.id)?.clone())
    })?;
    if current.error.is_none() {
        current.cleanup_error = prune(&mut current).err().map(|error| error.to_string());
        storage(app, true, |schedules| {
            *schedule_mut(schedules, schedule.id)? = current;
            Ok(())
        })?;
    }
    Ok(())
}

pub fn start(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            let app = app.clone();
            let _ = tauri::async_runtime::spawn_blocking(move || -> Result<()> {
                let state = app.state::<Backups>();
                let schedules = storage(&app, false, |schedules| Ok(schedules.clone()))?;
                for schedule in schedules
                    .into_iter()
                    .filter(|schedule| schedule.ready(now()))
                {
                    let Ok(_job) = state.job.try_lock() else {
                        break;
                    };
                    let schedule = storage(&app, false, |schedules| {
                        Ok(schedule_mut(schedules, schedule.id)?.clone())
                    })?;
                    if schedule.ready(now()) {
                        run(&app, schedule)?;
                    }
                }
                Ok(())
            })
            .await;
            tokio::time::sleep(Duration::from_secs(30)).await;
        }
    });
}

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Action {
    List,
    SetUp {
        root: String,
        #[serde(default = "include_attachments_by_default")]
        include_attachments: bool,
    },
    ChangeDestination {
        id: Uuid,
    },
    Update {
        id: Uuid,
        days: u64,
        keep: usize,
        active: bool,
        include_attachments: Option<bool>,
    },
    Run {
        id: Uuid,
    },
    Preview {
        id: Uuid,
        path: PathBuf,
    },
    PickZip,
    ClosePreview,
    Restore {
        name: String,
    },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Preview {
    name: String,
    paths: Vec<String>,
    include_attachments: Option<bool>,
    excluded: Vec<String>,
    excluded_count: usize,
    cloud_only: Vec<String>,
    cloud_report_error: Option<String>,
}

fn preview(window: &WebviewWindow, path: &Path, archive: Option<Archive>) -> Result<Preview> {
    let mut file = File::open(path)?;
    if !file.metadata()?.is_file() {
        return Err("Choose a ZIP file.".into());
    }
    let paths = inspect(&mut file, None)?;
    let name = path
        .file_stem()
        .and_then(|name| name.to_str())
        .filter(|name| crate::project_archive::portable_name(name) && name.len() <= 180)
        .map_or_else(
            || "Recovered project".to_owned(),
            |name| format!("{name} (restored)"),
        );
    window
        .state::<Backups>()
        .preview
        .lock()
        .map_err(|_| "ZIP preview is unavailable.")?
        .insert(window.label().to_owned(), Arc::new(Mutex::new(file)));
    let include_attachments = archive.as_ref().map(|entry| entry.include_attachments);
    let (excluded, excluded_count, cloud_only, cloud_report_error) = archive
        .map(|entry| {
            (
                entry.excluded,
                entry.excluded_count,
                entry.cloud_only,
                entry.cloud_report_error,
            )
        })
        .unwrap_or_default();
    Ok(Preview {
        name,
        paths,
        include_attachments,
        excluded,
        excluded_count,
        cloud_only,
        cloud_report_error,
    })
}

pub fn close_window(app: &AppHandle, label: &str) {
    if let Ok(mut previews) = app.state::<Backups>().preview.lock() {
        previews.remove(label);
    }
}

fn pick_destination(window: &WebviewWindow, title: Option<&str>) -> Result<Option<PathBuf>> {
    window
        .dialog()
        .file()
        .set_parent(window)
        .set_title(title.unwrap_or("Choose a folder for project backups"))
        .blocking_pick_folder()
        .map(|path| Ok(dunce::canonicalize(path.into_path()?)?))
        .transpose()
}

fn dispatch(
    window: WebviewWindow,
    action: Action,
    dialog_title: Option<&str>,
    zip_filter: Option<&str>,
) -> Result<serde_json::Value> {
    let app = window.app_handle();
    let state = app.state::<Backups>();
    match action {
        Action::List => {}
        Action::ClosePreview => {
            close_window(app, window.label());
            return Ok(serde_json::Value::Null);
        }
        Action::PickZip => {
            let Some(path) = window
                .dialog()
                .file()
                .set_parent(&window)
                .set_title(dialog_title.unwrap_or("Open a project ZIP"))
                .add_filter(zip_filter.unwrap_or("ZIP archive"), &["zip"])
                .blocking_pick_file()
            else {
                return Ok(serde_json::Value::Null);
            };
            return Ok(serde_json::to_value(preview(
                &window,
                &path.into_path()?,
                None,
            )?)?);
        }
        Action::Preview { id, path } => {
            let archive = storage(app, false, |schedules| {
                schedule_mut(schedules, id)?
                    .archives
                    .iter()
                    .find(|archive| archive.path == path)
                    .cloned()
                    .ok_or_else(|| "Backup not found.".into())
            })?;
            return Ok(serde_json::to_value(preview(
                &window,
                &path,
                Some(archive),
            )?)?);
        }
        Action::Restore { name } => {
            if !crate::project_archive::portable_name(&name) {
                return Err("Choose a valid name for the new project folder.".into());
            }
            let preview = state
                .preview
                .lock()
                .map_err(|_| "ZIP preview is unavailable.")?
                .get(window.label())
                .cloned()
                .ok_or("Open a ZIP preview first.")?;
            let Some(parent) = window
                .dialog()
                .file()
                .set_parent(&window)
                .set_title(dialog_title.unwrap_or("Choose where to restore the new folder"))
                .blocking_pick_folder()
            else {
                return Ok(serde_json::Value::Null);
            };
            let parent = dunce::canonicalize(parent.into_path()?)?;
            let destination = parent.join(name);
            open_project_dir(&parent)?;
            let mut zip = preview
                .try_lock()
                .map_err(|_| "This ZIP is already being restored.")?;
            zip.rewind()?;
            let staging = tempfile::Builder::new()
                .prefix(".lode-restore-")
                .tempdir_in(&parent)?;
            crate::project_archive::unpack(&mut *zip, staging.path())?;
            publish_new(staging.path(), &destination).map_err(|error| {
                format!(
                    "Cannot create new folder {}: {error}",
                    destination.display()
                )
            })?;
            if let Ok(mut previews) = state.preview.lock() {
                if previews
                    .get(window.label())
                    .is_some_and(|current| Arc::ptr_eq(current, &preview))
                {
                    previews.remove(window.label());
                }
            }
            crate::project_folders::remember_created_project(&window, &destination)?;
            return Ok(serde_json::to_value(destination)?);
        }
        Action::SetUp {
            root,
            include_attachments,
        } => {
            let requested = Path::new(&root);
            let scope = window.fs_scope();
            if !requested.is_absolute() || !scope.is_allowed(requested) {
                return Err("Open the project before setting up backups.".into());
            }
            let source = dunce::canonicalize(requested)?;
            if !scope.is_allowed(&source) {
                return Err("Open the project before setting up backups.".into());
            }
            let Some(parent) = pick_destination(&window, dialog_title)? else {
                return Ok(serde_json::Value::Null);
            };
            let _job = state
                .job
                .try_lock()
                .map_err(|_| "A backup is running. Try again when it finishes.")?;
            let schedule = storage(app, true, |schedules| {
                if schedules.iter().any(|schedule| schedule.source == source) {
                    return Err("This project already has a backup schedule.".into());
                }
                let id = Uuid::new_v4();
                let schedule = Schedule {
                    id,
                    destination: destination_for(&parent, &source, id)?,
                    source,
                    active: true,
                    days: 1,
                    keep: 7,
                    include_attachments,
                    next: now(),
                    retry: None,
                    missed: 0,
                    last_attempt: None,
                    error: None,
                    cleanup_error: None,
                    archives: Vec::new(),
                };
                schedules.push(schedule.clone());
                Ok(schedule)
            })?;
            run(app, schedule)?;
        }
        Action::ChangeDestination { id } => {
            let Some(parent) = pick_destination(&window, dialog_title)? else {
                return Ok(serde_json::Value::Null);
            };
            let _job = state
                .job
                .try_lock()
                .map_err(|_| "A backup is running. Try again when it finishes.")?;
            let schedule = storage(app, true, |schedules| {
                let schedule = schedule_mut(schedules, id)?;
                if schedule.destination.parent() != Some(parent.as_path()) {
                    schedule.destination =
                        destination_for(&parent, &schedule.source, Uuid::new_v4())?;
                }
                Ok(schedule.clone())
            })?;
            run(app, schedule)?;
        }
        Action::Update {
            id,
            days,
            keep,
            active,
            include_attachments,
        } => {
            if !matches!(days, 1 | 7) || !(2..=99).contains(&keep) {
                return Err("Choose a daily or weekly schedule and keep 2 to 99 copies.".into());
            }
            let _job = state
                .job
                .try_lock()
                .map_err(|_| "A backup is running. Try again when it finishes.")?;
            storage(app, true, |schedules| {
                let schedule = schedule_mut(schedules, id)?;
                if days != schedule.days || active != schedule.active {
                    schedule.next = if active && !schedule.active {
                        now()
                    } else {
                        now() + days * DAY
                    };
                    schedule.retry = None;
                }
                schedule.days = days;
                schedule.keep = keep;
                schedule.active = active;
                if let Some(include_attachments) = include_attachments {
                    schedule.include_attachments = include_attachments;
                }
                Ok(())
            })?;
        }
        Action::Run { id } => {
            let _job = state
                .job
                .try_lock()
                .map_err(|_| "A backup is running. Try again when it finishes.")?;
            let schedule = storage(app, false, |schedules| {
                Ok(schedule_mut(schedules, id)?.clone())
            })?;
            run(app, schedule)?;
        }
    }
    storage(app, false, |schedules| Ok(serde_json::to_value(schedules)?))
}

#[tauri::command]
pub async fn project_backups(
    window: WebviewWindow,
    action: Action,
    dialog_title: Option<String>,
    zip_filter: Option<String>,
) -> std::result::Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        dispatch(
            window,
            action,
            dialog_title.as_deref(),
            zip_filter.as_deref(),
        )
        .map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup(root: &Path) -> Schedule {
        let source = root.join("project");
        fs::create_dir(&source).unwrap();
        let id = Uuid::new_v4();
        Schedule {
            id,
            destination: destination_for(root, &source, id).unwrap(),
            source,
            active: true,
            days: 1,
            keep: 2,
            include_attachments: true,
            next: DAY,
            retry: None,
            missed: 0,
            last_attempt: None,
            error: None,
            cleanup_error: None,
            archives: Vec::new(),
        }
    }

    #[test]
    fn verified_backups_restore_untracked_bytes_and_keep_older_copies_on_failure() {
        let directory = tempfile::tempdir().unwrap();
        let mut schedule = setup(&dunce::canonicalize(directory.path()).unwrap());
        fs::create_dir(schedule.source.join(".git")).unwrap();
        fs::write(schedule.source.join("Draft.md"), "untracked").unwrap();
        fs::write(schedule.source.join("Photo.png"), [0, 42, 255]).unwrap();
        for at in 1..=3 {
            let entry = archive(
                &schedule,
                at,
                Ok(vec!["Cloud.pdf".into(), "Photo.png".into()]),
            )
            .unwrap();
            assert_eq!(entry.excluded, [".git"]);
            assert_eq!(entry.cloud_only, ["Cloud.pdf"]);
            schedule.archives.insert(0, entry);
            prune(&mut schedule).unwrap();
        }
        let restored = directory.path().join("Restored");
        let staging = tempfile::tempdir_in(directory.path()).unwrap();
        let file = File::open(&schedule.archives[0].path).unwrap();
        crate::project_archive::unpack(file, staging.path()).unwrap();
        fs::create_dir(&restored).unwrap();
        assert!(publish_new(staging.path(), &restored).is_err());
        assert_eq!(fs::read_dir(&restored).unwrap().count(), 0);
        fs::remove_dir(&restored).unwrap();
        publish_new(staging.path(), &restored).unwrap();
        assert_eq!(fs::read(restored.join("Photo.png")).unwrap(), [0, 42, 255]);
        assert_eq!(
            fs::read_to_string(restored.join("Draft.md")).unwrap(),
            "untracked"
        );
        assert_eq!(fs::read_dir(&schedule.destination).unwrap().count(), 2);
        let unplugged = directory.path().join("unplugged");
        fs::rename(&schedule.destination, &unplugged).unwrap();
        assert!(archive(&schedule, 4, Ok(Vec::new())).is_err());
        assert!(!schedule.destination.exists());
        assert_eq!(fs::read_dir(unplugged).unwrap().count(), 2);
    }

    #[test]
    fn notes_only_backup_keeps_nested_markdown_and_reports_omitted_files() {
        let directory = tempfile::tempdir().unwrap();
        let mut schedule = setup(&dunce::canonicalize(directory.path()).unwrap());
        schedule.include_attachments = false;
        fs::create_dir(schedule.source.join("Assets.png")).unwrap();
        fs::write(schedule.source.join("Assets.png/Note.MD"), "text").unwrap();
        fs::write(schedule.source.join("Assets.png/Photo.png"), [0, 42, 255]).unwrap();

        let entry = archive(&schedule, 1, Ok(vec!["Cloud.pdf".into()])).unwrap();
        let paths = inspect(File::open(&entry.path).unwrap(), None).unwrap();
        assert!(paths.iter().any(|path| path == "Assets.png/Note.MD"));
        assert!(!paths.iter().any(|path| path == "Assets.png/Photo.png"));
        assert_eq!(entry.excluded, ["Assets.png/Photo.png"]);
        assert!(entry.cloud_only.is_empty());
        assert!(!entry.include_attachments);
        schedule.archives.push(entry);

        let mut saved = serde_json::to_value(&schedule).unwrap();
        let restored: Schedule = serde_json::from_value(saved.clone()).unwrap();
        assert!(!restored.include_attachments);
        assert!(!restored.archives[0].include_attachments);
        saved.as_object_mut().unwrap().remove("includeAttachments");
        saved["archives"][0]
            .as_object_mut()
            .unwrap()
            .remove("includeAttachments");
        let legacy: Schedule = serde_json::from_value(saved).unwrap();
        assert!(legacy.include_attachments);
        assert!(legacy.archives[0].include_attachments);
    }

    #[test]
    fn backup_actions_accept_the_attachment_setting() {
        let setup: Action = serde_json::from_value(serde_json::json!({
            "kind": "setUp", "root": "project", "includeAttachments": false,
        }))
        .unwrap();
        assert!(matches!(
            setup,
            Action::SetUp {
                include_attachments: false,
                ..
            }
        ));
        let update: Action = serde_json::from_value(serde_json::json!({
            "kind": "update", "id": Uuid::nil(), "days": 1, "keep": 7, "active": true,
            "includeAttachments": false,
        }))
        .unwrap();
        assert!(matches!(
            update,
            Action::Update {
                include_attachments: Some(false),
                ..
            }
        ));
    }

    #[test]
    fn catch_up_makes_one_current_backup_and_counts_missed_slots_once() {
        let directory = tempfile::tempdir().unwrap();
        let mut schedule = setup(&dunce::canonicalize(directory.path()).unwrap());
        schedule.record_due(3 * DAY, true);
        assert_eq!((schedule.missed, schedule.next), (2, 4 * DAY));
        schedule.record_due(4 * DAY, false);
        schedule.record_due(4 * DAY + RETRY, false);
        assert_eq!((schedule.missed, schedule.next), (3, 5 * DAY));
    }
}
