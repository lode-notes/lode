use super::*;
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    sync::Arc,
};

struct Package {
    catalog: String,
    listing: catalog::Entry,
    bytes: Vec<u8>,
    manifest: Manifest,
}

impl Package {
    async fn download(catalog: String, listing: catalog::Entry) -> Result<Self> {
        let bytes = catalog::download(&listing).await?;
        let manifest = Bundle::decode(&bytes)?.manifest;
        if manifest.id != listing.id
            || manifest.version != listing.version
            || manifest.api_version != listing.api_version
            || !manifest.runs_here()
        {
            return Err(format!(
                "The package for {} does not match its listing or platform.",
                listing.id
            ));
        }
        Ok(Self {
            catalog,
            listing,
            bytes,
            manifest,
        })
    }
}

fn ordered<'a>(
    id: &'a str,
    manifests: &HashMap<&'a str, &'a Manifest>,
    visiting: &mut HashSet<&'a str>,
    done: &mut HashSet<&'a str>,
    order: &mut Vec<&'a str>,
) -> Result<()> {
    if done.contains(id) {
        return Ok(());
    }
    if !visiting.insert(id) {
        return Err(format!("A plugin dependency cycle includes {id}."));
    }
    let manifest = manifests
        .get(id)
        .ok_or_else(|| format!("Required plugin {id} is unavailable."))?;
    for dependency in &manifest.dependencies {
        let provider = manifests
            .get(dependency.id.as_str())
            .filter(|provider| dependency.accepts(provider));
        if provider.is_none() {
            return Err(format!(
                "{id} requires a compatible release of {}.",
                dependency.id
            ));
        }
        ordered(&dependency.id, manifests, visiting, done, order)?;
    }
    visiting.remove(id);
    done.insert(id);
    order.push(id);
    Ok(())
}

type Candidate = (String, catalog::Entry);
type Choices = BTreeMap<String, Option<Arc<Package>>>;
const TRANSACTION: &str = "catalog-transaction.json";

#[derive(Serialize, Deserialize)]
struct PriorSelection {
    id: String,
    selection: Option<Selection>,
}

pub(super) fn recover(root: &Path) -> Result<()> {
    let journal = root.join(TRANSACTION);
    let file = match File::open(&journal) {
        Ok(file) => file,
        Err(problem) if problem.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(problem) => return Err(error(problem)),
    };
    let entries: Vec<PriorSelection> =
        serde_json::from_slice(&read_limited(file, 1024 * 1024)?).map_err(error)?;
    for entry in entries.into_iter().rev() {
        let folder = plugin_folder(root, &entry.id)?;
        match entry.selection {
            Some(prior) => persist_selection(&folder, &prior)?,
            None => remove_if_present(&folder.join("selection.json"))?,
        }
    }
    remove_if_present(&journal)
}

struct Resolver<'a> {
    installed: HashMap<&'a str, &'a Installed>,
    disabled: HashSet<&'a str>,
    available: HashMap<String, Vec<Candidate>>,
    targets: BTreeMap<String, Vec<Candidate>>,
    downloaded: HashMap<(String, String), Result<Arc<Package>>>,
    updates: bool,
    steps: usize,
}

