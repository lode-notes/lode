#[cfg(not(windows))]
use crate::project_archive::open_project_dir;
use super::index::Index;
use crate::project_archive::{open_directory, portable_name, validate_entry};
use cap_fs_ext::{FollowSymlinks, MetadataExt, OpenOptionsFollowExt, OpenOptionsSyncExt};
use cap_std::fs::{Dir, DirEntry, File, OpenOptions, ReadDir};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{io::Read, path::Path, time::SystemTime};

pub(super) const NOTE_BYTES: usize = 512 * 1024;
const SEARCH_ENTRIES: usize = 10_000;
pub(super) const SEARCH_MATCHES: usize = 25;
pub(super) const LIST_DEFAULT: usize = 50;
pub(super) const LIST_MAX: usize = 100;
const LIST_DIRECTORY_ENTRIES: usize = 100_000;
const UNAVAILABLE: &str = "That Markdown note is unavailable in the shared folder.";
const INVALID_PATH: &str = "Use a visible path relative to the project.";
const PROJECT_UNAVAILABLE: &str = "The project folder is unavailable.";
pub(super) const PDF_BYTES: usize = 32 * 1024 * 1024;

pub(super) struct Vault {
    root: Dir,
    pub folder: String,
    pub navigation: Option<uuid::Uuid>,
    pub index: Index,
    pub allow_attachments: bool,
}

#[derive(Clone, Eq, PartialEq)]
pub(super) struct Stamp {
    pub size: u64,
    pub modified: Option<SystemTime>,
    identity: (u64, u64),
}

