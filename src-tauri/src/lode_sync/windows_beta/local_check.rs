use super::*;

struct CredentialCleanup(Vec<u16>);

impl Drop for CredentialCleanup {
    fn drop(&mut self) {
        let _ = credentials::write(&self.0, None);
    }
}

async fn reply(request: reqwest::RequestBuilder) -> Result<Value, String> {
    let response = request
        .send()
        .await
        .map_err(|_| "Local test service unavailable.")?;
    if !response.status().is_success() {
        return Err(format!("Local test service returned {}", response.status()));
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|_| "Missing local response.")?;
    serde_json::from_slice(&bytes).map_err(|_| "Expected local JSON response.".into())
}

async fn inbox_code(api: &Api, email: &str, seen: &mut Vec<String>) -> Result<String, String> {
    let mut search = Url::parse("http://127.0.0.1:54324/api/v1/search").unwrap();
    search
        .query_pairs_mut()
        .append_pair("query", &format!("to:{email}"));
    for _ in 0..10 {
        let messages = reply(api.client.get(search.clone())).await?;
        let messages = messages["messages"]
            .as_array()
            .ok_or("Invalid Mailpit search response.")?;
        if let Some(id) = messages
            .iter()
            .filter_map(|message| message["ID"].as_str())
            .find(|id| !seen.iter().any(|previous| previous == id))
        {
            seen.push(id.to_owned());
            let message = reply(
                api.client
                    .get(format!("http://127.0.0.1:54324/api/v1/message/{id}")),
            )
            .await?;
            return message["HTML"]
                .as_str()
                .and_then(|html| html.split_once("<strong>"))
                .and_then(|(_, code)| code.split_once("</strong>"))
                .and_then(|(code, _)| otp(code).ok())
                .map(str::to_owned)
                .ok_or_else(|| "Expected a six-digit code in the OTP email template.".into());
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    Err("No new Lode sign-in email arrived in Mailpit.".into())
}

#[test]
#[ignore = "requires the local backend checkout, Supabase, Mailpit and a local service-role key"]
fn lode_sync_local_windows_account() {
    tauri::async_runtime::block_on(async {
        let api = configured()
            .expect("configure LODE_SYNC_URL and LODE_SYNC_PUBLISHABLE_KEY before building");
        assert_eq!(
            api.url.as_str(),
            "http://127.0.0.1:54321/",
            "test is for the default local stack only"
        );
        let admin = std::env::var("LODE_SYNC_TEST_SERVICE_ROLE_KEY")
            .expect("local-only key required for fixture cleanup");
        let local_backend = std::env::var_os("LODE_SYNC_TEST_BACKEND_DIR")
            .map(std::path::PathBuf::from)
            .filter(|path| path.is_absolute())
            .and_then(|path| dunce::canonicalize(path).ok())
            .expect("set LODE_SYNC_TEST_BACKEND_DIR to the absolute local backend checkout path");
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let email = format!("lode-windows-check-{nonce}@example.com");
        let target = CredentialCleanup(credentials::target(
            &format!("app.lode.test.{nonce}"),
            &api.url,
        ));
        let mut state = State {
            session: None,
            usage: None,
        };
        api.send_code(&email).await.expect("request signup code");

        let mut messages = vec![];
        let code = inbox_code(api, &email, &mut messages)
            .await
            .expect("signup code arrived in Mailpit");
        let tokens = api
            .verify_code(&email, &code)
            .await
            .expect("redeem the email code");
        let user = reply(
            api.client
                .get(api.url.join("auth/v1/user").unwrap())
                .header("apikey", &api.key)
                .bearer_auth(&tokens.access_token),
        )
        .await
        .expect("look up the signed-in local user");
        let user_id = user["id"].as_str().expect("signed-in user ID");

        // Clean up the user and message before reporting assertion failures.
        let result = async {
            state.remember(&target.0, tokens)?;
            let first = credentials::read(&target.0)?.ok_or("missing saved session")?;
            state.session = None; // Simulate loss of in-memory state on restart.
            if !state.restore(api, &target.0).await? {
                return Err("saved session did not restore".into());
            }
            let rotated = credentials::read(&target.0)?.ok_or("missing rotated session")?;
            if first == rotated {
                return Err("refresh token was not rotated".into());
            }
            let session = state.session.as_ref().ok_or("missing restored session")?;
            let usage = api.status(&session.access).await?;
            if session.email != email
                || usage.can_write
                || usage.bytes_used != 0
                || usage.bytes_limit != 5 * 1024_u64.pow(3)
            {
                return Err("unexpected account or entitlement after restore".into());
            }
            project::tests::verify_enrollment(api, session, &admin, &local_backend).await?;
            state.sign_out(&target.0)?;
            if state.restore(api, &target.0).await? {
                return Err("signed-out session restored".into());
            }
            // The local Auth stack has a one-second resend cooldown. A second
            // OTP request for this same address uses the returning-user template.
            std::thread::sleep(Duration::from_secs(2));
            api.send_code(&email).await?;
            let code = inbox_code(api, &email, &mut messages).await?;
            let tokens = api.verify_code(&email, &code).await?;
            if tokens.user.id.to_string() != user_id {
                return Err("Returning sign-in did not resolve to the original account.".into());
            }
            state.remember(&target.0, tokens)?;
            state.sign_out(&target.0)?;
            Ok::<_, String>(())
        }
        .await;
        let removed = api
            .client
            .delete(
                api.url
                    .join(&format!("auth/v1/admin/users/{user_id}"))
                    .unwrap(),
            )
            .header("apikey", &admin)
            .bearer_auth(&admin)
            .send()
            .await
            .expect("remove local user");
        assert!(
            removed.status().is_success(),
            "local user cleanup returned {}",
            removed.status()
        );
        for message_id in messages {
            let _ = api
                .client
                .delete(format!(
                    "http://127.0.0.1:54324/api/v1/messages/{message_id}"
                ))
                .send()
                .await;
        }
        result.unwrap();
    });
}
