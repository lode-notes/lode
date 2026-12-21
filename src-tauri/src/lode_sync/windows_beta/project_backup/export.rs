use super::*;
use crate::lode_sync::windows_beta::attachment::Blob;
use serde::de::DeserializeOwned;
use std::{
    future::{poll_fn, Future},
    path::PathBuf,
    sync::{Arc, LazyLock, Mutex},
    task::{Poll, Waker},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};

const PAUSED: &str = "Project ZIP download paused.";
const RENEW_AFTER: Duration = Duration::from_secs(15 * 60);
static JOBS: LazyLock<Mutex<HashMap<Uuid, Arc<Mutex<Running>>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

#[derive(Clone, Copy, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    running: bool,
    resumable: bool,
    cancellable: bool,
    saving: bool,
    files: usize,
    total_files: usize,
    bytes: usize,
}

#[derive(Default)]
struct Running {
    progress: Progress,
    paused: bool,
    wake: Option<Waker>,
}

pub(in crate::lode_sync::windows_beta) struct Job {
    project: Uuid,
    running: Arc<Mutex<Running>>,
}

impl Job {
    pub(in crate::lode_sync::windows_beta) fn new(project: Uuid) -> Result<Self> {
        let mut jobs = JOBS.lock().unwrap();
        if jobs.contains_key(&project) {
            return Err("A ZIP download for this project is already running.".into());
        }
        let running = Arc::new(Mutex::new(Running::default()));
        running.lock().unwrap().progress.running = true;
        jobs.insert(project, running.clone());
        Ok(Self { project, running })
    }

    async fn wait<T>(&self, request: impl Future<Output = Result<T>>) -> Result<T> {
        let mut request = std::pin::pin!(request);
        let result = poll_fn(|cx| {
            {
                let mut running = self.running.lock().unwrap();
                if running.paused {
                    return Poll::Ready(Err(PAUSED.into()));
                }
                running.wake = Some(cx.waker().clone());
            }
            request.as_mut().poll(cx)
        })
        .await;
        self.running.lock().unwrap().wake = None;
        result
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        JOBS.lock().unwrap().remove(&self.project);
    }
}

fn running(project: Uuid) -> Option<Arc<Mutex<Running>>> {
    JOBS.lock().unwrap().get(&project).cloned()
}

pub(in crate::lode_sync::windows_beta) fn cancel(project: Uuid) -> Value {
    let Some(running) = running(project) else {
        return json!(false);
    };
    let wake = {
        let mut running = running.lock().unwrap();
        if !running.progress.cancellable {
            return json!(false);
        }
        running.progress.cancellable = false;
        running.paused = true;
        running.wake.take()
    };
    if let Some(wake) = wake {
        wake.wake();
    }
    json!(true)
}

pub(in crate::lode_sync::windows_beta) async fn status(
    app: &AppHandle,
    api: &Api,
    project: Uuid,
) -> Result<Value> {
    if let Some(running) = running(project) {
        return Ok(json!(running.lock().unwrap().progress));
    }
    let user = STATE
        .lock()
        .await
        .session
        .as_ref()
        .map(|session| session.id);
    let resumable = match user {
        Some(user) => checkpoint(app, api, user, project)?
            .join("manifest.json")
            .is_file(),
        None => false,
    };
    Ok(json!(Progress {
        resumable,
        ..Progress::default()
    }))
}

pub(in crate::lode_sync::windows_beta) async fn session(
    api: &Api,
    target: &credentials::Target,
) -> Result<Session> {
    let mut state = STATE.lock().await;
    if !state.restore(api, target).await? {
        return Err("Sign in to Lode Sync to download this project.".into());
    }
    Ok(state.session.as_ref().expect("restored session").clone())
}

fn checkpoint(app: &AppHandle, api: &Api, user: Uuid, project: Uuid) -> Result<PathBuf> {
    let origin = super::super::record::digest(api.url.as_str().as_bytes());
    let origin = origin
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    Ok(app
        .path()
        .app_cache_dir()
        .map_err(file_error)?
        .join("sync-exports")
        .join(origin)
        .join(user.to_string())
        .join(project.to_string()))
}

