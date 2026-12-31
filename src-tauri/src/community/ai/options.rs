use super::*;

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(super) enum Speed {
    Standard,
    Fast,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelOptions {
    thinking_levels: Vec<String>,
    fast: bool,
}

const BASIC: &[&str] = &["low", "medium", "high"];
const EXTENDED: &[&str] = &["low", "medium", "high", "xhigh"];
const MAX: &[&str] = &["low", "medium", "high", "xhigh", "max"];
const MINIMAL: &[&str] = &["minimal", "low", "medium", "high"];

fn family(model: &str, id: &str) -> bool {
    model == id
        || model.strip_prefix(id).is_some_and(|suffix| {
            suffix.len() == 11
                && suffix.as_bytes().iter().enumerate().all(|(index, byte)| {
                    if matches!(index, 0 | 5 | 8) {
                        *byte == b'-'
                    } else {
                        byte.is_ascii_digit()
                    }
                })
        })
}

pub(super) fn claude_fast_preview(model: &str) -> bool {
    family(model, "claude-opus-5")
}

fn hosted_options(provider: Provider, model: &str) -> ModelOptions {
    let matches = |ids: &[&str]| ids.iter().any(|id| family(model, id));
    let (thinking, fast): (&[&str], bool) = match provider {
        Provider::OpenAi => {
            let thinking: &[&str] = if matches(&[
                "gpt-6.3-astra",
                "gpt-6.2-astra",
                "gpt-6.2-sol",
                "gpt-6-astra",
                "gpt-6.1-sol",
            ]) {
                EXTENDED
            } else if matches(&[
                "gpt-6.1-terra",
                "gpt-6-sol",
                "gpt-6-luna",
                "gpt-5.6-sol",
                "gpt-5.6-terra",
                "gpt-5.6-luna",
                "gpt-5.5",
                "gpt-5.4",
                "gpt-5.4-mini",
                "gpt-5.4-nano",
                "gpt-5.2",
            ]) {
                &["none", "low", "medium", "high", "xhigh"]
            } else if matches(&["gpt-5.1"]) {
                &["none", "low", "medium", "high"]
            } else if matches(&["gpt-5", "gpt-5-mini", "gpt-5-nano"]) {
                MINIMAL
            } else if matches(&["o1", "o3", "o3-mini", "o4-mini"]) {
                BASIC
            } else {
                &[]
            };
            let fast = matches(&[
                "gpt-6.2-astra",
                "gpt-6.2-sol",
                "gpt-6-astra",
                "gpt-6.1-sol",
                "gpt-6.1-terra",
                "gpt-6-sol",
                "gpt-6-luna",
                "gpt-5.6-sol",
                "gpt-5.5",
                "gpt-5.4",
                "gpt-5.4-mini",
                "gpt-5.2",
                "gpt-5",
                "gpt-5-mini",
            ]);
            (thinking, fast)
        }
        Provider::Claude => {
            let fast = matches(&[
                "claude-fable-5-2",
                "claude-mythos-5-2",
                "claude-opus-5-5",
                "claude-opus-5",
            ]);
            let thinking: &[&str] = if fast
                || matches(&[
                    "claude-fable-5-1",
                    "claude-mythos-5-1",
                    "claude-fable-5",
                    "claude-mythos-5",
                    "claude-opus-5-6",
                    "claude-sonnet-5-6",
                    "claude-sonnet-5-5",
                    "claude-sonnet-5",
                    "claude-haiku-5-5",
                    "claude-opus-4-8",
                    "claude-opus-4-7",
                ]) {
                MAX
            } else if matches(&["claude-opus-4-6", "claude-sonnet-4-6"]) {
                &["low", "medium", "high", "max"]
            } else {
                &[]
            };
            (thinking, fast)
        }
        Provider::Gemini => {
            if matches(&["gemini-helium"]) {
                (&["minimal", "low", "medium", "high", "xhigh"][..], true)
            } else if matches(&["gemini-4-neon", "gemini-4-hydrogen"]) {
                (EXTENDED, true)
            } else if matches(&[
                "gemini-4-carbon",
                "gemini-3.8-flash",
                "gemini-3.1-pro-preview",
            ]) {
                (BASIC, true)
            } else if matches(&[
                "gemini-3.6-flash",
                "gemini-3.5-flash-lite",
                "gemini-3.1-flash-lite",
                "gemini-3-flash-preview",
            ]) {
                (MINIMAL, true)
            } else if matches(&["gemini-3-pro-preview"]) {
                (&["low", "high"][..], false)
            } else if matches(&["gemini-2.5-flash-lite"]) {
                (&["none", "low", "medium", "high"][..], true)
            } else {
                (&[][..], false)
            }
        }
        _ => (&[][..], false),
    };
    ModelOptions {
        thinking_levels: thinking.iter().map(|level| (*level).to_owned()).collect(),
        fast,
    }
}

fn valid_level(level: &str) -> bool {
    slug(level, 32)
}

fn ollama_levels(response: &Value) -> Vec<String> {
    if let Some(values) = response["thinking"]["values"].as_array() {
        let mut levels = Vec::new();
        for value in values.iter().take(16) {
            let level = match value {
                Value::Bool(true) => "true",
                Value::Bool(false) => "none",
                Value::String(level) if valid_level(level) => level,
                _ => continue,
            };
            if !levels.iter().any(|saved| saved == level) {
                levels.push(level.to_owned());
            }
        }
        return levels;
    }
    if response["model_info"]["general.architecture"] == "gptoss" {
        return BASIC.iter().map(|level| (*level).to_owned()).collect();
    }
    if response["capabilities"]
        .as_array()
        .is_some_and(|values| values.iter().any(|value| value == "thinking"))
    {
        return vec!["none".into(), "true".into()];
    }
    Vec::new()
}

#[tauri::command]
pub async fn community_ai_model_options(
    app: AppHandle,
    state: State<'_, Community>,
    id: String,
    sha256: String,
    provider: Provider,
    endpoint: Option<String>,
    model: String,
) -> Result<ModelOptions> {
    {
        let _guard = state.store.lock().map_err(error)?;
        authorize(&app, &state, &id, &sha256)?;
    }
    let model = model_id(provider, &model)?;
    if provider != Provider::Local {
        return Ok(hosted_options(
            provider,
            model.strip_prefix("models/").unwrap_or(&model),
        ));
    }
    let mut url = local_url(endpoint.as_deref().unwrap_or_default())?;
    url.set_path("/api/show");
    // A metadata lookup has no prompt or credentials and does not occupy the chat job.
    let options = crate::offline::online(async {
        let client = client(true, Duration::from_secs(3))?;
        let response = client
            .post(url)
            .header("content-type", "application/json")
            .body(json!({ "model": model }).to_string())
            .send()
            .await
            .map_err(|_| "Could not reach the local AI server.")?;
        if !response.status().is_success() {
            return Ok::<_, String>(ModelOptions::default());
        }
        let value = read_json_with_limit(
            response,
            2 * 1024 * 1024,
            "The model metadata was too large.",
        )
        .await?;
        Ok(ModelOptions {
            thinking_levels: ollama_levels(&value),
            fast: false,
        })
    })
    .await??;
    authorize(&app, &state, &id, &sha256)?;
    Ok(options)
}

pub(super) fn apply(ask: &Ask, model: &str, body: &mut Value) -> Result<()> {
    if ask.thinking_level.is_none() && ask.speed.is_none() {
        return Ok(());
    }
    let options = hosted_options(ask.provider, model.strip_prefix("models/").unwrap_or(model));
    if let Some(level) = ask.thinking_level.as_deref() {
        let supported = if ask.provider == Provider::Local {
            valid_level(level)
        } else {
            options
                .thinking_levels
                .iter()
                .any(|available| available == level)
        };
        if !supported {
            return Err("This model does not support the selected thinking level.".into());
        }
        match ask.provider {
            Provider::Local => {
                body["reasoning_effort"] = json!(if level == "true" { "medium" } else { level });
                body["max_tokens"] = json!(8192);
            }
            Provider::OpenAi => {
                body["reasoning_effort"] = json!(level);
                body["max_completion_tokens"] = json!(8192);
            }
            Provider::Claude => {
                body["output_config"] = json!({ "effort": level });
                body["max_tokens"] = json!(8192);
            }
            Provider::Gemini => {
                let config = &mut body["generationConfig"];
                config["thinkingConfig"] = if model.starts_with("gemini-2.5-")
                    || model.starts_with("models/gemini-2.5-")
                {
                    json!({ "thinkingBudget": match level { "none" => 0, "low" => 512, "medium" => 2048, _ => 4096 } })
                } else {
                    json!({ "thinkingLevel": level.to_ascii_uppercase() })
                };
                config["maxOutputTokens"] = json!(8192);
            }
            _ => {}
        }
    }
    if let Some(speed) = ask.speed {
        if !options.fast {
            return Err("This model does not support the selected response speed.".into());
        }
        let fast = speed == Speed::Fast;
        match ask.provider {
            Provider::OpenAi => {
                body["service_tier"] = json!(if fast { "priority" } else { "default" })
            }
            Provider::Claude => body["speed"] = json!(if fast { "fast" } else { "standard" }),
            Provider::Gemini => {
                body["service_tier"] = json!(if fast { "priority" } else { "standard" })
            }
            _ => {}
        }
    }
    Ok(())
}

pub(super) fn has_overrides(provider: Provider, body: &Value) -> bool {
    match provider {
        Provider::Local => body.get("reasoning_effort").is_some(),
        Provider::OpenAi => {
            body.get("reasoning_effort").is_some() || body.get("service_tier").is_some()
        }
        Provider::Claude => body.get("output_config").is_some() || body.get("speed").is_some(),
        Provider::Gemini => {
            body["generationConfig"].get("thinkingConfig").is_some()
                || body.get("service_tier").is_some()
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ollama_offers_only_reported_thinking_modes() {
        assert_eq!(
            ollama_levels(&json!({ "thinking": { "values": [false, true, "deep", "bad/value"] } })),
            ["none", "true", "deep"],
        );
        assert_eq!(
            ollama_levels(&json!({ "capabilities": ["thinking"] })),
            ["none", "true"]
        );
        assert!(ollama_levels(&json!({ "capabilities": ["completion"] })).is_empty());
    }
}
