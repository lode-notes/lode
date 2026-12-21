use super::{existing_folder_catalog, local, record, worker, Api, Entry, Kind, Result, Session};
use crate::lode_sync::windows_beta::{attachment, crypto, pull};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashSet},
    io::{self, ErrorKind},
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use tauri::async_runtime::Mutex;
use uuid::Uuid;

const EXPIRED: &str = "This connection preview is out of date. Preview the connection again.";
const LIFETIME: Duration = Duration::from_secs(600);
static PREVIEWS: Mutex<BTreeMap<PathBuf, Preview>> = Mutex::const_new(BTreeMap::new());

struct Preview {
    id: Uuid,
    account: Uuid,
    project: Uuid,
    at: Instant,
    watermark: u64,
    folder: worker::vault::Identity,
    cloud: CloudFiles,
    results: Vec<Comparison>,
}

#[derive(Default)]
struct CloudFiles {
    notes: Vec<(String, [u8; 32])>,
    directories: HashSet<String>,
    attachments: usize,
}

impl CloudFiles {
    fn collect(&mut self, project: Uuid, row: Value, key: &crypto::Key) -> io::Result<()> {
        let item: Uuid = serde_json::from_value(row["item_id"].clone())?;
        if row["kind"] == "attachment" {
            let attachment = attachment::Metadata::from_row(project, item, &row, key)
                .map_err(io::Error::other)?;
            if attachment.is_some_and(|(metadata, _)| {
                record::legacy_path_ok(&metadata.path)
                    && attachment::has_supported_extension(&metadata.path)
            }) {
                self.attachments += 1;
            }
        } else {
            let kind = serde_json::from_value(row["kind"].clone())?;
            if let Some(record) = record::Record::from_row(project, item, kind, &row, key)? {
                for (index, _) in record.path.match_indices('/') {
                    self.directories
                        .insert(worker::folded(&record.path[..index]));
                }
                if let Some(text) = record.text {
                    self.notes
                        .push((record.path, record::digest(text.as_bytes())));
                } else {
                    self.directories.insert(worker::folded(&record.path));
                }
            }
        }
        Ok(())
    }

