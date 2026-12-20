use super::{error, native_helpers::official_session, Community, Permission, Result};
use std::{
    collections::HashMap,
    net::{Ipv4Addr, TcpListener},
    ops::Range,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{
    ipc::{InvokeBody, Request},
    Manager, WebviewWindow,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpStream,
    task::JoinSet,
};

const PLUGIN: &str = "lode-tools.project-publish";
const MAX_INDEX_BYTES: usize = 512 * 1024;
const MAX_BODY_BYTES: usize = 64 * 1024 * 1024;

#[derive(Default)]
pub(super) struct Sessions(Mutex<HashMap<String, Preview>>);

impl Sessions {
    pub(super) fn stop(&self, window: &str, token: &str) -> Result<()> {
        let mut previews = self.0.lock().map_err(error)?;
        if previews
            .get(window)
            .is_some_and(|preview| preview.token == token)
        {
            previews.remove(window);
        }
        Ok(())
    }

    pub(super) fn close(&self, window: &str) {
        if let Ok(mut previews) = self.0.lock() {
            previews.remove(window);
        }
    }
}

struct Preview {
    token: String,
    url: String,
    snapshot: Arc<Mutex<Arc<Snapshot>>>,
    server: tauri::async_runtime::JoinHandle<()>,
}

impl Drop for Preview {
    fn drop(&mut self) {
        self.server.abort();
    }
}

struct Snapshot {
    bytes: Vec<u8>,
    files: HashMap<String, (Range<usize>, &'static str)>,
}

fn media_type(path: &str) -> Option<&'static str> {
    if path == "preview-revision" {
        return Some("text/plain; charset=utf-8");
    }
    let (folder, file) = path.split_once('/').unwrap_or(("", path));
    if file.len() > 100
        || !file
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || b"-.".contains(&byte))
    {
        return None;
    }
    match (folder, file.rsplit_once('.')?.1) {
        ("" | "notes", "html") => Some("text/html; charset=utf-8"),
        ("", "js") => Some("text/javascript; charset=utf-8"),
        ("", "css") => Some("text/css; charset=utf-8"),
        ("images", "png") => Some("image/png"),
        ("images", "jpg" | "jpeg") => Some("image/jpeg"),
        ("images", "gif") => Some("image/gif"),
        ("images", "webp") => Some("image/webp"),
        ("images", "avif") => Some("image/avif"),
        ("images", "bmp") => Some("image/bmp"),
        _ => None,
    }
}

impl Snapshot {
    fn parse(bytes: &[u8]) -> Option<Self> {
        let index_end = bytes
            .iter()
            .take(MAX_INDEX_BYTES)
            .position(|&byte| byte == b'\n')?;
        let mut offset = index_end + 1;
        if bytes.len() - offset > MAX_BODY_BYTES {
            return None;
        }
        let entries: Vec<(String, usize)> = serde_json::from_slice(&bytes[..index_end]).ok()?;
        let mut files = HashMap::with_capacity(entries.len());
        for (path, size) in entries {
            let mime = media_type(&path)?;
            let end = offset.checked_add(size).filter(|end| *end <= bytes.len())?;
            if files.insert(path, (offset..end, mime)).is_some() {
                return None;
            }
            offset = end;
        }
        if offset != bytes.len()
            || !files.contains_key("index.html")
            || !files.contains_key("preview-revision")
        {
            return None;
        }
        Some(Self {
            bytes: bytes.to_vec(),
            files,
        })
    }
}

impl Preview {
    fn start(token: String, page: Arc<Snapshot>) -> Result<Self> {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(error)?;
        listener.set_nonblocking(true).map_err(error)?;
        let host = listener.local_addr().map_err(error)?.to_string();
        let prefix = format!("/{}/", uuid::Uuid::new_v4());
        let url = format!("http://{host}{prefix}");
        let snapshot = Arc::new(Mutex::new(page));
        let pages = Arc::clone(&snapshot);
        let server = tauri::async_runtime::spawn(async move {
            let Ok(listener) = tokio::net::TcpListener::from_std(listener) else {
                return;
            };
            let mut connections = JoinSet::new();
            while let Ok((stream, _)) = listener.accept().await {
                while connections.try_join_next().is_some() {}
                if connections.len() >= 12 {
                    continue;
                }
                let (host, prefix, pages) = (host.clone(), prefix.clone(), Arc::clone(&pages));
                connections.spawn(async move {
                    let _ = tokio::time::timeout(
                        Duration::from_secs(5),
                        serve(stream, &host, &prefix, pages),
                    )
                    .await;
                });
            }
        });
        Ok(Self {
            token,
            url,
            snapshot,
            server,
        })
    }
}

