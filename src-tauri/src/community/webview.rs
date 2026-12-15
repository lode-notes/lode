use super::*;
use tauri::Webview;

#[tauri::command]
pub fn community_activate_webview(
    app: AppHandle,
    webview: Webview,
    state: State<'_, Community>,
    id: String,
    sha256: String,
    token: String,
    project: Option<String>,
    grants: Option<Vec<Permission>>,
) -> Result<()> {
    if !slug(&token, 48) {
        return Err("Invalid WebView activation token.".into());
    }
    let root = root(&app)?;
    let window = webview.window();
    let source = {
        let _guard = state.store.lock().map_err(error)?;
        dependencies::recover(&root)?;
        let folder = plugin_folder(&root, &id)?;
        let release = selection(&folder)?
            .ok_or("Plugin is not installed.")?
            .active;
        if release.sha256 != sha256
            || !state.is_enabled(release.official())
            || catalog::blocked(&root, &release)
        {
            return Err("This plugin release is not active or is blocked.".into());
        }
        let bundle = load_bundle(&folder, &release)?;
        if bundle.manifest.id != id
            || !bundle.manifest.runs_here()
            || !bundle
                .manifest
                .permissions
                .contains(&Permission::TrustedApp)
        {
            return Err("This plugin cannot run in this window.".into());
        }
        let source = bundle
            .webview
            .ok_or("This plugin has no trusted WebView entry point.")?;
        #[cfg(mobile)]
        if project.is_some() && bundle.manifest.api_version < 11 {
            return Err("This activation does not use mobile platform capabilities.".into());
        }
        #[cfg(desktop)]
        if bundle.manifest.api_version >= 7 {
            if let Some(project) = project.as_deref() {
                let project = mounts::scoped_project(&app, Path::new(project))?;
                let project_stamp = mounts::project_stamp(&project)?;
                state.mounts.start(
                    window.label(),
                    token.clone(),
                    mounts::Identity {
                        id: id.clone(),
                        sha256: sha256.clone(),
                        project,
                        project_stamp,
                        plugin_name: bundle.manifest.name.clone(),
                    },
                )?;
            }
        }
        if let (true, Some(project), Some(grants)) = (
            bundle.manifest.api_version >= 11,
            project.as_deref(),
            grants,
        ) {
            if !grants.is_empty() {
                if let Err(problem) = state.platform.start(
                    &app,
                    window.label(),
                    &token,
                    bundle.manifest,
                    sha256,
                    project,
                    grants,
                ) {
                    #[cfg(desktop)]
                    state.mounts.stop(window.label(), &token);
                    return Err(problem);
                }
            }
        }
        source
    };
    let event = serde_json::to_string(&format!("lode:trusted-plugin:{token}")).map_err(error)?;
    let result = webview
        .eval(format!(
            r#"window.dispatchEvent(new CustomEvent({event}, {{ detail: (lodeCodeMirror) => {{
          {source}
          return LodeWebviewPlugin;
        }} }}));"#
        ))
        .map_err(error);
    if result.is_err() {
        state.platform.stop(window.label(), &token);
        #[cfg(desktop)]
        state.mounts.stop(window.label(), &token);
    }
    result
}
