use super::*;
use std::collections::BTreeSet;

#[tauri::command]
pub async fn community_ai_list_models(
    app: AppHandle,
    state: State<'_, Community>,
    id: String,
    sha256: String,
    request: String,
    provider: Provider,
    endpoint: Option<String>,
) -> Result<Vec<String>> {
    let url = models_url(provider, endpoint.as_deref().unwrap_or_default().trim())?;
    let slot = key_slot(provider, endpoint.as_deref())?;
    run_job(&app, &state, id, &sha256, request, |state| {
        let key = provider_key(&app, &state.ai, provider, &slot)?;
        Ok(list_models(provider, url, key))
    })
    .await
}

fn models_url(provider: Provider, endpoint: &str) -> Result<Url> {
    let api = match provider {
        Provider::OpenAi => "https://api.openai.com/v1/models",
        Provider::Claude => "https://api.anthropic.com/v1/models?limit=1000",
        Provider::Gemini => "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",
        Provider::HuggingFace => "https://router.huggingface.co/v1/models",
        Provider::Local | Provider::Custom => {
            let mut url = if provider == Provider::Local {
                local_url(endpoint)?
            } else {
                custom_url(endpoint)?
            };
            url.path_segments_mut().unwrap().pop().pop().push("models");
            return Ok(url);
        }
    };
    Ok(Url::parse(api).unwrap())
}

async fn list_models(provider: Provider, url: Url, key: Option<String>) -> Result<Vec<String>> {
    let client = client(provider == Provider::Local, Duration::from_secs(10))?;
    let mut models = BTreeSet::new();
    let mut cursor: Option<(&str, String)> = None;
    for _ in 0..4 {
        let mut page_url = url.clone();
        if let Some((parameter, token)) = cursor.take() {
            page_url.query_pairs_mut().append_pair(parameter, &token);
        }
        let response = authenticate(client.get(page_url), provider, key.as_deref())
            .send()
            .await
            .map_err(|_| "Could not load models. Check your connection or local server address.")?;
        match response.status().as_u16() {
            200..=299 => (),
            401 | 403 => return Err(
                "The provider refused access to its model list. Check your key and permissions."
                    .into(),
            ),
            404 | 405 => return Err(
                "This API does not provide a model list at this URL. Enter the model ID manually."
                    .into(),
            ),
            code => return Err(format!("Could not load models (HTTP {code}).")),
        }
        let page = read_json_with_limit(response, 2 * 1024 * 1024, "The model list was too large.")
            .await?;
        let entries = if provider == Provider::Gemini {
            "models"
        } else {
            "data"
        };
        let entries = page[entries]
            .as_array()
            .ok_or("The provider did not return a model list.")?;
        models.extend(
            entries
                .iter()
                .filter_map(|entry| model_id(provider, entry).map(str::to_owned)),
        );
        cursor = match provider {
            Provider::Gemini => page["nextPageToken"]
                .as_str()
                .filter(|token| !token.is_empty())
                .map(|token| ("pageToken", token.to_owned())),
            Provider::Claude if page["has_more"] == true => Some((
                "after_id",
                page["last_id"]
                    .as_str()
                    .filter(|id| !id.is_empty())
                    .ok_or("The provider returned an invalid model list cursor.")?
                    .to_owned(),
            )),
            _ => None,
        };
        if cursor.is_none() {
            return Ok(models.into_iter().collect());
        }
    }
    Err("The provider returned too many pages of models. Enter the model ID manually.".into())
}

fn model_id(provider: Provider, entry: &Value) -> Option<&str> {
    if provider == Provider::Gemini {
        let methods = entry["supportedGenerationMethods"].as_array()?;
        let id = entry["name"].as_str()?.strip_prefix("models/")?;
        return (methods.iter().any(|method| method == "generateContent")
            && valid_gemini_model_id(id))
        .then_some(id);
    }
    entry["id"].as_str().filter(|id| valid_model_id(id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader, Write},
        net::TcpListener,
        thread,
    };

    #[test]
    fn discovery_reuses_connection_url_rules() {
        let local = models_url(
            Provider::Local,
            "http://localhost:11434/v1/chat/completions",
        )
        .unwrap();
        assert_eq!(local.as_str(), "http://127.0.0.1:11434/v1/models");
        assert!(models_url(Provider::Local, "http://example.com/v1").is_err());
        for endpoint in [
            "https://example.com/team/api/v1/",
            "https://example.com/team/api/v1/chat/completions",
        ] {
            let custom = models_url(Provider::Custom, endpoint).unwrap();
            assert_eq!(custom.as_str(), "https://example.com/team/api/v1/models");
        }
        assert!(models_url(Provider::Custom, "http://example.com/v1").is_err());
    }

    #[test]
    fn gemini_discovery_follows_pages_and_returns_generation_model_ids() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = Url::parse(&format!(
            "http://{}/v1beta/models?pageSize=1000",
            listener.local_addr().unwrap()
        ))
        .unwrap();
        let server = thread::spawn(move || {
            for (query, reply) in [
                (
                    "pageSize=1000",
                    json!({ "nextPageToken": "cursor+/", "models": [
                    { "name": "models/gemini-flash", "supportedGenerationMethods": ["generateContent"] },
                    { "name": "models/embedding", "supportedGenerationMethods": ["embedContent"] }
                ] }),
                ),
                (
                    "pageSize=1000&pageToken=cursor%2B%2F",
                    json!({ "models": [
                    { "name": "models/gemini-pro", "supportedGenerationMethods": ["generateContent"] },
                    { "name": "models/gemini-flash", "supportedGenerationMethods": ["generateContent"] }
                ] }),
                ),
            ] {
                let (mut stream, _) = listener.accept().unwrap();
                stream
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                let mut reader = BufReader::new(&mut stream);
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                assert_eq!(
                    line.trim_end(),
                    format!("GET /v1beta/models?{query} HTTP/1.1")
                );
                let mut headers = Vec::new();
                loop {
                    line.clear();
                    assert_ne!(reader.read_line(&mut line).unwrap(), 0);
                    if line == "\r\n" {
                        break;
                    }
                    headers.push(line.trim_end().to_ascii_lowercase());
                }
                assert!(headers
                    .iter()
                    .any(|line| line == "x-goog-api-key: test-key"));
                let reply = reply.to_string();
                write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}",
                    reply.len()
                )
                .unwrap();
            }
        });
        let models = tauri::async_runtime::block_on(list_models(
            Provider::Gemini,
            url,
            Some("test-key".into()),
        ))
        .unwrap();
        assert_eq!(models, ["gemini-flash", "gemini-pro"]);
        server.join().unwrap();
    }
}