    fn compare(&self, root: &Path, entries: &[Entry]) -> Vec<Comparison> {
        let mut local_paths = BTreeMap::<_, Vec<_>>::new();
        for entry in entries {
            local_paths
                .entry(worker::folded(&entry.path))
                .or_default()
                .push(entry);
        }
        let mut cloud_paths = BTreeMap::<_, usize>::new();
        for (path, _) in &self.notes {
            *cloud_paths.entry(worker::folded(path)).or_default() += 1;
        }
        self.notes
            .iter()
            .map(|(path, hash)| {
                let folded = worker::folded(path);
                if cloud_paths[&folded] > 1
                    || self.directories.contains(&folded)
                    || !record::path_ok(path, record::FileKind::Note)
                    || worker::blocked_parent(root, path)
                    || local_paths
                        .get(&folded)
                        .is_some_and(|entries| entries.len() != 1 || entries[0].kind != Kind::Note)
                {
                    return Comparison::Review;
                }
                match worker::local_note_digest(root, path) {
                    Ok(local) if local == *hash => Comparison::Match,
                    Err(error)
                        if error.kind() == ErrorKind::NotFound
                            && !local_paths.contains_key(&folded)
                            && root
                                .join(path)
                                .symlink_metadata()
                                .is_err_and(|error| error.kind() == ErrorKind::NotFound) =>
                    {
                        Comparison::Download
                    }
                    _ => Comparison::Review,
                }
            })
            .collect()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Comparison {
    Match,
    Download,
    Review,
}

pub(super) async fn clear() {
    PREVIEWS.lock().await.clear();
}

pub(super) async fn prepare(
    api: &Api,
    session: &Session,
    project: Uuid,
    root: PathBuf,
    path: PathBuf,
    key: &crypto::Key,
) -> Result<Value> {
    let mut cloud = CloudFiles::default();
    let watermark = pull::read_snapshot(api, session, project, |row| {
        cloud.collect(project, row, key)
    })
    .await
    .map_err(|error| error.to_string())?;
    if pull::snapshot_watermark(api, session, project)
        .await
        .map_err(|error| error.to_string())?
        != watermark
    {
        return Err("The cloud project changed during the preview. Try again.".into());
    }
    let account = session.id;
    let (preview, path) = local(move || {
        let folder = worker::vault::root_identity(&root).map_err(|error| error.to_string())?;
        let entries = existing_folder_catalog(&root, &path)?;
        let results = cloud.compare(&root, &entries);
        Ok((
            Preview {
                id: Uuid::new_v4(),
                project,
                account,
                watermark,
                folder,
                cloud,
                results,
                at: Instant::now(),
            },
            path,
        ))
    })
    .await?;
    let report = json!({
        "previewId": preview.id,
        "matches": preview.results.iter().filter(|&&result| result == Comparison::Match).count(),
        "downloads": preview.results.iter().filter(|&&result| result == Comparison::Download).count(),
        "needsReview": preview.results.iter().filter(|&&result| result == Comparison::Review).count(),
        "attachments": preview.cloud.attachments,
    });
    let mut previews = PREVIEWS.lock().await;
    previews.retain(|_, preview| preview.at.elapsed() < LIFETIME);
    previews.insert(path, preview);
    Ok(report)
}

pub(super) async fn confirm(
    api: &Api,
    session: &Session,
    project: Uuid,
    root: &Path,
    path: &Path,
    id: Uuid,
) -> Result<()> {
    let preview = {
        let mut previews = PREVIEWS.lock().await;
        previews
            .get(path)
            .filter(|preview| {
                preview.id == id
                    && preview.account == session.id
                    && preview.project == project
                    && preview.at.elapsed() < LIFETIME
            })
            .ok_or(EXPIRED)?;
        previews
            .remove(path)
            .expect("the preview was checked under this lock")
    };
    if pull::snapshot_watermark(api, session, project)
        .await
        .map_err(|error| error.to_string())?
        != preview.watermark
    {
        return Err(EXPIRED.into());
    }
    let root = root.to_owned();
    let path = path.to_owned();
    local(move || {
        if worker::vault::root_identity(&root).map_err(|error| error.to_string())? != preview.folder
            || preview
                .cloud
                .compare(&root, &existing_folder_catalog(&root, &path)?)
                != preview.results
        {
            return Err(EXPIRED.into());
        }
        Ok(())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn link_preview_compares_note_contents_without_writing_files() {
        let folder = tempfile::tempdir().unwrap();
        // Match project_paths when Windows TEMP uses a short path.
        let root = &dunce::canonicalize(folder.path()).unwrap();
        fs::write(root.join("Same.md"), "same text").unwrap();
        fs::write(root.join("Different.md"), "local text").unwrap();
        fs::write(root.join("Local.md"), "local only").unwrap();
        fs::write(root.join("Blocked"), "a file where a folder should go").unwrap();
        fs::create_dir(root.join("Directory.md")).unwrap();
        let names = [
            "Same.md",
            "Different.md",
            "New/Note.md",
            "Blocked/Note.md",
            "Directory.md",
            "same.MD",
        ];
        let notes = names
            .into_iter()
            .map(|path| {
                (
                    path.to_owned(),
                    record::digest(if path == "Same.md" {
                        b"same text"
                    } else {
                        b"cloud"
                    }),
                )
            })
            .collect::<Vec<_>>();
        let entries = super::super::scan(root).unwrap();
        let mut cloud = CloudFiles {
            notes,
            ..Default::default()
        };
        assert_eq!(
            cloud.compare(root, &entries),
            [
                Comparison::Review,
                Comparison::Review,
                Comparison::Download,
                Comparison::Review,
                Comparison::Review,
                Comparison::Review,
            ]
        );
        cloud.notes.pop();
        assert_eq!(cloud.compare(root, &entries)[0], Comparison::Match);
        fs::write(root.join("Same.md"), "changed").unwrap();
        assert_eq!(cloud.compare(root, &entries)[0], Comparison::Review);
        assert_eq!(
            fs::read_to_string(root.join("Different.md")).unwrap(),
            "local text"
        );
        assert!(!root.join("New").exists());
    }
}
