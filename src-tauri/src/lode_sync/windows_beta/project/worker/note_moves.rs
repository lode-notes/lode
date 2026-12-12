use super::*;

#[derive(Serialize, Deserialize)]
struct NoteMove {
    from: String,
    to: String,
    prior: vault::Identity,
    replacement: vault::Identity,
}

fn hint_path(journal: &Path, item: Uuid) -> PathBuf {
    journal.with_file_name(format!("note-move-{item}.json"))
}

// An atomic editor save replaces the Windows file ID. Before the editor moves
// the replacement, record its identity separately from the worker journal so
// the move never has to wait on the worker's session lock or a network request.
pub(in crate::lode_sync::windows_beta::project) fn track_note_move(
    root: PathBuf,
    path: &Path,
    binding: &Binding,
    from: &str,
    to: &str,
) -> Result<()> {
    let record = || -> io::Result<()> {
        if !vault::path_ok(from, FileKind::Note) || !vault::path_ok(to, FileKind::Note) {
            return Ok(());
        }
        let journal = journal_dir(path, binding.project).join("worker.json");
        let saved: Journal = match fs::File::open(&journal) {
            Ok(file) => serde_json::from_reader(io::BufReader::new(file))?,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
            Err(e) => return Err(e),
        };
        if saved.version != 1 || saved.project != binding.project {
            return Err(invalid("Invalid sync journal binding"));
        }
        let mut items = saved.items.iter().filter(|(_, item)| {
            item.kind == FileKind::Note
                && item
                    .pending
                    .as_ref()
                    .map(|v| &v.path)
                    .or_else(|| item.baseline.as_ref().map(|v| &v.path))
                    .is_some_and(|p| folded(p) == folded(from))
        });
        let Some((&id, item)) = items.next() else {
            return Ok(());
        };
        if items.next().is_some() {
            return Ok(());
        }
        let Some(prior) = item.identity else {
            return Ok(());
        };
        let replacement = vault::note_identity(&root, from)?;
        if prior != replacement {
            save_json(
                &hint_path(&journal, id),
                &NoteMove {
                    from: from.into(),
                    to: to.into(),
                    prior,
                    replacement,
                },
            )?;
        }
        Ok(())
    };
    record().map_err(local_error)
}

pub(super) fn replacement(
    journal: &Path,
    id: Uuid,
    item: &Item,
    from: &str,
    identities: &HashMap<vault::Identity, Option<String>>,
) -> Option<String> {
    if item.kind != FileKind::Note {
        return None;
    }
    let hint: NoteMove = serde_json::from_slice(&fs::read(hint_path(journal, id)).ok()?).ok()?;
    if Some(hint.prior) != item.identity || folded(&hint.from) != folded(from) {
        return None;
    }
    // The hint is written before the move. A failed or interrupted rename (or
    // an unrelated file at its intended destination) cannot match this pair.
    let destination = identities.get(&hint.replacement)?.as_ref()?;
    (folded(&hint.to) == *destination).then(|| destination.clone())
}
