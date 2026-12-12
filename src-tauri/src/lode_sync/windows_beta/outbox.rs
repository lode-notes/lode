//! Local, single-writer upload journal for encrypted notes and folders.
//!
//! The caller owns project opt-in, scope checks and the file/revision index. Only
//! a durably claimed request is eligible to send; never send a draft directly.

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs, io,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use uuid::Uuid;

const DEBOUNCE: Duration = Duration::from_millis(2_500);
const VERSION: u8 = 1;
const MAX_CIPHERTEXT: usize = 512 * 1024;

#[derive(Clone, Copy, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(super) enum Kind {
    Note,
    Folder,
}

#[derive(Clone, Copy, Eq, PartialEq, Serialize, Deserialize)]
pub(super) enum Base {
    Revision(u64),
    // The caller explicitly says this edit was made on top of this local upload.
    After(Uuid),
}

#[derive(Clone, Serialize, Deserialize)]
struct Mutation {
    operation: Uuid,
    kind: Kind,
    // None means an explicit deletion, never an exclusion or pause.
    ciphertext: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
struct Draft {
    base: Base,
    mutation: Mutation,
}

#[derive(Clone, Serialize, Deserialize)]
struct Push {
    base_revision: u64,
    mutation: Mutation,
}

pub(super) struct Claimed {
    project: Uuid,
    item: Uuid,
    push: Push,
}

impl Claimed {
    pub(super) fn id(&self) -> Uuid {
        self.push.mutation.operation
    }

    pub(super) fn body(&self) -> Value {
        json!({
            "p_project_id": self.project,
            "p_item_id": self.item,
            "p_operation_id": self.id(),
            "p_base_revision": self.push.base_revision.to_string(),
            "p_kind": self.push.mutation.kind,
            "p_ciphertext": self.push.mutation.ciphertext,
        })
    }
}

#[derive(Serialize, Deserialize)]
struct Slot {
    version: u8,
    project: Uuid,
    item: Uuid,
    draft: Option<Draft>,
    claimed: Option<Push>,
}

pub(super) struct Outbox {
    dir: PathBuf,
    project: Uuid,
    opened_at: Instant,
    edited_at: HashMap<Uuid, Instant>,
}

impl Outbox {
    // `local_binding_dir` is an app-private directory scoped to the local
    // binding, including the service origin and account. Serialize access to it.
    pub(super) fn open(local_binding_dir: &Path, project: Uuid, now: Instant) -> io::Result<Self> {
        let dir = local_binding_dir.join(project.to_string());
        fs::create_dir_all(&dir)?;
        Ok(Self {
            dir,
            project,
            opened_at: now,
            edited_at: HashMap::new(),
        })
    }

    fn path(&self, item: Uuid) -> PathBuf {
        self.dir.join(format!("{item}.json"))
    }

    pub(super) fn items(&self) -> io::Result<Vec<Uuid>> {
        let mut items = Vec::new();
        for entry in fs::read_dir(&self.dir)? {
            let path = entry?.path();
            if path.extension().is_some_and(|ext| ext == "json") {
                let item = path
                    .file_stem()
                    .and_then(|name| name.to_str())
                    .and_then(|name| Uuid::parse_str(name).ok())
                    .ok_or_else(|| invalid("Unrecognized file in Lode Sync outbox"))?;
                items.push(item);
            }
        }
        items.sort_unstable();
        Ok(items)
    }

    fn read(&self, item: Uuid) -> io::Result<Slot> {
        let file = match fs::File::open(self.path(item)) {
            Ok(file) => file,
            Err(err) if err.kind() == io::ErrorKind::NotFound => {
                return Ok(Slot {
                    version: VERSION,
                    project: self.project,
                    item,
                    draft: None,
                    claimed: None,
                })
            }
            Err(err) => return Err(err),
        };
        let slot: Slot = serde_json::from_reader(io::BufReader::new(file))?;
        if slot.version != VERSION || slot.project != self.project || slot.item != item {
            return Err(invalid(
                "Lode Sync outbox record does not match this project and item",
            ));
        }
        Ok(slot)
    }

