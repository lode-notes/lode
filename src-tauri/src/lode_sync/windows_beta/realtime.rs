use super::{configured, Api, Session, STATE};
use futures_util::{SinkExt, StreamExt};
use reqwest_websocket::{Message, Upgrade, WebSocket};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    sync::{LazyLock, Mutex},
    time::Duration,
};
use tauri::{async_runtime, ipc::Channel};
use tokio::time::{self, Instant};
use uuid::Uuid;

const EVENT: &str = "changes_available";
const HEARTBEAT: Duration = Duration::from_secs(25);
const TIMEOUT: Duration = Duration::from_secs(10);

static SUBSCRIPTIONS: LazyLock<Mutex<HashMap<String, async_runtime::JoinHandle<()>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

pub(in crate::lode_sync) fn subscribe(
    window: &str,
    projects: Vec<Uuid>,
    on_change: Option<Channel<()>>,
) {
    let Ok(mut subscriptions) = SUBSCRIPTIONS.lock() else {
        return;
    };
    if let Some(task) = subscriptions.remove(window) {
        task.abort();
    }
    if projects.is_empty() || projects.len() > 50 {
        return;
    }
    let (Some(api), Some(on_change)) = (configured(), on_change) else {
        return;
    };
    let topics = projects
        .into_iter()
        .map(|project| format!("realtime:lode-sync:{project}"))
        .collect();
    let task = async_runtime::spawn(listen(api, topics, on_change));
    subscriptions.insert(window.to_owned(), task);
}

async fn listen(api: &Api, topics: HashSet<String>, on_change: Channel<()>) {
    let mut delay = 1;
    let mut account = None;
    loop {
        let session = STATE.lock().await.session.clone();
        if let Some(session) =
            session.filter(|session| session.expires_at > std::time::Instant::now())
        {
            if *account.get_or_insert(session.id) != session.id {
                return;
            }
            let started = Instant::now();
            let _ = crate::offline::online(connection(api, &topics, session, &on_change)).await;
            if started.elapsed() >= HEARTBEAT * 2 {
                delay = 1;
            }
        }
        let jitter = u64::from(Uuid::new_v4().as_bytes()[0]) * 4;
        time::sleep(Duration::from_millis(delay * 1000 + jitter)).await;
        delay = (delay * 2).min(60);
    }
}

async fn connection(
    api: &Api,
    topics: &HashSet<String>,
    mut session: Session,
    on_change: &Channel<()>,
) -> Option<()> {
    let mut url = api.url.join("realtime/v1/websocket").ok()?;
    url.query_pairs_mut()
        .append_pair("apikey", &api.key)
        .append_pair("vsn", "1.0.0");
    let mut socket = time::timeout(TIMEOUT, async {
        api.client
            .get(url)
            .upgrade()
            .send()
            .await?
            .into_websocket()
            .await
    })
    .await
    .ok()?
    .ok()?;

    for topic in topics {
        send(
            &mut socket,
            topic,
            "phx_join",
            "join",
            json!({
                "config": {"private": true, "broadcast": {"ack": false, "self": false},
                           "presence": {"enabled": false}, "postgres_changes": []},
                "access_token": session.access,
            }),
        )
        .await?;
    }

    let mut pending = topics.clone();
    let mut joined = HashSet::<String>::new();
    let mut heartbeat_ref = 0u64;
    let mut awaiting_heartbeat = false;
    let mut next_heartbeat = Instant::now() + TIMEOUT;
    loop {
        let message = match time::timeout_at(next_heartbeat, socket.next()).await {
            Ok(Some(Ok(Message::Text(text)))) => serde_json::from_str::<Value>(&text).ok()?,
            Ok(Some(Ok(Message::Close { .. }))) | Ok(None | Some(Err(_))) => return None,
            Ok(Some(Ok(_))) => continue,
            Err(_) => {
                if awaiting_heartbeat || joined.is_empty() {
                    return None;
                }
                // The existing cursor loop owns token refresh. Avoid waiting behind an active
                // sync round to send heartbeats, and never change accounts on a live socket.
                if let Ok(state) = STATE.try_lock() {
                    let current = state
                        .session
                        .as_ref()
                        .filter(|current| current.id == session.id)?;
                    if current.access != session.access {
                        session = current.clone();
                        drop(state);
                        for topic in &joined {
                            send(
                                &mut socket,
                                topic,
                                "access_token",
                                "auth",
                                json!({
                                    "access_token": session.access,
                                }),
                            )
                            .await?;
                        }
                    }
                }
                heartbeat_ref += 1;
                send(
                    &mut socket,
                    "phoenix",
                    "heartbeat",
                    &heartbeat_ref.to_string(),
                    json!({}),
                )
                .await?;
                awaiting_heartbeat = true;
                next_heartbeat = Instant::now() + HEARTBEAT;
                continue;
            }
        };

        let Some(topic) = message["topic"].as_str() else {
            continue;
        };
        let status_ok = message["payload"]["status"] == "ok";
        match message["event"].as_str() {
            Some("phx_reply")
                if topic == "phoenix" && message["ref"] == heartbeat_ref.to_string() =>
            {
                if !status_ok {
                    return None;
                }
                awaiting_heartbeat = false;
            }
            Some("phx_reply") if message["ref"] == "join" && pending.remove(topic) => {
                if status_ok {
                    joined.insert(topic.to_owned());
                }
                if pending.is_empty() {
                    if joined.is_empty() {
                        return None;
                    }
                    // Catch commits made while the socket was down or was joining.
                    on_change.send(()).ok()?;
                }
            }
            Some("phx_error" | "phx_close") if joined.contains(topic) => return None,
            Some("broadcast") if joined.contains(topic) && message["payload"]["event"] == EVENT => {
                on_change.send(()).ok()?;
            }
            _ => {}
        }
    }
}

async fn send(
    socket: &mut WebSocket,
    topic: &str,
    event: &str,
    reference: &str,
    payload: Value,
) -> Option<()> {
    let message = json!({"topic": topic, "event": event, "ref": reference, "payload": payload});
    time::timeout(TIMEOUT, socket.send(Message::Text(message.to_string())))
        .await
        .ok()?
        .ok()
}
