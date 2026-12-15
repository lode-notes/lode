use super::*;
use chrono::{DateTime, SecondsFormat, Utc};
use std::{
    os::windows::{ffi::OsStringExt, process::CommandExt},
    process::{Command, Output},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use uuid::Uuid;

const DAY: i64 = 86_400_000;
const WINDOW: i64 = 7 * DAY;
const FILE_LIMIT: usize = 128 * 1024;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Job {
    id: Uuid,
    owner: String,
    sha: String,
    project: PathBuf,
    stamp: mounts::DirectoryStamp,
    task: String,
    data: Value,
    due_at: i64,
}

impl Job {
    fn matches(&self, session: &Session) -> bool {
        self.owner == session.manifest.id
            && self.sha == session.sha
            && self.project == session.project
            && self.stamp == session.stamp
            && declared(session, &self.task)
    }

    fn public(&self) -> Value {
        json!({ "id": self.id, "task": self.task, "data": self.data, "dueAt": self.due_at })
    }
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

fn declared(session: &Session, task: &str) -> bool {
    session
        .manifest
        .background_tasks
        .as_deref()
        .unwrap_or_default()
        .iter()
        .any(|entry| entry == task)
}

fn directory(root: &Path) -> PathBuf {
    root.join(".platform-jobs")
}

fn job_file(directory: &Path, id: Uuid) -> PathBuf {
    directory.join(format!("{id}.json"))
}

fn read(path: &Path) -> Result<Option<Job>> {
    match File::open(path) {
        Ok(file) => serde_json::from_slice(&read_limited(file, FILE_LIMIT)?)
            .map(Some)
            .map_err(error),
        Err(problem) if problem.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(problem) => Err(error(problem)),
    }
}

fn list(directory: &Path) -> Result<Vec<Job>> {
    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(problem) if problem.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(problem) => return Err(error(problem)),
    };
    let current = now();
    let mut jobs = Vec::new();
    for entry in entries {
        let entry = entry.map_err(error)?;
        let file = entry.path();
        let Some(id) = file
            .file_stem()
            .and_then(|stem| stem.to_str())
            .and_then(|stem| Uuid::parse_str(stem).ok())
        else {
            continue;
        };
        if file != job_file(directory, id) || !entry.file_type().map_err(error)?.is_file() {
            continue;
        }
        if let Ok(Some(job)) = read(&file) {
            if job.id == id && job.due_at.saturating_add(WINDOW) >= current {
                jobs.push(job);
            } else {
                remove_if_present(&file)?;
            }
        }
    }
    jobs.sort_by_key(|job| (job.due_at, job.id));
    Ok(jobs)
}

pub(super) fn run(
    app: &AppHandle,
    state: &Community,
    key: &SessionKey,
    session: &Session,
    action: Action,
) -> Result<Value> {
    if let Action::JobSchedule { task, data, due_at } = &action {
        if !declared(session, task) || serde_json::to_vec(data).map_err(error)?.len() > 16 * 1024 {
            return Err("Use a declared background task and at most 16 KiB of JSON.".into());
        }
        let current = now();
        if !(current + 30_000..=current + 30 * DAY).contains(due_at) {
            return Err("Schedule the job between 30 seconds and 30 days from now.".into());
        }
        if !app.dialog().message(format!("{} requests a Windows scheduled job for “{task}”. Windows can open Lode to run the job in this project.", session.manifest.name))
            .title("Schedule plugin job")
            .buttons(MessageDialogButtons::OkCancelCustom("Schedule job".into(), "Cancel".into()))
            .blocking_show()
        {
            return Ok(Value::Null);
        }
        if *due_at <= now() {
            return Err("The requested start time passed while the approval dialog was open.".into());
        }
    }
    let _guard = state.store.lock().map_err(error)?;
    let session = state.platform.get(app, state, key, Permission::OsJobs)?;
    let directory = directory(&root(app)?);
    match action {
        Action::JobList => Ok(Value::Array(
            list(&directory)?
                .iter()
                .filter(|job| job.matches(&session))
                .map(Job::public)
                .collect(),
        )),
        Action::JobSchedule { task, data, due_at } => {
            let jobs = list(&directory)?;
            if jobs.len() >= 256 || jobs.iter().filter(|job| job.matches(&session)).count() >= 32 {
                return Err("Cancel or finish a background job before scheduling another.".into());
            }
            let job = Job {
                id: Uuid::new_v4(),
                owner: session.manifest.id,
                sha: session.sha,
                project: session.project,
                stamp: session.stamp,
                task,
                data,
                due_at,
            };
            let path = job_file(&directory, job.id);
            atomic_write(&path, &serde_json::to_vec(&job).map_err(error)?)?;
            if let Err(problem) = schedule(&job) {
                remove_if_present(&path)?;
                return Err(problem);
            }
            Ok(json!(job.id))
        }
        Action::JobCancel { id } | Action::JobTake { id } => {
            let path = job_file(&directory, id);
            let take = matches!(action, Action::JobTake { .. });
            let Some(job) = read(&path)?.filter(|job| job.id == id && job.matches(&session)) else {
                return Ok(if take { Value::Null } else { json!(false) });
            };
            if take && !(job.due_at..=job.due_at.saturating_add(WINDOW)).contains(&now()) {
                return Ok(Value::Null);
            }
            remove_if_present(&path)?;
            // Once the ticket is gone, an already-running task cannot deliver it twice.
            let name = task_name(id);
            tauri::async_runtime::spawn_blocking(move || {
                let _ = system_tool("schtasks.exe", &["/Delete", "/TN", &name, "/F"]);
            });
            Ok(if take { job.public() } else { json!(true) })
        }
        _ => unreachable!(),
    }
}

pub(crate) fn wake(app: &AppHandle, id: Uuid) -> Result<Option<Value>> {
    let state = app.state::<Community>();
    let _guard = state.store.lock().map_err(error)?;
    let root = root(app)?;
    let Some(job) = read(&job_file(&directory(&root), id))? else {
        return Ok(None);
    };
    if job.id != id
        || !(job.due_at..=job.due_at.saturating_add(WINDOW)).contains(&now())
        || state.safe_mode
    {
        return Ok(None);
    }
    let folder = plugin_folder(&root, &job.owner)?;
    let Some(release) = selection(&folder)?.map(|selection| selection.active) else {
        return Ok(None);
    };
    if (!release.official() && !root.join("community-enabled").is_file())
        || release.sha256 != job.sha
        || catalog::blocked(&root, &release)
        || mounts::project_stamp(&job.project)? != job.stamp
    {
        return Ok(None);
    }
    app.fs_scope()
        .allow_directory(&job.project, true)
        .map_err(error)?;
    Ok(Some(
        json!({ "type": "wake", "owner": job.owner, "project": job.project }),
    ))
}

fn task_name(id: Uuid) -> String {
    format!("Lode Plugin Job {id}")
}

fn xml(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn schedule(job: &Job) -> Result<()> {
    let identity = system_tool("whoami.exe", &["/user", "/fo", "csv", "/nh"])?;
    let identity = String::from_utf8_lossy(&identity.stdout);
    let sid = identity
        .rsplit(',')
        .next()
        .unwrap_or("")
        .trim()
        .trim_matches('"');
    if !sid.strip_prefix("S-1-").is_some_and(|value| {
        value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || byte == b'-')
    }) {
        return Err("Windows could not identify the current Task Scheduler user.".into());
    }
    let timestamp = |millis| -> Result<String> {
        DateTime::<Utc>::from_timestamp_millis(millis)
            .map(|date| date.to_rfc3339_opts(SecondsFormat::Millis, true))
            .ok_or_else(|| "Invalid Windows job date.".into())
    };
    let start = timestamp(job.due_at)?;
    let end = timestamp(job.due_at + WINDOW)?;
    let executable = std::env::current_exe().map_err(error)?;
    let executable = xml(executable
        .to_str()
        .ok_or("The Lode executable path is not valid Unicode.")?);
    let portable = if crate::capture::portable_profile().is_some() {
        "--portable "
    } else {
        ""
    };
    let id = job.id;
    let task = format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Run an approved Lode plugin job.</Description></RegistrationInfo>
  <Triggers><TimeTrigger><StartBoundary>{start}</StartBoundary><EndBoundary>{end}</EndBoundary><Enabled>true</Enabled></TimeTrigger></Triggers>
  <Principals><Principal id="User"><UserId>{sid}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><StartWhenAvailable>true</StartWhenAvailable><DeleteExpiredTaskAfter>PT1H</DeleteExpiredTaskAfter><ExecutionTimeLimit>PT0S</ExecutionTimeLimit></Settings>
  <Actions Context="User"><Exec><Command>{executable}</Command><Arguments>{portable}--plugin-wake {id}</Arguments></Exec></Actions>
</Task>"#
    );
    let mut file = tempfile::NamedTempFile::new().map_err(error)?;
    let bytes = [0xfeff]
        .into_iter()
        .chain(task.encode_utf16())
        .flat_map(u16::to_le_bytes)
        .collect::<Vec<_>>();
    file.write_all(&bytes).map_err(error)?;
    file.flush().map_err(error)?;
    let path = file
        .path()
        .to_str()
        .ok_or("The temporary task path is not valid Unicode.")?;
    let result = system_tool(
        "schtasks.exe",
        &["/Create", "/TN", &task_name(id), "/XML", path],
    )?;
    if !result.status.success() {
        return Err("Windows Task Scheduler rejected the plugin job.".into());
    }
    Ok(())
}

fn system_tool(executable: &str, args: &[&str]) -> Result<Output> {
    use windows::Win32::System::SystemInformation::GetSystemDirectoryW;
    let mut path = [0u16; 1024];
    let length = unsafe { GetSystemDirectoryW(Some(&mut path)) } as usize;
    if length == 0 || length >= path.len() {
        return Err("The Windows system tools directory is unavailable.".into());
    }
    let path = PathBuf::from(std::ffi::OsString::from_wide(&path[..length])).join(executable);
    Command::new(path)
        .args(args)
        .creation_flags(0x0800_0000)
        .output()
        .map_err(error)
}
