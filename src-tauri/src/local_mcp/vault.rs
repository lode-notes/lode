#[cfg(not(windows))]
use crate::project_archive::open_project_dir;
use crate::project_archive::{open_directory, portable_name, validate_entry};
use cap_fs_ext::{FollowSymlinks, MetadataExt, OpenOptionsFollowExt, OpenOptionsSyncExt};
use cap_std::fs::{Dir, OpenOptions, ReadDir};
use serde::Serialize;
use std::{io::Read, path::Path};

const NOTE_BYTES: usize = 512 * 1024;
const SEARCH_BYTES: usize = 32 * 1024 * 1024;
const SEARCH_ENTRIES: usize = 10_000;
const SEARCH_MATCHES: usize = 25;
const UNAVAILABLE: &str = "That Markdown note is unavailable in the shared folder.";
const INVALID_PATH: &str = "Use a visible path relative to the project.";
const PROJECT_UNAVAILABLE: &str = "The project folder is unavailable.";

pub(super) struct Vault {
    root: Dir,
    pub folder: String,
}

#[derive(Serialize)]
pub(super) struct Match {
    path: String,
    line: Option<usize>,
    preview: Option<String>,
}

#[derive(Serialize)]
pub(super) struct Search {
    matches: Vec<Match>,
    truncated: bool,
}

fn visible(name: &str) -> bool {
    portable_name(name)
        && !name.starts_with('.')
        && !name.eq_ignore_ascii_case("Lode Trash")
        && !name.eq_ignore_ascii_case("__MACOSX")
}

fn parts(path: &str) -> Result<Vec<&str>, &'static str> {
    let parts: Vec<_> = path.split('/').collect();
    if path.len() > 1024 || parts.len() > 64 || !parts.iter().all(|name| visible(name)) {
        return Err(INVALID_PATH);
    }
    Ok(parts)
}

fn markdown(name: &str) -> bool {
    name.rsplit_once('.')
        .is_some_and(|(_, ext)| ext.eq_ignore_ascii_case("md"))
}

#[cfg(windows)]
fn opened_path(
    handle: &impl std::os::windows::io::AsRawHandle,
) -> std::io::Result<std::path::PathBuf> {
    use std::{ffi::OsString, io, os::windows::ffi::OsStringExt, path::PathBuf};
    use windows::Win32::{
        Foundation::HANDLE,
        Storage::FileSystem::{GetFinalPathNameByHandleW, FILE_NAME_NORMALIZED},
    };
    let mut buffer = vec![0; 512];
    loop {
        let length = unsafe {
            GetFinalPathNameByHandleW(
                HANDLE(handle.as_raw_handle()),
                &mut buffer,
                FILE_NAME_NORMALIZED,
            )
        } as usize;
        if length == 0 {
            return Err(io::Error::last_os_error());
        }
        if length < buffer.len() {
            return Ok(PathBuf::from(OsString::from_wide(&buffer[..length])));
        }
        buffer.resize(length + 1, 0);
    }
}

#[cfg(windows)]
fn open_project_dir(path: &Path) -> Result<Dir, &'static str> {
    use std::{fs::File, os::windows::fs::OpenOptionsExt};
    use windows::Win32::Storage::FileSystem::{
        FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
    };

    // A user can have access to the project without list access to its ancestors.
    let file = File::options()
        .read(true)
        .custom_flags((FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT).0)
        .open(path)
        .map_err(|_| PROJECT_UNAVAILABLE)?;
    let actual = opened_path(&file).map_err(|_| PROJECT_UNAVAILABLE)?;
    if dunce::simplified(&actual) != path {
        return Err(PROJECT_UNAVAILABLE);
    }
    let dir = Dir::from_std_file(file);
    validate_entry(&dir.dir_metadata().map_err(|_| PROJECT_UNAVAILABLE)?, true)
        .map_err(|_| PROJECT_UNAVAILABLE)?;
    Ok(dir)
}

