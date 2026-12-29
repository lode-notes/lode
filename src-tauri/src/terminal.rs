// SPDX-License-Identifier: MIT

use std::collections::HashMap;
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::process::{ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{ipc::Response, Manager, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_fs::FsExt;

struct Session {
    id: u32,
    // Disconnecting this channel starts helper shutdown.
    _keep_open: Sender<()>,
    writer: Arc<Mutex<ChildStdin>>,
    output: Arc<Mutex<Receiver<Result<Vec<u8>, String>>>>,
}

#[derive(Default)]
pub struct Terminals(Mutex<HashMap<String, Session>>);

impl Terminals {
    fn with_session<T>(
        &self,
        window: &WebviewWindow,
        id: u32,
        get: impl FnOnce(&Session) -> T,
    ) -> Result<T, String> {
        self.0
            .lock()
            .unwrap()
            .get(window.label())
            .filter(|session| session.id == id)
            .map(get)
            .ok_or_else(|| "The terminal is closed.".into())
    }

    pub fn close_window(&self, label: &str) {
        self.0.lock().unwrap().remove(label);
    }
}

fn error(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn validate_size(cols: u16, rows: u16) -> Result<(), String> {
    if !(2..=500).contains(&cols) || !(1..=300).contains(&rows) {
        return Err("Invalid terminal dimensions.".into());
    }
    Ok(())
}

fn spawn(
    id: u32,
    cwd: &Path,
    cols: u16,
    rows: u16,
    engine: (tempfile::TempDir, PathBuf),
) -> Result<Session, String> {
    let (directory, executable) = engine;
    let mut command = Command::new(&executable);
    command
        .current_dir(cwd)
        .args([cols.to_string(), rows.to_string()])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    let mut child = command.spawn().map_err(error)?;
    let writer = child.stdin.take().expect("piped helper input");
    let mut reader = child.stdout.take().expect("piped helper output");
    let stderr = child.stderr.take().expect("piped helper errors");

    let (send, output) = mpsc::sync_channel(4);
    std::thread::spawn(move || {
        // The frontend consumes one bounded frame at a time. The prefix distinguishes output from EOF.
        let mut buffer = [0; 16 * 1024 + 1];
        loop {
            match reader.read(&mut buffer[1..]) {
                Ok(0) => break,
                Ok(count) => {
                    if send.send(Ok(buffer[..=count].to_vec())).is_err() {
                        return;
                    }
                }
                Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                Err(error) => {
                    let _ = send.send(Err(error.to_string()));
                    return;
                }
            }
        }
        let mut diagnostic = Vec::new();
        if stderr.take(4096).read_to_end(&mut diagnostic).is_ok() && !diagnostic.is_empty() {
            let _ = send.send(Err(String::from_utf8_lossy(&diagnostic).trim().to_owned()));
        }
    });

    let (keep_open, stop) = mpsc::channel();
    std::thread::spawn(move || {
        while let Ok(None) = child.try_wait() {
            if stop.recv_timeout(Duration::from_millis(100)) == Err(RecvTimeoutError::Disconnected)
            {
                // Closing stdin lets the helper terminate the shell before we reap it.
                let deadline = Instant::now() + Duration::from_secs(1);
                while Instant::now() < deadline {
                    if !matches!(child.try_wait(), Ok(None)) {
                        return;
                    }
                    std::thread::sleep(Duration::from_millis(50));
                }
                let _ = child.kill();
                let _ = child.wait();
                break;
            }
        }
        drop(directory);
    });

    Ok(Session {
        id,
        _keep_open: keep_open,
        writer: Arc::new(Mutex::new(writer)),
        output: Arc::new(Mutex::new(output)),
    })
}

fn working_directory(
    root: &Path,
    folder: &Path,
    is_allowed: impl Fn(&Path) -> bool,
) -> Result<PathBuf, String> {
    if !root.is_absolute() || !is_allowed(root) {
        return Err("Open a local project before starting a terminal.".into());
    }
    let root = dunce::canonicalize(root).map_err(error)?;
    if !root.is_dir() || !is_allowed(&root) {
        return Err("Open a local project before starting a terminal.".into());
    }
    if folder.as_os_str().is_empty() {
        return Ok(root);
    }
    let unavailable = "Choose an existing folder inside the open project.";
    if !folder
        .components()
        .all(|part| matches!(part, Component::Normal(_)))
    {
        return Err(unavailable.into());
    }
    let target = root.join(folder);
    if !is_allowed(&target) {
        return Err(unavailable.into());
    }
    let cwd = dunce::canonicalize(target).map_err(|_| unavailable)?;
    if !cwd.starts_with(&root) || !cwd.is_dir() || !is_allowed(&cwd) {
        return Err(unavailable.into());
    }
    Ok(cwd)
}

fn open(
    window: &WebviewWindow,
    root: &Path,
    folder: &Path,
    sha256: &str,
    id: u32,
    (cols, rows): (u16, u16),
    locale: Option<&str>,
) -> Result<bool, String> {
    validate_size(cols, rows)?;
    if window.label() != "main" && !window.label().starts_with("project-") {
        return Err("Open the terminal from a project window.".into());
    }
    let scope = window.fs_scope();
    let resolve = || working_directory(root, folder, |path| scope.is_allowed(path));
    let cwd = resolve()?;

    // The caller chooses the language; the native consent dialog owns its wording.
    let catalogs: serde_json::Value = serde_json::from_str(include_str!(concat!(
        env!("OUT_DIR"),
        "/native-interface-messages.json"
    )))
    .expect("valid bundled native interface catalogs");
    let catalog = locale.and_then(|code| catalogs.get(code));
    let t = |source: &str| {
        catalog
            .and_then(|messages| messages.get(source))
            .and_then(serde_json::Value::as_str)
            .unwrap_or(source)
            .to_owned()
    };
    let folder_name = if locale == Some("ar") {
        format!("\u{2068}{}\u{2069}", cwd.display())
    } else {
        cwd.display().to_string()
    };
    let confirmation = t("Starting folder: {folder}\n\nCommands you run can access files and programs available to your account.")
        .replace("{folder}", &folder_name);
    if !window
        .dialog()
        .message(confirmation)
        .title(t("Open a local shell?"))
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            t("Open Terminal"),
            t("Cancel"),
        ))
        .parent(window)
        .blocking_show()
    {
        return Ok(false);
    }
    let engine = crate::community::terminal_engine(window.app_handle(), sha256)?;
    if resolve()? != cwd {
        return Err("The starting folder changed. Choose the folder again.".into());
    }
    let state = window.state::<Terminals>();
    let mut sessions = state.0.lock().unwrap();
    if window.get_webview_window(window.label()).is_none() {
        return Ok(false);
    }
    if sessions.contains_key(window.label()) {
        return Err("This project window already has an open terminal.".into());
    }
    sessions.insert(window.label().into(), spawn(id, &cwd, cols, rows, engine)?);
    Ok(true)
}

#[derive(serde::Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Action {
    Open {
        root: PathBuf,
        #[serde(default)]
        folder: PathBuf,
        sha256: String,
        cols: u16,
        rows: u16,
        locale: Option<String>,
    },
    Read,
    Write {
        data: String,
    },
    Resize {
        cols: u16,
        rows: u16,
    },
    Close,
}

