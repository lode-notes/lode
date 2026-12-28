use crate::{
    project_archive::{open_directory, open_project_dir, validate_entry},
    project_git_clone::{executable, run_git},
    project_git_import::scoped_paths,
};
use sha2::{Digest, Sha256};
use std::{
    ffi::OsStr,
    path::{Path, PathBuf},
};
use tauri::WebviewWindow;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

fn git_at(git: &Path, root: &Path, args: &[&OsStr], capture: bool) -> Result<String> {
    let mut command = vec![
        OsStr::new("-C"),
        root.as_os_str(),
        OsStr::new("--git-dir=.git"),
    ];
    command.extend_from_slice(args);
    Ok(run_git(git, &command, capture, true)?)
}

fn validate_repository(git: &Path, root: &Path) -> Result<()> {
    let dir = open_project_dir(root)?;
    let metadata = open_directory(&dir, Path::new(".git"))
        .map_err(|_| "Commit recovery needs a readable .git folder.")?;
    for entry in metadata.entries()? {
        let entry = entry?;
        let kind = entry.file_type()?;
        validate_entry(
            &metadata.symlink_metadata(entry.file_name())?,
            kind.is_dir(),
        )?;
    }
    for tree in ["objects", "refs"] {
        let dir = open_directory(&metadata, Path::new(tree))?;
        validate_tree(&dir, 0)?;
    }
    let objects = open_directory(&metadata, Path::new("objects"))?;
    match objects.symlink_metadata("info") {
        Ok(_) => {
            let info = open_directory(&objects, Path::new("info"))?;
            reject_metadata(&info, "alternates")?;
            reject_metadata(&info, "http-alternates")?;
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => (),
        Err(error) => return Err(error.into()),
    }
    reject_metadata(&metadata, "commondir")?;
    reject_metadata(&metadata, "config.worktree")?;
    reject_metadata(&metadata, "shallow")?;
    let config = ["config", "--local", "--no-includes", "--null", "--list"].map(OsStr::new);
    let text = git_at(git, root, &config, true)?;
    for record in text.split_terminator('\0') {
        let key = record
            .split_once('\n')
            .map_or(record, |(key, _)| key)
            .to_ascii_lowercase();
        if key.starts_with("include.")
            || key.starts_with("includeif.")
            || key.starts_with("url.")
            || key == "core.alternaterefscommand"
            || key == "extensions.partialclone"
            || key == "extensions.worktreeconfig"
            || key.ends_with(".promisor")
        {
            return Err(
                "This repository uses settings that Lode cannot use for commit recovery.".into(),
            );
        }
    }
    Ok(())
}

fn validate_tree(dir: &cap_std::fs::Dir, depth: u32) -> Result<()> {
    if depth > 48 {
        return Err("Git metadata has too many nested folders.".into());
    }
    for entry in dir.entries()? {
        let entry = entry?;
        let kind = entry.file_type()?;
        let name = entry.file_name();
        validate_entry(&dir.symlink_metadata(&name)?, kind.is_dir())?;
        if kind.is_dir() {
            validate_tree(&open_directory(dir, Path::new(&name))?, depth + 1)?;
        }
    }
    Ok(())
}

fn reject_metadata(dir: &cap_std::fs::Dir, name: &str) -> Result<()> {
    match dir.symlink_metadata(name) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.into()),
        Ok(_) => Err("Commit recovery needs a full repository with its own Git objects.".into()),
    }
}