fn stamp(info: &cap_std::fs::Metadata) -> Stamp {
    Stamp {
        size: info.len(),
        modified: info.modified().ok().map(|time| time.into_std()),
        identity: (info.dev(), info.ino()),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct NotePage {
    notes: Vec<String>,
    next_cursor: Option<String>,
}

struct ListScan {
    notes: Vec<String>,
    limit: usize,
    remaining: usize,
    last: Option<String>,
}

pub(super) fn note_revision(markdown: &str) -> String {
    format!("{:x}", Sha256::digest(markdown.as_bytes()))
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

pub(super) fn pdf(name: &str) -> bool {
    name.rsplit_once('.').is_some_and(|(_, ext)| ext.eq_ignore_ascii_case("pdf"))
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

fn open_note(parent: &Dir, name: &str) -> Result<(File, u64), &'static str> {
    let (file, stamp) = open_stamped(parent, name)?;
    Ok((file, stamp.size))
}

fn open_stamped(parent: &Dir, name: &str) -> Result<(File, Stamp), &'static str> {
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
    Ok((file, stamp(&info)))
}

fn read(parent: &Dir, name: &str, budget: &mut usize) -> Result<String, &'static str> {
    let (file, size) = open_note(parent, name)?;
    let limit = NOTE_BYTES.min(*budget);
    if size > limit as u64 {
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
        let root = open_project_dir(path).map_err(|_| PROJECT_UNAVAILABLE)?;
        descend(root.try_clone().map_err(|_| UNAVAILABLE)?,
            &if folder.is_empty() { Vec::new() } else { parts(&folder)? })?;
        let vault = Self {
            root,
            index: Index::new(&path.join(&folder)),
            folder,
            navigation: None,
            allow_attachments: false,
        };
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

    fn scoped_parts<'a>(&self, path: &'a str) -> Result<Vec<&'a str>, &'static str> {
        let mut names = parts(path)?;
        if !self.folder.is_empty() {
            let shared = parts(&self.folder)?;
            if !names.starts_with(&shared) {
                return Err(UNAVAILABLE);
            }
            names.drain(..shared.len());
        }
        Ok(names)
    }

    fn note_parent<'a>(&self, path: &'a str) -> Result<(Dir, &'a str), &'static str> {
        self.file_parent(path, markdown)
    }

    fn file_parent<'a>(&self, path: &'a str, extension: fn(&str) -> bool) -> Result<(Dir, &'a str), &'static str> {
        let names = self.scoped_parts(path)?;
        let (name, folders) = names.split_last().ok_or(UNAVAILABLE)?;
        if !extension(name) {
            return Err(UNAVAILABLE);
        }
        Ok((descend(self.scope()?, folders)?, name))
    }

    pub fn read_note(&self, path: &str) -> Result<String, &'static str> {
        let (parent, name) = self.note_parent(path)?;
        let mut budget = NOTE_BYTES;
        read(&parent, name, &mut budget)
    }

    #[cfg(desktop)]
    pub fn check_note(&self, path: &str) -> Result<(), &'static str> {
        let (parent, name) = self.note_parent(path)?;
        open_note(&parent, name).map(|_| ())
    }

    pub fn check_draft_destination(&self, path: &str) -> Result<(), &'static str> {
        let (parent, name) = self.note_parent(path)
            .map_err(|_| "Choose a new Markdown path in an existing folder within the share.")?;
        match parent.symlink_metadata(name) {
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Ok(_) => Err("An entry already exists at that path."),
            Err(_) => Err("The draft destination is unavailable."),
        }
    }

    pub fn check_daily_path(&self, path: &str) -> Result<(), &'static str> {
        let names = self.scoped_parts(path)
            .map_err(|_| "The configured daily note is outside the shared folder.")?;
        let (name, folders) = names.split_last().filter(|(name, _)| markdown(name)).ok_or(UNAVAILABLE)?;
        let mut parent = self.scope()?;
        for folder in folders {
            match parent.symlink_metadata(folder) {
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
                _ => parent = open_folder(&parent, folder)?,
            }
        }
        match parent.symlink_metadata(name) {
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            _ => open_note(&parent, name).map(|_| ()),
        }
    }

    fn scan_root<'a>(&'a self, folder: Option<&'a str>) -> Result<(Dir, &'a str), &'static str> {
        let root = self.scope()?;
        let Some(folder) = folder else { return Ok((root, &self.folder)) };
        let unavailable = "Choose an existing folder within the shared folder.";
        let names = self.scoped_parts(folder).map_err(|_| unavailable)?;
        Ok((descend(root, &names).map_err(|_| unavailable)?, folder))
    }

    pub fn validate_folder(&self, folder: Option<&str>) -> Result<(), &'static str> {
        self.scan_root(folder).map(|_| ())
    }

    pub fn read_indexed_note(&self, path: &str, expected: &Stamp) -> Result<String, &'static str> {
        let (parent, name) = self.note_parent(path)?;
        let bytes = read_stamped(&parent, name, expected, NOTE_BYTES)?;
        String::from_utf8(bytes).map_err(|_| "The note is not UTF-8.")
    }

    pub fn current_note(&self, path: &str) -> Result<(String, Stamp), &'static str> {
        let (parent, name) = self.note_parent(path)?;
        let (_, stamp) = open_stamped(&parent, name)?;
        Ok((self.read_indexed_note(path, &stamp)?, stamp))
    }

    pub fn note_is_current(&self, path: &str, expected: &Stamp) -> bool {
        self.note_parent(path).and_then(|(parent, name)| open_stamped(&parent, name))
            .is_ok_and(|(_, current)| &current == expected)
    }

    fn pdf_parent<'a>(&self, path: &'a str) -> Result<(Dir, &'a str), &'static str> {
        if !self.allow_attachments { return Err("PDF attachments are off for this share."); }
        self.file_parent(path, pdf)
    }

    pub fn read_indexed_pdf(&self, path: &str, expected: &Stamp) -> Result<Vec<u8>, &'static str> {
        let (parent, name) = self.pdf_parent(path)?;
        read_stamped(&parent, name, expected, PDF_BYTES)
    }

    pub fn pdf_is_current(&self, path: &str, expected: &Stamp) -> bool {
        self.pdf_parent(path).and_then(|(parent, name)| open_stamped(&parent, name))
            .is_ok_and(|(_, current)| &current == expected)
    }

    #[cfg(desktop)]
    pub fn check_pdf(&self, path: &str) -> Result<(), &'static str> {
        let (parent, name) = self.pdf_parent(path)?;
        open_stamped(&parent, name).map(|_| ())
    }

    pub fn visit_index_files(
        &self,
        mut visit: impl FnMut(String, Stamp),
    ) -> Result<bool, &'static str> {
        let mut stack = vec![scan(self.scope()?, self.folder.clone())?];
        let mut remaining = 100_000;
        let mut incomplete = false;
        while let Some((entries, parent, folder)) = stack.last_mut() {
            let Some(entry) = entries.next() else {
                stack.pop();
                continue;
            };
            if remaining == 0 { return Ok(true); }
            remaining -= 1;
            let Ok(entry) = entry else { incomplete = true; continue };
            let Ok(name) = entry.file_name().into_string() else { continue };
            if !visible(&name) { continue; }
            let path = if folder.is_empty() { name.clone() } else { format!("{folder}/{name}") };
            if parts(&path).is_err() { continue; }
            let Ok(kind) = entry.file_type() else { incomplete = true; continue };
            if kind.is_dir() {
                match open_folder(parent, &name).and_then(|dir| scan(dir, path)) {
                    Ok(next) => stack.push(next),
                    Err(_) => incomplete = true,
                }
            } else if kind.is_file() && (markdown(&name) || self.allow_attachments && pdf(&name)) {
                if let Ok((_, stamp)) = open_stamped(parent, &name) {
                    visit(path, stamp);
                }
            }
        }
        Ok(incomplete)
    }

    pub fn list(
        &self,
        folder: Option<&str>,
        cursor: Option<&str>,
        limit: usize,
    ) -> Result<NotePage, &'static str> {
        if !(1..=LIST_MAX).contains(&limit) {
            return Err("Set the page limit between 1 and 100.");
        }
        let (root, folder) = self.scan_root(folder)?;
        let after = if let Some(cursor) = cursor {
            let invalid = "Use the returned cursor with the same folder.";
            let prefix = if folder.is_empty() { String::new() } else { format!("{folder}/") };
            let names = cursor.strip_prefix(&prefix).ok_or(invalid)?;
            parts(cursor).map_err(|_| invalid)?;
            names.split('/').collect()
        } else {
            Vec::new()
        };
        let mut scan = ListScan {
            notes: Vec::new(),
            limit,
            remaining: SEARCH_ENTRIES,
            last: None,
        };
        let entries = root.entries().map_err(|_| UNAVAILABLE)?;
        let more = scan.walk(&root, entries, folder, &after)?;
        Ok(NotePage {
            notes: scan.notes,
            next_cursor: if more { scan.last } else { None },
        })
    }

}

