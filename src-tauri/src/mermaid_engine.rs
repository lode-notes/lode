use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::OnceLock,
    time::Duration,
};
use tauri::{
    http::{header, Method, Request, Response, StatusCode},
    AppHandle, Manager,
};

const SCRIPT: &str = "mermaid.min.js";

#[derive(Deserialize)]
struct Pin {
    version: String,
    bytes: usize,
    sha256: String,
}

fn pin() -> &'static Pin {
    static PIN: OnceLock<Pin> = OnceLock::new();
    PIN.get_or_init(|| {
        serde_json::from_str(include_str!("../mermaid-engine.json")).expect("Mermaid pin")
    })
}

fn cache_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_cache_dir()
        .map(|root| {
            root.join("mermaid-engine")
                .join(&pin().version)
                .join(SCRIPT)
        })
        .map_err(|error| error.to_string())
}

fn verified(data: &[u8]) -> bool {
    data.len() == pin().bytes && format!("{:x}", Sha256::digest(data)) == pin().sha256
}

fn read_verified(path: &Path) -> Option<Vec<u8>> {
    let mut data = Vec::new();
    File::open(path)
        .ok()?
        .take(pin().bytes as u64 + 1)
        .read_to_end(&mut data)
        .ok()?;
    verified(&data).then_some(data)
}

#[tauri::command]
pub async fn prepare_mermaid_engine(app: AppHandle, download: bool) -> Result<bool, String> {
    let path = cache_path(&app)?;
    if read_verified(&path).is_some() {
        return Ok(true);
    }
    if !download {
        return Ok(false);
    }

    let data = crate::offline::online(download_engine()).await??;
    let cache_error = |error: std::io::Error| format!("Could not cache Mermaid: {error}");
    let dir = path.parent().expect("Mermaid cache directory");
    std::fs::create_dir_all(dir).map_err(cache_error)?;
    let mut temp = tempfile::NamedTempFile::new_in(dir).map_err(cache_error)?;
    temp.write_all(&data).map_err(cache_error)?;
    temp.persist(path).map_err(|error| cache_error(error.error))?;
    Ok(true)
}

async fn download_engine() -> Result<Vec<u8>, String> {
    let download_error = |error: reqwest::Error| {
        format!("Could not download Mermaid. Check your connection and try again. {error}")
    };
    let url = format!(
        "https://cdn.jsdelivr.net/npm/mermaid@{}/dist/{SCRIPT}",
        pin().version
    );
    let mut response = crate::http::client_builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(download_error)?
        .get(url)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(download_error)?;
    let invalid = || "The Mermaid download did not match the expected file.".to_owned();
    let mut data = Vec::with_capacity(pin().bytes);
    while let Some(chunk) = response.chunk().await.map_err(download_error)? {
        if data.len() + chunk.len() > pin().bytes {
            return Err(invalid());
        }
        data.extend_from_slice(&chunk);
    }
    if !verified(&data) {
        return Err(invalid());
    }

    Ok(data)
}

pub fn serve(app: &AppHandle, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let bytes = (request.method() == Method::GET
        && request.uri().path().strip_prefix('/') == Some(SCRIPT)
        && request.uri().query().is_none())
    .then(|| cache_path(app).ok().and_then(|path| read_verified(&path)))
    .flatten();
    let response = Response::builder()
        .header(header::CACHE_CONTROL, "no-store")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff");
    match bytes {
        Some(data) => response
            .header(header::CONTENT_TYPE, "text/javascript")
            .body(data),
        None => response.status(StatusCode::NOT_FOUND).body(Vec::new()),
    }
    .expect("Mermaid engine response")
}
