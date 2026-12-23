use super::{
    attachments::{self, Highlight, PdfIndex},
    outline::{line_starts, linked_headings, Heading},
    retrieval::{metadata, references, LinkIndex, Reference, RELATION_LIMIT},
    vault::{note_revision, pdf, Stamp, Vault, NOTE_BYTES},
};
use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet},
    ops::Range,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, OnceLock,
    },
    time::{Duration, Instant, SystemTime},
};

const INDEX_BYTES: u64 = 128 * 1024 * 1024;
const RECONCILE_AFTER: Duration = Duration::from_secs(15);
const PASSAGE_CHARS: usize = 1000;

pub(super) struct Index {
    dirty: Arc<AtomicBool>,
    state: Mutex<Option<(Instant, SystemTime, Arc<Snapshot>)>>,
    watch_folder: PathBuf,
    watcher: OnceLock<Option<RecommendedWatcher>>,
    pub pdfs: PdfIndex,
}

pub(super) struct Snapshot {
    pub id: uuid::Uuid,
    pub notes: BTreeMap<String, Arc<Note>>,
    pub pdfs: BTreeMap<String, Stamp>,
    pub pdf_links: LinkIndex,
    pub links: LinkIndex,
    pub backlinks: BTreeMap<String, Vec<(String, usize)>>,
    pub incomplete: bool,
}

pub(super) struct Note {
    pub stamp: Stamp,
    pub source: String,
    pub revision: String,
    pub lines: Vec<usize>,
    pub headings: Vec<Heading>,
    pub passages: Vec<Range<usize>>,
    pub references: Vec<Reference>,
    pub tags: BTreeSet<String>,
    pub properties: Value,
    pub fields: serde_json::Map<String, Value>,
    pub tasks: Vec<super::tasks::IndexedTask>,
    pub highlights: Vec<Highlight>,
    pub embeddings: Mutex<Option<super::semantic::Embeddings>>,
}

impl Index {
    pub fn new(folder: &Path) -> Self {
        Self {
            dirty: Arc::new(AtomicBool::new(true)),
            state: Mutex::new(None),
            watch_folder: folder.to_owned(),
            watcher: OnceLock::new(),
            pdfs: PdfIndex::default(),
        }
    }

    pub fn snapshot(
        &self,
        vault: &Vault,
        folder: Option<&str>,
    ) -> Result<Arc<Snapshot>, &'static str> {
        self.snapshot_at(vault, folder)
            .map(|(snapshot, _)| snapshot)
    }

    pub fn snapshot_at(
        &self,
        vault: &Vault,
        folder: Option<&str>,
    ) -> Result<(Arc<Snapshot>, SystemTime), &'static str> {
        vault.validate_folder(folder)?;
        self.watcher.get_or_init(|| {
            let signal = self.dirty.clone();
            let mut watcher =
                notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
                    if !matches!(event, Ok(event) if matches!(event.kind, EventKind::Access(_))) {
                        signal.store(true, Ordering::Release);
                    }
                })
                .ok()?;
            watcher
                .watch(&self.watch_folder, RecursiveMode::Recursive)
                .ok()?;
            Some(watcher)
        });
        let mut state = self.state.lock().unwrap();
        let dirty = self.dirty.swap(false, Ordering::AcqRel);
        if let Some((checked, indexed_at, snapshot)) = state.as_ref() {
            if !dirty && checked.elapsed() < RECONCILE_AFTER {
                return Ok((snapshot.clone(), *indexed_at));
            }
        }
        let indexed_at = SystemTime::now();
        let previous = state.as_ref().map(|(_, _, previous)| previous);
        let mut files = BTreeMap::new();
        let mut incomplete = vault.visit_index_files(|path, stamp| {
            files.insert(path, stamp);
        })?;
        let mut remaining = INDEX_BYTES;
        let mut changed = false;
        let mut notes = BTreeMap::new();
        let mut pdfs = BTreeMap::new();
        for (path, stamp) in files {
            if pdf(&path) {
                pdfs.insert(path, stamp);
                continue;
            }
            if stamp.size > remaining || stamp.size > NOTE_BYTES as u64 {
                incomplete = true;
                continue;
            }
            let note = previous
                .and_then(|index| index.notes.get(&path))
                .filter(|note| note.stamp == stamp)
                .cloned();
            let note = match note {
                Some(note) => note,
                None => match vault.read_indexed_note(&path, &stamp) {
                    Ok(source) => {
                        changed = true;
                        Arc::new(Note::new(source, stamp))
                    }
                    Err(_) => {
                        incomplete = true;
                        continue;
                    }
                },
            };
            remaining -= note.stamp.size;
            notes.insert(path, note);
        }
        let snapshot = match previous {
            Some(previous)
                if !changed
                    && notes.len() == previous.notes.len()
                    && incomplete == previous.incomplete =>
            {
                if pdfs == previous.pdfs {
                    previous.clone()
                } else {
                    Arc::new(Snapshot::new(previous.id, notes, pdfs, incomplete))
                }
            }
            _ => Arc::new(Snapshot::new(uuid::Uuid::new_v4(), notes, pdfs, incomplete)),
        };
        *state = Some((Instant::now(), indexed_at, snapshot.clone()));
        Ok((snapshot, indexed_at))
    }

    #[cfg(test)]
    pub fn invalidate(&self) {
        self.dirty.store(true, Ordering::Release);
    }
}