#[tauri::command]
pub async fn terminal_session(
    window: WebviewWindow,
    id: u32,
    action: Action,
) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = window.state::<Terminals>();
        match action {
            Action::Open {
                root,
                folder,
                sha256,
                cols,
                rows,
                locale,
            } => {
                return Ok(Response::new(vec![u8::from(open(
                    &window,
                    &root,
                    &folder,
                    &sha256,
                    id,
                    (cols, rows),
                    locale.as_deref(),
                )?)]))
            }
            Action::Read => {
                let output = state.with_session(&window, id, |session| session.output.clone())?;
                return match output
                    .lock()
                    .unwrap()
                    .recv_timeout(Duration::from_millis(500))
                {
                    Ok(frame) => frame.map(Response::new),
                    Err(RecvTimeoutError::Timeout) => Ok(Response::new(vec![0_u8])),
                    Err(RecvTimeoutError::Disconnected) => Ok(Response::new(Vec::<u8>::new())),
                };
            }
            Action::Write { data } => {
                if data.len() > 1024 * 1024 {
                    return Err("Terminal input exceeds 1 MiB.".into());
                }
                let writer = state.with_session(&window, id, |session| session.writer.clone())?;
                let mut writer = writer.lock().unwrap();
                let [a, b, c, d] = (data.len() as u32).to_le_bytes();
                writer
                    .write_all(&[b'w', a, b, c, d])
                    .and_then(|()| writer.write_all(data.as_bytes()))
                    .map_err(error)?;
            }
            Action::Resize { cols, rows } => {
                validate_size(cols, rows)?;
                let writer = state.with_session(&window, id, |session| session.writer.clone())?;
                let [a, b] = cols.to_le_bytes();
                let [c, d] = rows.to_le_bytes();
                writer
                    .lock()
                    .unwrap()
                    .write_all(&[b'r', a, b, c, d])
                    .map_err(error)?;
            }
            Action::Close => {
                let mut sessions = state.0.lock().unwrap();
                if sessions
                    .get(window.label())
                    .is_some_and(|session| session.id == id)
                {
                    sessions.remove(window.label());
                }
            }
        }
        Ok(Response::new(Vec::<u8>::new()))
    })
    .await
    .map_err(error)?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn terminal_working_directory_requires_a_scoped_project_folder() {
        let temp = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(temp.path()).unwrap();
        let folder = root.join("Notes & drafts").join("Today's notes");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("note.md"), "").unwrap();
        let allowed = |path: &Path| path.starts_with(&root);

        assert_eq!(
            working_directory(&root, Path::new(""), allowed).unwrap(),
            root
        );
        assert_eq!(
            working_directory(&root, Path::new("Notes & drafts/Today's notes"), allowed).unwrap(),
            folder
        );
        for invalid in [
            folder.as_path(),
            Path::new("Notes & drafts/../Notes & drafts"),
            Path::new("Notes & drafts/Today's notes/note.md"),
            Path::new("Missing"),
        ] {
            assert!(
                working_directory(&root, invalid, allowed).is_err(),
                "{invalid:?}"
            );
        }
        assert!(
            working_directory(&root, Path::new("Notes & drafts"), |path| path == root).is_err()
        );
    }

    #[cfg(unix)]
    #[test]
    fn terminal_working_directory_rejects_symlinks_outside_the_project() {
        let root = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        std::os::unix::fs::symlink(outside.path(), root.path().join("outside")).unwrap();
        assert!(working_directory(root.path(), Path::new("outside"), |_| true).is_err());
    }
}
