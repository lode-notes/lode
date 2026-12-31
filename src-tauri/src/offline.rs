use std::{
    future::{poll_fn, Future},
    io,
    path::PathBuf,
    sync::{LazyLock, Mutex},
    task::Poll,
};

use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::watch;

pub(crate) const PAUSED: &str = "Network activity is paused in Offline mode.";
static OFFLINE: LazyLock<watch::Sender<bool>> = LazyLock::new(|| watch::Sender::new(!cfg!(test)));
static SAVE: Mutex<()> = Mutex::new(());

fn marker(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("online-enabled"))
}

pub(crate) fn initialize(app: &AppHandle) {
    // Older profiles used an `offline` marker. Its absence was never an opt-in.
    OFFLINE.send_replace(!marker(app).is_ok_and(|path| path.is_file()));
}

pub(crate) fn enabled() -> bool {
    *OFFLINE.borrow()
}

// Watch versions so a request is cancelled even if Offline mode is switched
// back off before that request is polled again.
pub(crate) async fn online<F: Future>(operation: F) -> Result<F::Output, &'static str> {
    while_online(OFFLINE.subscribe(), operation).await
}

async fn while_online<F: Future>(
    mut offline: watch::Receiver<bool>,
    operation: F,
) -> Result<F::Output, &'static str> {
    if *offline.borrow() {
        return Err(PAUSED);
    }
    let mut changed = std::pin::pin!(offline.changed());
    let mut operation = std::pin::pin!(operation);
    poll_fn(|cx| {
        if changed.as_mut().poll(cx).is_ready() {
            return Poll::Ready(Err(PAUSED));
        }
        operation.as_mut().poll(cx).map(Ok)
    })
    .await
}

#[tauri::command]
pub(crate) fn offline_mode(app: AppHandle, enabled: Option<bool>) -> Result<bool, String> {
    let _save = SAVE.lock().map_err(|error| error.to_string())?;
    if let Some(next) = enabled.filter(|next| *next != self::enabled()) {
        let path = marker(&app)?;
        let result = if !next {
            std::fs::create_dir_all(path.parent().expect("offline marker has a parent"))
                .and_then(|()| std::fs::File::create(path).map(drop))
        } else {
            match std::fs::remove_file(path) {
                Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
                result => result,
            }
        };
        result.map_err(|error| error.to_string())?;
        OFFLINE.send_replace(next);
        let _ = app.emit("offline-mode-changed", next);
    }
    Ok(self::enabled())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        future::pending,
        task::{Context, Waker},
    };

    #[test]
    fn offline_mode_blocks_and_cancels_requests() {
        let (offline, state) = watch::channel(true);
        let mut context = Context::from_waker(Waker::noop());
        let mut blocked = std::pin::pin!(while_online(state.clone(), async {
            panic!("started offline")
        }));
        assert!(matches!(
            blocked.as_mut().poll(&mut context),
            Poll::Ready(Err(PAUSED))
        ));

        offline.send_replace(false);
        let mut in_flight = std::pin::pin!(while_online(offline.subscribe(), pending::<()>()));
        assert!(in_flight.as_mut().poll(&mut context).is_pending());
        offline.send_replace(true);
        offline.send_replace(false);
        assert_eq!(
            in_flight.as_mut().poll(&mut context),
            Poll::Ready(Err(PAUSED))
        );

        let mut resumed = std::pin::pin!(while_online(offline.subscribe(), async { 42 }));
        assert_eq!(resumed.as_mut().poll(&mut context), Poll::Ready(Ok(42)));
    }
}
