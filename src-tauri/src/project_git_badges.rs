use git2::{Branch, Repository, RepositoryOpenFlags, RepositoryState, Status, StatusOptions};
use serde::Serialize;
use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::Read,
    path::Path,
};
use tauri::WebviewWindow;
use tauri_plugin_fs::FsExt;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitBadges {
    label: String,
    detached: bool,
    changes: Vec<FileChange>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sync: Option<SyncStatus>,
}

#[derive(Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
enum SyncStatus {
    NoUpstream,
    Synced { upstream: String },
    Unsynced { upstream: String },
}

#[derive(Serialize)]
struct FileChange {
    path: String,
    staged: Option<char>,
    unstaged: Option<char>,
}

fn repository(root: &Path) -> Option<Repository> {
    let dot_git = root.join(".git");
    let kind = fs::symlink_metadata(&dot_git).ok()?.file_type();
    if !kind.is_file() && !kind.is_dir() {
        return None;
    }
    let repo = Repository::open_ext(root, RepositoryOpenFlags::NO_SEARCH, &[] as &[&Path]).ok()?;
    if dunce::canonicalize(repo.workdir()?).ok()?.as_path() != root {
        return None;
    }
    let git_dir = dunce::canonicalize(repo.path()).ok()?;
    if kind.is_dir() {
        if git_dir != dot_git || dunce::canonicalize(repo.commondir()).ok()? != git_dir {
            return None;
        }
    } else {
        // A linked worktree must point back to this checkout's .git file.
        if !repo.is_worktree() {
            return None;
        }
        let mut backlink = String::new();
        File::open(git_dir.join("gitdir"))
            .ok()?
            .take(16 * 1024)
            .read_to_string(&mut backlink)
            .ok()?;
        let backlink = git_dir.join(backlink.trim_end_matches(['\r', '\n']));
        if dunce::canonicalize(backlink).ok()? != dot_git {
            return None;
        }
    }
    Some(repo)
}

fn sync_status(repo: &Repository, dirty: bool) -> SyncStatus {
    let Some((local, upstream)) =
        repo.head()
            .ok()
            .filter(|head| head.is_branch())
            .and_then(|head| {
                let local = head.target()?;
                let upstream = Branch::wrap(head).upstream().ok()?.into_reference();
                Some((local, upstream))
            })
    else {
        return SyncStatus::NoUpstream;
    };
    let Some(name) = upstream
        .name()
        .ok()
        .filter(|name| name.starts_with("refs/remotes/"))
    else {
        return SyncStatus::NoUpstream;
    };
    let upstream_name = name.to_owned();
    if !dirty && repo.state() == RepositoryState::Clean && Some(local) == upstream.target() {
        SyncStatus::Synced {
            upstream: upstream_name,
        }
    } else {
        SyncStatus::Unsynced {
            upstream: upstream_name,
        }
    }
}

fn badges(root: &Path, include_changes: bool, include_sync: bool) -> Option<GitBadges> {
    let repo = repository(root)?;
    // Reading the symbolic reference also works before the first commit.
    let head = repo.find_reference("HEAD").ok()?;
    let (label, detached) = match head.symbolic_target().ok()? {
        Some(reference) => (reference.strip_prefix("refs/heads/")?.to_owned(), false),
        None => (head.target()?.to_string().chars().take(7).collect(), true),
    };
    let mut changes = Vec::new();
    let mut sync = None;
    if include_changes {
        let mut options = StatusOptions::new();
        options
            .include_untracked(true)
            .recurse_untracked_dirs(true)
            .exclude_submodules(true)
            .update_index(false);
        let statuses = repo.statuses(Some(&mut options)).ok()?;
        if include_sync {
            sync = Some(sync_status(&repo, !statuses.is_empty()));
        }
        for entry in statuses.iter() {
            let Ok(path) = std::str::from_utf8(entry.path_bytes()) else {
                continue;
            };
            let flags = entry.status();
            let code = |kinds: &[(Status, char)]| {
                kinds
                    .iter()
                    .find(|(flag, _)| flags.contains(*flag))
                    .map(|(_, code)| *code)
            };
            let (staged, unstaged) = if flags.is_conflicted() {
                (None, Some('U'))
            } else {
                (
                    code(&[
                        (Status::INDEX_NEW, 'A'),
                        (Status::INDEX_DELETED, 'D'),
                        (Status::INDEX_MODIFIED, 'M'),
                        (Status::INDEX_TYPECHANGE, 'M'),
                    ]),
                    code(&[
                        (Status::WT_NEW, '?'),
                        (Status::WT_DELETED, 'D'),
                        (Status::WT_MODIFIED, 'M'),
                        (Status::WT_TYPECHANGE, 'M'),
                    ]),
                )
            };
            if staged.is_some() || unstaged.is_some() {
                changes.push(FileChange {
                    path: path.to_owned(),
                    staged,
                    unstaged,
                });
            }
        }
    }
    Some(GitBadges {
        label,
        detached,
        changes,
        sync,
    })
}

