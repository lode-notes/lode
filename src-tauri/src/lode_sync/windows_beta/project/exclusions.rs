use super::super::record::{path_ok, FileKind, PROJECT_SETTINGS_PATH};
use super::*;
use std::collections::{BTreeSet, HashMap};
use worker::vault::{self, Identity};

#[derive(Deserialize, Serialize)]
struct MoveHint {
    destination: String,
    prior: Option<Identity>,
    identity: Identity,
}

fn hint_path(path: &Path, binding: &Binding, source: &str) -> PathBuf {
    let name = format!("{:x}.json", Sha256::digest(source));
    binding
        .local
        .journal_home(path)
        .join(binding.project.to_string())
        .join("excluded-note-moves")
        .join(name)
}

// An editor save may replace the file ID just before Lode moves the note.
// The destination must have that replacement ID before the worker uses the hint.
pub(super) fn track_move(
    root: &Path,
    path: &Path,
    binding: &Binding,
    from: &str,
    to: &str,
) -> Result<()> {
    let Some(source) = binding
        .selection
        .excluded_notes
        .iter()
        .find(|source| *source == from)
    else {
        return Ok(());
    };
    if !path_ok(to, FileKind::Note) {
        return Ok(());
    }
    let record = || -> std::io::Result<()> {
        let identity = vault::note_identity(root, from)?;
        let prior = binding.excluded_note_ids.get(source).copied();
        if prior == Some(identity) {
            return Ok(());
        }
        let hint = hint_path(path, binding, source);
        fs::create_dir_all(hint.parent().expect("excluded move hints have a directory"))?;
        worker::save_json(
            &hint,
            &MoveHint {
                destination: to.into(),
                prior,
                identity,
            },
        )
    };
    record().map_err(|_| "Could not record the excluded note move for Lode Sync.".into())
}

pub(super) fn remember(root: &Path, binding: &mut Binding) -> Result<()> {
    binding.excluded_note_ids = binding
        .selection
        .excluded_notes
        .iter()
        .filter(|path| path.as_str() != PROJECT_SETTINGS_PATH)
        .map(|path| {
            vault::note_identity(root, path)
                .map(|identity| (path.clone(), identity))
                .map_err(|_| {
                    format!(
                        "Could not locate the excluded note “{path}”. Review the upload selection."
                    )
                })
        })
        .collect::<Result<_>>()?;
    Ok(())
}

pub(super) fn refresh(
    root: &Path,
    path: &Path,
    entries: &[Entry],
    binding: &mut Binding,
) -> Result<()> {
    if binding.selection.excluded_notes.is_empty() {
        return Ok(());
    }
    let notes: HashSet<_> = entries
        .iter()
        .filter(|entry| entry.kind == Kind::Note)
        .map(|entry| entry.path.as_str())
        .collect();
    let observe = |name: &str| {
        notes
            .contains(name)
            .then(|| vault::note_identity(root, name).ok())
            .flatten()
    };
    let current: Vec<_> = binding
        .selection
        .excluded_notes
        .iter()
        .filter(|name| name.as_str() != PROJECT_SETTINGS_PATH)
        .map(|name| {
            let prior = binding.excluded_note_ids.get(name).copied();
            (name, prior, observe(name))
        })
        .collect();
    let displaced: HashSet<_> = current
        .iter()
        .filter_map(|&(_, prior, observed)| prior.filter(|identity| Some(*identity) != observed))
        .collect();
    let mut moved = HashMap::<_, Vec<_>>::new();
    if !displaced.is_empty() {
        for name in &notes {
            if let Some(identity) = observe(name).filter(|identity| displaced.contains(identity)) {
                moved.entry(identity).or_default().push(*name);
            }
        }
    }

    let mut paths = BTreeSet::new();
    let mut identities = BTreeMap::new();
    // Project settings are reserved at a single path. Removing or replacing
    // them does not mean a private note may have moved to a new upload path.
    if binding.selection.excluded_notes.iter().any(|name| name == PROJECT_SETTINGS_PATH) {
        paths.insert(PROJECT_SETTINGS_PATH.to_owned());
    }
    let mut missing_exclusion = false;
    for (name, prior, observed) in current {
        let mut located = false;
        if let Some(prior) = prior.filter(|_| prior != observed) {
            if let Some(destinations) = moved.get(&prior) {
                for &destination in destinations {
                    paths.insert(destination.to_owned());
                    identities.insert(destination.to_owned(), prior);
                }
                located = true;
            }
        }
        if !located {
            let hint = fs::read(hint_path(path, binding, name))
                .ok()
                .and_then(|bytes| serde_json::from_slice::<MoveHint>(&bytes).ok());
            if let Some(hint) = hint.filter(|hint| {
                hint.prior == prior
                    && observed != Some(hint.identity)
                    && observe(&hint.destination) == Some(hint.identity)
            }) {
                paths.insert(hint.destination.clone());
                identities.insert(hint.destination, hint.identity);
                located = true;
            }
        }
        // Keep the old exclusion while a file still occupies that path, or
        // when there is no reliable destination for a missing file.
        if observed.is_some() || !located {
            paths.insert(name.clone());
            if let Some(identity) = observed.or(prior) {
                identities.insert(name.clone(), identity);
            }
        }
        missing_exclusion |= observed.is_none() && !located;
    }
    let retired: Vec<_> = binding
        .selection
        .excluded_notes
        .iter()
        .filter(|name| !paths.contains(*name))
        .map(|name| hint_path(path, binding, name))
        .collect();
    let paths: Vec<_> = paths.into_iter().collect();
    if paths != binding.selection.excluded_notes
        || identities != binding.excluded_note_ids
        || (missing_exclusion && !binding.consent.exclusion_review_needed())
    {
        if missing_exclusion {
            // Reusing the missing path does not identify the note that moved.
            binding.consent.require_exclusion_review();
        }
        binding.selection.excluded_notes = paths;
        binding.excluded_note_ids = identities;
        save(path, binding, false)?;
        for hint in retired {
            let _ = fs::remove_file(hint);
        }
    }
    Ok(())
}
