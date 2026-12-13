use super::*;
use rquickjs::{function::MutFn, Context, Ctx, Function, Promise, Runtime};
use serde_json::{json, Value};
use std::{
    sync::{atomic::AtomicU32, mpsc, Arc},
    time::{Duration, Instant},
};
use tauri::ipc::Channel;

const MAX_MESSAGE: usize = 1024 * 1024;
const MAX_CALLS: u32 = 64;
const MAX_OUTPUT: usize = 256 * 1024;
const MAX_PANEL_STATE: usize = 16 * 1024;
const BOOTSTRAP: &str = include_str!("runtime.js");

#[derive(Default)]
pub(super) struct Runner {
    serial: AtomicU32,
    busy: AtomicBool,
    waiting: Mutex<Option<Waiting>>,
}

struct Waiting {
    run: u32,
    call: u32,
    reply: mpsc::SyncSender<String>,
}

struct Busy<'a>(&'a Runner);
impl Drop for Busy<'_> {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.0.waiting.lock() {
            *guard = None;
        }
        self.0.busy.store(false, Ordering::Release);
    }
}

#[derive(Serialize)]
pub struct Request {
    run: u32,
    call: u32,
    operation: String,
    args: Vec<Value>,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Invocation {
    Command {
        command: String,
    },
    Paste {
        markdown: String,
        source: PasteSource,
    },
    Panel {
        panel: String,
        action: Option<String>,
        state: Option<String>,
    },
}

impl Invocation {
    fn declared(&self, manifest: &Manifest) -> bool {
        match self {
            Self::Command { command } => manifest.commands.iter().any(|entry| entry.id == *command),
            Self::Paste { markdown, .. } => {
                manifest.paste_transform && markdown.len() <= MAX_OUTPUT
            }
            Self::Panel {
                panel,
                action,
                state,
            } => {
                manifest.panels.iter().any(|entry| entry.id == *panel)
                    && action.as_deref().is_none_or(|id| slug(id, 48))
                    && state
                        .as_ref()
                        .is_none_or(|value| value.len() <= MAX_PANEL_STATE)
            }
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum Output {
    Paste(String),
    Panel(PanelView),
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PanelView {
    blocks: Vec<PanelBlock>,
    #[serde(skip_serializing_if = "Option::is_none")]
    state: Option<String>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "lowercase", deny_unknown_fields)]
enum PanelBlock {
    Heading { text: String },
    Text { text: String },
    Button { label: String, action: String },
}

impl PanelView {
    fn parse(output: &str) -> Result<Self> {
        let view: Self = serde_json::from_str(output)
            .map_err(|_| "The plugin returned an invalid panel view.")?;
        if view.blocks.len() > 64
            || !view.blocks.iter().all(|block| match block {
                PanelBlock::Heading { text: heading } => text(heading, 160),
                PanelBlock::Text { text } => text.len() <= 32 * 1024,
                PanelBlock::Button { label, action } => text(label, 100) && slug(action, 48),
            })
            || view
                .state
                .as_ref()
                .is_some_and(|value| value.len() > MAX_PANEL_STATE)
        {
            return Err(
                "The plugin returned a panel view with invalid or oversized content.".into(),
            );
        }
        Ok(view)
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum PasteSource {
    Text,
    Html,
}

fn reject(message: impl Into<String>) -> String {
    json!({ "ok": false, "error": message.into() }).to_string()
}

#[tauri::command]
pub fn community_reply(
    state: State<'_, Community>,
    run: u32,
    call: u32,
    ok: bool,
    value: Value,
) -> Result<()> {
    let mut waiting = state.runtime.waiting.lock().map_err(error)?;
    if waiting
        .as_ref()
        .is_some_and(|request| request.run == run && request.call == call)
    {
        let payload = if ok {
            json!({ "ok": true, "value": value }).to_string()
        } else {
            reject(value.as_str().unwrap_or("Plugin request denied."))
        };
        let payload = if payload.len() <= MAX_MESSAGE {
            payload
        } else {
            reject("Plugin response exceeds Lode's limit.")
        };
        if let Some(request) = waiting.take() {
            let _ = request.reply.try_send(payload);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn community_run(
    app: AppHandle,
    id: String,
    sha256: String,
    invocation: Invocation,
    requests: Channel<Request>,
) -> Result<Option<Output>> {
    let root = root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Community>();
        let runner = &state.runtime;
        if runner.busy.swap(true, Ordering::AcqRel) {
            return Err("Another plugin is running.".into());
        }
        let _busy = Busy(runner);
        let (bundle, values, official) = {
            let _guard = state.store.lock().map_err(error)?;
            let folder = plugin_folder(&root, &id)?;
            let active = selection(&folder)?
                .ok_or("Plugin is not installed.")?
                .active;
            let official = active.official();
            if !state.is_enabled(official) {
                return Err("This plugin is off.".into());
            }
            if active.sha256 != sha256 || catalog::blocked(&root, &active) {
                return Err("This plugin release is not active or is blocked.".into());
            }
            let bundle = load_bundle(&folder, &active)?;
            let values = settings::load(&folder, &bundle.manifest.settings);
            (bundle, values, official)
        };
        if bundle.manifest.id != id {
            return Err("Installed plugin ID does not match its manifest.".into());
        }
        if !invocation.declared(&bundle.manifest) {
            return Err("Undeclared plugin entry point or invalid plugin input.".into());
        }
        let is_paste = matches!(invocation, Invocation::Paste { .. });
        let is_panel = matches!(invocation, Invocation::Panel { .. });
        let run = runner.serial.fetch_add(1, Ordering::Relaxed);
        let mut call = 0;
        let deadline = Instant::now()
            + if is_paste {
                Duration::from_millis(150)
            } else {
                Duration::from_secs(5)
            };
        let stop: Arc<dyn Fn() -> bool + Send + Sync> = {
            let app = app.clone();
            Arc::new(move || {
                Instant::now() >= deadline || !app.state::<Community>().is_enabled(official)
            })
        };
        let permissions = bundle.manifest.permissions.clone();
        let request_app = app.clone();
        execute(
            &bundle.code,
            &invocation,
            &values,
            stop,
            move |operation, args| {
                let state = request_app.state::<Community>();
                let runner = &state.runtime;
                if is_paste
                    || (is_panel && !operation.starts_with("notes."))
                    || !allowed(&permissions, &operation)
                    || !state.is_enabled(official)
                {
                    return reject("This plugin action does not have that permission.");
                }
                call += 1;
                if call > MAX_CALLS || Instant::now() >= deadline || args.len() > MAX_MESSAGE {
                    return reject("The plugin exceeded its request limit.");
                }
                let Ok(args) = serde_json::from_str::<Vec<Value>>(&args) else {
                    return reject("Invalid plugin request.");
                };
                if !valid_args(&operation, &args) {
                    return reject("Invalid arguments to the Lode API.");
                }
                let (reply, response) = mpsc::sync_channel(1);
                if let Ok(mut waiting) = runner.waiting.lock() {
                    *waiting = Some(Waiting { run, call, reply });
                } else {
                    return reject("Plugin request unavailable.");
                }
                if requests
                    .send(Request {
                        run,
                        call,
                        operation,
                        args,
                    })
                    .is_err()
                {
                    return reject("Lode is no longer receiving plugin requests.");
                }
                loop {
                    let remaining = deadline.saturating_duration_since(Instant::now());
                    if remaining.is_zero() || !state.is_enabled(official) {
                        return reject("The plugin stopped or timed out.");
                    }
                    match response.recv_timeout(remaining.min(Duration::from_millis(50))) {
                        Ok(response) => return response,
                        Err(mpsc::RecvTimeoutError::Timeout) => {}
                        Err(mpsc::RecvTimeoutError::Disconnected) => {
                            return reject("The plugin request was cancelled.")
                        }
                    }
                }
            },
        )
    })
    .await
    .map_err(error)?
}

fn allowed(permissions: &[Permission], operation: &str) -> bool {
    match operation {
        "notes.list" | "notes.read" | "notes.open" => permissions.contains(&Permission::Read),
        "notes.create" => permissions.contains(&Permission::Write),
        "ai.open" => permissions.contains(&Permission::AskAi),
        "notice" => true,
        _ => false,
    }
}

fn valid_args(operation: &str, args: &[Value]) -> bool {
    let string = |index: usize, limit: usize| {
        args.get(index)
            .and_then(Value::as_str)
            .is_some_and(|value| value.len() <= limit)
    };
    match operation {
        "notes.list" => args.is_empty(),
        "notes.read" | "notes.open" => args.len() == 1 && string(0, 1024),
        "notes.create" => args.len() == 2 && string(0, 1024) && string(1, 256 * 1024),
        "notice" => args.len() == 1 && string(0, 300),
        "ai.open" => matches!(args, [scope] if matches!(scope.as_str(),
            Some("auto" | "selection" | "note" | "selected-notes" | "project-search"))),
        _ => false,
    }
}

fn execute(
    code: &str,
    invocation: &Invocation,
    values: &settings::Values,
    stop: Arc<dyn Fn() -> bool + Send + Sync>,
    bridge: impl FnMut(String, String) -> String + 'static,
) -> Result<Option<Output>> {
    let runtime = Runtime::new().map_err(error)?;
    runtime.set_memory_limit(16 * 1024 * 1024);
    runtime.set_max_stack_size(256 * 1024);
    let should_stop = stop.clone();
    runtime.set_interrupt_handler(Some(Box::new(move || should_stop())));
    let context = Context::full(&runtime).map_err(error)?;
    context.with(|ctx| {
        #[derive(Serialize)]
        struct Input<'a> {
            #[serde(flatten)]
            invocation: &'a Invocation,
            settings: &'a settings::Values,
        }
        let invocation_json = serde_json::to_string(&Input {
            invocation,
            settings: values,
        })
        .map_err(error)?;
        let run = (|| -> rquickjs::Result<Option<String>> {
            let prepare: Function = ctx.eval(BOOTSTRAP)?;
            let bridge = Function::new(ctx.clone(), MutFn::new(bridge))?;
            let execute: Function = prepare.call((bridge, invocation_json))?;
            ctx.eval::<(), _>(code)?;
            let job: Promise = execute.call(())?;
            if matches!(invocation, Invocation::Command { .. }) {
                job.finish::<()>()?;
                Ok(None)
            } else {
                job.finish::<String>().map(Some)
            }
        })();
        if stop() {
            return Err("The plugin stopped or timed out.".into());
        }
        let Some(output) = run.map_err(|err| describe(&ctx, err))? else {
            return Ok(None);
        };
        if output.len() > MAX_OUTPUT {
            return Err("The plugin returned too much text.".into());
        }
        if matches!(invocation, Invocation::Panel { .. }) {
            return PanelView::parse(&output).map(Output::Panel).map(Some);
        }
        Ok(Some(Output::Paste(output)))
    })
}

fn describe(ctx: &Ctx<'_>, err: rquickjs::Error) -> String {
    if err.is_exception() {
        // Do not read attacker-defined getters or stringify arbitrary exceptions after execution.
        if let Some(text) = ctx
            .catch()
            .as_string()
            .and_then(|value| value.to_string().ok())
        {
            return text.chars().take(240).collect();
        }
        "Plugin JavaScript failed. Check the entry point and the documented API.".into()
    } else {
        format!("Plugin JavaScript failed: {err}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paste() -> Invocation {
        Invocation::Paste {
            markdown: "  hello  ".into(),
            source: PasteSource::Text,
        }
    }

    #[test]
    fn paste_harness_has_no_ambient_host_access() {
        let code = r#"var LodePlugin = { default: { async paste({ markdown }) {
          if (typeof fetch !== 'undefined' || typeof window !== 'undefined' || typeof process !== 'undefined'
            || typeof require !== 'undefined' || typeof __TAURI_INTERNALS__ !== 'undefined' || typeof Atomics !== 'undefined') {
            throw 'unexpected host global';
          }
          return (await Promise.resolve(markdown)).trim();
        } } };"#;
        let value = execute(
            code,
            &paste(),
            &settings::Values::new(),
            Arc::new(|| false),
            |_, _| panic!("A paste hook must not call the bridge"),
        );
        assert!(matches!(value.unwrap(), Some(Output::Paste(text)) if text == "hello"));
    }

    #[test]
    fn command_waits_for_host_replies_and_checks_capabilities() {
        let code = r#"var LodePlugin = { default: { commands: { async test({ notes, notice, settings }) {
          if (!Object.isFrozen(settings) || settings.greeting !== 'Hello') throw 'wrong command settings';
          const text = await notes.read('Note.md');
          try { await notes.create('Disallowed.md', 'test'); } catch (_) { await notice(text); return; }
          throw 'write should not be allowed';
        } } } };"#;
        let mut calls = 0;
        let job = Invocation::Command {
            command: "test".into(),
        };
        let settings = serde_json::from_value(json!({ "greeting": "Hello" })).unwrap();
        let result = execute(
            code,
            &job,
            &settings,
            Arc::new(|| false),
            move |operation, args| {
                calls += 1;
                let args: Vec<Value> = serde_json::from_str(&args).unwrap();
                assert!(valid_args(&operation, &args));
                match (
                    calls,
                    operation.as_str(),
                    allowed(&[Permission::Read], &operation),
                ) {
                    (1, "notes.read", true) => {
                        assert_eq!(args[0], "Note.md");
                        json!({ "ok": true, "value": "hello" }).to_string()
                    }
                    (2, "notes.create", false) => reject("Not allowed"),
                    (3, "notice", true) => {
                        assert_eq!(args[0], "hello");
                        json!({ "ok": true, "value": null }).to_string()
                    }
                    unexpected => panic!("Unexpected request: {unexpected:?}"),
                }
            },
        );
        assert!(matches!(result, Ok(None)), "{result:?}");
    }

