use super::*;
use reqwest::{header, redirect, Client, Response, StatusCode};
use std::time::Duration;

pub(crate) mod themes;

const MAX_CATALOG: usize = 1024 * 1024;
const MAX_IMAGE: usize = 1024 * 1024;
const LEGACY_CATALOG: &str = "catalog.json";
const UPDATED_OFFICIAL_CATALOG: &str = "catalog-v1.6.json";
const OFFICIAL_CATALOG_MIN_LODE: &str = "1.6.0";

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Entry {
    pub id: String,
    pub version: String,
    pub api_version: u32,
    pub repository: String,
    pub sha256: String,
    name: String,
    author: String,
    description: String,
    tag: String,
    asset: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    image: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Catalog {
    format: u32,
    plugins: Vec<Entry>,
    #[serde(default)]
    blocked: Vec<String>,
}

#[derive(Serialize, Deserialize)]
struct Cache {
    etag: Option<String>,
    catalog: Catalog,
}

#[derive(Serialize)]
pub struct View {
    plugins: Vec<Entry>,
    stale: bool,
    #[serde(
        rename = "officialUpdatesRequireLode",
        skip_serializing_if = "Option::is_none"
    )]
    official_updates_require_lode: Option<&'static str>,
}

fn official_updates_require_lode(repo: &str, app_version: &str) -> Option<&'static str> {
    let version = app_version.split(['-', '+']).next().unwrap_or_default();
    (repo == OFFICIAL_REPOSITORY
        && version_parts(version) < version_parts(OFFICIAL_CATALOG_MIN_LODE))
        .then_some(OFFICIAL_CATALOG_MIN_LODE)
}

fn catalog_filename(repo: &str, app_version: &str) -> &'static str {
    if repo == OFFICIAL_REPOSITORY && official_updates_require_lode(repo, app_version).is_none() {
        UPDATED_OFFICIAL_CATALOG
    } else {
        LEGACY_CATALOG
    }
}

fn belongs_in_catalog(repo: &str, item: &Entry) -> bool {
    (repo == OFFICIAL_REPOSITORY) == (item.repository == OFFICIAL_REPOSITORY)
}

fn token(value: &str, limit: usize) -> bool {
    value.len() <= limit
        && value
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_alphanumeric)
        && value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_' | b'.'))
}

pub(super) fn repository(value: &str) -> Result<String> {
    let value = value.trim();
    let (owner, repo) = value
        .split_once('/')
        .ok_or("Enter a public GitHub repository as owner/repo.")?;
    if owner.len() > 39
        || !slug(&owner.to_ascii_lowercase(), 39)
        || !token(repo, 100)
        || repo.ends_with('.')
    {
        return Err("Enter a public GitHub repository as owner/repo.".into());
    }
    Ok(value.to_ascii_lowercase())
}

impl Catalog {
    fn validate(&mut self) -> Result<()> {
        if !matches!(self.format, 1 | 2)
            || self.plugins.len() > 2000
            || self.blocked.len() > 2000
            || !self.blocked.iter().all(|value| checksum(value))
        {
            return Err("Unsupported or invalid Lode catalog.".into());
        }
        let mut ids = HashSet::new();
        let mut checksums = HashSet::new();
        let mut publishers = std::collections::HashMap::new();
        for item in &mut self.plugins {
            item.repository = repository(&item.repository)?;
            if !plugin_id(&item.id)
                || !ids.insert((
                    item.id.clone(),
                    if self.format == 2 {
                        item.version.clone()
                    } else {
                        String::new()
                    },
                ))
                || publishers
                    .insert(item.id.clone(), item.repository.clone())
                    .is_some_and(|publisher| publisher != item.repository)
                || !valid_version(&item.version)
                || !text(&item.name, 80)
                || !text(&item.author, 80)
                || !text(&item.description, 360)
                || !token(&item.tag, 96)
                || !token(&item.asset, 160)
                || !item.asset.ends_with(".lode-plugin")
                || item.image.as_deref().is_some_and(|name| {
                    !matches!(
                        name,
                        "gallery.png" | "gallery.jpg" | "gallery.jpeg" | "gallery.webp"
                    )
                })
                || !checksum(&item.sha256)
                || !checksums.insert(item.sha256.clone())
                || item.api_version == 0
            {
                return Err(format!("Invalid or duplicate catalog entry: {}", item.id));
            }
        }
        Ok(())
    }
}