pub(super) fn in_folder(path: &str, folder: Option<&str>) -> bool {
    folder.is_none_or(|folder| {
        folder.is_empty()
            || path
                .strip_prefix(folder)
                .is_some_and(|tail| tail.starts_with('/'))
    })
}

impl Snapshot {
    fn new(
        id: uuid::Uuid,
        notes: BTreeMap<String, Arc<Note>>,
        pdfs: BTreeMap<String, Stamp>,
        incomplete: bool,
    ) -> Self {
        let links = LinkIndex::new(notes.keys().cloned().collect());
        let pdf_links = LinkIndex::new(pdfs.keys().cloned().collect());
        let mut backlinks = BTreeMap::<String, Vec<(String, usize)>>::new();
        for (path, note) in &notes {
            for (index, reference) in note.references.iter().enumerate() {
                if let Some(target) = links
                    .resolve(path, reference)
                    .filter(|target| *target != path)
                {
                    let matches = backlinks.entry(target.to_owned()).or_default();
                    if matches.len() <= RELATION_LIMIT {
                        matches.push((path.clone(), index));
                    }
                }
            }
        }
        Self {
            id,
            notes,
            pdfs,
            pdf_links,
            links,
            backlinks,
            incomplete,
        }
    }
}

impl Note {
    pub fn new(source: String, stamp: Stamp) -> Self {
        let lines = line_starts(&source);
        let headings = linked_headings(&source, &lines);
        let mut passages = Vec::new();
        let mut start = 0;
        for end in headings
            .iter()
            .map(|heading| lines[heading.line - 1])
            .chain(std::iter::once(source.len()))
        {
            while start < end {
                let max = source[start..end]
                    .char_indices()
                    .nth(PASSAGE_CHARS)
                    .map_or(end, |(offset, _)| start + offset);
                let stop = if max < end {
                    source[start..max]
                        .rfind('\n')
                        .filter(|offset| *offset > 0)
                        .map_or(max, |offset| start + offset + 1)
                } else {
                    end
                };
                if !source[start..stop].trim().is_empty() {
                    passages.push(start..stop);
                }
                start = stop;
            }
        }
        let metadata = metadata(&source);
        let tasks = super::tasks::indexed(&source, &lines);
        let references = references(&source, &lines);
        let highlights = attachments::highlights(&source, &lines, &references);
        Self {
            stamp,
            passages,
            headings,
            tags: metadata.tags,
            properties: metadata.raw,
            fields: metadata.fields,
            tasks,
            highlights,
            revision: note_revision(&source),
            references,
            source,
            lines,
            embeddings: Mutex::new(None),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn local_mcp_index_reuses_unchanged_notes_and_updates_link_targets() {
        let temp = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(temp.path()).unwrap();
        fs::write(root.join("Source.md"), "[[Target]]").unwrap();
        fs::write(root.join("Target.md"), "Original").unwrap();
        let vault = Vault::open(&root, String::new()).unwrap();
        let before = vault.index.snapshot(&vault, None).unwrap();
        assert_eq!(before.backlinks["Target.md"][0].0, "Source.md");
        fs::write(root.join("Target.md"), "Updated text").unwrap();
        vault.index.invalidate();
        let after = vault.index.snapshot(&vault, None).unwrap();
        assert!(Arc::ptr_eq(
            &before.notes["Source.md"],
            &after.notes["Source.md"]
        ));
        assert_eq!(after.notes["Target.md"].source, "Updated text");
        fs::rename(root.join("Target.md"), root.join("Renamed.md")).unwrap();
        vault.index.invalidate();
        let renamed = vault.index.snapshot(&vault, None).unwrap();
        assert!(renamed.backlinks.is_empty());
        assert!(!renamed.notes.contains_key("Target.md"));
    }
}