fn recover(source: &Path, destination: &Path) -> Result<usize> {
    let git = executable(&[source, destination])?;
    validate_repository(&git, source)?;
    validate_repository(&git, destination)?;
    let temporary = tempfile::tempdir()?;
    let bundle: PathBuf = temporary.path().join("local-history.bundle");
    let mut create = vec![
        OsStr::new("bundle"),
        OsStr::new("create"),
        bundle.as_os_str(),
        OsStr::new("--branches"),
    ];
    let head = ["rev-parse", "--verify", "HEAD^{commit}"].map(OsStr::new);
    if git_at(&git, source, &head, true).is_ok() {
        create.push(OsStr::new("HEAD"));
    }
    git_at(&git, source, &create, false)?;
    let heads = git_at(
        &git,
        source,
        &[
            OsStr::new("bundle"),
            OsStr::new("list-heads"),
            bundle.as_os_str(),
        ],
        true,
    )?;
    let mut refs: Vec<_> = heads.lines().collect();
    refs.sort_unstable();
    let mut digest = Sha256::new();
    for reference in &refs {
        digest.update(reference.as_bytes());
        digest.update(b"\n");
    }
    let namespace = format!("refs/lode-recovery/{:x}", digest.finalize());
    let branches = format!("refs/heads/*:{namespace}/heads/*");
    let head = format!("HEAD:{namespace}/current");
    // These refs keep the old objects reachable without changing the checkout or its upstream.
    let mut fetch = vec![
        OsStr::new("fetch"),
        OsStr::new("--atomic"),
        OsStr::new("--no-tags"),
        OsStr::new("--no-write-fetch-head"),
        OsStr::new("--no-recurse-submodules"),
        OsStr::new("--no-auto-maintenance"),
        OsStr::new("--"),
        bundle.as_os_str(),
        OsStr::new(&branches),
    ];
    if refs.iter().any(|reference| reference.ends_with(" HEAD")) {
        fetch.push(OsStr::new(&head));
    }
    git_at(&git, destination, &fetch, false)?;
    Ok(refs.len())
}

#[tauri::command]
pub async fn recover_git_history(
    window: WebviewWindow,
    source: String,
    destination: String,
) -> std::result::Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<_> {
        let (source, destination) = scoped_paths(&window, &source, &destination)?;
        recover(&source, &destination)
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| error.to_string())
}

#[cfg(test)]
#[test]
fn git_history_recovery_keeps_source_commits_without_changing_clone() {
    use std::process::Command;
    let temporary = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(temporary.path()).unwrap();
    let git = executable(&[&root]).unwrap();
    let run = |path: &Path, args: &[&str]| {
        let result = Command::new(&git)
            .current_dir(path)
            .args(args)
            .output()
            .unwrap();
        assert!(
            result.status.success(),
            "{:?}: {}",
            args,
            String::from_utf8_lossy(&result.stderr)
        );
        String::from_utf8(result.stdout).unwrap()
    };
    run(&root, &["init", "-b", "main", "original"]);
    run(&root, &["init", "-b", "main", "copy"]);
    let source = root.join("original");
    let destination = root.join("copy");
    for (repo, text) in [(&source, "Old local note"), (&destination, "Remote note")] {
        std::fs::write(repo.join("Note.md"), text).unwrap();
        run(repo, &["add", "Note.md"]);
        run(
            repo,
            &[
                "-c",
                "user.name=Test",
                "-c",
                "user.email=test@example.test",
                "commit",
                "--no-gpg-sign",
                "-m",
                text,
            ],
        );
    }
    run(&source, &["branch", "local-drafts"]);
    let original_head = run(&source, &["rev-parse", "HEAD"]);
    let clone_head = run(&destination, &["rev-parse", "HEAD"]);
    assert_eq!(recover(&source, &destination).unwrap(), 3);
    assert_eq!(recover(&source, &destination).unwrap(), 3);
    let refs = run(
        &destination,
        &[
            "for-each-ref",
            "--format=%(objectname) %(refname)",
            "refs/lode-recovery/",
        ],
    );
    assert_eq!(refs.lines().count(), 3);
    assert!(refs
        .lines()
        .all(|line| line.starts_with(original_head.trim())));
    assert_eq!(run(&destination, &["rev-parse", "HEAD"]), clone_head);
    assert_eq!(
        std::fs::read_to_string(destination.join("Note.md")).unwrap(),
        "Remote note"
    );
}
