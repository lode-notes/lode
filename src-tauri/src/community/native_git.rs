use super::native_helpers::{official_session, run, Helper};
use super::*;
use serde_json::Value;
use std::time::Duration;
use tauri::WebviewWindow;

static GIT_OPERATION: Mutex<()> = Mutex::new(());
const READ: &[Permission] = &[Permission::Read, Permission::AttachmentRead];
const WRITE: &[Permission] = &[
    Permission::Write,
    Permission::Modify,
    Permission::AttachmentWrite,
    Permission::FolderWrite,
];

fn authorize(action: &Value, grants: &[Permission]) -> Result<()> {
    let write = match action.get("kind").and_then(Value::as_str) {
        Some("status" | "history" | "commitFiles" | "diff" | "conflict" | "syncTarget" | "remoteBranches" | "reviewBranches" | "recoveredRefs") => false,
        Some("init" | "stage" | "unstage" | "commit" | "autoCommit" | "resolveConflict" | "commitMerge" | "sync" | "scheduleTarget" | "scheduledSync" | "connectUpstream" | "publishPreview" | "publish" | "firstPublishPreview" | "firstPublish" | "mergeReviewed") => true,
        _ => return Err("Unsupported Project Git action.".into()),
    };
    if !READ.iter().all(|grant| grants.contains(grant)) {
        return Err("Allow reading project notes and attachments before using Project Git.".into());
    }
    if write && !WRITE.iter().all(|grant| grants.contains(grant)) {
        return Err("Allow project changes before using Git write operations.".into());
    }
    let resolution = action.get("kind").and_then(Value::as_str) == Some("resolveConflict");
    // JSON escaping can use up to six bytes per byte of a 512 KiB Markdown result.
    let limit = if resolution { 6 * 512 * 1024 + 128 * 1024 } else { 128 * 1024 };
    if action.get("root").is_some() || serde_json::to_vec(action).map_err(error)?.len() > limit {
        return Err("Invalid Project Git request.".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn community_native_git(
    window: WebviewWindow,
    token: String,
    action: Value,
) -> Result<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let identity = official_session(&window, &token, PROJECT_GIT_PLUGIN)?;
        authorize(&action, &identity.project_grants)?;
        let _operation = GIT_OPERATION
            .try_lock()
            .map_err(|_| "Another Lode Git operation is in progress.")?;
        #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
        if matches!(action.get("kind").and_then(Value::as_str), Some("scheduleTarget" | "scheduledSync" | "publishPreview" | "publish" | "firstPublishPreview" | "firstPublish" | "mergeReviewed"))
            && crate::lode_sync::has_project_binding(&window, &identity.project)?
        {
            let message = "This project is linked to Lode Sync. Use a separate project for scheduled Git sync.";
            return if action.get("kind").and_then(Value::as_str) == Some("scheduledSync") {
                Ok(serde_json::json!({ "status": "paused", "message": message }))
            } else {
                Err(message.into())
            };
        }
        if matches!(action.get("kind").and_then(Value::as_str), Some("sync" | "scheduledSync" | "publishPreview" | "publish" | "firstPublishPreview" | "firstPublish" | "mergeReviewed"))
            && crate::offline::enabled()
        {
            return Err(crate::offline::PAUSED.into());
        }
        run(
            window.app_handle(),
            &identity,
            Helper {
                executable: "lode-project-git",
                name: "Project Git",
                timeout: Duration::from_secs(300),
                response_limit: 32 * 1024 * 1024,
            },
            &identity.project,
            &action,
        )
    })
    .await
    .map_err(error)?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn git_requests_require_project_grants_and_never_accept_a_root() {
        assert!(authorize(&json!({"kind": "status"}), &[]).is_err());
        assert!(authorize(&json!({"kind": "diff"}), READ).is_ok());
        assert!(authorize(&json!({"kind": "conflict"}), READ).is_ok());
        assert!(authorize(&json!({"kind": "commit"}), READ).is_err());
        assert!(authorize(&json!({"kind": "autoCommit"}), READ).is_err());
        assert!(authorize(&json!({"kind": "resolveConflict"}), READ).is_err());
        assert!(authorize(&json!({"kind": "commitMerge"}), READ).is_err());
        let grants = [READ, WRITE].concat();
        assert!(authorize(&json!({"kind": "sync"}), &grants).is_ok());
        assert!(authorize(&json!({"kind": "autoCommit"}), &grants).is_ok());
        assert!(authorize(&json!({"kind": "resolveConflict"}), &grants).is_ok());
        assert!(authorize(&json!({"kind": "commitMerge"}), &grants).is_ok());
        assert!(authorize(&json!({"kind": "scheduleTarget"}), READ).is_err());
        assert!(authorize(&json!({"kind": "scheduledSync"}), READ).is_err());
        assert!(authorize(&json!({"kind": "scheduledSync"}), &grants).is_ok());
        for kind in ["publishPreview", "publish", "firstPublishPreview", "firstPublish", "connectUpstream"] {
            assert!(authorize(&json!({ "kind": kind }), READ).is_err());
            assert!(authorize(&json!({ "kind": kind }), &grants).is_ok());
        }
        assert!(authorize(&json!({ "kind": "reviewBranches" }), READ).is_ok());
        assert!(authorize(&json!({"kind": "sync", "root": "other"}), &grants).is_err());
        assert!(authorize(&json!({"kind": "command"}), &grants).is_err());
    }
}
