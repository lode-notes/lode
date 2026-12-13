use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    env,
    fs::{self, File},
    io::{Read, Seek},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};
use tauri_plugin_fs::FsExt;

mod sync;
use sync::SyncTarget;

type Result<T> = std::result::Result<T, String>;
const OUTPUT_LIMIT: u64 = 4 * 1024 * 1024;
const DIFF_LIMIT: u64 = 512 * 1024;
const PAGE_SIZE: usize = 50;
static GIT_OPERATION: Mutex<()> = Mutex::new(());

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Action {
    Status,
    Init,
    History { skip: u32, anchor: Option<String>, path: Option<String> },
    CommitFiles { id: String },
    Diff { source: DiffSource, path: String },
    Stage { path: String },
    Unstage { path: String },
    Commit { message: String, index_key: String },
    SyncTarget,
    Sync { target: SyncTarget },
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DiffSource {
    Staged,
    Working,
    Untracked,
    Commit { id: String },
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Status {
    branch: String,
    detached: bool,
    head: Option<String>,
    upstream: Option<String>,
    ahead: u32,
    behind: u32,
    in_progress: bool,
    index_key: String,
    changes: Vec<Change>,
}

#[derive(Serialize)]
struct Change {
    path: String,
    index: char,
    worktree: char,
    conflict: bool,
    submodule: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Commit {
    id: String,
    short_id: String,
    author: String,
    date: String,
    subject: String,
}

#[derive(Serialize)]
struct CommitFile {
    path: String,
    status: String,
}

#[derive(Serialize)]
struct Diff {
    text: String,
    truncated: bool,
}

#[tauri::command]
pub async fn vault_git(
    window: tauri::WebviewWindow,
    root: String,
    action: Action,
) -> Result<serde_json::Value> {
    let scope = window.fs_scope();
    tauri::async_runtime::spawn_blocking(move || {
        let requested = Path::new(&root);
        let outside = "Open the project folder in Lode before using Git.";
        if !requested.is_absolute() || !scope.is_allowed(requested) {
            return Err(outside.into());
        }
        let root = dunce::canonicalize(requested).map_err(|_| outside)?;
        if !root.is_dir() || !scope.is_allowed(&root) {
            return Err(outside.into());
        }
        let _operation = GIT_OPERATION
            .try_lock()
            .map_err(|_| "Another Lode Git operation is in progress.")?;
        dispatch(&root, action)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn dispatch(root: &Path, action: Action) -> Result<serde_json::Value> {
    let repo = match Repo::open(root)? {
        Some(repo) => repo,
        None if matches!(action, Action::Status) => return Ok(serde_json::Value::Null),
        None if matches!(action, Action::Init) => {
            Repo::new(root)?.read(&["init", "--template="])?;
            return Ok(serde_json::Value::Null);
        }
        None => return Err("The project folder has no Git repository.".into()),
    };
    let value = match action {
        Action::Status => serde_json::to_value(repo.status()?),
        Action::Init => return Err("The project already has a Git repository.".into()),
        Action::History { skip, anchor, path } => {
            serde_json::to_value(repo.history(skip, anchor.as_deref(), path.as_deref())?)
        }
        Action::CommitFiles { id } => serde_json::to_value(repo.commit_files(&id)?),
        Action::Diff { source, path } => serde_json::to_value(repo.diff(source, &path)?),
        Action::Stage { path } => serde_json::to_value(repo.stage(&path, true)?),
        Action::Unstage { path } => serde_json::to_value(repo.stage(&path, false)?),
        Action::Commit { message, index_key } => {
            serde_json::to_value(repo.commit(&message, &index_key)?)
        }
        Action::SyncTarget => serde_json::to_value(repo.sync_target()?),
        Action::Sync { target } => serde_json::to_value(repo.sync(&target)?),
    };
    value.map_err(|error| error.to_string())
}

struct Repo<'a> {
    root: &'a Path,
    executable: PathBuf,
    #[cfg(test)]
    allow_file_remote: bool,
}

impl<'a> Repo<'a> {
    fn new(root: &'a Path) -> Result<Self> {
        Ok(Self {
            root,
            executable: git_executable(root)?,
            #[cfg(test)]
            allow_file_remote: false,
        })
    }

    fn open(root: &'a Path) -> Result<Option<Self>> {
        let metadata = root.join(".git");
        match fs::symlink_metadata(&metadata) {
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Ok(info) if info.is_dir() && dunce::canonicalize(&metadata).ok().as_ref() == Some(&metadata) => {}
            Ok(_) => return Err("Git needs a .git directory inside the project root. Linked worktrees and submodules are unavailable.".into()),
            Err(error) => return Err(error.to_string()),
        }
        for entry in fs::read_dir(&metadata).map_err(|error| error.to_string())? {
            let entry = entry.map_err(|error| error.to_string())?;
            if dunce::canonicalize(entry.path()).ok().as_ref() != Some(&entry.path()) {
                return Err("Git metadata must stay inside the project’s .git directory.".into());
            }
        }
        if ["commondir", "objects/info/alternates"]
            .iter()
            .any(|name| metadata.join(name).exists())
        {
            return Err("Git repositories that share metadata or objects are unavailable.".into());
        }
        if metadata.join("config.worktree").exists() {
            return Err("This repository uses a separate worktree configuration. Use Git outside Lode for this project.".into());
        }
        let repo = Self::new(root)?;
        repo.check_config()?;
        Ok(Some(repo))
    }

    fn check_config(&self) -> Result<()> {
        // Inspect local settings without following includes. Keep project configuration from
        // invoking helpers outside the Git operations exposed by the panel.
        let text = utf8(self.read(&["config", "--local", "--no-includes", "--null", "--list"])?)?;
        for record in text.split_terminator('\0') {
            let (key, _) = record.split_once('\n').unwrap_or((record, ""));
            let key = key.to_ascii_lowercase();
            if key.starts_with("include.")
                || key.starts_with("includeif.")
                || key.starts_with("filter.")
                || key.starts_with("credential.")
                || key.starts_with("url.")
                || key.starts_with("http.")
                || key == "core.sshcommand"
                || key == "core.askpass"
                || key == "core.alternaterefscommand"
                || (key.starts_with("remote.")
                    && [".uploadpack", ".receivepack", ".proxy", ".vcs"]
                        .iter()
                        .any(|suffix| key.ends_with(suffix)))
            {
                return Err(format!("Repository-local Git setting {key} is unsupported. Use Git outside Lode for this project."));
            }
        }
        Ok(())
    }

    fn command(&self) -> Command {
        let mut command = Command::new(&self.executable);
        command.current_dir(self.root).stdin(Stdio::null());
        for (key, _) in env::vars_os() {
            if key
                .to_string_lossy()
                .to_ascii_uppercase()
                .starts_with("GIT_")
            {
                command.env_remove(key);
            }
        }
        command
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GCM_INTERACTIVE", "never")
            .env("GIT_ALLOW_PROTOCOL", "https:ssh")
            .env("GIT_NO_REPLACE_OBJECTS", "1")
            .env("LC_ALL", "C")
            .args([
                "--no-pager",
                "--literal-pathspecs",
                "--git-dir=.git",
                "--work-tree=.",
                "-c",
                "color.ui=false",
                "-c",
                "core.fsmonitor=false",
                "-c",
                "core.protectNTFS=true",
                "-c",
                "core.protectHFS=true",
                "-c",
                "submodule.recurse=false",
                "-c",
                "maintenance.auto=false",
                "-c",
                "gc.auto=0",
            ]);
        // An empty hooks path in the platform device namespace cannot hold hooks.
        command.args([
            "-c",
            if cfg!(windows) {
                "core.hooksPath=NUL"
            } else {
                "core.hooksPath=/dev/null"
            },
        ]);
        #[cfg(test)]
        if self.allow_file_remote {
            command.env("GIT_ALLOW_PROTOCOL", "file");
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000); // CREATE_NO_WINDOW
        }
        command
    }

    fn read(&self, args: &[&str]) -> Result<Vec<u8>> {
        let (bytes, truncated) = run(self.command().args(args), OUTPUT_LIMIT, false)?;
        if truncated {
            return Err("Git returned too many results for the panel.".into());
        }
        Ok(bytes)
    }

    fn status(&self) -> Result<Status> {
        let text = utf8(self.read(&[
            "--no-optional-locks",
            "status",
            "--porcelain=v2",
            "--branch",
            "--ahead-behind",
            "-z",
            "--no-renames",
            "--untracked-files=all",
            "--ignore-submodules=dirty",
        ])?)?;
        let mut status = Status::default();
        let mut index = Sha256::new();
        for record in text.split_terminator('\0') {
            if let Some(value) = record.strip_prefix("# branch.oid ") {
                status.head = (value != "(initial)").then(|| value.into());
                index.update(record.as_bytes());
                index.update([0]);
            } else if let Some(value) = record.strip_prefix("# branch.head ") {
                status.detached = value == "(detached)";
                status.branch = value.to_owned();
                index.update(record.as_bytes());
                index.update([0]);
            } else if let Some(value) = record.strip_prefix("# branch.upstream ") {
                status.upstream = Some(value.to_owned());
            } else if let Some(value) = record.strip_prefix("# branch.ab ") {
                if let Some((ahead, behind)) = value
                    .strip_prefix('+')
                    .and_then(|counts| counts.split_once(" -"))
                {
                    status.ahead = ahead.parse().unwrap_or_default();
                    status.behind = behind.parse().unwrap_or_default();
                }
            } else if let Some(path) = record.strip_prefix("? ") {
                status.changes.push(Change {
                    path: path.into(),
                    index: '.',
                    worktree: '?',
                    conflict: false,
                    submodule: false,
                });
            } else if record.starts_with("1 ") || record.starts_with("u ") {
                let conflict = record.starts_with("u ");
                let count = if conflict { 11 } else { 9 };
                let fields: Vec<_> = record.splitn(count, ' ').collect();
                if fields.len() != count {
                    return Err("Could not read Git status.".into());
                }
                let mut flags = fields[1].chars();
                let staged = flags.next().ok_or("Could not read Git status.")?;
                let worktree = flags.next().ok_or("Could not read Git status.")?;
                let submodule = fields[2].starts_with('S');
                let path = fields.last().ok_or("Could not read Git status.")?;
                if !conflict && staged != '.' {
                    for field in [fields[4], fields[7], path] {
                        index.update(field.as_bytes());
                        index.update([0]);
                    }
                }
                status.changes.push(Change {
                    path: (*path).into(),
                    index: staged,
                    worktree,
                    conflict,
                    submodule,
                });
            }
        }
        status.index_key = format!("{:x}", index.finalize());
        status.in_progress = [
            "MERGE_HEAD",
            "CHERRY_PICK_HEAD",
            "REVERT_HEAD",
            "rebase-merge",
            "rebase-apply",
            "sequencer",
        ]
        .iter()
        .any(|name| self.root.join(".git").join(name).exists());
        Ok(status)
    }

    fn history(&self, skip: u32, anchor: Option<&str>, path: Option<&str>) -> Result<Vec<Commit>> {
        if let Some(path) = path {
            check_path(path)?;
        }
        let head = match anchor {
            Some(id) => {
                check_oid(id)?;
                id.to_owned()
            }
            None => match self.status()?.head {
                Some(id) => id,
                None => return Ok(Vec::new()),
            },
        };
        let count = format!("--max-count={PAGE_SIZE}");
        let skip = format!("--skip={skip}");
        let mut args = vec![
            "log",
            "-z",
            "--topo-order",
            "--no-show-signature",
            "--encoding=UTF-8",
            "--format=%H%x00%h%x00%an%x00%aI%x00%s",
            &count,
            &skip,
            &head,
            "--",
        ];
        args.extend(path);
        let text = utf8(self.read(&args)?)?;
        let mut records = text.split_terminator('\0');
        let mut commits = Vec::new();
        while let Some(id) = records.next() {
            let mut field = || {
                records
                    .next()
                    .map(str::to_owned)
                    .ok_or("Could not read Git history.")
            };
            commits.push(Commit {
                id: id.into(),
                short_id: field()?,
                author: field()?,
                date: field()?,
                subject: field()?,
            });
        }
        Ok(commits)
    }

    fn stage(&self, path: &str, add: bool) -> Result<()> {
        check_path(path)?;
        let status = self.status()?;
        check_writable(&status)?;
        if !status.changes.iter().any(|file| {
            file.path == path
                && !file.submodule
                && if add {
                    file.worktree != '.'
                } else {
                    file.index != '.'
                }
        }) {
            return Err(
                "This file is no longer available for staging or unstaging. Refresh Git status."
                    .into(),
            );
        }
        let args = if add {
            vec!["add", "-A", "--", path]
        } else if status.head.is_some() {
            vec!["restore", "--staged", "--", path]
        } else {
            vec!["rm", "--cached", "-f", "--", path]
        };
        self.read(&args)?;
        Ok(())
    }

    fn commit(&self, message: &str, index_key: &str) -> Result<String> {
        let message = message.trim();
        if message.is_empty() || message.len() > 16 * 1024 || message.contains('\0') {
            return Err("Enter a Git commit message up to 16 KB.".into());
        }
        let status = self.status()?;
        check_writable(&status)?;
        if index_key != status.index_key {
            return Err(
                "The staged changes or branch changed. Refresh and review before committing."
                    .into(),
            );
        }
        if !status.changes.iter().any(|file| file.index != '.') {
            return Err("Stage at least one change before committing.".into());
        }
        self.read(&[
            "commit",
            "--no-verify",
            "--no-gpg-sign",
            "--cleanup=whitespace",
            "-m",
            message,
        ])?;
        Ok(utf8(self.read(&["rev-parse", "--short", "HEAD"])?)?
            .trim()
            .into())
    }

    fn commit_files(&self, id: &str) -> Result<Vec<CommitFile>> {
        check_oid(id)?;
        let text = utf8(self.read(&[
            "show",
            "--format=",
            "--diff-merges=first-parent",
            "--no-show-signature",
            "--no-ext-diff",
            "--no-textconv",
            "--no-renames",
            "--name-status",
            "-z",
            &format!("{id}^{{commit}}"),
            "--",
        ])?)?;
        let mut records = text.split_terminator('\0');
        let mut files = Vec::new();
        while let Some(status) = records.next() {
            let path = records
                .next()
                .ok_or("Could not read the files in this commit.")?;
            files.push(CommitFile {
                status: status.into(),
                path: path.into(),
            });
        }
        Ok(files)
    }

    fn diff(&self, source: DiffSource, path: &str) -> Result<Diff> {
        check_path(path)?;
        let revision;
        let mut args = match &source {
            DiffSource::Staged => vec!["diff", "--cached"],
            DiffSource::Working => vec!["diff"],
            DiffSource::Untracked => vec!["diff", "--no-index"],
            DiffSource::Commit { id } => {
                check_oid(id)?;
                revision = format!("{id}^{{commit}}");
                vec![
                    "show",
                    "--format=",
                    "--first-parent",
                    "--diff-merges=first-parent",
                    "--no-show-signature",
                    &revision,
                ]
            }
        };
        args.extend([
            "--no-renames",
            "--no-ext-diff",
            "--no-textconv",
            "--no-color",
            "--submodule=short",
            "--ignore-submodules=dirty",
            "--",
        ]);
        let untracked = matches!(source, DiffSource::Untracked);
        if untracked {
            let file = self.root.join(path);
            if !file.is_file() || dunce::canonicalize(&file).ok().as_ref() != Some(&file) {
                return Err("This untracked path is unavailable for diff preview.".into());
            }
            args.push("/dev/null");
        }
        args.push(path);
        let (bytes, truncated) = run(self.command().args(args), DIFF_LIMIT, untracked)?;
        Ok(Diff {
            text: String::from_utf8_lossy(&bytes).into_owned(),
            truncated,
        })
    }
}

fn check_writable(status: &Status) -> Result<()> {
    if status.detached {
        return Err("Switch to a branch in Git before changing the repository.".into());
    }
    if status.in_progress || status.changes.iter().any(|file| file.conflict) {
        return Err(
            "Finish the Git operation or resolve conflicts outside Lode, then refresh.".into(),
        );
    }
    Ok(())
}

fn check_path(path: &str) -> Result<()> {
    if path.contains('\0')
        || (cfg!(windows) && path.contains('\\'))
        || path.split('/').any(|part| {
            part.is_empty()
                || part == "."
                || part == ".."
                || part.eq_ignore_ascii_case(".git")
                || (cfg!(windows) && part.contains(':'))
        })
    {
        return Err("Select a file inside the project.".into());
    }
    Ok(())
}

fn check_oid(id: &str) -> Result<()> {
    if matches!(id.len(), 40 | 64) && id.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        Ok(())
    } else {
        Err("Select a valid Git commit.".into())
    }
}

fn git_executable(root: &Path) -> Result<PathBuf> {
    let path = env::var_os("PATH").unwrap_or_default();
    let name = if cfg!(windows) { "git.exe" } else { "git" };
    env::split_paths(&path)
        .filter(|directory| directory.is_absolute())
        .filter_map(|directory| dunce::canonicalize(directory.join(name)).ok())
        .find(|candidate| candidate.is_file() && !candidate.starts_with(root))
        .ok_or_else(|| "Install Git and make it available on PATH, then reopen Lode.".into())
}

fn utf8(bytes: Vec<u8>) -> Result<String> {
    String::from_utf8(bytes).map_err(|_| "Git returned metadata that is not valid UTF-8.".into())
}

fn run(command: &mut Command, limit: u64, diff_exit: bool) -> Result<(Vec<u8>, bool)> {
    // File-backed streams let the timeout expire even when a child keeps a stream open.
    let mut output = tempfile::tempfile().map_err(|error| error.to_string())?;
    let mut errors = tempfile::tempfile().map_err(|error| error.to_string())?;
    let mut child = command
        .stdout(output.try_clone().map_err(|error| error.to_string())?)
        .stderr(errors.try_clone().map_err(|error| error.to_string())?)
        .spawn()
        .map_err(|error| format!("Could not start Git: {error}"))?;
    let deadline = Instant::now() + Duration::from_secs(45);
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(20)),
            result => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(result.err().map_or_else(
                    || "Git timed out. Refresh to check the result.".into(),
                    |error| error.to_string(),
                ));
            }
        }
    };
    if !(status.success() || (diff_exit && status.code() == Some(1))) {
        let (bytes, _) = read_output(&mut errors, 4096)?;
        let details = String::from_utf8_lossy(&bytes);
        return Err(if details.trim().is_empty() {
            format!("Git failed ({status}).")
        } else {
            details.trim().into()
        });
    }
    read_output(&mut output, limit)
}

