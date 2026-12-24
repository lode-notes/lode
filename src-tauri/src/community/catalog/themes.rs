use super::*;

const MAX_THEME: usize = 4 * 1024 * 1024;
const COMMUNITY_THEMES: &str = "lode-notes/community-themes";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemeTier {
    Sanitized,
    Advanced,
}

impl ThemeTier {
    fn folder(self) -> &'static str {
        match self {
            Self::Sanitized => "sanitized",
            Self::Advanced => "advanced",
        }
    }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ThemeEntry {
    id: String,
    name: String,
    author: String,
    description: String,
    version: String,
    repository: Option<String>,
    tag: Option<String>,
    asset: Option<String>,
    sha256: String,
    tier: Option<ThemeTier>,
}

impl ThemeEntry {
    fn download_url(&self) -> Result<String> {
        match (&self.repository, &self.tag, &self.asset, self.tier) {
            (Some(repo), Some(tag), Some(asset), Some(ThemeTier::Advanced)) => Ok(format!(
                "https://github.com/{repo}/releases/download/{tag}/{asset}"
            )),
            (Some(repo), None, None, Some(tier)) => Ok(format!(
                "https://raw.githubusercontent.com/{repo}/refs/heads/main/{}/{}/{}.lode-theme",
                tier.folder(),
                self.id,
                self.version
            )),
            _ => Err("Invalid theme download source.".into()),
        }
    }
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct ThemeCatalog {
    format: u32,
    themes: Vec<ThemeEntry>,
}

impl ThemeCatalog {
    fn parse(bytes: &[u8], catalog_repo: &str) -> Result<Self> {
        let mut catalog: Self = serde_json::from_slice(bytes).map_err(error)?;
        if !matches!(catalog.format, 1 | 2) || catalog.themes.len() > 1000 {
            return Err("Unsupported or invalid Lode theme catalog.".into());
        }
        let mut ids = HashSet::new();
        for entry in &mut catalog.themes {
            if !theme_id(&entry.id)
                || !ids.insert(entry.id.clone())
                || !theme_version(&entry.version)
                || !text(&entry.name, 80)
                || !text(&entry.author, 80)
                || !text(&entry.description, 360)
                || !checksum(&entry.sha256)
            {
                return Err(format!("Invalid or duplicate theme listing: {}", entry.id));
            }
            match (
                catalog.format,
                &entry.repository,
                &entry.tag,
                &entry.asset,
                entry.tier,
            ) {
                (1, Some(repo), Some(tag), Some(asset), None)
                    if token(tag, 96) && token(asset, 160) && asset.ends_with(".lode-theme") =>
                {
                    entry.repository = Some(repository(repo)?);
                    entry.tier = Some(ThemeTier::Advanced);
                }
                (2, None, None, None, Some(_)) => entry.repository = Some(catalog_repo.into()),
                _ => {
                    return Err(format!(
                        "Invalid download source or theme tier: {}",
                        entry.id
                    ))
                }
            }
        }
        Ok(catalog)
    }
}

fn theme_id(id: &str) -> bool {
    let parts: Vec<_> = id.split('.').collect();
    (2..=3).contains(&parts.len())
        && parts.iter().all(|part| {
            part.len() <= 40
                && part
                    .bytes()
                    .next()
                    .is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
                && part
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
        })
}

fn theme_version(version: &str) -> bool {
    let parts: Vec<_> = version.split('.').collect();
    parts.len() == 3
        && parts.iter().all(|part| {
            !part.is_empty()
                && part.len() <= 9
                && (part.len() == 1 || !part.starts_with('0'))
                && part.bytes().all(|c| c.is_ascii_digit())
        })
}

fn catalog_path(app: &AppHandle, name: &str) -> Result<PathBuf> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(error)?
        .join("theme-catalogs")
        .join(format!("{}.json", digest(name.as_bytes()))))
}

fn read_cache(path: &Path, repo: &str) -> Result<ThemeCatalog> {
    ThemeCatalog::parse(
        &read_limited(File::open(path).map_err(error)?, MAX_CATALOG)?,
        repo,
    )
}

#[derive(Serialize)]
pub struct ThemeView {
    themes: Vec<ThemeEntry>,
    stale: bool,
    repository: String,
}

