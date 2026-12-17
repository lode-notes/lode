use super::*;
use std::{io::SeekFrom, path::PathBuf};
use tauri_plugin_dialog::DialogExt;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio_util::io::ReaderStream;

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub enum ModelAction {
    Pull { link: String },
    Import,
}

#[tauri::command]
pub async fn community_ai_model(
    window: tauri::WebviewWindow,
    state: State<'_, Community>,
    id: String,
    sha256: String,
    request: String,
    endpoint: String,
    action: ModelAction,
) -> Result<Option<String>> {
    let app = window.app_handle();
    let url = local_url(endpoint.trim())?;
    // Authorize before opening a picker, and again before reading the selected file.
    {
        let _guard = state.store.lock().map_err(error)?;
        authorize(app, &state, &id, &sha256)?;
    }
    let (model, file) = match action {
        ModelAction::Pull { link } => (format!("hf.co/{}", hugging_face_repo(link.trim())?), None),
        ModelAction::Import => {
            let (send, mut choice) = tauri::async_runtime::channel(1);
            window
                .dialog()
                .file()
                .set_parent(&window)
                .set_title("Import a GGUF model into Ollama")
                .add_filter("GGUF models", &["gguf"])
                .pick_file(move |file| {
                    let _ = send.try_send(file);
                });
            let Some(file) = choice.recv().await.flatten() else {
                return Ok(None);
            };
            (String::new(), Some(file.into_path().map_err(error)?))
        }
    };
    run_job(app, &state, id, &sha256, request, |state| {
        let key = keys::read(app, &state.ai, Provider::Local.id())?;
        Ok(install(url, key, model, file))
    })
    .await
    .map(Some)
}

async fn install(
    mut url: Url,
    key: Option<String>,
    model: String,
    file: Option<PathBuf>,
) -> Result<String> {
    let client = client(true, Duration::from_secs(60 * 60))?;
    let request = |method, url: Url| {
        let builder = client.request(method, url);
        match &key {
            Some(key) => builder.bearer_auth(key),
            None => builder,
        }
    };
    // Detect other local runtimes before hashing or sending the file.
    url.set_path("/api/version");
    let version = request(reqwest::Method::GET, url.clone())
        .send()
        .await
        .map_err(|_| "Start Ollama and check its server URL.")?;
    if !version.status().is_success() || !read_json(version).await?["version"].is_string() {
        return Err(
            "This server does not support Ollama model setup. Use an Ollama server URL.".into(),
        );
    }
    let (model, body) = if let Some(path) = file {
        let (file, size, digest) = open_gguf(path).await?;
        let model = format!("lode-gguf-{}", &digest[..20]);
        let digest = format!("sha256:{digest}");
        url.set_path(&format!("/api/blobs/{digest}"));
        let existing = request(reqwest::Method::HEAD, url.clone())
            .send()
            .await
            .map_err(|_| "Could not check Ollama's model storage.")?;
        if existing.status() == reqwest::StatusCode::NOT_FOUND {
            let upload = request(reqwest::Method::POST, url.clone())
                .header("content-type", "application/octet-stream")
                .header("content-length", size)
                .body(reqwest::Body::wrap_stream(ReaderStream::new(
                    file.take(size),
                )))
                .send()
                .await
                .map_err(|_| "Could not transfer the GGUF file to Ollama.")?;
            if !upload.status().is_success() {
                return Err(format!(
                    "Ollama refused the GGUF file (HTTP {}). Check disk space and the file.",
                    upload.status().as_u16()
                ));
            }
        } else if !existing.status().is_success() {
            return Err("Could not access Ollama's model storage.".into());
        }
        url.set_path("/api/create");
        let body = json!({ "model": model, "files": { "model.gguf": digest }, "stream": false });
        (model, body)
    } else {
        url.set_path("/api/pull");
        let body = json!({ "model": model, "stream": false });
        (model, body)
    };
    let response = request(reqwest::Method::POST, url)
        .header("content-type", "application/json")
        .body(body.to_string())
        .send()
        .await
        .map_err(|_| "The connection to Ollama ended during model setup.")?;
    if !response.status().is_success() || read_json(response).await?["status"] != "success" {
        return Err(if body.get("files").is_some() {
            "Ollama could not create the model. Choose a compatible single-file GGUF model."
        } else {
            "Ollama could not download this model. Check the Hugging Face GGUF repository and your network connection."
        }.into());
    }
    Ok(model)
}

async fn open_gguf(path: PathBuf) -> Result<(tokio::fs::File, u64, String)> {
    let invalid = "Choose a readable, single-file GGUF model.";
    if !path
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("gguf"))
    {
        return Err(invalid.into());
    }
    let mut file = tokio::fs::File::open(path).await.map_err(|_| invalid)?;
    if !file.metadata().await.map_err(|_| invalid)?.is_file() {
        return Err(invalid.into());
    }
    let mut header = [0; 4];
    file.read_exact(&mut header).await.map_err(|_| invalid)?;
    if &header != b"GGUF" {
        return Err(invalid.into());
    }
    let mut hasher = Sha256::new();
    hasher.update(header);
    let mut size = header.len() as u64;
    let mut chunk = vec![0; 1024 * 1024];
    loop {
        let read = file.read(&mut chunk).await.map_err(|_| invalid)?;
        if read == 0 {
            break;
        }
        hasher.update(&chunk[..read]);
        size += read as u64;
    }
    file.seek(SeekFrom::Start(0)).await.map_err(|_| invalid)?;
    Ok((file, size, format!("{:x}", hasher.finalize())))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader, Read, Write},
        net::TcpListener,
        thread,
    };

    #[test]
    fn import_transfers_the_gguf_blob_before_creating_the_model() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("test.gguf");
        let weights = b"GGUF test weights";
        std::fs::write(&path, weights).unwrap();
        let hash = digest(weights);
        let model = format!("lode-gguf-{}", &hash[..20]);
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = Url::parse(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
        let expected = vec![
            ("GET /api/version".to_owned(), vec![], "200 OK", r#"{"version":"test"}"#),
            (format!("HEAD /api/blobs/sha256:{hash}"), vec![], "404 Not Found", ""),
            (format!("POST /api/blobs/sha256:{hash}"), weights.to_vec(), "201 Created", ""),
            (
                "POST /api/create".to_owned(),
                json!({ "model": model, "files": { "model.gguf": format!("sha256:{hash}") }, "stream": false }).to_string().into_bytes(),
                "200 OK", r#"{"status":"success"}"#,
            ),
        ];
        let server = thread::spawn(move || {
            for (route, body, status, response) in expected {
                let (mut stream, _) = listener.accept().unwrap();
                stream
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                let mut reader = BufReader::new(&mut stream);
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                assert_eq!(line.trim_end(), format!("{route} HTTP/1.1"));
                let mut length = 0;
                loop {
                    line.clear();
                    assert_ne!(reader.read_line(&mut line).unwrap(), 0);
                    if line == "\r\n" {
                        break;
                    }
                    if let Some(value) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                        length = value.trim().parse().unwrap();
                    }
                }
                let mut received = vec![0; length];
                reader.read_exact(&mut received).unwrap();
                assert_eq!(received, body);
                write!(stream, "HTTP/1.1 {status}\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{response}", response.len()).unwrap();
            }
        });
        let result = tauri::async_runtime::block_on(install(url, None, String::new(), Some(path)));
        assert_eq!(result.unwrap(), model);
        server.join().unwrap();
    }
}