    #[test]
    fn ai_command_opens_the_dialog_without_getting_project_data() {
        let encoded = json!({
            "format": 1,
            "manifest": {
                "id": "test.ai-dialog",
                "name": "AI dialog test",
                "author": "Lode",
                "description": "Exercises the host AI command bridge.",
                "version": "1.0.0",
                "apiVersion": 1,
                "permissions": ["ai:ask"],
                "commands": [{ "id": "ask-note", "title": "Ask about note", "noteMenu": true }]
            },
            "code": r#"globalThis.LodePlugin = {
                default: { commands: { 'ask-note': ({ ai }) => ai.open('note') } }
            };"#,
        })
        .to_string();
        let bundle = Bundle::decode(encoded.as_bytes()).unwrap();
        let permissions = bundle.manifest.permissions;
        assert!(allowed(&permissions, "ai.open"));
        assert!(!allowed(&permissions, "notes.list"));
        assert!(!allowed(&[Permission::Read], "ai.open"));
        assert!(!valid_args("ai.open", &[json!("note"), json!("other.md")]));
        let result = execute(
            &bundle.code,
            &Invocation::Command {
                command: "ask-note".into(),
            },
            &settings::Values::new(),
            Arc::new(|| false),
            |operation, args| {
                assert_eq!(operation, "ai.open");
                let args: Vec<Value> = serde_json::from_str(&args).unwrap();
                assert!(valid_args(&operation, &args));
                assert_eq!(args, vec![json!("note")]);
                json!({ "ok": true, "value": null }).to_string()
            },
        );
        assert!(matches!(result, Ok(None)), "{result:?}");
    }

    #[test]
    fn paste_can_read_settings_without_host_calls() {
        let code = r#"var LodePlugin = { default: { paste({ markdown, settings }) {
          if (!Object.isFrozen(settings)) throw 'mutable settings';
          return settings.trim ? markdown.trim() : markdown;
        } } };"#;
        let settings = serde_json::from_value(json!({ "trim": false })).unwrap();
        let result = execute(
            code,
            &paste(),
            &settings,
            Arc::new(|| false),
            |_, _| unreachable!(),
        );
        assert!(matches!(result.unwrap(), Some(Output::Paste(text)) if text == "  hello  "));
    }

    #[test]
    fn plugin_panel_round_trips_actions_and_state() {
        let code = r#"var LodePlugin = { default: { panels: { review: async ({ action, state, notes, settings }) => {
          if (typeof window !== 'undefined' || typeof fetch !== 'undefined') throw 'unexpected host global';
          if (!Object.isFrozen(settings) || settings.deck !== 'General') throw 'wrong panel settings';
          if (action === null && state === null) {
            const question = await notes.read('Deck.md');
            return { state: 'card-1', blocks: [{ type: 'text', text: question }, { type: 'button', label: 'Reveal', action: 'reveal' }] };
          }
          if (action !== 'reveal' || state !== 'card-1') throw 'wrong action or state';
          return { blocks: [{ type: 'heading', text: 'Answer' }] };
        } } } };"#;
        let settings = serde_json::from_value(json!({ "deck": "General" })).unwrap();
        let run = |action, state| {
            execute(
                code,
                &Invocation::Panel {
                    panel: "review".into(),
                    action,
                    state,
                },
                &settings,
                Arc::new(|| false),
                |operation, args| {
                    assert_eq!(operation, "notes.read");
                    assert_eq!(args, r#"["Deck.md"]"#);
                    json!({ "ok": true, "value": "Question" }).to_string()
                },
            )
            .unwrap()
            .unwrap()
        };
        let Output::Panel(view) = run(None, None) else {
            panic!("expected a panel view")
        };
        assert!(matches!(&view.blocks[0], PanelBlock::Text { text } if text == "Question"));
        assert!(matches!(&view.blocks[1], PanelBlock::Button { action, .. } if action == "reveal"));
        assert_eq!(view.state.as_deref(), Some("card-1"));
        assert_eq!(
            serde_json::to_value(run(Some("reveal".into()), view.state)).unwrap(),
            json!({
                "blocks": [{ "type": "heading", "text": "Answer" }]
            })
        );
    }

    #[test]
    fn plugin_panel_rejects_undeclared_hooks_and_invalid_views() {
        let manifest: Manifest = serde_json::from_value(json!({
            "id": "test.review", "name": "Review", "author": "Lode", "description": "Review cards",
            "version": "1.0.0", "apiVersion": 1, "permissions": ["vault:read"],
            "panels": [{ "id": "review", "title": "Review cards" }]
        }))
        .unwrap();
        assert!(manifest.validate().is_ok());
        let mut duplicate = manifest.clone();
        duplicate.panels.push(manifest.panels[0].clone());
        assert!(duplicate.validate().is_err());
        let invocation = |panel: &str, action: Option<String>, state| Invocation::Panel {
            panel: panel.into(),
            action,
            state,
        };
        assert!(invocation("review", None, None).declared(&manifest));
        assert!(!invocation("missing", None, None).declared(&manifest));
        assert!(!invocation("review", Some("Bad action".into()), None).declared(&manifest));
        assert!(
            !invocation("review", None, Some("x".repeat(MAX_PANEL_STATE + 1))).declared(&manifest)
        );
        for output in [
            json!({ "blocks": [{ "type": "html", "text": "<p>hi</p>" }] }),
            json!({ "blocks": [{ "type": "button", "label": "Click", "action": "..." }] }),
            json!({ "blocks": [], "state": "x".repeat(MAX_PANEL_STATE + 1) }),
            json!({ "blocks": vec![json!({ "type": "text", "text": "hi" }); 65] }),
        ] {
            assert!(PanelView::parse(&output.to_string()).is_err());
        }
    }

    #[test]
    fn an_infinite_hook_does_not_hang_lode() {
        let code = "var LodePlugin = { default: { async paste() { await 0; while (true) {} } } };";
        let start = Instant::now();
        let result = execute(
            code,
            &paste(),
            &settings::Values::new(),
            Arc::new(move || start.elapsed() > Duration::from_millis(50)),
            |_, _| unreachable!(),
        );
        assert!(result.unwrap_err().contains("timed out"));
        assert!(start.elapsed() < Duration::from_secs(2));
    }
}