fn cached<T: DeserializeOwned>(path: &Path) -> Result<Option<T>> {
    match fs::File::open(path) {
        Ok(file) => serde_json::from_reader(std::io::BufReader::new(file))
            .map(Some)
            .map_err(|_| INVALID.into()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(file_error(error)),
    }
}

fn store(path: &Path, write: impl FnOnce(&mut fs::File) -> Result<()>) -> Result<()> {
    let mut temp = tempfile::NamedTempFile::new_in(path.parent().expect("checkpoint directory"))
        .map_err(file_error)?;
    write(temp.as_file_mut())?;
    temp.as_file().sync_all().map_err(file_error)?;
    temp.persist(path).map_err(file_error)?;
    Ok(())
}

// The checkpoint contains server ciphertext and snapshot metadata only. A resumed
// run replays validated cached pages to rebuild the ZIP and its path layout.
pub(in crate::lode_sync::windows_beta) struct Export<'a> {
    api: &'a Api,
    transfer: Api,
    target: &'a credentials::Target,
    session: Session,
    job: Job,
    dir: PathBuf,
    manifest: Manifest,
    renew_at: Instant,
}

impl<'a> Export<'a> {
    pub(in crate::lode_sync::windows_beta) async fn open(
        app: &AppHandle,
        api: &'a Api,
        target: &'a credentials::Target,
        session: Session,
        job: Job,
    ) -> Result<Self> {
        let dir = checkpoint(app, api, session.id, job.project)?;
        Self::open_in(dir, api, target, session, job).await
    }

    pub(super) async fn open_in(
        dir: PathBuf,
        api: &'a Api,
        target: &'a credentials::Target,
        session: Session,
        job: Job,
    ) -> Result<Self> {
        let path = dir.join("manifest.json");
        // Pages and attachments can be several MiB. The short RPC timeout is
        // still used for lease and session operations.
        let transfer = Api {
            url: api.url.clone(),
            key: api.key.clone(),
            client: Api::client(Duration::from_secs(180))
                .map_err(|_| "Could not start the Lode Sync download.")?,
        };
        let now = Instant::now();
        let project = job.project;
        job.running.lock().unwrap().progress.cancellable = true;
        let (manifest, renew_at) = match cached(&path) {
            Ok(Some(manifest)) => (manifest, now),
            Ok(None) => {
                fs::create_dir_all(&dir).map_err(file_error)?;
                // Keep the begin response so a pause during capture can still
                // resume that same snapshot.
                let manifest: Manifest = api
                    .post(
                        "rest/v1/rpc/lode_sync_begin_project_export",
                        Some(&session.access),
                        json!({ "p_project_id": project }),
                    )
                    .await
                    .map_err(request_error)?;
                if let Err(error) = store(&path, |file| {
                    serde_json::to_writer(file, &manifest).map_err(file_error)
                }) {
                    end(api, &session, project, manifest.id).await;
                    return Err(error);
                }
                (manifest, now + RENEW_AFTER)
            }
            Err(error) => {
                if error == INVALID {
                    fs::remove_dir_all(&dir).map_err(file_error)?;
                }
                return Err(error);
            }
        };
        {
            let mut running = job.running.lock().unwrap();
            running.progress.resumable = true;
            running.progress.total_files = manifest
                .counts
                .notes
                .saturating_add(manifest.counts.attachments);
        }
        Ok(Self {
            api,
            transfer,
            target,
            session,
            job,
            dir,
            manifest,
            renew_at,
        })
    }

    pub(super) fn matches(&self, manifest: &Manifest) -> bool {
        &self.manifest == manifest
    }

    pub(super) fn check(&self) -> Result<()> {
        if self.job.running.lock().unwrap().paused {
            return Err(PAUSED.into());
        }
        Ok(())
    }

    pub(super) fn progress(&self, counts: &Counts, bytes: usize) {
        let mut running = self.job.running.lock().unwrap();
        running.progress.files = counts.notes + counts.attachments;
        running.progress.bytes = bytes;
    }

    async fn authorize(&mut self) -> Result<()> {
        self.check()?;
        let now = Instant::now();
        if self.session.expires_at.saturating_duration_since(now) <= Duration::from_secs(60) {
            // Complete refresh-token rotation before honoring a pause.
            let restored = session(self.api, self.target).await?;
            if restored.id != self.session.id {
                return Err("Sign back in to the original Lode Sync account to resume.".into());
            }
            self.session = restored;
        }
        if now >= self.renew_at {
            self.job
                .wait(async {
                    self.api.post::<Value>(
                    "rest/v1/rpc/lode_sync_renew_project_export",
                    Some(&self.session.access),
                    json!({ "p_project_id": self.job.project, "p_backup_id": self.manifest.id }),
                ).await.map_err(request_error)
                })
                .await?;
            self.renew_at = now + RENEW_AFTER;
        }
        Ok(())
    }