fn read_stamped(parent: &Dir, name: &str, expected: &Stamp, limit: usize) -> Result<Vec<u8>, &'static str> {
    let (mut file, before) = open_stamped(parent, name)?;
    if &before != expected || before.size > limit as u64 { return Err(UNAVAILABLE); }
    let mut bytes = Vec::new();
    (&mut file).take(before.size + 1).read_to_end(&mut bytes).map_err(|_| UNAVAILABLE)?;
    let info = file.metadata().map_err(|_| UNAVAILABLE)?;
    if bytes.len() as u64 != before.size || info.nlink() != 1 || stamp(&info) != before {
        return Err(UNAVAILABLE);
    }
    Ok(bytes)
}

impl ListScan {
    fn walk(&mut self, parent: &Dir, entries: ReadDir, folder: &str, after: &[&str]) -> Result<bool, &'static str> {
        let entries = sorted_entries(entries)?;
        let start = after.first().map_or(0, |name| {
            entries.partition_point(|(entry, _)| entry.as_str() < *name)
        });
        for (name, entry) in entries.into_iter().skip(start) {
            let path = if folder.is_empty() { name.clone() } else { format!("{folder}/{name}") };
            if parts(&path).is_err() {
                continue;
            }
            let seeking = after.first().is_some_and(|part| *part == name);
            let Ok(kind) = entry.file_type() else { continue };
            if !seeking && self.remaining == 0 {
                return Ok(true);
            }
            if kind.is_dir() {
                if !seeking {
                    self.remaining -= 1;
                    self.last = Some(path.clone());
                }
                if let Ok((entries, dir, path)) = open_folder(parent, &name).and_then(|dir| scan(dir, path)) {
                    let tail = if seeking { &after[1..] } else { &[] };
                    if self.walk(&dir, entries, &path, tail)? {
                        return Ok(true);
                    }
                }
            } else if !seeking {
                if kind.is_file() && markdown(&name)
                    && open_note(parent, &name).is_ok_and(|(_, size)| size <= NOTE_BYTES as u64)
                {
                    if self.notes.len() == self.limit {
                        return Ok(true);
                    }
                    self.notes.push(path.clone());
                }
                self.remaining -= 1;
                self.last = Some(path);
            }
        }
        Ok(false)
    }
}

