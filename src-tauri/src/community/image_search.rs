use super::{ai, native_helpers::official_session, Permission, Result};
use serde_json::{json, Value};
use std::time::Duration;
use tauri::WebviewWindow;
use tokio::sync::Semaphore;

const PLUGIN: &str = "lode-tools.image-grids";
const SERVER: &str = "http://127.0.0.1:8080";
const MODEL: &str = "lode-images";
static INFERENCE: Semaphore = Semaphore::const_new(1);

fn answer(reply: &Value) -> Result<String> {
    if reply["choices"][0]["finish_reason"] != "stop" {
        return Err("incomplete-response".into());
    }
    reply["choices"][0]["message"]["content"]
        .as_str()
        .filter(|text| !text.trim().is_empty())
        .map(str::to_owned)
        .ok_or_else(|| "invalid-response".into())
}

#[tauri::command]
pub async fn community_image_search(
    window: WebviewWindow,
    token: String,
    image: String,
    prompt: String,
) -> Result<String> {
    let _slot = INFERENCE.acquire().await.map_err(|_| "unavailable")?;
    let identity = official_session(&window, &token, PLUGIN)?;
    if !identity
        .project_grants
        .contains(&Permission::AttachmentRead)
    {
        return Err("permission-denied".into());
    }
    if image.len() > 4 * 1024 * 1024
        || !image.starts_with("data:image/jpeg;base64,/9j/")
        || prompt.trim().is_empty()
        || prompt.len() > 4096
    {
        return Err("invalid-input".into());
    }
    let client = ai::client(true, Duration::from_secs(180))?;
    // Port 8080 may belong to another service. Verify the configured alias before sending pixels.
    let models = client
        .get(format!("{SERVER}/v1/models"))
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .map_err(|_| "server-unavailable")?
        .error_for_status()
        .map_err(|_| "server-rejected")?;
    let models = ai::read_json(models).await.map_err(|_| "server-rejected")?;
    if !models["data"]
        .as_array()
        .is_some_and(|models| models.iter().any(|model| model["id"] == MODEL))
    {
        return Err("server-rejected".into());
    }
    official_session(&window, &token, PLUGIN)?;
    let regions = json!({
        "type": "array",
        "items": {
            "type": "object",
            "properties": {
                "text": { "type": "string" },
                "bbox_2d": { "anyOf": [
                    { "type": "array", "items": { "type": "integer" }, "minItems": 4, "maxItems": 4 },
                    { "type": "null" }
                ] }
            },
            "required": ["text", "bbox_2d"],
            "additionalProperties": false
        }
    });
    let request = json!({
        "model": MODEL,
        "stream": false,
        "temperature": 0,
        "max_tokens": 4096,
        "response_format": {
            "type": "json_schema",
            "json_schema": {
                "name": "image_regions",
                "schema": {
                    "type": "object",
                    "properties": { "regions": regions },
                    "required": ["regions"],
                    "additionalProperties": false
                }
            }
        },
        "messages": [{ "role": "user", "content": [
            { "type": "image_url", "image_url": { "url": image } },
            { "type": "text", "text": prompt }
        ] }]
    });
    let response = client
        .post(format!("{SERVER}/v1/chat/completions"))
        .header("content-type", "application/json")
        .body(request.to_string())
        .send()
        .await
        .map_err(|error| {
            if error.is_timeout() {
                "timed-out"
            } else {
                "server-unavailable"
            }
        })?;
    if !response.status().is_success() {
        return Err("server-rejected".into());
    }
    let result = answer(
        &ai::read_json(response)
            .await
            .map_err(|_| "invalid-response")?,
    )?;
    official_session(&window, &token, PLUGIN)?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn image_search_rejects_truncated_or_empty_model_output() {
        for (reason, content) in [("length", "{}"), ("stop", "")] {
            assert!(answer(&json!({
                "choices": [{ "finish_reason": reason, "message": { "content": content } }]
            }))
            .is_err());
        }
        assert_eq!(
            answer(&json!({
                "choices": [{ "finish_reason": "stop", "message": { "content": "{}" } }]
            }))
            .unwrap(),
            "{}"
        );
    }
}