    fn save(&self, slot: &Slot) -> io::Result<()> {
        let mut file = tempfile::NamedTempFile::new_in(&self.dir)?;
        serde_json::to_writer(&mut file, slot)?;
        file.as_file().sync_all()?;
        file.persist(self.path(slot.item))?;
        Ok(())
    }

    // Use a fresh operation UUID for each edit, chosen before encrypting so
    // the associated data binds the ciphertext to the operation and item.
    pub(super) fn stage(
        &mut self,
        item: Uuid,
        operation: Uuid,
        kind: Kind,
        base: Base,
        ciphertext: Option<&[u8]>,
        now: Instant,
    ) -> io::Result<()> {
        if ciphertext.is_some_and(|data| {
            !(33..=MAX_CIPHERTEXT).contains(&data.len()) || !data.starts_with(b"LDSC\x01")
        }) || matches!(base, Base::Revision(rev) if rev > i64::MAX as u64 || (rev == 0 && ciphertext.is_none()))
        {
            return Err(invalid("Invalid Lode Sync upload"));
        }
        let mut slot = self.read(item)?;
        let valid_base = match (&slot.claimed, base) {
            (None, Base::Revision(_)) => true,
            (Some(push), Base::After(id)) => {
                push.mutation.operation == id && push.mutation.kind == kind
            }
            _ => false,
        };
        if !valid_base
            || slot
                .claimed
                .as_ref()
                .is_some_and(|push| push.mutation.operation == operation)
            || slot.draft.as_ref().is_some_and(|draft| {
                draft.mutation.operation == operation
                    || draft.mutation.kind != kind
                    || draft.base != base
            })
        {
            return Err(invalid(
                "Lode Sync upload would replace a different revision or operation",
            ));
        }
        slot.draft = Some(Draft {
            base,
            mutation: Mutation {
                operation,
                kind,
                ciphertext: ciphertext.map(|data| STANDARD.encode(data)),
            },
        });
        self.save(&slot)?;
        self.edited_at.insert(item, now);
        Ok(())
    }

    pub(super) fn claim(&self, item: Uuid, now: Instant) -> io::Result<Option<Claimed>> {
        let mut slot = self.read(item)?;
        let bind = |push| Claimed {
            project: self.project,
            item,
            push,
        };
        if let Some(push) = slot.claimed {
            return Ok(Some(bind(push)));
        }
        let edited = *self.edited_at.get(&item).unwrap_or(&self.opened_at);
        if now.saturating_duration_since(edited) < DEBOUNCE {
            return Ok(None);
        }
        let Some(draft) = slot.draft.take() else {
            return Ok(None);
        };
        let Base::Revision(base_revision) = draft.base else {
            return Err(invalid(
                "Lode Sync upload is missing its preceding operation",
            ));
        };
        slot.claimed = Some(Push {
            base_revision,
            mutation: draft.mutation,
        });
        self.save(&slot)?;
        Ok(slot.claimed.map(bind))
    }

    // Only call after an accepted server response AND durable storage of that
    // revision in the file index. A rejection or a lost response leaves the exact
    // request on disk; a conflict needs explicit reconciliation by the worker.
    pub(super) fn acknowledge(
        &mut self,
        item: Uuid,
        operation: Uuid,
        revision: u64,
    ) -> io::Result<()> {
        let mut slot = self.read(item)?;
        let Some(push) = slot.claimed.take() else {
            return Err(invalid("No claimed Lode Sync upload to acknowledge"));
        };
        if push.mutation.operation != operation
            || revision > i64::MAX as u64
            || revision < push.base_revision
            || (revision == push.base_revision && push.mutation.ciphertext.is_some())
        {
            return Err(invalid(
                "Acknowledgment does not match the claimed Lode Sync upload",
            ));
        }
        if let Some(draft) = &mut slot.draft {
            if draft.base != Base::After(operation) {
                return Err(invalid(
                    "Queued Lode Sync edit does not follow the acknowledged upload",
                ));
            }
            draft.base = Base::Revision(revision);
            self.save(&slot)?;
        } else {
            fs::remove_file(self.path(item))?;
            self.edited_at.remove(&item);
        }
        Ok(())
    }
}

fn invalid(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

#[cfg(test)]
mod tests;