fn sorted_entries(read: ReadDir) -> Result<Vec<(String, DirEntry)>, &'static str> {
    let mut entries = Vec::new();
    for (index, entry) in read.enumerate() {
        if index == LIST_DIRECTORY_ENTRIES {
            return Err("A folder has too many entries to list. Choose a narrower folder.");
        }
        let Ok(entry) = entry else { continue };
        let Ok(name) = entry.file_name().into_string() else { continue };
        if visible(&name) {
            entries.push((name, entry));
        }
    }
    entries.sort_unstable_by(|a, b| a.0.cmp(&b.0));
    Ok(entries)
}

fn scan(dir: Dir, path: String) -> Result<(ReadDir, Dir, String), &'static str> {
    Ok((dir.entries().map_err(|_| UNAVAILABLE)?, dir, path))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn search(vault: &Vault, query: &str, folder: Option<&str>, limit: usize) -> Result<serde_json::Value, &'static str> {
        super::super::retrieval::search(vault, query, folder, limit, None)
            .map(|result| serde_json::from_str(&result).unwrap())
    }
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
        let result = search(&vault, "needle", None, SEARCH_MATCHES).unwrap();
        assert_eq!(result["matches"].as_array().unwrap().len(), 1);
        assert_eq!(result["matches"][0]["path"], "Shared/sub/Note.MD");
        assert_eq!(result["matches"][0]["line"], 2);
        let result = search(&vault, "needle", Some("Shared/sub"), 1).unwrap();
        assert_eq!(result["matches"][0]["path"], "Shared/sub/Note.MD");
        assert!(result["truncated"] == false);
        fs::write(root.join("Shared/sub/Another.md"), "Needle").unwrap();
        vault.index.invalidate();
        let result = search(&vault, "needle", Some("Shared/sub"), 1).unwrap();
        assert_eq!(result["matches"].as_array().unwrap().len(), 1);
        assert_eq!(result["truncated"], true);
        assert!(search(&vault, "needle", Some("Shared elsewhere"), 1).is_err());
        assert!(search(&vault, "needle", Some("Shared/.private"), 1).is_err());
        assert!(search(&vault, "needle", None, 0).is_err());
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

    #[test]
    fn local_mcp_list_paginates_in_path_segment_order() {
        let temp = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(temp.path()).unwrap();
        fs::create_dir_all(root.join("Shared/A")).unwrap();
        for path in ["Private.md", "Shared/z.md", "Shared/A.md", "Shared/A/Note.MD",
                     "Shared/.Hidden.md", "Shared/A/Attachment.txt"] {
            fs::write(root.join(path), "Text").unwrap();
        }
        fs::hard_link(root.join("Private.md"), root.join("Shared/Link.md")).unwrap();
        let vault = Vault::open(&root, "Shared".into()).unwrap();
        let mut cursor = None;
        for path in ["Shared/A/Note.MD", "Shared/A.md", "Shared/z.md"] {
            let page = vault.list(None, cursor.as_deref(), 1).unwrap();
            assert_eq!(page.notes, [path]);
            cursor = page.next_cursor;
        }
        assert!(cursor.is_none());
        let page = vault.list(Some("Shared/A"), None, LIST_MAX).unwrap();
        assert_eq!(page.notes, ["Shared/A/Note.MD"]);
        assert!(page.next_cursor.is_none());
        assert!(vault.list(Some("Shared/A"), Some("Shared/z.md"), 1).is_err());
        assert!(vault.list(Some("Private.md"), None, 1).is_err());
        assert!(vault.list(None, None, LIST_MAX + 1).is_err());

        let shared = vault.scope().unwrap();
        let mut scan = ListScan { limit: 1, remaining: 1, notes: Vec::new(), last: None };
        assert!(scan.walk(&shared, shared.entries().unwrap(), "Shared", &[]).unwrap());
        assert!(scan.notes.is_empty());
        let resumed = vault.list(None, scan.last.as_deref(), 1).unwrap();
        assert_eq!(resumed.notes, ["Shared/A/Note.MD"]);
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
        assert!(search(&vault, "private", None, SEARCH_MATCHES).unwrap()["matches"].as_array().unwrap().is_empty());
        assert!(search(&vault, "private", Some("shared/link"), 1).is_err());
        assert!(vault.list(None, None, LIST_DEFAULT).unwrap().notes.is_empty());
        assert!(vault.read_note("shared/Link.md").is_err());
        assert!(vault.read_note("shared/link/Private.md").is_err());
        assert!(Vault::open(&root, "shared/link".into()).is_err());
    }
}