impl Resolver<'_> {
    fn manifest<'a>(&'a self, id: &str, package: &'a Option<Arc<Package>>) -> &'a Manifest {
        match package {
            Some(package) => &package.manifest,
            None => &self.installed[id].manifest,
        }
    }

    async fn resolve(&mut self, selected: Choices) -> Result<Choices> {
        self.steps += 1;
        if self.steps > 2048 {
            return Err("Plugin dependency resolution exceeded its search limit.".into());
        }
        let mut needed = BTreeSet::new();
        for (id, package) in &selected {
            for dependency in &self.manifest(id, package).dependencies {
                match selected.get(&dependency.id) {
                    Some(provider)
                        if !dependency.accepts(self.manifest(&dependency.id, provider)) =>
                    {
                        return Err(format!(
                            "{id} requires a compatible release of {}.",
                            dependency.id
                        ));
                    }
                    Some(_) => {}
                    None => {
                        needed.insert(dependency.id.clone());
                    }
                }
            }
        }
        // Keep every previously satisfied requirement of a plugin outside this transaction.
        for (id, prior) in &self.installed {
            if self.targets.contains_key(*id) || selected.get(*id).is_some_and(Option::is_some)
                || !supported_api(prior.manifest.api_version) {
                continue;
            }
            for dependency in &prior.manifest.dependencies {
                if let Some(Some(provider)) = selected.get(&dependency.id) {
                    if self
                        .installed
                        .get(dependency.id.as_str())
                        .is_some_and(|old| dependency.accepts(&old.manifest))
                        && !dependency.accepts(&provider.manifest)
                    {
                        return Err(format!("Updating {} would break {id}.", dependency.id));
                    }
                }
            }
        }
        let target = self
            .targets
            .keys()
            .find(|id| !selected.contains_key(*id))
            .cloned();
        let Some(id) = target.clone().or_else(|| needed.pop_first()) else {
            let manifests = selected
                .iter()
                .map(|(id, package)| (id.as_str(), self.manifest(id, package)))
                .collect();
            let mut done = HashSet::new();
            for id in self.targets.keys() {
                ordered(
                    id,
                    &manifests,
                    &mut HashSet::new(),
                    &mut done,
                    &mut Vec::new(),
                )?;
            }
            return Ok(selected);
        };
        let prior = self.installed.get(id.as_str()).copied();
        let mut candidates = target
            .as_ref()
            .and_then(|id| self.targets.get(id))
            .cloned()
            .unwrap_or_else(|| self.available.get(&id).cloned().unwrap_or_default());
        candidates.retain(|(repo, entry)| {
            prior.is_none_or(|old| {
                old.release.repository.as_deref() == Some(entry.repository.as_str())
                    && old.release.catalog.as_deref() == Some(repo)
                    && (!self.updates && target.is_some()
                        || version_parts(&entry.version) > version_parts(&old.manifest.version))
            })
        });
        let requirements = selected
            .iter()
            .flat_map(|(id, package)| &self.manifest(id, package).dependencies)
            .filter(|dependency| dependency.id == id)
            .cloned()
            .collect::<Vec<_>>();
        candidates.retain(|(_, entry)| {
            requirements.iter().all(|dependency| {
                version_parts(&entry.version) >= version_parts(&dependency.min_version)
                    && dependency
                        .max_version
                        .as_ref()
                        .is_none_or(|max| version_parts(&entry.version) < version_parts(max))
                    && entry.api_version >= dependency.min_api_version.unwrap_or(1)
            })
        });
        if prior.is_none()
            && target.is_none()
            && candidates
                .iter()
                .map(|(_, entry)| &entry.repository)
                .collect::<HashSet<_>>()
                .len()
                > 1
        {
            return Err(format!(
                "Multiple publishers list {id}. Install the intended provider first."
            ));
        }
        candidates.sort_by(|left, right| {
            version_parts(&right.1.version).cmp(&version_parts(&left.1.version))
        });
        candidates.dedup_by(|left, right| left.0 == right.0 && left.1.sha256 == right.1.sha256);
        let can_keep = prior.is_some_and(|old| {
            !self.disabled.contains(id.as_str())
                && !old.blocked
                && supported_api(old.manifest.api_version)
                && old.manifest.runs_here()
                && requirements
                    .iter()
                    .all(|dependency| dependency.accepts(&old.manifest))
        });
        let mut options = candidates.into_iter().map(Some).collect::<Vec<_>>();
        if can_keep && target.is_none() {
            options.insert(0, None);
        }
        if can_keep && target.is_some() && self.updates {
            options.push(None);
        }
        let mut problem = format!("No compatible catalog release is available for {id}.");
        for option in options {
            if self.steps >= 2048 {
                break;
            }
            let package = if let Some((repo, entry)) = option {
                let key = (repo.clone(), entry.sha256.clone());
                if !self.downloaded.contains_key(&key) {
                    if self.downloaded.len() >= 64 {
                        return Err(
                            "Plugin dependency resolution exceeded its download limit.".into()
                        );
                    }
                    self.downloaded.insert(
                        key.clone(),
                        Package::download(repo, entry).await.map(Arc::new),
                    );
                }
                match self.downloaded[&key].clone() {
                    Ok(package) => Some(package),
                    Err(error) => {
                        problem = error;
                        continue;
                    }
                }
            } else {
                None
            };
            let mut next = selected.clone();
            next.insert(id.clone(), package);
            match Box::pin(self.resolve(next)).await {
                Ok(solution) => return Ok(solution),
                Err(error) => problem = error,
            }
        }
        Err(problem)
    }
}

