use super::{Account, Action, Usage};
use reqwest::{Client, StatusCode, Url};
use serde::{de::DeserializeOwned, Deserialize};
use serde_json::{json, Value};
use std::{sync::OnceLock, time::Duration};
use tauri::{async_runtime::Mutex, AppHandle};
use tauri_plugin_opener::OpenerExt;
use uuid::Uuid;

// Called on demand by the file worker once it can validate paths and exclusions.
#[allow(dead_code)]
mod attachment;
mod credentials;
mod crypto;
// Protocol fixture for the initial journal prototype. The running worker
// commits claims and the revision index in the same file instead.
#[cfg(test)]
mod outbox;
pub(super) mod project;
mod pull;

static API: OnceLock<Option<Api>> = OnceLock::new();
static STATE: Mutex<State> = Mutex::const_new(State {
    session: None,
    usage: None,
});

pub(super) struct Api {
    url: Url,
    key: String,
    client: Client,
}

pub(super) fn configured() -> Option<&'static Api> {
    API.get_or_init(|| {
        Api::new(
            option_env!("LODE_SYNC_URL")?,
            option_env!("LODE_SYNC_PUBLISHABLE_KEY")?,
        )
    })
    .as_ref()
}

fn endpoint(value: &str, allow_local: bool) -> Option<Url> {
    let url = Url::parse(value).ok()?;
    let host = url.host_str()?;
    let hosted = url.scheme() == "https"
        && url.port().is_none()
        && host.strip_suffix(".supabase.co").is_some_and(|project| {
            !project.is_empty()
                && project
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        });
    let local = allow_local && url.scheme() == "http" && host == "127.0.0.1";
    ((hosted || local)
        && url.username().is_empty()
        && url.password().is_none()
        && url.path() == "/"
        && url.query().is_none()
        && url.fragment().is_none())
    .then_some(url)
}

impl Api {
    fn new(url: &str, key: &str) -> Option<Self> {
        let url = endpoint(url, cfg!(debug_assertions))?;
        let suffix = key.strip_prefix("sb_publishable_")?;
        if !(16..=256).contains(&suffix.len())
            || !suffix
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
        {
            return None;
        }
        let client = Client::builder()
            .timeout(Duration::from_secs(15))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .ok()?;
        Some(Self {
            url,
            key: key.into(),
            client,
        })
    }

    async fn post<T: DeserializeOwned>(
        &self,
        path: &str,
        access: Option<&str>,
        body: Value,
    ) -> Result<T, ApiError> {
        let mut request = self
            .client
            .post(self.url.join(path).expect("valid API path"))
            .header("apikey", &self.key)
            .header("Content-Type", "application/json")
            .body(body.to_string());
        if let Some(access) = access {
            request = request.bearer_auth(access);
        }
        let response = request.send().await.map_err(|_| ApiError::Offline)?;
        let status = response.status();
        let body = response.bytes().await.map_err(|_| ApiError::Offline)?;
        if !status.is_success() {
            let body = serde_json::from_slice::<ErrorBody>(&body).unwrap_or_default();
            return Err(ApiError::Rejected(status, body));
        }
        if status == StatusCode::NO_CONTENT {
            return serde_json::from_slice(b"null").map_err(|_| ApiError::Invalid);
        }
        serde_json::from_slice(&body).map_err(|_| ApiError::Invalid)
    }

    async fn send_code(&self, email: &str) -> Result<(), String> {
        self.post::<Value>(
            "auth/v1/otp",
            None,
            json!({"email": email_address(email)?, "create_user": true}),
        )
        .await
        .map_err(|error| error.message())?;
        Ok(())
    }

    async fn verify_code(&self, email: &str, code: &str) -> Result<Tokens, String> {
        self.post(
            "auth/v1/verify",
            None,
            json!({
                "email": email_address(email)?, "token": otp(code)?, "type": "email"
            }),
        )
        .await
        .map_err(|error| error.message())
    }

    async fn status(&self, access: &str) -> Result<Usage, String> {
        self.post("rest/v1/rpc/lode_sync_status", Some(access), json!({}))
            .await
            .map_err(|error| error.message())
    }
}

#[derive(Default, Deserialize)]
struct ErrorBody {
    error_code: Option<String>,
    error: Option<String>,
    retry_at: Option<u64>,
    code: Option<String>,
    message: Option<String>,
}

enum ApiError {
    Offline,
    Invalid,
    Rejected(StatusCode, ErrorBody),
}

impl ApiError {
    fn postgres(&self, code: &str, message: &str) -> bool {
        matches!(self, Self::Rejected(status, body) if status.is_client_error()
            && body.code.as_deref() == Some(code) && body.message.as_deref() == Some(message))
    }

    fn write_blocked(&self) -> bool {
        self.postgres("P0001", "storage quota exceeded")
            || self.postgres("42501", "active subscription required")
    }