fn read_output(file: &mut File, limit: u64) -> Result<(Vec<u8>, bool)> {
    file.rewind().map_err(|error| error.to_string())?;
    let mut bytes = Vec::new();
    file.take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| error.to_string())?;
    let truncated = bytes.len() as u64 > limit;
    bytes.truncate(limit as usize);
    Ok((bytes, truncated))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn git(root: &Path, args: &[&str]) -> Vec<u8> {
        run(
            Command::new(git_executable(root).unwrap())
                .current_dir(root)
                .args(args),
            OUTPUT_LIMIT,
            false,
        )
        .unwrap()
        .0
    }

    #[test]
    fn git_integration_history_and_diffs() {
        let folder = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(folder.path()).unwrap();
        assert!(Repo::open(&root).unwrap().is_none());
        dispatch(&root, Action::Init).unwrap();
        git(&root, &["config", "user.name", "Lode Test"]);
        git(&root, &["config", "user.email", "lode@example.test"]);
        let repo = Repo::open(&root).unwrap().unwrap();
        let path = "A note ü.md";
        fs::write(root.join(path), "# First draft\n").unwrap();
        let status = repo.status().unwrap();
        assert!(status.head.is_none());
        assert_eq!(status.changes[0].path, path);
        assert_eq!(status.changes[0].worktree, '?');
        assert!(repo.history(0, None, None).unwrap().is_empty());
        assert!(repo
            .diff(DiffSource::Untracked, path)
            .unwrap()
            .text
            .contains("+# First draft"));
        repo.stage(path, true).unwrap();
        assert!(repo
            .diff(DiffSource::Staged, path)
            .unwrap()
            .text
            .contains("+# First draft"));
        let first_index = repo.status().unwrap().index_key;
        repo.stage(path, false).unwrap();
        assert!(repo.commit("Start writing", &first_index).is_err());
        repo.stage(path, true).unwrap();
        repo.commit("Start writing", &first_index).unwrap();
        fs::write(root.join(path), "# Second draft\n").unwrap();
        assert!(repo
            .diff(DiffSource::Working, path)
            .unwrap()
            .text
            .contains("+# Second draft"));
        let status = repo.status().unwrap();
        assert_eq!(status.changes[0].worktree, 'M');
        let history = repo.history(0, None, None).unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].subject, "Start writing");
        assert_eq!(repo.commit_files(&history[0].id).unwrap()[0].path, path);
        assert!(repo
            .diff(
                DiffSource::Commit {
                    id: history[0].id.clone()
                },
                path
            )
            .unwrap()
            .text
            .contains("+# First draft"));
        assert!(repo.diff(DiffSource::Working, "../outside.md").is_err());
        repo.stage(path, true).unwrap();
        repo.stage(path, false).unwrap();
        assert_eq!(
            fs::read_to_string(root.join(path)).unwrap(),
            "# Second draft\n"
        );
        repo.stage(path, true).unwrap();
        repo.commit("Continue writing", &repo.status().unwrap().index_key)
            .unwrap();
        assert_eq!(repo.history(0, Some(&history[0].id), None).unwrap().len(), 1);

        let branch = repo.status().unwrap().branch;
        git(&root, &["switch", "-c", "side", &history[0].id]);
        let added = "Side note.md";
        fs::write(root.join(added), "From the side branch\n").unwrap();
        repo.stage(added, true).unwrap();
        repo.commit("Add side note", &repo.status().unwrap().index_key)
            .unwrap();
        git(&root, &["switch", &branch]);
        git(
            &root,
            &["merge", "--no-ff", "--no-edit", "--no-gpg-sign", "side"],
        );
        let merge = repo.history(0, None, None).unwrap().remove(0);
        let note_history = repo.history(0, None, Some(path)).unwrap();
        assert_eq!(note_history.len(), 2);
        assert_eq!(note_history[0].subject, "Continue writing");
        assert_eq!(
            repo.history(1, None, Some(path)).unwrap()[0].id,
            history[0].id
        );
        assert!(repo.history(0, None, Some("../outside.md")).is_err());
        let files = repo.commit_files(&merge.id).unwrap();
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].path, added);
        assert!(repo
            .diff(DiffSource::Commit { id: merge.id }, added)
            .unwrap()
            .text
            .contains("+From the side branch"));
    }

    #[test]
    fn git_integration_sync_fast_forwards_and_rejects_unsafe_updates() {
        let folder = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(folder.path()).unwrap();
        let first = root.join("first");
        let second = root.join("second");
        let remote = root.join("remote.git");
        git(&root, &["init", "--bare", "-b", "main", "remote.git"]);
        git(&root, &["init", "-b", "main", "first"]);
        git(
            &first,
            &["remote", "add", "origin", remote.to_str().unwrap()],
        );

        let author = |root: &Path| {
            git(root, &["config", "user.name", "Lode Test"]);
            git(root, &["config", "user.email", "lode@example.test"]);
        };
        let write_commit = |repo: &Repo<'_>, text: &str| {
            fs::write(repo.root.join("Note.md"), text).unwrap();
            repo.stage("Note.md", true).unwrap();
            repo.commit(text, &repo.status().unwrap().index_key)
                .unwrap();
        };
        author(&first);
        let mut first_repo = Repo::open(&first).unwrap().unwrap();
        write_commit(&first_repo, "Initial\n");
        git(
            &first,
            &[
                "-c",
                "protocol.file.allow=always",
                "push",
                "-u",
                "origin",
                "main",
            ],
        );
        git(
            &root,
            &[
                "-c",
                "protocol.file.allow=always",
                "clone",
                "--",
                remote.to_str().unwrap(),
                "second",
            ],
        );
        author(&second);
        let mut second_repo = Repo::open(&second).unwrap().unwrap();
        assert!(first_repo
            .sync_target()
            .unwrap_err()
            .contains("HTTPS or SSH"));
        first_repo.allow_file_remote = true;
        second_repo.allow_file_remote = true;
        let first_target = first_repo.sync_target().unwrap();
        let second_target = second_repo.sync_target().unwrap();
        assert_eq!(
            second_repo.sync(&second_target).unwrap(),
            "Already up to date."
        );
        write_commit(&first_repo, "Updated upstream\n");
        assert_eq!(
            first_repo.sync(&first_target).unwrap(),
            "Pushed local commits."
        );
        assert_eq!(first_repo.status().unwrap().ahead, 0);
        fs::write(second.join("Scratch.md"), "Leave this local").unwrap();
        assert!(second_repo
            .sync(&second_target)
            .unwrap_err()
            .contains("project changes"));
        fs::remove_file(second.join("Scratch.md")).unwrap();
        assert_eq!(
            second_repo.sync(&second_target).unwrap(),
            "Pulled upstream changes."
        );
        assert_eq!(
            fs::read_to_string(second.join("Note.md")).unwrap().trim(),
            "Updated upstream"
        );
        write_commit(&first_repo, "First edit\n");
        write_commit(&second_repo, "Second edit\n");
        first_repo.sync(&first_target).unwrap();
        let second_head = second_repo.status().unwrap().head;
        assert!(second_repo
            .sync(&second_target)
            .unwrap_err()
            .contains("diverged"));
        let status = second_repo.status().unwrap();
        assert_eq!(status.head, second_head);
        assert_eq!((status.ahead, status.behind), (1, 1));
        assert_eq!(
            fs::read_to_string(second.join("Note.md")).unwrap().trim(),
            "Second edit"
        );
    }
}