    pub(super) async fn page(&mut self, after: Option<Uuid>) -> Result<Page> {
        self.check()?;
        let name = after.map_or_else(|| "first".to_owned(), |id| id.to_string());
        let path = self
            .dir
            .join(format!("{}-page-{name}.json", self.manifest.id));
        if let Some(page) = cached(&path)? {
            return Ok(page);
        }
        self.authorize().await?;
        let page = self
            .job
            .wait(read_page(
                &self.transfer,
                &self.session,
                self.job.project,
                self.manifest.id,
                after,
            ))
            .await?;
        store(&path, |file| {
            serde_json::to_writer(file, &page).map_err(file_error)
        })?;
        Ok(page)
    }

    pub(super) async fn attachment(
        &mut self,
        item: Uuid,
        metadata: &Metadata,
        blob: &Blob,
        key: &crypto::Key,
        bytes: usize,
    ) -> Result<zeroize::Zeroizing<Vec<u8>>> {
        let path = self.dir.join(format!("{}-blob-{item}", self.manifest.id));
        if let Ok(ciphertext) = fs::read(&path) {
            if let Ok(data) = blob.verify(key, &ciphertext) {
                return Ok(data);
            }
        }
        self.authorize().await?;
        let previous_bytes = bytes - metadata.plaintext_bytes as usize;
        let attachment_error = |error| format!("Could not include “{}”. {error}", metadata.path);
        let ciphertext = self
            .job
            .wait(async {
                blob.download_encrypted(&self.transfer, &self.session, |received| {
                    self.job.running.lock().unwrap().progress.bytes = previous_bytes + received;
                })
                .await
                .map_err(attachment_error)
            })
            .await?;
        let data = blob.verify(key, &ciphertext).map_err(attachment_error)?;
        store(&path, |file| {
            file.write_all(&ciphertext).map_err(file_error)
        })?;
        Ok(data)
    }

    pub(in crate::lode_sync::windows_beta) async fn build_zip(
        &mut self,
        key: &crypto::Key,
        file: fs::File,
    ) -> Result<Option<fs::File>> {
        let mut zip = Destination::Zip(ZipWriter::new(file));
        let result = async {
            self.authorize().await?;
            let session = self.session.clone();
            materialize(
                self.api,
                &session,
                key,
                self.job.project,
                self.manifest.id,
                &mut zip,
                Some(self),
            )
            .await?;
            let mut running = self.job.running.lock().unwrap();
            if running.paused {
                return Err(PAUSED.into());
            }
            running.progress.saving = true;
            running.progress.cancellable = false;
            Ok(())
        }
        .await;
        match result {
            Err(error) if error == PAUSED => return Ok(None),
            Err(error) if error == EXPIRED || error == INVALID => {
                if error == INVALID {
                    end(self.api, &self.session, self.job.project, self.manifest.id).await;
                }
                fs::remove_dir_all(&self.dir).map_err(file_error)?;
                return Err(error);
            }
            other => other?,
        }
        let Destination::Zip(zip) = zip else {
            unreachable!()
        };
        zip.finish().map(Some).map_err(file_error)
    }

    pub(in crate::lode_sync::windows_beta) async fn complete(&self) {
        let _ = fs::remove_dir_all(&self.dir);
        end(self.api, &self.session, self.job.project, self.manifest.id).await;
    }
}

async fn end(api: &Api, session: &Session, project: Uuid, backup: Uuid) {
    // Maintenance also releases a lease if the app quits or the network drops.
    let _ = api
        .post::<Value>(
            "rest/v1/rpc/lode_sync_end_project_export",
            Some(&session.access),
            json!({ "p_project_id": project, "p_backup_id": backup }),
        )
        .await;
}

#[cfg(test)]
#[test]
fn cancel_wakes_an_in_flight_download() {
    tauri::async_runtime::block_on(async {
        let job = Job::new(Uuid::new_v4()).unwrap();
        job.running.lock().unwrap().progress.cancellable = true;
        let result = job
            .wait(async {
                assert_eq!(cancel(job.project), json!(true));
                std::future::pending::<Result<()>>().await
            })
            .await;
        assert_eq!(result.unwrap_err(), PAUSED);
        assert_eq!(cancel(job.project), json!(false));
    });
}