fn cache_path(root: &Path, repo: &str) -> PathBuf {
    catalog_cache_path(root, repo, catalog_filename(repo, env!("CARGO_PKG_VERSION")))
}

fn catalog_cache_path(root: &Path, repo: &str, filename: &str) -> PathBuf {
    let key = if filename == LEGACY_CATALOG {
        repo.to_owned()
    } else {
        format!("{repo}/{filename}")
    };
    root.join("catalogs")
        .join(format!("{}.json", digest(key.as_bytes())))
}

fn read_cache(path: PathBuf) -> Option<Cache> {
    let bytes = read_limited(File::open(path).ok()?, MAX_CATALOG + 4096).ok()?;
    let mut entry: Cache = serde_json::from_slice(&bytes).ok()?;
    entry.catalog.validate().ok()?;
    Some(entry)
}

fn cached(root: &Path, repo: &str) -> Option<Cache> {
    read_cache(cache_path(root, repo)).or_else(|| {
        if catalog_filename(repo, env!("CARGO_PKG_VERSION")) == LEGACY_CATALOG {
            return None;
        }
        let mut cache = read_cache(catalog_cache_path(root, repo, LEGACY_CATALOG))?;
        cache.etag = None;
        Some(cache)
    })
}

fn client() -> Result<Client> {
    crate::http::client_builder()
        .https_only(true)
        .timeout(Duration::from_secs(15))
        .user_agent("Lode-Plugin-Manager")
        .redirect(redirect::Policy::custom(|attempt| {
            let url = attempt.url();
            let trusted = matches!(
                url.host_str(),
                Some(
                    "github.com"
                        | "raw.githubusercontent.com"
                        | "release-assets.githubusercontent.com"
                        | "objects.githubusercontent.com"
                )
            );
            if !trusted
                || url.scheme() != "https"
                || url.port().is_some()
                || attempt.previous().len() >= 4
            {
                attempt.error("Unexpected GitHub redirect")
            } else {
                attempt.follow()
            }
        }))
        .build()
        .map_err(error)
}

