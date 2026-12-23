use reqwest::{redirect::Policy, Client, RequestBuilder};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::{sync::OnceLock, time::Duration};

const OLLAMA: &str = "http://127.0.0.1:11434";
const MAX_INPUTS: usize = 16;
const MAX_DIMENSIONS: usize = 4096;

#[derive(Deserialize)]
struct ModelList {
    models: Vec<Model>,
}

#[derive(Deserialize)]
struct Model {
    name: String,
    digest: String,
    size: u64,
    remote_host: Option<String>,
    remote_model: Option<String>,
}

#[derive(Deserialize)]
struct Embeddings {
    embeddings: Vec<Vec<f32>>,
}

#[derive(Serialize)]
pub struct SearchEmbeddings {
    pub(crate) digest: String,
    pub(crate) embeddings: Vec<Vec<f32>>,
}

fn local_model_name(model: &str) -> Option<String> {
    let model = model.trim().to_ascii_lowercase();
    if model.is_empty()
        || model.len() > 120
        || !model.bytes().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'/' | b':')
        })
    {
        return None;
    }
    let (namespace, name) = model.rsplit_once('/').unwrap_or(("", &model));
    if model.starts_with('/')
        || model.contains("//")
        || namespace.contains(':')
        || name.is_empty()
        || name.matches(':').count() > 1
        || name.starts_with(':')
        || name.ends_with(':')
        || name.ends_with(":cloud")
        || name.ends_with("-cloud")
    {
        return None;
    }
    Some(if name.contains(':') {
        model
    } else {
        format!("{model}:latest")
    })
}

fn installed_local_model(models: ModelList, name: &str) -> Option<Model> {
    models.models.into_iter().find(|model| {
        model.name.eq_ignore_ascii_case(name)
            && model.size > 0
            && !model.digest.is_empty()
            && model.remote_host.as_deref().unwrap_or_default().is_empty()
            && model.remote_model.as_deref().unwrap_or_default().is_empty()
    })
}

async fn read_response<T: DeserializeOwned>(request: RequestBuilder) -> Result<T, String> {
    let mut response = request
        .send()
        .await
        .map_err(|_| "Could not reach local Ollama. Start it on port 11434 and try again.")?;
    if !response.status().is_success() {
        return Err(format!(
            "Ollama could not complete the request (HTTP {}). Check the local embedding model name.",
            response.status().as_u16()
        ));
    }
    let mut data = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Could not read the Ollama response.")?
    {
        if data.len() + chunk.len() > 4 * 1024 * 1024 {
            return Err("The Ollama response was too large.".into());
        }
        data.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&data).map_err(|_| "Ollama returned an unreadable response.".into())
}

async fn embedding_model(name: &str) -> Result<(&'static Client, Model), String> {
    let name = local_model_name(name).ok_or("Enter the name of an installed local Ollama model.")?;
    static CLIENT: OnceLock<Result<Client, reqwest::Error>> = OnceLock::new();
    let client = CLIENT
        .get_or_init(|| {
            crate::http::client_builder()
                .no_proxy()
                .redirect(Policy::none())
                .connect_timeout(Duration::from_secs(3))
                .timeout(Duration::from_secs(60))
                .build()
        })
        .as_ref()
        .map_err(|_| "Could not initialize the local Ollama connection.")?;
    let models = read_response(client.get(format!("{OLLAMA}/api/tags"))).await?;
    let model = installed_local_model(models, &name)
        .ok_or("Install a local embedding model in Ollama, then enter its exact name.")?;
    Ok((client, model))
}

pub(crate) async fn search_embedding_digest(model: &str) -> Result<String, String> {
    embedding_model(model).await.map(|(_, model)| model.digest)
}

#[tauri::command]
pub async fn search_embeddings(
    model: String,
    inputs: Vec<String>,
) -> Result<SearchEmbeddings, String> {
    if inputs.is_empty()
        || inputs.len() > MAX_INPUTS
        || inputs.iter().any(|text| text.trim().is_empty() || text.len() > 8_000)
    {
        return Err("The embedding input was empty or exceeded the size limit.".into());
    }
    let (client, model) = embedding_model(&model).await?;
    let body = serde_json::json!({ "model": model.name, "input": inputs });
    let result: Embeddings = read_response(
        client
            .post(format!("{OLLAMA}/api/embed"))
            .header("content-type", "application/json")
            .body(body.to_string()),
    )
    .await?;
    let dimension = result.embeddings.first().map_or(0, Vec::len);
    if result.embeddings.len() != inputs.len()
        || !(1..=MAX_DIMENSIONS).contains(&dimension)
        || result.embeddings.iter().any(|vector| {
            vector.len() != dimension || vector.iter().any(|value| !value.is_finite())
        })
    {
        return Err("Ollama did not return valid embedding vectors.".into());
    }
    Ok(SearchEmbeddings {
        digest: model.digest,
        embeddings: result.embeddings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn search_embeddings_accepts_installed_models_and_rejects_cloud_aliases() {
        assert_eq!(
            local_model_name(" Nomic-embed-text ").as_deref(),
            Some("nomic-embed-text:latest")
        );
        assert_eq!(local_model_name("embedding:cloud"), None);
        assert_eq!(local_model_name("embedding:example-cloud"), None);
        assert_eq!(local_model_name("https://example.com"), None);
        let models = || {
            serde_json::from_value(serde_json::json!({ "models": [
            { "name": "remote:latest", "digest": "a", "size": 1, "remote_host": "https://example.com" },
            { "name": "local:latest", "digest": "b", "size": 10 },
        ]})).unwrap()
        };
        assert!(installed_local_model(models(), "remote:latest").is_none());
        assert_eq!(
            installed_local_model(models(), "local:latest")
                .unwrap()
                .digest,
            "b"
        );
    }
}
