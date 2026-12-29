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
    manual: bool,
}

#[tauri::command]
pub async fn app_update(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    state: State<'_, AppUpdates>,
    action: UpdateAction,
) -> Result<UpdateStatus, String> {
    use tauri::utils::{config::BundleType, platform::bundle_type};

    #[cfg(windows)]
    let portable = crate::capture::portable_profile().is_some();
    #[cfg(not(windows))]
    let portable = false;

    let supported_package = if portable {
        #[cfg(windows)]
        {
            cfg!(target_arch = "x86_64")
                && tauri::process::current_binary(&app.env())
                    .is_ok_and(|path| !is_scoop_managed(&path))
        }
        #[cfg(not(windows))]
        false
    } else {
        match bundle_type() {
            #[cfg(target_os = "linux")]
            Some(BundleType::AppImage) => app.env().appimage.is_some(),
            #[cfg(target_os = "macos")]
            Some(BundleType::App) => true,
            #[cfg(windows)]
            Some(BundleType::Nsis) => true,
            _ => false,
        }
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
        manual: false,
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
            let update = ready.update.clone().restart_after_install(restart);
            #[cfg(windows)]
            let app_env = app.env();
            let (ready, result) = tauri::async_runtime::spawn_blocking(move || {
                let bytes = ready.bytes.as_deref().expect("downloaded update");
                #[cfg(windows)]
                if portable {
                    let result = tauri::process::current_binary(&app_env)
                        .and_then(|path| replace_portable_executable(&path, bytes))
                        .map_err(|error| error.to_string());
                    return (ready, result);
                }
                let result = update.install(bytes).map_err(|error| error.to_string());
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
        let update = match check_update(&app, portable).await? {
            Ok(update) => update,
            Err(
                tauri_plugin_updater::Error::TargetNotFound(_)
                | tauri_plugin_updater::Error::TargetsNotFound(_)
                | tauri_plugin_updater::Error::ReleaseNotFound,
            ) if matches!(action, UpdateAction::Check) => {
                *pending = None;
                status.tag = check_app_update(app).await?;
                status.manual = true;
                return Ok(status);
            }
            Err(error) => return Err(format!("Could not check for updates. {error}")),
        };
        let same_download = pending
            .as_ref()
            .zip(update.as_ref())
            .is_some_and(|(old, new)| old.bytes.is_some() && old.matches(new));
        if !same_download {
            *pending = update.map(|update| PendingUpdate {
                update,
                bytes: None,
            });
        }
    }
    if let Some(pending) = pending.as_mut() {
        status.tag = Some(format!("v{}", pending.update.version));
        if matches!(
            action,
            UpdateAction::Download | UpdateAction::DownloadAutomatically
        ) && pending.bytes.is_none()
        {
            let mut update = pending.update.clone();
            update.timeout = Some(Duration::from_secs(300));
            let bytes = crate::offline::online(update.download(|_, _| {}, || {}))
                .await?
                .map_err(|error| format!("Could not download and verify the update. {error}"))?;
            #[cfg(windows)]
            if portable != is_portable_signature(&update.signature) {
                return Err("Could not download and verify the update. The signature identifies a different package.".into());
            }
            pending.bytes = Some(bytes);
        }
        status.downloaded = pending.bytes.is_some();
    }
    Ok(status)
}

async fn check_update(
    app: &tauri::AppHandle,
    portable: bool,
) -> Result<tauri_plugin_updater::Result<Option<Update>>, String> {
    let builder = app.updater_builder().timeout(Duration::from_secs(15));
    let builder = if portable {
        builder.target("windows-x86_64-portable")
    } else {
        builder
    };
    let updater = builder.build().map_err(|error| error.to_string())?;
    Ok(crate::offline::online(updater.check()).await?)
}

#[cfg(windows)]
fn is_scoop_managed(executable: &std::path::Path) -> bool {
    executable.parent().is_some_and(|directory| {
        (directory.join("scoop-install.json").is_file()
            && directory.join("scoop-manifest.json").is_file())
            || (directory.join("install.json").is_file()
                && directory.join("manifest.json").is_file())
    })
}

#[cfg(windows)]
fn is_portable_signature(signature: &str) -> bool {
    use base64::{engine::general_purpose::STANDARD, Engine};

    STANDARD
        .decode(signature.trim())
        .ok()
        .and_then(|decoded| String::from_utf8(decoded).ok())
        .is_some_and(|decoded| {
            decoded
                .lines()
                .nth(2)
                .and_then(|line| line.strip_prefix("trusted comment: "))
                .is_some_and(|comment| {
                    comment
                        .split('\t')
                        .any(|field| field == "file:Lode-portable.exe")
                })
        })
}

#[cfg(windows)]
fn replace_portable_executable(executable: &std::path::Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::{fs, io, io::Write};

    let directory = executable.parent().ok_or_else(|| {
        io::Error::new(io::ErrorKind::InvalidInput, "missing executable directory")
    })?;
    let mut staged = tempfile::NamedTempFile::new_in(directory)?;
    staged.write_all(bytes)?;
    staged.as_file().sync_all()?;

    // Windows lets us rename the running image. Keep one previous image beside it
    // so a failed install can be rolled back without touching the portable profile.
    let backup = executable.with_extension("exe.lode-previous");
    fs::rename(executable, &backup)?;
    if let Err(error) = staged.persist_noclobber(executable) {
        // Do not overwrite a runnable image if another process placed one here.
        if !executable.exists() {
            fs::rename(&backup, executable)?;
        }
        return Err(error.error);
    }
    Ok(())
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

    #[cfg(windows)]
    #[test]
    fn portable_updates_replace_only_the_executable_and_keep_the_previous_version() {
        use std::fs;

        let folder = tempfile::tempdir().unwrap();
        let executable = folder.path().join("My renamed portable.exe");
        let backup = executable.with_extension("exe.lode-previous");
        let data = folder.path().join("Lode-data");
        fs::create_dir(&data).unwrap();
        let preferences = data.join("preferences.json");
        fs::write(&preferences, b"user preferences").unwrap();
        fs::write(&executable, b"first executable").unwrap();

        replace_portable_executable(&executable, b"second executable").unwrap();
        assert_eq!(fs::read(&backup).unwrap(), b"first executable");
        replace_portable_executable(&executable, b"third executable").unwrap();
        assert_eq!(fs::read(&backup).unwrap(), b"second executable");
        assert_eq!(fs::read(&executable).unwrap(), b"third executable");
        assert_eq!(fs::read(&preferences).unwrap(), b"user preferences");
    }

    #[cfg(windows)]
    #[test]
    fn only_the_portable_package_has_the_portable_signature_marker() {
        use base64::{engine::general_purpose::STANDARD, Engine};

        let signature = |name| {
            STANDARD.encode(format!(
            "untrusted comment: signature\nABCD\ntrusted comment: timestamp:123\tfile:{name}\tversion:1.6.2\nABCD"
        ))
        };
        assert!(is_portable_signature(&signature("Lode-portable.exe")));
        assert!(!is_portable_signature(&signature(
            "Lode_1.6.2_x64-setup.exe"
        )));
        assert!(!is_portable_signature("invalid"));
    }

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