    fn project_missing(&self) -> bool {
        matches!(self, Self::Rejected(_, body) if body.code.as_deref() == Some("P0002")
            && body.message.as_deref() == Some("project not found"))
    }

    fn code(&self) -> &str {
        match self {
            Self::Rejected(_, body) => body
                .error_code
                .as_deref()
                .or(body.error.as_deref())
                .unwrap_or(""),
            _ => "",
        }
    }

    fn invalid_refresh(&self) -> bool {
        matches!(self, Self::Rejected(status, _) if status.is_client_error())
            && matches!(
                self.code(),
                "refresh_token_not_found"
                    | "refresh_token_already_used"
                    | "session_not_found"
                    | "session_expired"
                    | "user_not_found"
                    | "user_banned"
            )
    }

    fn message(&self) -> String {
        if self.postgres("P0001", "storage quota exceeded") {
            return "The Lode Sync account is at or near its cloud storage limit. This upload is queued and the local file is unchanged.".into();
        }
        if self.postgres("42501", "active subscription required") {
            return "Lode Sync needs an active subscription for uploads. Local files are unchanged.".into();
        }
        if self.project_missing() {
            return "This cloud project is no longer available. List cloud projects in Lode Sync settings to check its status.".into();
        }
        match self {
            Self::Offline => {
                "Could not reach Lode Sync. Check your connection and try again.".into()
            }
            Self::Rejected(StatusCode::TOO_MANY_REQUESTS, _) => {
                "Too many attempts. Wait a minute and try again.".into()
            }
            _ => match self.code() {
                "otp_expired" | "invalid_otp" => {
                    "That code is invalid or expired. Check the code or request a new one.".into()
                }
                "manage_existing_subscription" => {
                    "Manage your existing subscription in the billing portal.".into()
                }
                "pilot_invite_required" => "Checkout isn't open for this account right now.".into(),
                "billing_account_not_found" => {
                    "There is no billing account yet. Start with Checkout.".into()
                }
                "checkout_not_open" => {
                    let now = std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .unwrap_or_default()
                        .as_secs();
                    if let Self::Rejected(
                        _,
                        ErrorBody {
                            retry_at: Some(at), ..
                        },
                    ) = self
                    {
                        let minutes = at.saturating_sub(now).div_ceil(60);
                        if minutes > 0 {
                            return format!(
                                "Checkout is not available yet. Try again in {minutes} minute(s)."
                            );
                        }
                    }
                    "Checkout is not available yet. Try again later.".into()
                }
                _ => "Lode Sync could not complete the request. Try again later.".into(),
            },
        }
    }
}

#[derive(Deserialize)]
struct Tokens {
    access_token: String,
    refresh_token: String,
    expires_in: u64,
    user: User,
}

#[derive(Deserialize)]
struct User {
    id: Uuid,
    email: String,
}

struct Session {
    access: String,
    id: Uuid,
    email: String,
    expires_at: std::time::Instant,
}

struct State {
    session: Option<Session>,
    usage: Option<Usage>,
}

impl State {
    fn view(&self, signed_in: bool) -> Account {
        Account {
            signed_in,
            email: self.session.as_ref().map(|session| session.email.clone()),
            usage: self.usage.clone(),
        }
    }

    fn remember(&mut self, target: &credentials::Target, tokens: Tokens) -> Result<(), String> {
        // Store every rotated token before exposing the new access token to later requests.
        credentials::write(target, Some(tokens.refresh_token))?;
        self.session = Some(Session {
            access: tokens.access_token,
            id: tokens.user.id,
            email: tokens.user.email,
            expires_at: std::time::Instant::now()
                + Duration::from_secs(tokens.expires_in.min(86400)),
        });
        Ok(())
    }

    async fn restore(&mut self, api: &Api, target: &credentials::Target) -> Result<bool, String> {
        if self.session.as_ref().is_some_and(|session| {
            session
                .expires_at
                .saturating_duration_since(std::time::Instant::now())
                > Duration::from_secs(60)
        }) {
            return Ok(true);
        }
        let Some(refresh) = credentials::read(target)? else {
            self.session = None;
            self.usage = None;
            return Ok(false);
        };
        match api
            .post(
                "auth/v1/token?grant_type=refresh_token",
                None,
                json!({"refresh_token": refresh}),
            )
            .await
        {
            Ok(tokens) => self.remember(target, tokens).map(|_| true),
            Err(error) if error.invalid_refresh() => {
                self.sign_out(target)?;
                Ok(false)
            }
            Err(error) => Err(error.message()),
        }
    }

    fn sign_out(&mut self, target: &credentials::Target) -> Result<(), String> {
        credentials::write(target, None)?;
        self.session = None;
        self.usage = None;
        Ok(())
    }
}

