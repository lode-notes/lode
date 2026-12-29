use std::{
    env, fs,
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};
use tauri::WebviewWindow;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::FsExt;

fn valid_remote(remote: &str) -> bool {
    if remote
        .chars()
        .any(|character| character.is_control() || character.is_whitespace())
    {
        return false;
    }
    if remote.contains("://") {
        return tauri::Url::parse(remote).is_ok_and(|url| {
            url.host_str().is_some()
                && url.password().is_none()
                && url.query().is_none()
                && url.fragment().is_none()
                && (url.scheme() == "ssh" || (url.scheme() == "https" && url.username().is_empty()))
        });
    }
    remote.split_once(':').is_some_and(|(host, path)| {
        host.len() > 1
            && !host.starts_with('-')
            && !host.contains(['/', '\\'])
            && !path.is_empty()
            && !remote.contains("::")
    })
}

pub(super) fn executable(excluded: &[&Path]) -> Result<PathBuf, String> {
    let name = if cfg!(windows) { "git.exe" } else { "git" };
    env::split_paths(&env::var_os("PATH").unwrap_or_default())
        .filter(|directory| directory.is_absolute())
        .filter_map(|directory| dunce::canonicalize(directory.join(name)).ok())
        .find(|candidate| {
            candidate.is_file() && excluded.iter().all(|root| !candidate.starts_with(root))
        })
        .ok_or_else(|| "Install Git, then reopen Lode.".into())
}

fn remote_command(git: &Path, args: &[&std::ffi::OsStr], capture: bool) -> Result<String, String> {
    run_git(git, args, capture, false)
}

pub(super) fn run_git(
    git: &Path,
    args: &[&std::ffi::OsStr],
    capture: bool,
    local: bool,
) -> Result<String, String> {
    let scratch = tempfile::tempdir().map_err(|error| error.to_string())?;
    let output = tempfile::tempfile().map_err(|error| error.to_string())?;
    let mut command = Command::new(git);
    command
        .current_dir(scratch.path())
        .stdin(Stdio::null())
        .stdout(if capture {
            Stdio::from(output.try_clone().map_err(|error| error.to_string())?)
        } else {
            Stdio::null()
        })
        .stderr(Stdio::null());
    for (key, _) in env::vars_os() {
        if key
            .to_string_lossy()
            .to_ascii_uppercase()
            .starts_with("GIT_")
        {
            command.env_remove(key);
        }
    }
    let hooks = if cfg!(windows) {
        "core.hooksPath=NUL"
    } else {
        "core.hooksPath=/dev/null"
    };
    if local {
        command
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", scratch.path().join("empty-config"))
            .env("GIT_NO_LAZY_FETCH", "1")
            .env("GIT_NO_REPLACE_OBJECTS", "1");
    }
    command
        .env(
            "GIT_ALLOW_PROTOCOL",
            if local { "file" } else { "https:ssh" },
        )
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never")
        .args([
            "-c",
            hooks,
            "-c",
            "core.fsmonitor=false",
            "-c",
            "core.protectNTFS=true",
            "-c",
            "core.protectHFS=true",
            "-c",
            "maintenance.auto=false",
            "-c",
            "gc.auto=0",
        ])
        .args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command.spawn().map_err(|error| error.to_string())?;
    let deadline = Instant::now() + Duration::from_secs(90);
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => {
                use std::io::{Seek, SeekFrom};
                let mut output = output;
                output
                    .seek(SeekFrom::Start(0))
                    .map_err(|error| error.to_string())?;
                let mut text = String::new();
                output
                    .take(1_048_577)
                    .read_to_string(&mut text)
                    .map_err(|error| error.to_string())?;
                if text.len() > 1_048_576 {
                    return Err("The remote has too many branches to list.".into());
                }
                return Ok(text);
            }
            Ok(Some(_)) if local => {
                return Err("Git could not read or recover this commit history.".into())
            }
            Ok(Some(_)) => {
                return Err(
                    "Git could not reach the remote. Check the address, branch, and credentials."
                        .into(),
                )
            }
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(50)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("The Git request timed out.".into());
            }
        }
    }
}

