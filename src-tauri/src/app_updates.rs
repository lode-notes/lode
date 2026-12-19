use std::time::Duration;

#[derive(serde::Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
}

// Lode publishes installable builds as GitHub prereleases as well as full releases.
fn newer_release(releases: Vec<Release>, installed: &tauri::PackageInfo) -> Option<String> {
    releases
        .into_iter()
        .filter(|release| !release.draft)
        .filter_map(|release| {
            let version = release.tag_name.strip_prefix('v')?.parse().ok()?;
            installed
                .version
                .cmp_precedence(&version)
                .is_lt()
                .then_some((version, release.tag_name))
        })
        .max_by(|(left, _), (right, _)| left.cmp_precedence(right))
        .map(|(_, tag)| tag)
}

#[tauri::command]
pub async fn check_app_update(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let client = crate::http::client_builder()
        .timeout(Duration::from_secs(15))
        .user_agent("Lode-Update-Check")
        .build()
        .map_err(|_| "Could not start the update check.")?;
    let response = client
        .get("https://api.github.com/repos/lode-notes/lode/releases")
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send()
        .await
        .map_err(|_| "Could not reach GitHub. Try again later.")?
        .error_for_status()
        .map_err(|_| "GitHub could not provide release information. Try again later.")?;
    let body = response
        .bytes()
        .await
        .map_err(|_| "Could not read the release information. Try again later.")?;
    let releases =
        serde_json::from_slice(&body).map_err(|_| "Could not read the release information.")?;
    Ok(newer_release(releases, app.package_info()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selects_a_newer_published_version_by_precedence() {
        let mut installed = tauri::PackageInfo {
            name: "Lode".into(),
            version: "1.4.1".parse().unwrap(),
            authors: "",
            description: "",
            crate_name: "lode",
        };
        let releases = || {
            serde_json::from_str(
                r#"[
                    {"tag_name":"v2.0.0","draft":true,"prerelease":false},
                    {"tag_name":"v1.9.0","draft":false,"prerelease":false},
                    {"tag_name":"v1.10.0","draft":false,"prerelease":true},
                    {"tag_name":"invalid","draft":false,"prerelease":false}
                ]"#,
            )
            .unwrap()
        };
        assert_eq!(
            newer_release(releases(), &installed).as_deref(),
            Some("v1.10.0")
        );

        installed.version = "1.10.0+local".parse().unwrap();
        assert_eq!(newer_release(releases(), &installed), None);
    }
}