async fn serve(
    mut stream: TcpStream,
    host: &str,
    prefix: &str,
    snapshot: Arc<Mutex<Arc<Snapshot>>>,
) -> Option<()> {
    let mut bytes = [0; 8192];
    let mut length = 0;
    let mut headers = [httparse::EMPTY_HEADER; 64];
    let mut request = httparse::Request::new(&mut headers);
    loop {
        let count = stream.read(&mut bytes[length..]).await.ok()?;
        if count == 0 {
            return None;
        }
        length += count;
        if bytes[..length].windows(4).any(|parts| parts == b"\r\n\r\n") {
            break;
        }
    }
    if !request.parse(&bytes[..length]).ok()?.is_complete() {
        return None;
    }
    let method = request.method?;
    let path = request.path?.split('?').next()?.strip_prefix(prefix);
    let host_matches = request
        .headers
        .iter()
        .any(|header| header.name.eq_ignore_ascii_case("host") && header.value == host.as_bytes());
    let snapshot = snapshot.lock().ok()?.clone();
    let (status, headers, body) = match (method, host_matches, path) {
        ("GET" | "HEAD", true, Some(path)) => {
            let path = if path.is_empty() { "index.html" } else { path };
            if let Some((range, media)) = snapshot.files.get(path) {
                (
                    "200 OK",
                    format!("Content-Type: {media}\r\n"),
                    &snapshot.bytes[range.clone()],
                )
            } else if path.starts_with("notes/") && path.ends_with(".html") {
                (
                    "302 Found",
                    format!("Location: {prefix}index.html\r\n"),
                    &[][..],
                )
            } else {
                ("404 Not Found", String::new(), &[][..])
            }
        }
        _ => ("404 Not Found", String::new(), &[][..]),
    };
    let header = format!("HTTP/1.1 {status}\r\n{headers}Content-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nCross-Origin-Resource-Policy: same-origin\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: frame-ancestors 'none'\r\n\r\n", body.len());
    stream.write_all(header.as_bytes()).await.ok()?;
    if method != "HEAD" {
        stream.write_all(body).await.ok()?;
    }
    Some(())
}

#[tauri::command]
pub fn community_publish_preview(
    window: WebviewWindow,
    request: Request<'_>,
) -> Result<Option<String>> {
    let header = |name| {
        request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
    };
    let token = header("x-lode-preview-session").ok_or("Invalid live preview session.")?;
    let state = window.state::<Community>();
    let label = window.label();
    if header("x-lode-preview-action") == Some("stop") {
        state.preview.stop(label, token)?;
        return Ok(None);
    }
    let mut previews = state.preview.0.lock().map_err(error)?;
    let identity = official_session(&window, token, PLUGIN)?;
    if ![Permission::Read, Permission::AttachmentRead]
        .iter()
        .all(|grant| identity.project_grants.contains(grant))
    {
        return Err("Allow reading notes and attachments before opening the live preview.".into());
    }
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Invalid live preview content.".into());
    };
    let snapshot = Arc::new(
        Snapshot::parse(bytes).ok_or("Invalid live preview content or site exceeds 64 MiB.")?,
    );
    if let Some(preview) = previews.get(label).filter(|preview| preview.token == token) {
        *preview.snapshot.lock().map_err(error)? = snapshot;
        return Ok(Some(preview.url.clone()));
    }
    let preview = Preview::start(token.into(), snapshot)?;
    let url = preview.url.clone();
    previews.insert(label.into(), preview);
    Ok(Some(url))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::TcpStream,
    };

    fn snapshot(html: &str, revision: &str) -> Arc<Snapshot> {
        let bytes = format!(
            "[[\"index.html\",{}],[\"preview-revision\",{}]]\n{html}{revision}",
            html.len(),
            revision.len()
        );
        Arc::new(Snapshot::parse(bytes.as_bytes()).unwrap())
    }

    #[test]
    fn serves_only_the_current_snapshot_at_its_loopback_url() {
        let preview = Preview::start("fixture".into(), snapshot("first page", "1")).unwrap();
        let (host, prefix) = preview
            .url
            .strip_prefix("http://")
            .unwrap()
            .split_once('/')
            .unwrap();
        let get = |path: &str, host_header: &str| {
            let mut socket = TcpStream::connect(host).unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            write!(socket, "GET {path} HTTP/1.1\r\nHost: {host_header}\r\n\r\n").unwrap();
            let mut reply = String::new();
            socket.read_to_string(&mut reply).unwrap();
            reply
        };
        assert!(host.starts_with("127.0.0.1:"));
        assert!(get(&format!("/{prefix}"), host).ends_with("first page"));
        assert!(get("/index.html", host).starts_with("HTTP/1.1 404"));
        assert!(get(&format!("/{prefix}"), "example.test").starts_with("HTTP/1.1 404"));
        assert!(get(&format!("/{prefix}/../private.md"), host).starts_with("HTTP/1.1 404"));
        *preview.snapshot.lock().unwrap() = snapshot("updated page", "2");
        assert!(get(&format!("/{prefix}preview-revision"), host).ends_with("\r\n\r\n2"));
        assert!(get(&format!("/{prefix}index.html"), host).ends_with("updated page"));
    }
}
