use std::time::Duration;

use tauri::{Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::Mutex;

#[derive(Default)]
pub struct AppUpdates(Mutex<Option<PendingUpdate>>);

#[cfg(target_os = "macos")]
impl AppUpdates {
    pub fn ready_to_install(&self) -> bool {
        self.0.try_lock().is_ok_and(|pending| {
            pending
                .as_ref()
                .is_some_and(|pending| pending.bytes.is_some())
        })
    }
}

struct PendingUpdate {
    update: Update,
    bytes: Option<Vec<u8>>,
    #[cfg(windows)]
    quiet_update: Option<Update>,
}

impl PendingUpdate {
    fn matches(&self, update: &Update) -> bool {
        self.update.version == update.version
            && self.update.signature == update.signature
            && self.update.download_url == update.download_url
    }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum UpdateAction {
    Status,
    Check,
    Download,
    DownloadAutomatically,
    Install,
    InstallAndRestart,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    supported: bool,
    tag: Option<String>,
    downloaded: bool,
    can_restart: bool,
}

#[tauri::command]
pub async fn app_update(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    state: State<'_, AppUpdates>,
    action: UpdateAction,
) -> Result<UpdateStatus, String> {
    use tauri::utils::{config::BundleType, platform::bundle_type};

    let supported_package = match bundle_type() {
        #[cfg(target_os = "linux")]
        Some(BundleType::AppImage) => app.env().appimage.is_some(),
        #[cfg(target_os = "macos")]
        Some(BundleType::App) => true,
        #[cfg(windows)]
        Some(BundleType::Nsis) => crate::capture::portable_profile().is_none(),
        _ => false,
    };
    let supported = supported_package
        && app
            .config()
            .plugins
            .0
            .get("updater")
            .and_then(|config| config.get("pubkey"))
            .and_then(serde_json::Value::as_str)
            .is_some_and(|key| !key.is_empty());
    let can_restart = supported && app.webview_windows().len() == 1;
    let mut status = UpdateStatus {
        supported,
        tag: None,
        downloaded: false,
        can_restart,
    };
    if !supported || matches!(action, UpdateAction::Status) {
        return Ok(status);
    }

    if matches!(
        action,
        UpdateAction::Install | UpdateAction::InstallAndRestart
    ) {
        let restart = matches!(action, UpdateAction::InstallAndRestart);
        // The calling window has saved its work. Never exit another workspace.
        if !can_restart || app.get_webview_window(window.label()).is_none() {
            return if restart {
                Err("Close the other Lode windows before restarting to update.".into())
            } else {
                Ok(status)
            };
        }
        let Ok(mut pending) = state.0.try_lock() else {
            return if restart {
                Err("Wait for the update download to finish.".into())
            } else {
                Ok(status)
            };
        };
        if let Some(ready) = pending.take_if(|pending| pending.bytes.is_some()) {
            #[cfg(windows)]
            let update = if restart {
                &ready.update
            } else if let Some(update) = &ready.quiet_update {
                update
            } else {
                *pending = Some(ready);
                return Ok(status);
            };
            #[cfg(not(windows))]
            let update = &ready.update;
            let update = update.clone().restart_after_install(restart);
            let (ready, result) = tauri::async_runtime::spawn_blocking(move || {
                let result = update.install(ready.bytes.as_deref().expect("downloaded update"));
                (ready, result)
            })
            .await
            .map_err(|error| error.to_string())?;
            if let Err(error) = result {
                *pending = Some(ready);
                return Err(format!("Could not install the update. {error}"));
            }
            if restart {
                app.restart();
            }
        } else if restart {
            return Err("Check for updates again to download the latest release.".into());
        }
        return Ok(status);
    }

    let mut pending = state.0.lock().await;
    if matches!(action, UpdateAction::Check) || pending.is_none() {
        let update = check_update(&app, false).await?;
        let same_download = pending
            .as_ref()
            .zip(update.as_ref())
            .is_some_and(|(old, new)| old.bytes.is_some() && old.matches(new));
        if !same_download {
            *pending = update.map(|update| PendingUpdate {
                update,
                bytes: None,
                #[cfg(windows)]
                quiet_update: None,
            });
        }
    }
    if let Some(pending) = pending.as_mut() {
        status.tag = Some(format!("v{}", pending.update.version));
        #[cfg(windows)]
        if matches!(action, UpdateAction::DownloadAutomatically) && pending.quiet_update.is_none() {
            // The plugin fixes installer arguments at check time. Keep the passive
            // update for manual restarts and use /S only on automatic quit.
            pending.quiet_update = check_update(&app, true).await?;
            if !pending
                .quiet_update
                .as_ref()
                .is_some_and(|update| pending.matches(update))
            {
                pending.quiet_update = None;
                return Err("The available update changed. Check for updates again.".into());
            }
        }
        if matches!(
            action,
            UpdateAction::Download | UpdateAction::DownloadAutomatically
        ) && pending.bytes.is_none()
        {
            let mut update = pending.update.clone();
            update.timeout = Some(Duration::from_secs(300));
            pending.bytes = Some(
                crate::offline::online(update.download(|_, _| {}, || {}))
                    .await?
                    .map_err(|error| {
                        format!("Could not download and verify the update. {error}")
                    })?,
            );
        }
        status.downloaded = pending.bytes.is_some();
    }
    Ok(status)
}

async fn check_update(app: &tauri::AppHandle, quiet: bool) -> Result<Option<Update>, String> {
    let builder = app.updater_builder().timeout(Duration::from_secs(15));
    let builder = if quiet {
        builder.installer_arg("/S")
    } else {
        builder
    };
    let updater = builder.build().map_err(|error| error.to_string())?;
    crate::offline::online(updater.check())
        .await?
        .map_err(|error| format!("Could not check for updates. {error}"))
}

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
    crate::offline::online(release_check(&app)).await?
}

async fn release_check(app: &tauri::AppHandle) -> Result<Option<String>, String> {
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
