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
    project_grants: Option<Vec<Permission>>,
    official_ai_ui: Option<bool>,
) -> Result<()> {
    #[cfg(mobile)]
    let _ = project_grants;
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
        if official_ai_ui.unwrap_or(false)
            && !ai_ui_allowed(&bundle.manifest, release.official(), project.as_deref())
        {
            return Err("Lode AI’s interface must come from the active official package.".into());
        }
        let source = bundle
            .webview
            .ok_or("This plugin has no trusted WebView entry point.")?;
        #[cfg(desktop)]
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
                    project_grants: project_grants.unwrap_or_default().into_iter()
                        .filter(|permission| bundle.manifest.permissions.contains(permission))
                        .collect(),
                },
            )?;
        }
        if let (Some(project), Some(grants)) = (project.as_deref(), grants) {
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

fn ai_ui_allowed(manifest: &Manifest, official: bool, project: Option<&str>) -> bool {
    manifest.runs_here()
        && official
        && project.is_none()
        && manifest.id == "lode-tools.ai"
        && manifest.permissions.contains(&Permission::AskAi)
        && manifest.permissions.contains(&Permission::TrustedApp)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_ai_interface_requires_official_provenance_and_both_capabilities() {
        let mut manifest: Manifest = serde_json::from_value(json!({
            "id": "lode-tools.ai", "name": "Lode AI", "author": "Lode", "description": "AI fixture",
            "version": "0.2.0", "apiVersion": 15, "platforms": ["desktop", "mobile"],
            "permissions": ["ai:ask", "app:trusted"]
        }))
        .unwrap();
        manifest.validate().unwrap();
        assert!(ai_ui_allowed(&manifest, true, None));
        assert!(!ai_ui_allowed(&manifest, false, None));
        assert!(!ai_ui_allowed(&manifest, true, Some("project")));
        manifest.permissions = vec![Permission::AskAi];
        assert!(!ai_ui_allowed(&manifest, true, None));
        manifest.permissions.push(Permission::TrustedApp);
        manifest.id = "example.ai".into();
        assert!(!ai_ui_allowed(&manifest, true, None));
    }
}