#[cfg(windows)]
fn check_name(
    handle: &impl std::os::windows::io::AsRawHandle,
    name: &str,
) -> Result<(), &'static str> {
    // Use real entry names rather than Windows aliases for hidden or reserved entries.
    if opened_path(handle)
        .map_err(|_| UNAVAILABLE)?
        .file_name()
        .is_some_and(|actual| actual == name)
    {
        Ok(())
    } else {
        Err(UNAVAILABLE)
    }
}

fn open_folder(parent: &Dir, name: &str) -> Result<Dir, &'static str> {
    let dir = open_directory(parent, Path::new(name)).map_err(|_| UNAVAILABLE)?;
    #[cfg(windows)]
    check_name(&dir, name)?;
    Ok(dir)
}

fn descend(mut parent: Dir, names: &[&str]) -> Result<Dir, &'static str> {
    for name in names {
        parent = open_folder(&parent, name)?;
    }
    Ok(parent)
}

fn read(parent: &Dir, name: &str, budget: &mut usize) -> Result<String, &'static str> {
    let mut options = OpenOptions::new();
    options.read(true).follow(FollowSymlinks::No).nonblock(true);
    let file = parent.open_with(name, &options).map_err(|_| UNAVAILABLE)?;
    let info = file.metadata().map_err(|_| UNAVAILABLE)?;
    validate_entry(&info, false).map_err(|_| UNAVAILABLE)?;
    #[cfg(windows)]
    check_name(&file, name)?;
    if info.nlink() != 1 {
        return Err(UNAVAILABLE);
    }
    let limit = NOTE_BYTES.min(*budget);
    if info.len() > limit as u64 {
        return Err("The note exceeds the read limit.");
    }
    let mut bytes = Vec::new();
    let result = file.take(limit as u64 + 1).read_to_end(&mut bytes);
    *budget = budget.saturating_sub(bytes.len());
    if bytes.len() > limit {
        return Err("The note exceeds the read limit.");
    }
    result.map_err(|_| UNAVAILABLE)?;
    String::from_utf8(bytes).map_err(|_| "The note is not UTF-8.")
}

impl Vault {
    pub fn open(path: &Path, folder: String) -> Result<Self, &'static str> {
        let vault = Self {
            root: open_project_dir(path).map_err(|_| PROJECT_UNAVAILABLE)?,
            folder,
        };
        vault.scope()?;
        Ok(vault)
    }

    fn scope(&self) -> Result<Dir, &'static str> {
        let root = self.root.try_clone().map_err(|_| UNAVAILABLE)?;
        if self.folder.is_empty() {
            Ok(root)
        } else {
            descend(root, &parts(&self.folder)?)
        }
    }

    pub fn read_note(&self, path: &str) -> Result<String, &'static str> {
        let names = parts(path)?;
        let relative = if self.folder.is_empty() {
            names.as_slice()
        } else {
            names
                .strip_prefix(parts(&self.folder)?.as_slice())
                .ok_or(UNAVAILABLE)?
        };
        let (name, folders) = relative.split_last().ok_or(UNAVAILABLE)?;
        if !markdown(name) {
            return Err(UNAVAILABLE);
        }
        let parent = descend(self.scope()?, folders)?;
        let mut budget = NOTE_BYTES;
        read(&parent, name, &mut budget)
    }

    pub fn search(&self, query: &str) -> Result<Search, &'static str> {
        let query = query.trim().to_lowercase();
        if query.is_empty() || query.len() > 512 {
            return Err("Enter a search query of up to 512 UTF-8 bytes.");
        }
        let root = self.scope()?;
        let mut stack = vec![scan(root, self.folder.clone())?];
        let mut matches = Vec::new();
        let mut remaining = SEARCH_BYTES;
        let mut visited = 0;
        while let Some((entries, parent, folder)) = stack.last_mut() {
            let Some(entry) = entries.next() else {
                stack.pop();
                continue;
            };
            if visited == SEARCH_ENTRIES || remaining == 0 || matches.len() == SEARCH_MATCHES {
                return Ok(Search {
                    matches,
                    truncated: true,
                });
            }
            visited += 1;
            let Ok(entry) = entry else { continue };
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            if !visible(&name) {
                continue;
            }
            let path = if folder.is_empty() {
                name.clone()
            } else {
                format!("{folder}/{name}")
            };
            if parts(&path).is_err() {
                continue;
            }
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if kind.is_dir() {
                if let Ok(next) = open_folder(parent, &name).and_then(|dir| scan(dir, path)) {
                    stack.push(next);
                }
            } else if kind.is_file() && markdown(&name) {
                let Ok(text) = read(parent, &name, &mut remaining) else {
                    continue;
                };
                let line = text
                    .lines()
                    .enumerate()
                    .find(|(_, line)| line.to_lowercase().contains(&query));
                if path.to_lowercase().contains(&query) || line.is_some() {
                    matches.push(Match {
                        path,
                        line: line.map(|(index, _)| index + 1),
                        preview: line.map(|(_, line)| line.trim().chars().take(240).collect()),
                    });
                }
            }
        }
        Ok(Search {
            matches,
            truncated: false,
        })
    }
}