#[tauri::command]
pub async fn style_catalog(app: AppHandle, repository_name: String) -> Result<ThemeView> {
    let name = if repository_name.trim().is_empty() {
        option_env!("LODE_THEME_CATALOG_REPO").unwrap_or(COMMUNITY_THEMES)
    } else {
        &repository_name
    };
    let repository = repository(name)?;
    let path = catalog_path(&app, &repository)?;
    let fetch = async {
        let response = client()?
            .get(format!(
                "https://raw.githubusercontent.com/{repository}/refs/heads/main/themes.json"
            ))
            .send()
            .await
            .map_err(error)?
            .error_for_status()
            .map_err(error)?;
        let bytes = body(response, MAX_CATALOG).await?;
        let catalog = ThemeCatalog::parse(&bytes, &repository)?;
        atomic_write(&path, &bytes)?;
        Ok::<_, String>(catalog)
    };
    let (catalog, stale) = match crate::offline::online(fetch)
        .await
        .map_err(str::to_owned)
        .and_then(|result| result)
    {
        Ok(catalog) => (catalog, false),
        Err(reason) => (
            read_cache(&path, &repository)
                .map_err(|_| format!("Could not load the theme catalog: {reason}"))?,
            true,
        ),
    };
    Ok(ThemeView {
        themes: catalog.themes,
        stale,
        repository,
    })
}

#[tauri::command]
pub async fn style_download(
    app: AppHandle,
    repository_name: String,
    source_repository: String,
    id: String,
    sha256: String,
    tier: ThemeTier,
) -> Result<tauri::ipc::Response> {
    let name = repository(&repository_name)?;
    let path = catalog_path(&app, &name)?;
    let item = read_cache(&path, &name)?
        .themes
        .into_iter()
        .find(|entry| {
            entry.id == id
                && entry.sha256 == sha256
                && entry.tier == Some(tier)
                && entry.repository.as_deref() == Some(source_repository.as_str())
        })
        .ok_or("This listing changed. Refresh the theme catalog.")?;
    let bytes = crate::offline::online(async {
        let response = client()?
            .get(item.download_url()?)
            .send()
            .await
            .map_err(error)?
            .error_for_status()
            .map_err(error)?;
        body(response, MAX_THEME).await
    })
    .await??;
    if digest(&bytes) != item.sha256 {
        return Err("The theme download does not match the catalog checksum.".into());
    }
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn theme_catalog_accepts_versioned_release_assets_and_rejects_invalid_listings() {
        let mut catalog = json!({ "format": 1, "themes": [{
            "id": "example.theme", "name": "Theme", "author": "Example", "description": "An example theme.",
            "version": "1.0.2", "repository": "Example/Theme", "tag": "v1.0.2", "asset": "example.theme.lode-theme",
            "sha256": digest(b"release bytes"),
        }] });
        let parse = |value: &serde_json::Value| {
            ThemeCatalog::parse(&serde_json::to_vec(value).unwrap(), COMMUNITY_THEMES)
        };
        assert_eq!(
            parse(&catalog).unwrap().themes[0].repository.as_deref(),
            Some("example/theme")
        );
        assert_eq!(
            parse(&catalog).unwrap().themes[0].tier,
            Some(ThemeTier::Advanced)
        );
        let entry = catalog["themes"][0].clone();
        catalog["themes"].as_array_mut().unwrap().push(entry);
        assert!(parse(&catalog).is_err());
        catalog["themes"].as_array_mut().unwrap().pop();
        catalog["themes"][0]["asset"] = json!("../untrusted.lode-theme");
        assert!(parse(&catalog).is_err());
    }

    #[test]
    fn theme_catalog_binds_community_packages_to_their_tier_folder() {
        let mut catalog = json!({ "format": 2, "themes": [{
            "id": "example.palette", "name": "Palette", "author": "Example", "description": "An example palette.",
            "version": "1.0.0", "tier": "sanitized", "sha256": digest(b"package bytes"),
        }] });
        let parse = |value: &serde_json::Value| {
            ThemeCatalog::parse(&serde_json::to_vec(value).unwrap(), COMMUNITY_THEMES)
        };
        assert_eq!(
            parse(&catalog).unwrap().themes[0].download_url().unwrap(),
            "https://raw.githubusercontent.com/lode-notes/community-themes/refs/heads/main/sanitized/example.palette/1.0.0.lode-theme"
        );
        catalog["themes"][0]["tier"] = json!("advanced");
        assert!(parse(&catalog).unwrap().themes[0]
            .download_url()
            .unwrap()
            .contains("/advanced/"));
        catalog["themes"][0]["repository"] = json!("another/source");
        assert!(parse(&catalog).is_err());
        catalog["themes"][0]
            .as_object_mut()
            .unwrap()
            .remove("repository");
        catalog["themes"][0].as_object_mut().unwrap().remove("tier");
        assert!(parse(&catalog).is_err());
    }
}
