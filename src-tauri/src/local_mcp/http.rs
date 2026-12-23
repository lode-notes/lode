use super::{record, vault::Vault, ActivityLog};
use http_body_util::{BodyExt, Full, Limited};
use hyper::{
    body::{Bytes, Incoming},
    header::{self, HeaderMap},
    server::conn::http1,
    service::service_fn,
    Method, Request, Response, StatusCode,
};
use hyper_util::rt::{TokioIo, TokioTimer};
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    convert::Infallible,
    sync::{Arc, Mutex},
    time::Duration,
};
use subtle::ConstantTimeEq;
use tokio::{
    net::TcpListener,
    sync::{oneshot, Semaphore},
    task::{JoinHandle, JoinSet},
    time::timeout,
};
use uuid::Uuid;

const SESSION: &str = "mcp-session-id";
const VERSION: &str = "mcp-protocol-version";
const VERSIONS: &[&str] = &["2025-11-25", "2025-06-18", "2025-03-26"];
const MAX_BODY: usize = 16 * 1024;
const MAX_SESSIONS: usize = 8;
type Reply = Response<Full<Bytes>>;
type Decision = Box<dyn FnOnce(bool) + Send>;
type Confirm = dyn Fn(&str, Decision) + Send + Sync;

pub(super) struct Server {
    endpoint: Arc<Endpoint>,
    task: JoinHandle<()>,
}

struct Endpoint {
    host: String,
    token: String,
    vault: Vault,
    confirm: Box<Confirm>,
    prompt: Arc<Semaphore>,
    reads: Arc<Semaphore>,
    access: Mutex<Access>,
    activity: ActivityLog,
}

struct Access {
    stopped: bool,
    sessions: BTreeMap<String, Session>,
}

struct Session {
    client: String,
    version: String,
    ready: bool,
}

#[derive(Serialize)]
pub(super) struct Sharing {
    url: String,
    token: String,
    folder: String,
    clients: Vec<Client>,
}

#[derive(Serialize)]
struct Client {
    id: String,
    name: String,
}

impl Server {
    pub fn start(
        listener: TcpListener,
        vault: Vault,
        activity: ActivityLog,
        confirm: impl Fn(&str, Decision) + Send + Sync + 'static,
    ) -> Result<Self, String> {
        let host = listener
            .local_addr()
            .map_err(|error| error.to_string())?
            .to_string();
        let endpoint = Arc::new(Endpoint {
            host,
            token: Uuid::new_v4().simple().to_string(),
            vault,
            confirm: Box::new(confirm),
            prompt: Arc::new(Semaphore::new(1)),
            reads: Arc::new(Semaphore::new(2)),
            access: Mutex::new(Access {
                stopped: false,
                sessions: BTreeMap::new(),
            }),
            activity,
        });
        let task = tokio::spawn(serve(listener, endpoint.clone()));
        Ok(Self { endpoint, task })
    }

    pub fn sharing(&self) -> Sharing {
        let endpoint = &self.endpoint;
        let access = endpoint.access.lock().unwrap();
        Sharing {
            url: format!("http://{}/mcp", endpoint.host),
            token: endpoint.token.clone(),
            folder: endpoint.vault.folder.clone(),
            clients: access
                .sessions
                .iter()
                .map(|(id, session)| Client {
                    id: id.clone(),
                    name: session.client.clone(),
                })
                .collect(),
        }
    }

    pub fn disconnect(&self, id: &str, outcome: &'static str) {
        self.endpoint.disconnect(id, outcome);
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        let mut access = self.endpoint.access.lock().unwrap();
        access.stopped = true;
        for session in std::mem::take(&mut access.sessions).into_values() {
            record(
                &self.endpoint.activity,
                &session.client,
                "Connection",
                "Sharing stopped",
                None,
            );
        }
        self.task.abort();
    }
}

async fn serve(listener: TcpListener, endpoint: Arc<Endpoint>) {
    let mut connections = JoinSet::new();
    while let Ok((stream, _)) = listener.accept().await {
        while connections.try_join_next().is_some() {}
        if connections.len() >= 16 {
            continue;
        }
        let endpoint = endpoint.clone();
        connections.spawn(async move {
            let handler = service_fn(move |request| {
                let endpoint = endpoint.clone();
                async move { Ok::<_, Infallible>(endpoint.handle(request).await) }
            });
            let connection = http1::Builder::new()
                .timer(TokioTimer::new())
                .header_read_timeout(Duration::from_secs(5))
                .max_buf_size(MAX_BODY)
                .keep_alive(false)
                .serve_connection(TokioIo::new(stream), handler);
            let _ = timeout(Duration::from_secs(60), connection).await;
        });
    }
}

