//! Android can deliver queued writes without starting the editor or its webview.
use super::*;
use jni::{objects::JObject, sys::jboolean, JNIEnv};
use std::time::{Duration, Instant};

fn has_work(target: &credentials::Target) -> Result<bool> {
    let Some(user) = credentials::identity(target)? else {
        return Ok(false);
    };
    let account = target.account_dir(user.id)?;
    for project in Store::projects(&account).map_err(local_error)? {
        if Store::has_pending_writes(&account, project).map_err(local_error)? {
            return Ok(true);
        }
    }
    Ok(false)
}

async fn run(api: &Api, target: &credentials::Target) -> bool {
    let deadline = Instant::now() + Duration::from_secs(40);
    for _ in 0..4 {
        if !target.active().unwrap_or(false) {
            return true;
        }
        match has_work(target) {
            Ok(false) => return false,
            Err(_) => return true,
            Ok(true) => {}
        }
        let mut round = Box::pin(tick(api, target));
        let round = loop {
            if Instant::now() >= deadline || !target.active().unwrap_or(false) {
                return true;
            }
            if let Ok(result) = tokio::time::timeout(Duration::from_millis(500), &mut round).await {
                break result;
            }
        };
        match round {
            Ok(round) if round.retry => return true,
            Ok(round) if round.issue.is_some() => return false, // Foreground shows errors that need review.
            Ok(round) if !round.changed && !round.more => break,
            Ok(_) => {}
            Err(_) => return true,
        }
    }
    has_work(target).unwrap_or(true)
}

#[no_mangle]
pub extern "system" fn Java_app_lode_mobile_SyncRun_runNative(
    env: JNIEnv<'_>,
    task: JObject<'_>,
) -> jboolean {
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let Some(api) = configured() else {
            return false;
        };
        let Ok(target) = credentials::job_target(&env, &task, &api.url) else {
            return true;
        };
        async_runtime::block_on(run(api, &target))
    }))
    .unwrap_or(true) as jboolean
}