#[tauri::command]
pub async fn project_git_badges(
    window: WebviewWindow,
    roots: Vec<String>,
    include_changes: bool,
    include_sync: Option<bool>,
) -> Result<BTreeMap<String, GitBadges>, String> {
    if roots.len() > 64 || (include_changes && roots.len() != 1) {
        return Err("Invalid Project Git badge request.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        // A folder picker can read remembered roots; a status scan needs an open project scope.
        let scope = window.fs_scope();
        Ok(roots
            .into_iter()
            .filter_map(|root| {
                let requested = Path::new(&root);
                let canonical = if requested.is_absolute() && scope.is_allowed(requested) {
                    dunce::canonicalize(requested)
                        .ok()
                        .filter(|path| scope.is_allowed(path))
                } else if !include_changes {
                    crate::project_folders::remembered_project_directory(&window, requested).ok()
                } else {
                    None
                }?;
                let badge = badges(&canonical, include_changes, include_sync.unwrap_or(false))?;
                Some((root, badge))
            })
            .collect())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project_git_clone::{executable, run_git};
    use std::ffi::OsStr;

    #[test]
    fn project_git_badges_distinguish_linked_worktrees_and_file_states() {
        let scratch = tempfile::tempdir().unwrap();
        let scratch = dunce::canonicalize(scratch.path()).unwrap();
        let root = scratch.join("project");
        let linked = scratch.join("linked");
        fs::create_dir(&root).unwrap();
        let git = executable(&[&scratch]).unwrap();
        let run = |root: &Path, args: &[&OsStr]| {
            let mut command = vec![OsStr::new("-C"), root.as_os_str()];
            command.extend_from_slice(args);
            run_git(&git, &command, false, true).unwrap();
        };
        run(&root, &["init", "-b", "main"].map(OsStr::new));
        assert_eq!(badges(&root, false, false).unwrap().label, "main");
        fs::write(root.join("Note.md"), "original\n").unwrap();
        fs::write(root.join(".gitignore"), "ignored.md\n").unwrap();
        run(&root, &["add", "."].map(OsStr::new));
        run(
            &root,
            &[
                "-c",
                "user.name=Test",
                "-c",
                "user.email=test@example.test",
                "commit",
                "-m",
                "Initial",
            ]
            .map(OsStr::new),
        );
        run(
            &root,
            &[
                OsStr::new("worktree"),
                OsStr::new("add"),
                OsStr::new("-b"),
                OsStr::new("notes/review"),
                linked.as_os_str(),
            ],
        );

        fs::write(linked.join("Note.md"), "staged\n").unwrap();
        run(&linked, &["add", "Note.md"].map(OsStr::new));
        fs::write(linked.join("Note.md"), "working tree\n").unwrap();
        fs::write(linked.join("new note.md"), "new\n").unwrap();
        fs::write(linked.join("ignored.md"), "ignored\n").unwrap();
        let status = badges(&linked, true, false).unwrap();
        assert_eq!(status.label, "notes/review");
        assert!(!status.detached);
        assert_eq!(status.changes.len(), 2);
        let note = status
            .changes
            .iter()
            .find(|entry| entry.path == "Note.md")
            .unwrap();
        assert_eq!((note.staged, note.unstaged), (Some('M'), Some('M')));
        let new = status
            .changes
            .iter()
            .find(|entry| entry.path == "new note.md")
            .unwrap();
        assert_eq!((new.staged, new.unstaged), (None, Some('?')));
        assert!(badges(&root, true, false).unwrap().changes.is_empty());
        assert!(badges(&linked, false, false).unwrap().changes.is_empty());
        let nested = root.join("nested");
        fs::create_dir(&nested).unwrap();
        assert!(badges(&nested, true, false).is_none());

        run(&root, &["checkout", "--detach"].map(OsStr::new));
        let detached = badges(&root, true, true).unwrap();
        assert!(detached.detached);
        assert_eq!(detached.label.len(), 7);
        assert!(matches!(detached.sync, Some(SyncStatus::NoUpstream)));
    }

    #[test]
    fn project_git_badges_compare_working_tree_to_cached_upstream() {
        let scratch = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(scratch.path()).unwrap();
        let repo = Repository::init(&root).unwrap();
        let signature = git2::Signature::now("Test", "test@example.test").unwrap();
        let tree = repo
            .find_tree(repo.index().unwrap().write_tree().unwrap())
            .unwrap();
        let first = repo
            .commit(Some("HEAD"), &signature, &signature, "Initial", &tree, &[])
            .unwrap();
        let branch = repo.head().unwrap().shorthand().unwrap().to_owned();
        let tracking = format!("refs/remotes/origin/{branch}");
        let status = || badges(&root, true, true).unwrap().sync.unwrap();
        assert!(matches!(status(), SyncStatus::NoUpstream));
        repo.remote("origin", "https://example.test/notes.git")
            .unwrap();
        repo.reference(&tracking, first, false, "Fetched").unwrap();
        repo.find_branch(&branch, git2::BranchType::Local)
            .unwrap()
            .set_upstream(Some(&format!("origin/{branch}")))
            .unwrap();
        assert!(matches!(status(), SyncStatus::Synced { .. }));
        fs::write(root.join("Untracked.md"), "New note").unwrap();
        assert!(matches!(status(), SyncStatus::Unsynced { .. }));
        fs::remove_file(root.join("Untracked.md")).unwrap();
        let parent = repo.find_commit(first).unwrap();
        repo.commit(
            Some("HEAD"),
            &signature,
            &signature,
            "Local commit",
            &tree,
            &[&parent],
        )
        .unwrap();
        assert!(matches!(status(), SyncStatus::Unsynced { .. }));
        assert!(badges(&root, true, false).unwrap().sync.is_none());
    }
}