fn scan(dir: Dir, path: String) -> Result<(ReadDir, Dir, String), &'static str> {
    Ok((dir.entries().map_err(|_| UNAVAILABLE)?, dir, path))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn local_mcp_vault_limits_search_and_reads_to_visible_markdown() {
        let temp = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(temp.path()).unwrap();
        for folder in [
            "Shared",
            "Shared/sub",
            "Shared/.private",
            "Shared elsewhere",
        ] {
            fs::create_dir(root.join(folder)).unwrap();
        }
        for note in [
            "Shared/sub/Note.MD",
            "Shared/.private/Hidden.md",
            "Shared/.hidden.md",
            "Shared elsewhere/Private.md",
            "Shared/Attachment.txt",
            "Lode Trash/Deleted.md",
        ] {
            let path = root.join(note);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, "# Heading\nNeedle in a note").unwrap();
        }
        fs::hard_link(
            root.join("Shared elsewhere/Private.md"),
            root.join("Shared/Hard link.md"),
        )
        .unwrap();
        let vault = Vault::open(&root, "Shared".into()).unwrap();
        let result = vault.search("needle").unwrap();
        assert_eq!(result.matches.len(), 1);
        assert_eq!(result.matches[0].path, "Shared/sub/Note.MD");
        assert_eq!(result.matches[0].line, Some(2));
        assert!(vault
            .read_note("Shared/sub/Note.MD")
            .unwrap()
            .contains("Needle"));
        for path in [
            "Shared/../Shared elsewhere/Private.md",
            "Shared elsewhere/Private.md",
            "Shared/.private/Hidden.md",
            "Shared/Attachment.txt",
            "Shared/Hard link.md",
        ] {
            assert!(vault.read_note(path).is_err(), "{path}");
        }
        assert!(Vault::open(&root, ".private".into()).is_err());
        let whole = Vault::open(&root, String::new()).unwrap();
        assert!(whole.read_note("Lode Trash/Deleted.md").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn local_mcp_vault_never_follows_links() {
        use std::os::unix::fs::symlink;
        let temp = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(temp.path()).unwrap();
        fs::create_dir(root.join("shared")).unwrap();
        fs::write(root.join("Private.md"), "private").unwrap();
        symlink(root.join("Private.md"), root.join("shared/Link.md")).unwrap();
        symlink(&root, root.join("shared/link")).unwrap();
        let vault = Vault::open(&root, "shared".into()).unwrap();
        assert!(vault.search("private").unwrap().matches.is_empty());
        assert!(vault.read_note("shared/Link.md").is_err());
        assert!(vault.read_note("shared/link/Private.md").is_err());
        assert!(Vault::open(&root, "shared/link".into()).is_err());
    }
}