async fn body(mut response: Response, limit: usize) -> Result<Vec<u8>> {
    if response
        .content_length()
        .is_some_and(|size| size > limit as u64)
    {
        return Err("The GitHub response exceeds Lode's download limit.".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(error)? {
        if bytes.len() + chunk.len() > limit {
            return Err("The GitHub response exceeds Lode's download limit.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

async fn refresh(root: &Path, repo: &str, previous: Option<&Cache>) -> Result<Option<Cache>> {
    let client = client()?;
    let base = format!("https://raw.githubusercontent.com/{repo}/refs/heads/main");
    let filename = catalog_filename(repo, env!("CARGO_PKG_VERSION"));
    let mut request = client.get(format!("{base}/{filename}"));
    if let Some(etag) = previous.and_then(|cache| cache.etag.as_deref()) {
        request = request.header(header::IF_NONE_MATCH, etag);
    }
    let mut response = request.send().await.map_err(error)?;
    let fell_back = filename != LEGACY_CATALOG && response.status() == StatusCode::NOT_FOUND;
    if fell_back {
        response = client
            .get(format!("{base}/{LEGACY_CATALOG}"))
            .send()
            .await
            .map_err(error)?;
    }
    if response.status() == StatusCode::NOT_MODIFIED && previous.is_some() {
        return Ok(None);
    }
    let response = response.error_for_status().map_err(error)?;
    let etag = response
        .headers()
        .get(header::ETAG)
        .and_then(|value| value.to_str().ok())
        .filter(|value| !fell_back && value.len() <= 256)
        .map(str::to_owned);
    let bytes = body(response, MAX_CATALOG).await?;
    let mut catalog: Catalog = serde_json::from_slice(&bytes).map_err(error)?;
    catalog.validate()?;
    let cache = Cache { etag, catalog };
    let bytes = serde_json::to_vec(&cache).map_err(error)?;
    if bytes.len() > MAX_CATALOG + 4096 {
        return Err("The catalog exceeds Lode's cache limit.".into());
    }
    atomic_write(&cache_path(root, repo), &bytes)?;
    Ok(Some(cache))
}

#[tauri::command]
pub async fn community_catalog(app: AppHandle, repository_name: String) -> Result<View> {
    let root = root(&app)?;
    let repo = repository(&repository_name)?;
    let previous = cached(&root, &repo);
    let (cache, stale) = match crate::offline::online(refresh(&root, &repo, previous.as_ref()))
        .await
        .map_err(str::to_owned)
        .and_then(|result| result)
    {
        Ok(Some(entry)) => (entry, false),
        Ok(None) => (previous.ok_or("The catalog cache is missing.")?, false),
        Err(err) => (
            previous.ok_or_else(|| format!("Could not load the plugin catalog: {err}"))?,
            true,
        ),
    };
    let Catalog {
        plugins, blocked, ..
    } = cache.catalog;
    Ok(View {
        official_updates_require_lode: official_updates_require_lode(&repo, env!("CARGO_PKG_VERSION")),
        plugins: {
            let mut items = plugins
                .into_iter()
                .filter(|entry| {
                    belongs_in_catalog(&repo, entry) && !blocked.contains(&entry.sha256)
                })
                .collect::<Vec<_>>();
            items.sort_by(|left, right| {
                left.id
                    .cmp(&right.id)
                    .then_with(|| version_parts(&right.version).cmp(&version_parts(&left.version)))
            });
            items
        },
        stale,
    })
}

fn listing(root: &Path, repo: &str, id: &str, sha256: &str) -> Result<Entry> {
    let cache = cached(root, repo).ok_or("Open the plugin catalog first.")?;
    if cache.catalog.blocked.iter().any(|hash| hash == sha256) {
        return Err("The catalog blocks this release.".into());
    }
    cache
        .catalog
        .plugins
        .into_iter()
        .find(|entry| entry.id == id && entry.sha256 == sha256 && belongs_in_catalog(repo, entry))
        .ok_or_else(|| "This listing changed. Refresh the plugin catalog.".into())
}

pub(super) fn find(root: &Path, repo: &str, id: &str, sha256: &str) -> Result<Entry> {
    let entry = listing(root, repo, id, sha256)?;
    if !supported_api(entry.api_version) {
        return Err(unsupported_api(entry.api_version));
    }
    Ok(entry)
}

pub(super) fn candidates(root: &Path, repo: &str) -> Vec<Entry> {
    let Some(cache) = cached(root, repo) else {
        return Vec::new();
    };
    cache
        .catalog
        .plugins
        .into_iter()
        .filter(|entry| {
            belongs_in_catalog(repo, entry)
                && supported_api(entry.api_version)
                && !cache.catalog.blocked.contains(&entry.sha256)
        })
        .collect()
}

#[tauri::command]
pub async fn community_plugin_image(
    app: AppHandle,
    repository_name: String,
    id: String,
    sha256: String,
) -> Result<tauri::ipc::Response> {
    let repo = repository(&repository_name)?;
    let item = listing(&root(&app)?, &repo, &id, &sha256)?;
    let filename = item.image.ok_or("No image is listed for this plugin.")?;
    crate::offline::online(async {
        let response = client()?
            .get(format!(
                "https://raw.githubusercontent.com/{}/refs/tags/{}/{}",
                item.repository, item.tag, filename
            ))
            .send()
            .await
            .map_err(error)?
            .error_for_status()
            .map_err(error)?;
        Ok(tauri::ipc::Response::new(body(response, MAX_IMAGE).await?))
    })
    .await?
}

pub(super) fn blocked(root: &Path, release: &Release) -> bool {
    release
        .catalog
        .as_deref()
        .and_then(|repo| cached(root, repo))
        .is_some_and(|cache| cache.catalog.blocked.contains(&release.sha256))
}

pub(super) async fn download(item: &Entry) -> Result<Vec<u8>> {
    crate::offline::online(download_package(item)).await?
}

async fn download_package(item: &Entry) -> Result<Vec<u8>> {
    let url = format!(
        "https://github.com/{}/releases/download/{}/{}",
        item.repository, item.tag, item.asset
    );
    let response = client()?
        .get(url)
        .send()
        .await
        .map_err(error)?
        .error_for_status()
        .map_err(error)?;
    let bytes = body(response, MAX_PACKAGE).await?;
    if digest(&bytes) != item.sha256 {
        return Err("The download does not match the catalog checksum.".into());
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn official_catalog_switches_at_lode_1_6_without_changing_community_catalogs() {
        assert_eq!(
            catalog_filename(OFFICIAL_REPOSITORY, "1.5.1"),
            LEGACY_CATALOG
        );
        assert_eq!(
            official_updates_require_lode(OFFICIAL_REPOSITORY, "1.5.1"),
            Some("1.6.0")
        );
        for version in ["1.6.0", "1.6.0-beta.1", "1.10.0", "2.0.0"] {
            assert_eq!(
                catalog_filename(OFFICIAL_REPOSITORY, version),
                UPDATED_OFFICIAL_CATALOG
            );
            assert_eq!(official_updates_require_lode(OFFICIAL_REPOSITORY, version), None);
            assert_eq!(catalog_filename("maker/catalog", version), LEGACY_CATALOG);
        }
        assert_ne!(
            catalog_cache_path(Path::new("profile"), OFFICIAL_REPOSITORY, LEGACY_CATALOG),
            catalog_cache_path(Path::new("profile"), OFFICIAL_REPOSITORY, UPDATED_OFFICIAL_CATALOG),
        );
    }

    #[test]
    fn catalog_pins_a_github_asset_and_can_block_a_cached_release() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let repo = repository("Lode/Catalog").unwrap();
        for input in [
            "evil.test/repo",
            "https://github.com/user/repo",
            "maker/../other",
            "user/repo%20name",
        ] {
            assert!(repository(input).is_err(), "{input}");
        }
        let hash = digest(b"known release");
        let mut catalog: Catalog = serde_json::from_value(json!({ "format": 1, "plugins": [{
            "id": "maker.test", "version": "1.0.0", "repository": "Maker/Plugin", "sha256": hash, "name": "Test", "author": "Maker",
            "description": "Example", "apiVersion": 15, "tag": "v1.0.0", "asset": "test.lode-plugin",
        }]})).unwrap();
        catalog.validate().unwrap();
        assert!(catalog.plugins[0].image.is_none());
        catalog.plugins[0].image = Some("https://example.com/gallery.png".into());
        assert!(catalog.validate().is_err());
        catalog.plugins[0].image = Some("gallery.webp".into());
        catalog.validate().unwrap();
        let mut cache = Cache {
            etag: Some("etag".into()),
            catalog,
        };
        let path = cache_path(root, &repo);
        atomic_write(&path, &serde_json::to_vec(&cache).unwrap()).unwrap();
        assert!(find(root, &repo, "maker.test", &hash).is_ok());
        assert!(find(root, &repo, "maker.test", &digest(b"different bytes")).is_err());
        let future = PLUGIN_API_VERSION + 1;
        cache.catalog.plugins[0].api_version = future;
        atomic_write(&path, &serde_json::to_vec(&cache).unwrap()).unwrap();
        assert!(matches!(find(root, &repo, "maker.test", &hash), Err(err) if err == unsupported_api(future)));
        assert!(candidates(root, &repo).is_empty());
        cache.catalog.plugins[0].api_version = PLUGIN_API_VERSION;
        let official_path = cache_path(root, OFFICIAL_REPOSITORY);
        atomic_write(&official_path, &serde_json::to_vec(&cache).unwrap()).unwrap();
        assert!(find(root, OFFICIAL_REPOSITORY, "maker.test", &hash).is_err());
        cache.catalog.plugins[0].repository = OFFICIAL_REPOSITORY.into();
        atomic_write(&official_path, &serde_json::to_vec(&cache).unwrap()).unwrap();
        assert!(find(root, OFFICIAL_REPOSITORY, "maker.test", &hash).is_ok());
        atomic_write(&path, &serde_json::to_vec(&cache).unwrap()).unwrap();
        assert!(find(root, &repo, "maker.test", &hash).is_err());
        cache.catalog.plugins[0].repository = "maker/plugin".into();
        cache.catalog.blocked.push(hash.clone());
        atomic_write(&path, &serde_json::to_vec(&cache).unwrap()).unwrap();
        assert!(find(root, &repo, "maker.test", &hash).is_err());
        assert!(blocked(
            root,
            &Release {
                sha256: hash,
                catalog: Some(repo),
                repository: Some("maker/plugin".into())
            }
        ));
    }
}