fn email_address(input: &str) -> Result<&str, String> {
    let input = input.trim();
    if input.len() <= 254
        && input.split_once('@').is_some_and(|(local, domain)| {
            !local.is_empty() && !domain.is_empty() && !domain.contains('@')
        })
        && input.bytes().all(|byte| byte.is_ascii_graphic())
    {
        return Ok(input);
    }
    Err("Enter a valid email address.".into())
}

fn otp(input: &str) -> Result<&str, String> {
    let input = input.trim();
    if input.len() == 6 && input.bytes().all(|byte| byte.is_ascii_digit()) {
        return Ok(input);
    }
    Err("Enter the six-digit code from your email.".into())
}

fn billing_url(value: &str, action: &str) -> Result<Url, String> {
    let host = if action == "checkout" {
        "checkout.stripe.com"
    } else {
        "billing.stripe.com"
    };
    Url::parse(value)
        .ok()
        .filter(|url| {
            url.scheme() == "https"
                && url.host_str() == Some(host)
                && url.port().is_none()
                && url.username().is_empty()
                && url.password().is_none()
        })
        .ok_or_else(|| "Lode Sync returned an invalid billing link.".into())
}

pub(super) async fn account(app: AppHandle, action: Action) -> Result<Account, String> {
    let api = configured().ok_or("Lode Sync account setup is not enabled in this build.")?;
    #[cfg(target_os = "macos")]
    project::macos::lock_profile(&app)?;
    let target = credentials::target(&app.config().identifier, &api.url);
    let mut state = STATE.lock().await;
    match action {
        Action::Account => {
            Ok(state.view(state.session.is_some() || credentials::read(&target)?.is_some()))
        }
        Action::SendCode { email } => {
            if state.session.is_some() || credentials::read(&target)?.is_some() {
                return Err("Sign out on this device before switching accounts.".into());
            }
            api.send_code(&email).await?;
            Ok(Account::default())
        }
        Action::VerifyCode { email, code } => {
            if state.session.is_some() || credentials::read(&target)?.is_some() {
                return Err("Sign out on this device before switching accounts.".into());
            }
            let tokens = api.verify_code(&email, &code).await?;
            state.remember(&target, tokens)?;
            Ok(state.view(true))
        }
        Action::Refresh => {
            if !state.restore(api, &target).await? {
                return Ok(Account::default());
            }
            let access = &state.session.as_ref().expect("restored session").access;
            state.usage = Some(api.status(access).await?);
            Ok(state.view(true))
        }
        Action::Checkout | Action::Portal => {
            if !state.restore(api, &target).await? {
                return Ok(Account::default());
            }
            let action = if matches!(action, Action::Checkout) {
                "checkout"
            } else {
                "portal"
            };
            let access = &state.session.as_ref().expect("restored session").access;
            #[derive(Deserialize)]
            struct Billing {
                url: String,
            }
            let billing: Billing = api
                .post(
                    "functions/v1/sync-billing",
                    Some(access),
                    json!({"action": action}),
                )
                .await
                .map_err(|error| error.message())?;
            let url = billing_url(&billing.url, action)?;
            app.opener()
                .open_url(url.as_str(), None::<&str>)
                .map_err(|_| "Could not open the billing page in your browser.")?;
            Ok(state.view(true))
        }
        Action::SignOut => {
            state.sign_out(&target)?;
            project::clear_draft().await;
            Ok(Account::default())
        }
    }
}

#[cfg(test)]
mod local_check;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_service_origins_and_publishable_keys() {
        assert!(endpoint("https://staging123.supabase.co", false).is_some());
        assert!(endpoint("http://127.0.0.1:54321", true).is_some());
        assert!(endpoint("http://127.0.0.1:54321", false).is_none());
        for url in [
            "https://staging.supabase.co.evil.test",
            "https://staging.supabase.co/path",
            "https://user@staging.supabase.co",
            "http://staging.supabase.co",
            "https://staging.supabase.co:9000",
        ] {
            assert!(endpoint(url, true).is_none(), "accepted {url}");
        }
        assert!(Api::new("https://staging.supabase.co", "sb_secret_not_for_desktop").is_none());
    }

    #[test]
    fn validates_otp_and_stripe_destinations() {
        assert_eq!(otp("012345").unwrap(), "012345");
        assert!(otp("01234e").is_err());
        assert!(otp("12345").is_err());
        assert!(billing_url("https://checkout.stripe.com/c/pay/cs_test_1", "checkout").is_ok());
        assert!(billing_url("https://billing.stripe.com/p/session/test_1", "portal").is_ok());
        assert!(billing_url("https://checkout.stripe.com.evil.test/", "checkout").is_err());
        assert!(billing_url("https://billing.stripe.com/", "checkout").is_err());
    }
}
