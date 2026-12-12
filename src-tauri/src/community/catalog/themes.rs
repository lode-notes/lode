use super::*;

const MAX_THEME: usize = 4 * 1024 * 1024;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ThemeEntry {
    id: String,
    name: String,
    author: String,
    description: String,
    version: String,
    repository: String,
    tag: String,
    asset: String,
    sha256: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct ThemeCatalog {
    format: u32,
    themes: Vec<ThemeEntry>,
}

impl ThemeCatalog {
    fn parse(bytes: &[u8]) -> Result<Self> {
        let mut catalog: Self = serde_json::from_slice(bytes).map_err(error)?;
        if catalog.format != 1 || catalog.themes.len() > 1000 {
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
                || !token(&entry.tag, 96)
                || !token(&entry.asset, 160)
                || !entry.asset.ends_with(".lode-theme")
                || !checksum(&entry.sha256)
            {
                return Err(format!("Invalid or duplicate theme listing: {}", entry.id));
            }
            entry.repository = repository(&entry.repository)?;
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

fn read_cache(path: &Path) -> Result<ThemeCatalog> {
    ThemeCatalog::parse(&read_limited(
        File::open(path).map_err(error)?,
        MAX_CATALOG,
    )?)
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
        option_env!("LODE_THEME_CATALOG_REPO")
            .ok_or("Enter a public GitHub theme catalog as owner/repo.")?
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
        let catalog = ThemeCatalog::parse(&bytes)?;
        atomic_write(&path, &bytes)?;
        Ok::<_, String>(catalog)
    };
    let (catalog, stale) = match fetch.await {
        Ok(catalog) => (catalog, false),
        Err(reason) => (
            read_cache(&path).map_err(|_| format!("Could not load the theme catalog: {reason}"))?,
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
    id: String,
    sha256: String,
) -> Result<tauri::ipc::Response> {
    let name = repository(&repository_name)?;
    let path = catalog_path(&app, &name)?;
    let item = read_cache(&path)?
        .themes
        .into_iter()
        .find(|entry| entry.id == id && entry.sha256 == sha256)
        .ok_or("This listing changed. Refresh the theme catalog.")?;
    let response = client()?
        .get(format!(
            "https://github.com/{}/releases/download/{}/{}",
            item.repository, item.tag, item.asset
        ))
        .send()
        .await
        .map_err(error)?
        .error_for_status()
        .map_err(error)?;
    let bytes = body(response, MAX_THEME).await?;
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
        let parse =
            |value: &serde_json::Value| ThemeCatalog::parse(&serde_json::to_vec(value).unwrap());
        assert_eq!(
            parse(&catalog).unwrap().themes[0].repository,
            "example/theme"
        );
        let entry = catalog["themes"][0].clone();
        catalog["themes"].as_array_mut().unwrap().push(entry);
        assert!(parse(&catalog).is_err());
        catalog["themes"].as_array_mut().unwrap().pop();
        catalog["themes"][0]["asset"] = json!("../untrusted.lode-theme");
        assert!(parse(&catalog).is_err());
    }
}
