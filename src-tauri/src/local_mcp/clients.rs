use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs, io,
    path::{Path, PathBuf},
};
use subtle::ConstantTimeEq;
use uuid::Uuid;

#[derive(Clone, Default, Deserialize, Serialize)]
pub(super) struct Clients {
    pub port: u16,
    pub entries: Vec<Remembered>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Remembered {
    pub id: Uuid,
    pub name: String,
    pub folder: String,
    pub allow_drafts: bool,
    pub allow_edits: bool,
    #[serde(default)]
    pub allow_attachments: bool,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    verifier: Option<String>,
}

impl Clients {
    pub fn file(base: &Path, project: &Path) -> PathBuf {
        base.join("mcp-clients").join(format!(
            "{:x}.json",
            Sha256::digest(project.to_string_lossy().as_bytes())
        ))
    }

    pub fn load(file: &Path) -> Result<Self, String> {
        match fs::read(file) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map_err(|_| "Saved MCP clients could not be read.".into()),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Self::default()),
            Err(error) => Err(format!("Could not read saved MCP clients. {error}")),
        }
    }

    pub fn save(&self, file: &Path) -> Result<(), String> {
        let parent = file.parent().ok_or("MCP client storage is unavailable.")?;
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        let mut staged =
            tempfile::NamedTempFile::new_in(parent).map_err(|error| error.to_string())?;
        serde_json::to_writer(&mut staged, self).map_err(|error| error.to_string())?;
        staged
            .as_file()
            .sync_all()
            .map_err(|error| error.to_string())?;
        staged.persist(file).map_err(|error| error.to_string())?;
        Ok(())
    }

    pub fn public(&self) -> Vec<Remembered> {
        self.entries
            .iter()
            .cloned()
            .map(|mut entry| {
                entry.verifier = None;
                entry
            })
            .collect()
    }
}

impl Remembered {
    pub fn issue(
        name: String,
        folder: String,
        allow_drafts: bool,
        allow_edits: bool,
        allow_attachments: bool,
    ) -> (Self, String) {
        let token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
        let entry = Self {
            id: Uuid::new_v4(),
            name,
            folder,
            allow_drafts,
            allow_edits,
            allow_attachments,
            verifier: Some(format!("{:x}", Sha256::digest(token.as_bytes()))),
        };
        (entry, token)
    }

    pub fn accepts(
        &self,
        token: &str,
        folder: &str,
        allow_drafts: bool,
        allow_edits: bool,
        allow_attachments: bool,
    ) -> bool {
        self.folder == folder
            && self.allow_drafts == allow_drafts
            && self.allow_edits == allow_edits
            && self.allow_attachments == allow_attachments
            && self.verifier.as_ref().is_some_and(|stored| {
                let digest = format!("{:x}", Sha256::digest(token.as_bytes()));
                bool::from(stored.as_bytes().ct_eq(digest.as_bytes()))
            })
    }
}
