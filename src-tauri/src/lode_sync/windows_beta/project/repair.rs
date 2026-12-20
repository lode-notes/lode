use super::*;
use worker::vault::{root_identity, Identity};

#[derive(Clone, Default, PartialEq, Eq, Deserialize, Serialize)]
pub(super) struct LocalBinding {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    identity: Option<Identity>,
    // The first binding's journal stays in place when the folder moves.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    journal_key: Option<String>,
    #[serde(default)]
    pub(super) recovery_copy: bool,
}

impl LocalBinding {
    pub(super) fn recovery_copy() -> Self {
        // A fresh copy can reuse the old folder name after the original vault
        // moved. Give it its own journal even when the path hash is the same.
        Self {
            recovery_copy: true,
            journal_key: Some(format!("{:x}", Sha256::digest(Uuid::new_v4().as_bytes()))),
            ..Self::default()
        }
    }

    pub(super) fn validate(&self) -> Result<()> {
        if self
            .journal_key
            .as_ref()
            .is_some_and(|key| key.len() != 64 || !key.bytes().all(|byte| byte.is_ascii_hexdigit()))
        {
            return Err("The saved Lode Sync journal location is invalid.".into());
        }
        Ok(())
    }

    pub(super) fn journal_home(&self, binding_path: &Path) -> PathBuf {
        match &self.journal_key {
            Some(key) => binding_path.with_file_name(format!("{key}.state")),
            None => binding_path.with_extension("state"),
        }
    }
}

pub(super) fn identify(root: &Path, binding: &mut Binding) -> Result<bool> {
    let actual = root_identity(root).map_err(|_| "Could not identify the local Sync folder.")?;
    if let Some(saved) = binding.local.identity {
        if saved != actual {
            return Err("This folder was replaced or moved. Open Repair Sync to locate the original folder.".into());
        }
        return Ok(false);
    }
    binding.local.identity = Some(actual);
    Ok(true)
}

pub(super) fn primary_bindings(
    directory: &Path,
    api: &Api,
    session: &Session,
) -> Result<BTreeMap<Uuid, (PathBuf, Binding)>> {
    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(BTreeMap::new()),
        Err(_) => return Err("Could not read this device's Sync connections.".into()),
    };
    let mut found = BTreeMap::new();
    for entry in entries {
        let path = entry
            .map_err(|_| "Could not inspect this device's Sync connections.")?
            .path();
        if path.extension().is_none_or(|extension| extension != "json") {
            continue;
        }
        if let Ok(Some(binding)) = load(&path) {
            if binding.confirmed && !binding.local.recovery_copy && binding.matches(api, session) {
                found.insert(binding.project, (path, binding));
            }
        }
    }
    Ok(found)
}

pub(super) fn move_binding(
    root: &Path,
    destination: &Path,
    source: &Path,
    mut binding: Binding,
) -> Result<()> {
    if source == destination {
        identify(root, &mut binding)?;
        return Ok(());
    }
    if load(destination)?.is_some() {
        return Err(
            "This folder already has a Sync connection. Choose the original folder.".into(),
        );
    }
    // A verified directory identity survives a rename. For older connections,
    // verify the existing journal's file identities before adopting the root.
    if binding.local.identity.is_none() && !worker::matches_legacy_folder(root, source, &binding)? {
        return Err("Lode could not verify this is the original folder. You can open a fresh copy from Sync.".into());
    }
    identify(root, &mut binding)?;
    let directory = destination
        .parent()
        .expect("binding has a parent directory");
    for ancestor in root.ancestors().skip(1) {
        if load(&binding_path(directory, ancestor)?)?.is_some() {
            return Err("Choose a folder outside an existing Lode Sync project.".into());
        }
    }
    for entry in scan(root)?
        .into_iter()
        .filter(|entry| entry.kind == Kind::Folder)
    {
        if load(&binding_path(directory, &root.join(entry.path))?)?.is_some() {
            return Err("This folder contains another Lode Sync project.".into());
        }
    }
    if binding.local.journal_key.is_none() {
        binding.local.journal_key = source
            .file_stem()
            .and_then(|stem| stem.to_str())
            .map(str::to_owned);
    }
    binding.local.validate()?;
    // Prepare the journal reference under the original filename. The rename
    // then switches the active folder without copying or splitting the queue.
    save(source, &binding, false)?;
    fs::rename(source, destination)
        .map_err(|_| "Could not reconnect this folder to Lode Sync.".into())
}