pub(super) async fn install_catalog(
    root: &Path,
    state: &Community,
    releases: Vec<CatalogRelease>,
    updates: bool,
) -> Result<Installed> {
    if releases.is_empty() || releases.len() > 512 {
        return Err("Choose between 1 and 512 catalog releases.".into());
    }
    let snapshot = {
        let _guard = state.store.lock().map_err(error)?;
        list_plugins_at(root)?
    };
    let existing = snapshot
        .iter()
        .map(|item| (item.manifest.id.as_str(), item))
        .collect::<HashMap<_, _>>();
    let mut sources = BTreeSet::from([OFFICIAL_REPOSITORY.to_owned()]);
    sources.extend(
        snapshot
            .iter()
            .filter_map(|plugin| plugin.release.catalog.clone()),
    );
    let mut targets = BTreeMap::<String, Vec<Candidate>>::new();
    for CatalogRelease {
        repository,
        id,
        sha256,
    } in releases
    {
        let repo = catalog::repository(&repository)?;
        check_install_enabled(state, repo == OFFICIAL_REPOSITORY)?;
        if updates && !existing.contains_key(id.as_str()) {
            return Err(format!(
                "{id} must already be installed to receive updates."
            ));
        }
        let item = catalog::find(root, &repo, &id, &sha256)?;
        sources.insert(repo.clone());
        targets.entry(id).or_default().push((repo, item));
    }
    let mut available = HashMap::<String, Vec<Candidate>>::new();
    for repo in sources {
        if !state.is_enabled(repo == OFFICIAL_REPOSITORY) {
            continue;
        }
        for item in catalog::candidates(root, &repo) {
            available
                .entry(item.id.clone())
                .or_default()
                .push((repo.clone(), item));
        }
    }
    let mut resolver = Resolver {
        installed: existing.clone(),
        disabled: existing
            .iter()
            .filter(|(_, item)| !state.is_enabled(item.official))
            .map(|(id, _)| *id)
            .collect(),
        available,
        targets,
        downloaded: HashMap::new(),
        updates,
        steps: 0,
    };
    let selected = resolver.resolve(BTreeMap::new()).await?;
    let _guard = state.store.lock().map_err(error)?;
    let current = list_plugins_at(root)?;
    if current.len() != snapshot.len()
        || current.iter().any(|plugin| {
            existing.get(plugin.manifest.id.as_str()).is_none_or(|old| {
                old.release.sha256 != plugin.release.sha256
                    || old.release.catalog != plugin.release.catalog
                    || old.blocked != plugin.blocked
            })
        })
    {
        return Err("Installed plugins changed during the download. Try the install again.".into());
    }
    let manifests = selected
        .iter()
        .map(|(id, package)| (id.as_str(), resolver.manifest(id, package)))
        .collect();
    let mut order = Vec::new();
    let mut done = HashSet::new();
    for id in resolver.targets.keys() {
        ordered(id, &manifests, &mut HashSet::new(), &mut done, &mut order)?;
    }
    let planned = order
        .iter()
        .filter_map(|id| selected.get(*id)?.as_ref())
        .collect::<Vec<_>>();
    for package in &planned {
        check_install_enabled(state, package.catalog == OFFICIAL_REPOSITORY)?;
        catalog::find(
            root,
            &package.catalog,
            &package.manifest.id,
            &package.listing.sha256,
        )?;
    }
    for (id, package) in &selected {
        if package.is_none() {
            check_install_enabled(state, existing[id.as_str()].official)?;
        }
    }
    if planned.is_empty() {
        return Err("No compatible catalog updates are available.".into());
    }
    if current.len()
        + planned
            .iter()
            .filter(|package| !existing.contains_key(package.manifest.id.as_str()))
            .count()
        > MAX_PLUGINS
    {
        return Err(
            "This install would exceed the profile limit of 128 downloaded plugins.".into(),
        );
    }
    let staged = planned
        .iter()
        .map(|package| {
            prepare_install(
                root,
                &package.bytes,
                Some((package.catalog.clone(), package.listing.clone())),
            )
        })
        .collect::<Result<Vec<_>>>()?;
    let primary = staged.last().ok_or("No plugin package was prepared.")?;
    let result = installed(root, &primary.folder, primary.next.clone())?;
    let changed = staged
        .iter()
        .zip(planned)
        .filter(|(item, _)| item.changed())
        .collect::<Vec<_>>();
    if changed.is_empty() {
        return Ok(result);
    }
    let prior = changed
        .iter()
        .map(|(item, package)| PriorSelection {
            id: package.manifest.id.clone(),
            selection: item.prior.clone(),
        })
        .collect::<Vec<_>>();
    let journal = root.join(TRANSACTION);
    atomic_write(&journal, &serde_json::to_vec(&prior).map_err(error)?)?;
    let commit = changed
        .iter()
        .try_for_each(|(item, _)| persist_selection(&item.folder, &item.next))
        .and_then(|()| remove_if_present(&journal));
    if let Err(problem) = commit {
        return Err(match recover(root) {
            Ok(()) => problem,
            Err(recovery) => format!("{problem} Plugin rollback also failed: {recovery}"),
        });
    }
    for (prepared, _) in changed {
        prune_packages(&prepared.folder, &prepared.next);
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn manifest(id: &str, dependencies: serde_json::Value) -> Manifest {
        serde_json::from_value(serde_json::json!({
            "id": id, "name": id, "author": "Test", "description": "Fixture",
            "version": "1.0.0", "apiVersion": 15, "permissions": [], "dependencies": dependencies
        }))
        .unwrap()
    }

    #[test]
    fn backtracks_across_catalogs_when_newest_provider_conflicts() {
        use serde_json::json;

        let make = |source: &str, id: &str, version: &str, dependencies| {
            let mut manifest = manifest(id, dependencies);
            manifest.version = version.into();
            let sha256 = digest(format!("{id}@{version}").as_bytes());
            let listing = serde_json::from_value(json!({
                "id": id, "version": version, "sha256": sha256, "apiVersion": 15,
                "repository": format!("maker/{id}"), "name": "Test", "author": "Test",
                "description": "Fixture", "tag": format!("v{version}"), "asset": "test.lode-plugin"
            }))
            .unwrap();
            Arc::new(Package {
                catalog: source.into(),
                listing,
                bytes: Vec::new(),
                manifest,
            })
        };
        let application = make(
            "test/apps",
            "test.app",
            "1.0.0",
            json!([
                { "id": "test.provider", "minVersion": "1.0.0" },
                { "id": "test.helper", "minVersion": "1.0.0" }
            ]),
        );
        let latest = make("test/providers", "test.provider", "2.0.0", json!([]));
        let compatible = make("test/providers", "test.provider", "1.0.0", json!([]));
        let helper = make(
            "test/apps",
            "test.helper",
            "1.0.0",
            json!([
                { "id": "test.provider", "minVersion": "1.0.0", "maxVersion": "2.0.0" }
            ]),
        );
        let candidate = |package: &Arc<Package>| (package.catalog.clone(), package.listing.clone());
        let mut resolver = Resolver {
            installed: HashMap::new(),
            disabled: HashSet::new(),
            available: HashMap::from([
                (
                    "test.provider".into(),
                    vec![candidate(&latest), candidate(&compatible)],
                ),
                ("test.helper".into(), vec![candidate(&helper)]),
            ]),
            targets: BTreeMap::from([("test.app".into(), vec![candidate(&application)])]),
            downloaded: [application, latest, compatible, helper]
                .into_iter()
                .map(|package| {
                    (
                        (package.catalog.clone(), package.listing.sha256.clone()),
                        Ok(package),
                    )
                })
                .collect(),
            updates: false,
            steps: 0,
        };
        let plan = tauri::async_runtime::block_on(resolver.resolve(BTreeMap::new())).unwrap();
        assert_eq!(
            plan["test.provider"].as_ref().unwrap().manifest.version,
            "1.0.0"
        );
        assert_eq!(
            plan["test.provider"].as_ref().unwrap().catalog,
            "test/providers"
        );
    }

    #[test]
    fn restores_selections_after_an_interrupted_catalog_commit() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let selection = |label: &[u8]| Selection {
            active: Release {
                sha256: digest(label),
                repository: None,
                catalog: None,
            },
            previous: None,
        };
        let before = selection(b"before");
        let after = selection(b"after");
        let application = plugin_folder(root, "test.app").unwrap();
        let provider = plugin_folder(root, "test.provider").unwrap();
        persist_selection(&application, &after).unwrap();
        persist_selection(&provider, &after).unwrap();
        let journal = root.join(TRANSACTION);
        atomic_write(
            &journal,
            &serde_json::to_vec(&[
                PriorSelection {
                    id: "test.app".into(),
                    selection: Some(before.clone()),
                },
                PriorSelection {
                    id: "test.provider".into(),
                    selection: None,
                },
            ])
            .unwrap(),
        )
        .unwrap();
        recover(root).unwrap();
        assert_eq!(
            super::selection(&application)
                .unwrap()
                .unwrap()
                .active
                .sha256,
            before.active.sha256
        );
        assert!(super::selection(&provider).unwrap().is_none());
        assert!(!journal.exists());
    }

    #[test]
    fn orders_transitive_dependencies_and_rejects_cycles_and_incompatible_releases() {
        let application = manifest(
            "test.application",
            serde_json::json!([
                { "id": "test.provider", "minVersion": "1.0.0", "maxVersion": "2.0.0" },
                { "id": "test.shared", "minVersion": "1.0.0", "minApiVersion": 6 },
            ]),
        );
        let mut provider = manifest(
            "test.provider",
            serde_json::json!([
                { "id": "test.shared", "minVersion": "1.0.0" },
            ]),
        );
        let mut shared = manifest("test.shared", serde_json::json!([]));
        let order = |provider: &Manifest, shared: &Manifest| {
            let manifests = HashMap::from([
                ("test.application", &application),
                ("test.provider", provider),
                ("test.shared", shared),
            ]);
            let mut order = Vec::new();
            ordered(
                "test.application",
                &manifests,
                &mut HashSet::new(),
                &mut HashSet::new(),
                &mut order,
            )?;
            Ok::<_, String>(order.into_iter().map(str::to_owned).collect::<Vec<_>>())
        };
        assert_eq!(
            order(&provider, &shared).unwrap(),
            ["test.shared", "test.provider", "test.application"]
        );
        provider.version = "2.0.0".into();
        assert!(order(&provider, &shared)
            .unwrap_err()
            .contains("compatible"));
        provider.version = "1.0.0".into();
        shared.dependencies.push(Dependency {
            id: "test.application".into(),
            min_version: "1.0.0".into(),
            max_version: None,
            min_api_version: None,
        });
        assert!(order(&provider, &shared).unwrap_err().contains("cycle"));
    }
}