fn clone_into(git: &Path, destination: &Path, remote: &str, branch: &str) -> Result<(), String> {
    use std::ffi::OsStr;
    let branch_arg = format!("--branch={branch}");
    let mut args = vec![
        OsStr::new("clone"),
        OsStr::new("--template="),
        OsStr::new("--no-recurse-submodules"),
    ];
    if !branch.is_empty() {
        args.push(OsStr::new(&branch_arg));
    }
    args.extend([
        OsStr::new("--"),
        OsStr::new(remote),
        destination.as_os_str(),
    ]);
    remote_command(git, &args, false)?;
    check_checkout(git, destination, branch)
}

fn check_checkout(git: &Path, destination: &Path, branch: &str) -> Result<(), String> {
    use std::ffi::OsStr;
    let at = [
        OsStr::new("-C"),
        destination.as_os_str(),
        OsStr::new("--git-dir=.git"),
    ];
    let run = |command: &[&str]| {
        let mut args = at.to_vec();
        args.extend(command.iter().map(OsStr::new));
        run_git(git, &args, true, true)
    };
    let current = run(&["symbolic-ref", "--quiet", "HEAD"])
        .map_err(|_| "Git checked out a tag. Choose a branch from the branch list.".to_string())?;
    let Some(current) = current.trim_end().strip_prefix("refs/heads/") else {
        return Err("Choose a branch from the branch list.".into());
    };
    if !branch.is_empty() && branch != current {
        return Err("Git checked out a different branch. List the branches and try again.".into());
    }
    run(&["rev-parse", "--verify", "HEAD^{commit}"]).map_err(|_| {
        "The branch has no checkout. List the remote branches and choose one.".to_string()
    })?;
    Ok(())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteBranches {
    default_branch: Option<String>,
    branches: Vec<String>,
}

fn parse_remote_branches(output: &str) -> RemoteBranches {
    let mut default_branch = None;
    let mut branches = Vec::new();
    for line in output.lines() {
        let Some((object, reference)) = line.split_once('\t') else {
            continue;
        };
        if reference == "HEAD" {
            default_branch = object
                .strip_prefix("ref: refs/heads/")
                .map(str::to_owned)
                .or(default_branch);
        } else if let Some(branch) = reference.strip_prefix("refs/heads/") {
            branches.push(branch.to_string());
        }
    }
    branches.sort();
    branches.dedup();
    RemoteBranches {
        default_branch: default_branch.filter(|name| branches.contains(name)),
        branches,
    }
}

#[tauri::command]
pub async fn list_git_clone_branches(remote: String) -> Result<RemoteBranches, String> {
    check_remote(&remote)?;
    tauri::async_runtime::spawn_blocking(move || {
        use std::ffi::OsStr;
        let git = executable(&[])?;
        let args = [
            "ls-remote",
            "--symref",
            "--",
            &remote,
            "HEAD",
            "refs/heads/*",
        ]
        .map(OsStr::new);
        remote_command(&git, &args, true).map(|output| parse_remote_branches(&output))
    })
    .await
    .map_err(|error| error.to_string())?
}

fn check_remote(remote: &str) -> Result<(), String> {
    if crate::offline::enabled() {
        return Err(crate::offline::PAUSED.into());
    }
    if remote.len() > 4096 || !valid_remote(remote) {
        return Err("Enter an HTTPS or SSH Git remote without credentials in the URL.".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn clone_git_project(
    window: WebviewWindow,
    remote: String,
    name: String,
    branch: String,
    source: Option<String>,
    dialog_title: Option<String>,
) -> Result<Option<String>, String> {
    check_remote(&remote)?;
    if !crate::project_archive::portable_name(&name) || name.eq_ignore_ascii_case(".git") {
        return Err("Enter a valid new folder name.".into());
    }
    if branch.len() > 1024 || branch.starts_with('-') || branch.chars().any(char::is_control) {
        return Err("Enter a branch name or leave it blank.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let Some(parent) = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title(dialog_title.unwrap_or_else(|| "Choose where to create the project".into()))
            .blocking_pick_folder()
        else {
            return Ok(None);
        };
        let parent = parent.into_path().map_err(|error| error.to_string())?;
        let parent = dunce::canonicalize(parent).map_err(|error| error.to_string())?;
        let destination = parent.join(name);
        let git = executable(&[&destination])?;
        if let Some(source) = source {
            let source = dunce::canonicalize(source).map_err(|error| error.to_string())?;
            if !window.fs_scope().is_allowed(&source) || destination.starts_with(&source) {
                return Err("Choose a clone outside the original project folder.".into());
            }
        }
        fs::create_dir(&destination).map_err(|error| {
            if error.kind() == std::io::ErrorKind::AlreadyExists {
                "A file or folder already has that name. Choose a new name.".into()
            } else {
                error.to_string()
            }
        })?;
        if let Err(error) = clone_into(&git, &destination, &remote, &branch) {
            return if fs::remove_dir(&destination).is_ok() || !destination.exists() {
                Err(error)
            } else {
                Err(format!(
                    "{error} Git left a folder at {}.",
                    destination.display()
                ))
            };
        }
        let root = dunce::canonicalize(destination).map_err(|error| error.to_string())?;
        if root.parent() != Some(parent.as_path()) {
            return Err("The destination changed during clone.".into());
        }
        window
            .fs_scope()
            .allow_directory(&root, true)
            .map_err(|error| error.to_string())?;
        Ok(Some(
            root.to_str()
                .ok_or("The project path must be UTF-8.")?
                .to_owned(),
        ))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
#[test]
fn git_clone_accepts_only_supported_remotes() {
    for remote in [
        "https://example.org/notes.git",
        "git@example.org:notes.git",
        "ssh://git@example.org/notes.git",
    ] {
        assert!(valid_remote(remote), "{remote}");
    }
    for remote in [
        "file:///tmp/notes",
        "ext::git",
        "https://token@example.org/notes",
        "https://example.org/n?token=a",
        "C:\\notes",
        "../notes",
        "-host:notes",
    ] {
        assert!(!valid_remote(remote), "{remote}");
    }
}

#[cfg(test)]
#[test]
fn git_clone_lists_default_and_other_branches() {
    let output = "ref: refs/heads/main\tHEAD\nabc\tHEAD\nabc\trefs/heads/main\ndef\trefs/heads/release/v2\nxyz\trefs/tags/v1\n";
    let result = parse_remote_branches(output);
    assert_eq!(result.default_branch.as_deref(), Some("main"));
    assert_eq!(result.branches, ["main", "release/v2"]);
    assert!(parse_remote_branches("ref: refs/heads/main\tHEAD\n")
        .default_branch
        .is_none());
}

#[cfg(test)]
#[test]
#[ignore = "requires a reachable HTTPS or SSH Git remote"]
fn git_clone_live_remote() {
    let remote =
        std::env::var("LODE_TEST_GIT_CLONE_REMOTE").expect("Set a remote with read access.");
    assert!(valid_remote(&remote));
    let folder = tempfile::tempdir().unwrap();
    let git = executable(&[folder.path()]).unwrap();
    let args = [
        "ls-remote",
        "--symref",
        "--",
        &remote,
        "HEAD",
        "refs/heads/*",
    ]
    .map(std::ffi::OsStr::new);
    let available = parse_remote_branches(&remote_command(&git, &args, true).unwrap());
    let branch = available.default_branch.expect("The remote needs a default branch.");
    let destination = folder.path().join("checkout");
    clone_into(&git, &destination, &remote, "").unwrap();
    check_checkout(&git, &destination, &branch).unwrap();
    assert!(destination.join(".git").is_dir());
    if let Some(other) = available.branches.iter().find(|candidate| **candidate != branch) {
        clone_into(&git, &folder.path().join("other-branch"), &remote, other).unwrap();
    }
}

#[cfg(test)]
#[test]
fn git_clone_checkout_requires_a_live_local_branch() {
    let temp = tempfile::tempdir().unwrap();
    let git = executable(&[temp.path()]).unwrap();
    let run = |args: &[&str]| {
        assert!(Command::new(&git)
            .current_dir(temp.path())
            .args(args)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .unwrap()
            .success());
    };
    run(&["init", "-b", "main"]);
    assert!(check_checkout(&git, temp.path(), "").is_err());
    run(&[
        "-c",
        "user.name=Lode Test",
        "-c",
        "user.email=lode@example.test",
        "commit",
        "--allow-empty",
        "--no-gpg-sign",
        "-m",
        "Initial",
    ]);
    assert!(check_checkout(&git, temp.path(), "main").is_ok());
    assert!(check_checkout(&git, temp.path(), "other").is_err());
    run(&["switch", "--detach"]);
    assert!(check_checkout(&git, temp.path(), "").is_err());
}