fn single_header<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    let all = headers.get_all(name);
    let mut values = all.iter();
    let value = values.next()?.to_str().ok()?;
    values.next().is_none().then_some(value)
}

fn response(status: StatusCode, body: Option<Value>) -> Reply {
    let mut response = Response::builder()
        .status(status)
        .header(header::CACHE_CONTROL, "no-store");
    let bytes = if let Some(body) = body {
        response = response.header(header::CONTENT_TYPE, "application/json");
        Bytes::from(body.to_string())
    } else {
        Bytes::new()
    };
    response
        .body(Full::new(bytes))
        .expect("valid static response headers")
}

fn rpc(id: &Value, result: Value) -> Reply {
    response(
        StatusCode::OK,
        Some(json!({"jsonrpc":"2.0","id":id,"result":result})),
    )
}

fn error(status: StatusCode, id: &Value, code: i64, message: &str) -> Reply {
    response(
        status,
        Some(json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":message}})),
    )
}

fn tool_result(result: Result<String, &'static str>) -> Value {
    let is_error = result.is_err();
    let text = result.unwrap_or_else(str::to_owned);
    json!({"content":[{"type":"text","text":text}],"isError":is_error})
}

fn tools() -> Value {
    let annotations = json!({"readOnlyHint":true,"openWorldHint":false});
    json!({"tools":[
        {
            "name":"search_notes",
            "description":"Find saved Markdown notes by a case-insensitive substring of the project-relative path or note text. Returns up to 25 matches with project-relative paths and matching lines.",
            "inputSchema":{"type":"object","properties":{"query":{"type":"string"}},"required":["query"],"additionalProperties":false},
            "annotations":annotations
        },
        {
            "name":"read_note",
            "description":"Read a saved Markdown note using its project-relative path, including the shared folder name if applicable. Maximum note size is 512 KiB.",
            "inputSchema":{"type":"object","properties":{"path":{"type":"string"}},"required":["path"],"additionalProperties":false},
            "annotations":annotations
        }
    ]})
}

fn display_client(params: &Value) -> Option<String> {
    let name = params.get("clientInfo")?.get("name")?.as_str()?;
    let clean: String = name.chars().filter(|ch| {
        !ch.is_control() && !matches!(ch, '\u{061c}' | '\u{200e}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
    }).take(80).collect();
    let clean = clean.trim();
    (!clean.is_empty()).then(|| clean.to_owned())
}

impl Endpoint {
    fn disconnect(&self, id: &str, outcome: &'static str) -> bool {
        let mut access = self.access.lock().unwrap();
        let Some(session) = access.sessions.remove(id) else {
            return false;
        };
        record(&self.activity, &session.client, "Connection", outcome, None);
        true
    }

    async fn handle(self: &Arc<Self>, request: Request<Incoming>) -> Reply {
        let (parts, body) = request.into_parts();
        if parts.headers.contains_key(header::ORIGIN)
            || single_header(&parts.headers, "host") != Some(&self.host)
        {
            return response(StatusCode::FORBIDDEN, None);
        }
        if parts.uri.path_and_query().map(|part| part.as_str()) != Some("/mcp") {
            return response(StatusCode::NOT_FOUND, None);
        }
        let authorized = single_header(&parts.headers, "authorization")
            .and_then(|value| value.split_once(' '))
            .is_some_and(|(scheme, token)| {
                scheme.eq_ignore_ascii_case("bearer")
                    && bool::from(token.as_bytes().ct_eq(self.token.as_bytes()))
            });
        if !authorized {
            let mut reply = response(StatusCode::UNAUTHORIZED, None);
            reply
                .headers_mut()
                .insert(header::WWW_AUTHENTICATE, "Bearer".parse().unwrap());
            return reply;
        }
        let session = single_header(&parts.headers, SESSION);
        let version = single_header(&parts.headers, VERSION);
        if (session.is_none() && parts.headers.contains_key(SESSION))
            || (version.is_none() && parts.headers.contains_key(VERSION))
        {
            return response(StatusCode::BAD_REQUEST, None);
        }
        if parts.method != Method::POST {
            if let Some(id) = session {
                if let Err(status) = self.check_session(id, version) {
                    return response(status, None);
                }
            }
        }
        if parts.method == Method::DELETE {
            let Some(session) = session else {
                return response(StatusCode::BAD_REQUEST, None);
            };
            return response(
                if self.disconnect(session, "Disconnected") {
                    StatusCode::NO_CONTENT
                } else {
                    StatusCode::NOT_FOUND
                },
                None,
            );
        }
        if parts.method != Method::POST {
            let mut reply = response(StatusCode::METHOD_NOT_ALLOWED, None);
            reply
                .headers_mut()
                .insert(header::ALLOW, "POST, DELETE".parse().unwrap());
            return reply;
        }
        if !single_header(&parts.headers, "content-type").is_some_and(|value| {
            value
                .split(';')
                .next()
                .unwrap_or_default()
                .trim()
                .eq_ignore_ascii_case("application/json")
        }) {
            return response(StatusCode::UNSUPPORTED_MEDIA_TYPE, None);
        }
        let bytes = match timeout(
            Duration::from_secs(5),
            Limited::new(body, MAX_BODY).collect(),
        )
        .await
        {
            Ok(Ok(body)) => body.to_bytes(),
            Ok(Err(_)) => return response(StatusCode::PAYLOAD_TOO_LARGE, None),
            Err(_) => return response(StatusCode::REQUEST_TIMEOUT, None),
        };
        let message = match serde_json::from_slice::<Value>(&bytes) {
            Ok(message) => message,
            Err(_) => {
                return error(
                    StatusCode::BAD_REQUEST,
                    &Value::Null,
                    -32700,
                    "Invalid JSON.",
                )
            }
        };
        self.dispatch(message, session, version).await
    }

    fn check_session(&self, id: &str, version: Option<&str>) -> Result<(), StatusCode> {
        let access = self.access.lock().unwrap();
        let session = access.sessions.get(id).ok_or(StatusCode::NOT_FOUND)?;
        if version.is_some_and(|version| version != session.version) {
            return Err(StatusCode::BAD_REQUEST);
        }
        Ok(())
    }

    async fn dispatch(
        self: &Arc<Self>,
        message: Value,
        session: Option<&str>,
        version: Option<&str>,
    ) -> Reply {
        let id = message.get("id");
        let params = &message["params"];
        let Some(method) = message["method"].as_str().filter(|_| {
            message["jsonrpc"] == "2.0"
                && id.is_none_or(|id| id.is_string() || id.is_i64() || id.is_u64())
        }) else {
            return error(
                StatusCode::BAD_REQUEST,
                &Value::Null,
                -32600,
                "Invalid JSON-RPC request.",
            );
        };
        // Modern clients can discover that this endpoint uses the initialize handshake.
        if method == "server/discover" && session.is_none() {
            return error(
                StatusCode::OK,
                id.unwrap_or(&Value::Null),
                -32601,
                "Method not found.",
            );
        }
        if version.is_some_and(|version| !VERSIONS.contains(&version)) {
            return error(
                StatusCode::BAD_REQUEST,
                id.unwrap_or(&Value::Null),
                -32600,
                "Unsupported MCP protocol version.",
            );
        }
        if method == "initialize" && session.is_none() {
            return match id {
                Some(id) => self.initialize(id, params).await,
                None => response(StatusCode::BAD_REQUEST, None),
            };
        }
        let Some(session) = session else {
            return error(
                StatusCode::BAD_REQUEST,
                id.unwrap_or(&Value::Null),
                -32000,
                "Initialize an approved MCP session first.",
            );
        };
        {
            let mut access = self.access.lock().unwrap();
            let Some(active) = access.sessions.get_mut(session) else {
                return response(StatusCode::NOT_FOUND, None);
            };
            if version.is_some_and(|version| active.version != version) {
                return response(StatusCode::BAD_REQUEST, None);
            }
            if id.is_none() {
                if method == "notifications/initialized" {
                    active.ready = true;
                }
                return response(StatusCode::ACCEPTED, None);
            }
            if !active.ready && method != "ping" {
                return error(
                    StatusCode::OK,
                    id.unwrap(),
                    -32000,
                    "Finish MCP initialization first.",
                );
            }
        }
        let id = id.unwrap();
        match method {
            "ping" => rpc(id, json!({})),
            "tools/list" => rpc(id, tools()),
            "tools/call" => self.call(id, params, session).await,
            _ => error(StatusCode::OK, id, -32601, "Method not found."),
        }
    }

    async fn initialize(&self, id: &Value, params: &Value) -> Reply {
        let Some((client, requested)) =
            display_client(params).zip(params["protocolVersion"].as_str())
        else {
            return error(
                StatusCode::OK,
                id,
                -32602,
                "Provide a client name and protocol version.",
            );
        };
        let Ok(prompt) = self.prompt.clone().try_acquire_owned() else {
            return error(
                StatusCode::OK,
                id,
                -32000,
                "Another client is awaiting approval. Try again shortly.",
            );
        };
        {
            let access = self.access.lock().unwrap();
            if access.stopped || access.sessions.len() >= MAX_SESSIONS {
                return error(
                    StatusCode::OK,
                    id,
                    -32000,
                    "Sharing is unavailable or the session limit was reached.",
                );
            }
        }
        let (send, answer) = oneshot::channel();
        (self.confirm)(
            &client,
            Box::new(move |allowed| {
                let _ = send.send((allowed, prompt));
            }),
        );
        let decision = timeout(Duration::from_secs(45), answer).await;
        let mut access = self.access.lock().unwrap();
        if access.stopped {
            return response(StatusCode::NOT_FOUND, None);
        }
        if !matches!(decision, Ok(Ok((true, _)))) {
            record(
                &self.activity,
                &client,
                "Connection",
                if decision.is_err() {
                    "Timed out"
                } else {
                    "Denied"
                },
                None,
            );
            return error(
                StatusCode::OK,
                id,
                -32000,
                "Connection approval was declined or expired.",
            );
        }
        let version = if VERSIONS.contains(&requested) {
            requested
        } else {
            VERSIONS[0]
        };
        let session = Uuid::new_v4().simple().to_string();
        access.sessions.insert(
            session.clone(),
            Session {
                client: client.clone(),
                version: version.into(),
                ready: false,
            },
        );
        record(&self.activity, &client, "Connection", "Approved", None);
        let mut reply = rpc(
            id,
            json!({
                "protocolVersion":version,
                "capabilities":{"tools":{}},
                "serverInfo":{"name":"lode","version":env!("CARGO_PKG_VERSION")}
            }),
        );
        reply
            .headers_mut()
            .insert(SESSION, session.parse().unwrap());
        reply
    }

    async fn call(self: &Arc<Self>, id: &Value, params: &Value, session: &str) -> Reply {
        let (action, key) = match params["name"].as_str() {
            Some("search_notes") => ("Search notes", "query"),
            Some("read_note") => ("Read note", "path"),
            _ => {
                self.log_tool(session, "Tool call", "Denied", None);
                return error(StatusCode::OK, id, -32602, "Unknown tool.");
            }
        };
        let Some(argument) = params["arguments"]
            .as_object()
            .filter(|arguments| arguments.len() == 1)
            .and_then(|arguments| arguments.get(key)?.as_str())
        else {
            self.log_tool(session, action, "Denied", None);
            return rpc(
                id,
                tool_result(Err("Supply the tool's required text argument.")),
            );
        };
        let Ok(permit) = self.reads.clone().try_acquire_owned() else {
            self.log_tool(session, action, "Busy", None);
            return rpc(
                id,
                tool_result(Err(
                    "Lode is handling other note requests. Try again shortly.",
                )),
            );
        };
        let text = argument.to_owned();
        let endpoint = self.clone();
        let work = tokio::task::spawn_blocking(move || {
            let _permit = permit;
            match key {
                "query" => endpoint.vault.search(&text).and_then(|result| {
                    serde_json::to_string(&result).map_err(|_| "Could not encode search results.")
                }),
                _ => endpoint.vault.read_note(&text),
            }
        })
        .await
        .unwrap_or(Err("Could not read project notes."));
        let path = (work.is_ok() && key == "path").then(|| argument.to_owned());
        if !self.log_tool(
            session,
            action,
            if work.is_ok() { "Completed" } else { "Denied" },
            path,
        ) {
            return response(StatusCode::NOT_FOUND, None);
        }
        rpc(id, tool_result(work))
    }

    fn log_tool(
        &self,
        id: &str,
        action: &'static str,
        outcome: &'static str,
        path: Option<String>,
    ) -> bool {
        let access = self.access.lock().unwrap();
        let Some(session) = access.sessions.get(id) else {
            return false;
        };
        record(&self.activity, &session.client, action, outcome, path);
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        fs,
        net::Ipv4Addr,
        sync::atomic::{AtomicUsize, Ordering},
    };

    fn message(method: &str, params: Value) -> Value {
        json!({"jsonrpc":"2.0","id":1,"method":method,"params":params})
    }

    async fn json_body(response: reqwest::Response) -> Value {
        serde_json::from_slice(&response.bytes().await.unwrap()).unwrap()
    }

    #[test]
    fn local_mcp_http_requires_approval_and_serves_only_scoped_notes() {
        tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(async {
            let temp = tempfile::tempdir().unwrap();
            let root = dunce::canonicalize(temp.path()).unwrap();
            fs::create_dir(root.join("Shared")).unwrap();
            fs::write(root.join("Shared/Note.md"), "# Shared needle").unwrap();
            fs::write(root.join("Private.md"), "# Private needle").unwrap();
            let activity = ActivityLog::default();
            let prompts = Arc::new(AtomicUsize::new(0));
            let prompt_count = prompts.clone();
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
            let server = Server::start(listener, Vault::open(&root, "Shared".into()).unwrap(), activity.clone(),
                move |name, reply| {
                    assert_eq!(name, "Test client");
                    reply(prompt_count.fetch_add(1, Ordering::SeqCst) == 0);
                }).unwrap();
            let sharing = server.sharing();
            let client = reqwest::Client::builder().no_proxy().build().unwrap();
            let post = |body: Value| client.post(&sharing.url)
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::ACCEPT, "application/json, text/event-stream")
                .body(body.to_string());
            let initialize = message("initialize", json!({
                "protocolVersion":VERSIONS[0],"capabilities":{},"clientInfo":{"name":"Test client","version":"1.0"}
            }));
            assert_eq!(post(initialize.clone()).send().await.unwrap().status(), StatusCode::UNAUTHORIZED);
            assert_eq!(post(initialize.clone()).bearer_auth(&sharing.token).header(header::ORIGIN, "https://example.com")
                .send().await.unwrap().status(), StatusCode::FORBIDDEN);
            assert_eq!(post(message("tools/list", json!({}))).bearer_auth(&sharing.token)
                .send().await.unwrap().status(), StatusCode::BAD_REQUEST);
            assert_eq!(prompts.load(Ordering::SeqCst), 0);
            let response = post(initialize.clone()).bearer_auth(&sharing.token).send().await.unwrap();
            let session = response.headers()[SESSION].to_str().unwrap().to_owned();
            assert_eq!(json_body(response).await["result"]["protocolVersion"], VERSIONS[0]);
            let request = |body: Value| post(body).bearer_auth(&sharing.token)
                .header(SESSION, &session).header(VERSION, VERSIONS[0]);
            let tools_list = message("tools/list", json!({}));
            assert_eq!(json_body(request(tools_list.clone()).send().await.unwrap()).await["error"]["code"], -32000);
            assert_eq!(request(json!({"jsonrpc":"2.0","method":"notifications/initialized"}))
                .send().await.unwrap().status(), StatusCode::ACCEPTED);
            let listed = json_body(request(tools_list.clone()).send().await.unwrap()).await;
            let names: Vec<_> = listed["result"]["tools"].as_array().unwrap().iter().map(|tool| &tool["name"]).collect();
            assert_eq!(names, ["search_notes", "read_note"]);
            let call = |name: &str, args: Value| request(message("tools/call", json!({"name":name,"arguments":args})));
            let search = json_body(call("search_notes", json!({"query":"needle"})).send().await.unwrap()).await;
            let matches: Value = serde_json::from_str(search["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
            assert_eq!(matches["matches"].as_array().unwrap().len(), 1);
            assert_eq!(matches["matches"][0]["path"], "Shared/Note.md");
            let read = json_body(call("read_note", json!({"path":"Shared/Note.md"})).send().await.unwrap()).await;
            assert_eq!(read["result"]["content"][0]["text"], "# Shared needle");
            let outside = json_body(call("read_note", json!({"path":"Private.md"})).send().await.unwrap()).await;
            assert_eq!(outside["result"]["isError"], true);
            server.disconnect(&session, "Revoked");
            assert_eq!(request(tools_list).send().await.unwrap().status(), StatusCode::NOT_FOUND);
            let revoked = client.get(&sharing.url).bearer_auth(&sharing.token).header(SESSION, &session)
                .send().await.unwrap();
            assert_eq!(revoked.status(), StatusCode::NOT_FOUND);
            let denied = post(initialize).bearer_auth(&sharing.token).send().await.unwrap();
            assert!(!denied.headers().contains_key(SESSION));
            assert_eq!(json_body(denied).await["error"]["code"], -32000);
            assert!(server.sharing().clients.is_empty());
            let outcomes: Vec<_> = activity.lock().unwrap().iter().map(|entry| entry.outcome).collect();
            assert_eq!(outcomes, ["Denied", "Revoked", "Denied", "Completed", "Completed", "Approved"]);
            drop(server);
            tokio::task::yield_now().await;
            assert!(client.get(sharing.url).send().await.is_err());
        });
    }
}
