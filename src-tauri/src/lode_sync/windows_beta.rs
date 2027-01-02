use super::{Account, AccountPreferences, Action, Usage};
use reqwest::{Client, StatusCode, Url};
use serde::{de::DeserializeOwned, Deserialize};
use serde_json::{json, Value};
use std::{sync::OnceLock, time::Duration};
use tauri::{async_runtime::Mutex, AppHandle};
#[cfg(not(mobile))]
use tauri_plugin_opener::OpenerExt;
use uuid::Uuid;

// Called on demand by the file worker once it can validate paths and exclusions.
#[allow(dead_code)]
mod attachment;
mod attachment_upload;
#[cfg(mobile)]
pub(super) mod mobile;
#[cfg(any(mobile, test))]
mod mobile_store;
#[cfg_attr(mobile, path = "windows_beta/mobile_credentials.rs")]
mod credentials;
#[cfg(target_os = "android")]
pub(crate) use credentials::plugin as android_credentials_plugin;
#[cfg(target_os = "android")]
pub(crate) use credentials::plugin_secret;
mod crypto;
mod merge;
mod pairing;
// Protocol fixture for the initial journal prototype. The running worker
// commits claims and the revision index in the same file instead.
#[cfg(all(test, not(mobile)))]
mod outbox;
#[cfg(not(mobile))]
pub(super) mod project;
mod project_backup;
mod pull;
pub(super) mod realtime;
mod record;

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
    async fn history_rows(&self, session: &Session, project: Uuid, item: Uuid, before: Option<u64>, limit: usize) -> Result<Vec<Value>, ApiError> {
        self.post("rest/v1/rpc/lode_sync_history", Some(&session.access), json!({
            "p_project_id": project, "p_item_id": item, "p_before": before.map(|revision| revision.to_string()), "p_limit": limit,
        })).await
    }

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
        let client = Self::client(Duration::from_secs(15)).ok()?;
        Some(Self {
            url,
            key: key.into(),
            client,
        })
    }

    fn client(timeout: Duration) -> reqwest::Result<Client> {
        crate::http::client_builder()
            .timeout(timeout)
            .redirect(reqwest::redirect::Policy::none())
            .build()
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
        let (status, body) = crate::offline::online(async {
            let response = request.send().await?;
            let status = response.status();
            response.bytes().await.map(|body| (status, body))
        })
        .await
        .map_err(|_| ApiError::Offline)?
        .map_err(|_| ApiError::Offline)?;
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

    async fn list_projects(&self, session: &Session) -> Result<Vec<RemoteProject>, String> {
        self.post(
            "rest/v1/rpc/lode_sync_list_projects",
            Some(&session.access),
            json!({}),
        )
        .await
        .map_err(|error| error.message())
    }
}

#[derive(Deserialize)]
struct RemoteProject {
    project_id: Uuid,
    key_envelope: String,
    name_operation: Option<Uuid>,
    name_ciphertext: Option<String>,
}

impl RemoteProject {
    fn name_context(&self, operation: Uuid) -> crypto::Content {
        crypto::Content::Record {
            project: self.project_id,
            item: self.project_id,
            operation,
            kind: crypto::Kind::ProjectName,
            attachment: None,
        }
    }

    fn name(&self, key: &crypto::Key) -> Result<Option<String>, String> {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let (Some(operation), Some(sealed)) = (self.name_operation, &self.name_ciphertext) else {
            return Ok(None);
        };
        if sealed.len() > 684 { return Err("Invalid encrypted project name.".into()); }
        let data = STANDARD.decode(sealed).map_err(|_| "Invalid encrypted project name.")?;
        let bytes = self.name_context(operation).decrypt(key, &data)?;
        let name = std::str::from_utf8(&bytes).map_err(|_| "Invalid encrypted project name.")?;
        Ok(Some(Self::valid_name(name)?.to_owned()))
    }

    fn valid_name(name: &str) -> Result<&str, String> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 80 || name.chars().any(char::is_control) {
            return Err("Choose a project name from 1 to 80 characters long.".into());
        }
        Ok(name)
    }

    async fn share_name(&self, api: &Api, session: &Session, key: &crypto::Key, name: &str) -> Result<(), String> {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let name = Self::valid_name(name)?;
        let operation = Uuid::new_v4();
        let grant = crypto::EncryptionGrant::request(api, session, self.project_id).await?;
        let sealed = self.name_context(operation).encrypt_granted(grant, key, name.as_bytes())?;
        let reply: Value = api.post("rest/v1/rpc/lode_sync_name_project", Some(&session.access), json!({
            "p_project_id": self.project_id, "p_previous": self.name_operation,
            "p_operation": operation, "p_ciphertext": STANDARD.encode(sealed),
        })).await.map_err(|error| error.message())?;
        match reply["status"].as_str() {
            Some("updated") => Ok(()),
            Some("conflict") => Err("Another device renamed this project. Refresh and try again.".into()),
            _ => Err("Lode Sync did not confirm the project name.".into()),
        }
    }

    fn unlock(&self, via: crypto::Unlock<'_>) -> Result<crypto::Key, String> {
        use base64::{engine::general_purpose::STANDARD, Engine};
        if self.key_envelope.len() != crypto::ENVELOPE_LEN.div_ceil(3) * 4 {
            return Err("Unsupported Lode Sync project key envelope.".into());
        }
        let envelope = STANDARD
            .decode(&self.key_envelope)
            .map_err(|_| "Invalid Lode Sync project key envelope.")?;
        Ok(crypto::unlock(self.project_id, &envelope, via)?)
    }
}

#[derive(Debug, Default, Deserialize)]
struct ErrorBody {
    error_code: Option<String>,
    error: Option<String>,
    retry_at: Option<u64>,
    code: Option<String>,
    message: Option<String>,
}

#[derive(Debug)]
enum ApiError {
    Offline,
    Invalid,
    Rejected(StatusCode, ErrorBody),
    GrantDenied(&'static str),
}

const STORAGE_QUOTA_MESSAGE: &str =
    "The Lode Sync account is at or near its cloud storage limit. This upload is queued and the local file is unchanged.";

impl ApiError {
    fn retryable(&self) -> bool {
        matches!(self, Self::Offline)
            || matches!(self, Self::Rejected(status, _) if status.is_server_error()
                || matches!(*status, StatusCode::REQUEST_TIMEOUT | StatusCode::TOO_MANY_REQUESTS))
    }

    fn postgres(&self, code: &str, message: &str) -> bool {
        matches!(self, Self::Rejected(status, body) if status.is_client_error()
            && body.code.as_deref() == Some(code) && body.message.as_deref() == Some(message))
    }

    #[cfg(not(mobile))]
    fn subscription_required(&self) -> bool {
        self.postgres("42501", "active subscription required")
    }

    fn storage_quota_exceeded(&self) -> bool {
        self.postgres("P0001", "storage quota exceeded")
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
        if self.storage_quota_exceeded() {
            return STORAGE_QUOTA_MESSAGE.into();
        }
        if self.postgres("42501", "active subscription required") {
            return "Lode Sync needs an active subscription for uploads. Local files are unchanged.".into();
        }
        if self.project_missing() {
            return "This cloud project is no longer available. List cloud projects in Lode Sync settings to check its status.".into();
        }
        match self {
            Self::GrantDenied(message) => (*message).into(),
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

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message())
    }
}

impl std::error::Error for ApiError {}

impl From<ApiError> for String {
    fn from(error: ApiError) -> Self {
        error.message()
    }
}

#[derive(Deserialize)]
struct Tokens {
    access_token: String,
    refresh_token: String,
    expires_in: u64,
    user: User,
}

#[derive(Deserialize, serde::Serialize)]
struct User {
    id: Uuid,
    email: String,
}

#[derive(Clone)]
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
            billing: None,
            preferences: None,
        }
    }

    fn remember(&mut self, target: &credentials::Target, tokens: Tokens) -> Result<(), String> {
        // Store every rotated token before exposing the new access token to later requests.
        #[cfg(mobile)]
        credentials::remember(target, &tokens)?;
        #[cfg(not(mobile))]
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
                json!({"refresh_token": refresh.as_str()}),
            )
            .await
        {
            Ok(tokens) => self.remember(target, tokens).map(|_| true),
            Err(error) if error.invalid_refresh() => {
                #[cfg(mobile)]
                {
                    credentials::expire(target)?;
                    self.session = None;
                    self.usage = None;
                }
                #[cfg(not(mobile))]
                self.sign_out(target)?;
                Ok(false)
            }
            Err(error) => Err(error.message()),
        }
    }

    fn sign_out(&mut self, target: &credentials::Target) -> Result<(), String> {
        #[cfg(mobile)]
        credentials::clear(target)?;
        #[cfg(not(mobile))]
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

#[cfg(not(mobile))]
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
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    project::unix::lock_profile(&app)?;
    #[cfg(mobile)]
    let target = credentials::target(&app, &api.url);
    #[cfg(not(mobile))]
    let target = credentials::target(&app.config().identifier, &api.url);
    #[cfg(mobile)]
    if matches!(action, Action::Account) {
        return Ok(match credentials::identity(&target)? {
            Some(user) => Account { signed_in: true, email: Some(user.email), ..Account::default() },
            None => Account::default(),
        });
    }
    let mut state = STATE.lock().await;
    match action {
        Action::Account => {
            #[cfg(mobile)]
            unreachable!("The mobile account view does not wait for network");
            #[cfg(not(mobile))]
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
        Action::SignInPassword { email, password } => {
            if state.session.is_some() || credentials::read(&target)?.is_some() {
                return Err("Sign out on this device before switching accounts.".into());
            }
            let tokens = api.post(
                "auth/v1/token?grant_type=password",
                None,
                json!({"email": email_address(&email)?, "password": password.as_str()}),
            ).await.map_err(|error| error.message())?;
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
        Action::Preferences {
            account_id,
            note_view,
            markdown_lint,
        } => {
            if !state.restore(api, &target).await? {
                return Ok(Account::default());
            }
            let session = state.session.as_ref().expect("restored session");
            let id = session.id;
            if account_id.is_some_and(|expected| expected != id) {
                return Ok(Account::default());
            }
            if account_id.is_none() && (note_view.is_some() || markdown_lint.is_some()) {
                return Err("Account ID required for preference updates.".into());
            }
            let access = session.access.clone();
            drop(state);
            let values = api
                .post(
                    "rest/v1/rpc/lode_sync_preferences",
                    Some(&access),
                    json!({
                        "p_note_view": note_view.as_ref().map(|edit| &edit.value),
                        "p_note_view_revision": note_view.as_ref().map(|edit| edit.revision),
                        "p_markdown_lint": markdown_lint.as_ref().map(|edit| edit.value),
                        "p_markdown_lint_revision": markdown_lint.as_ref().map(|edit| edit.revision),
                    }),
                )
                .await
                .map_err(|error| error.message())?;
            let state = STATE.lock().await;
            if !state.session.as_ref().is_some_and(|session| session.id == id) {
                return Ok(Account::default());
            }
            Ok(Account {
                preferences: Some(AccountPreferences { id, values }),
                ..state.view(true)
            })
        }
        #[cfg(mobile)]
        Action::BillingStatus
        | Action::Checkout
        | Action::CheckoutAnnual
        | Action::Portal
        | Action::UpdatePaymentMethod => {
            Err("Manage your Lode Sync subscription on desktop.".into())
        }
        #[cfg(not(mobile))]
        Action::BillingStatus
        | Action::Checkout
        | Action::CheckoutAnnual
        | Action::Portal
        | Action::UpdatePaymentMethod => {
            if !state.restore(api, &target).await? {
                return Ok(Account::default());
            }
            let access = state.session.as_ref().expect("restored session").access.clone();
            if matches!(action, Action::BillingStatus) {
                let mut account = state.view(true);
                drop(state);
                account.billing = Some(api.post(
                    "functions/v1/sync-billing", Some(&access), json!({"action": "status"}),
                ).await.map_err(|error| error.message())?);
                return Ok(account);
            }
            let annual = matches!(action, Action::CheckoutAnnual);
            let action = match action {
                Action::Checkout | Action::CheckoutAnnual => "checkout",
                Action::Portal => "portal",
                Action::UpdatePaymentMethod => "update_payment_method",
                _ => unreachable!(),
            };
            #[derive(Deserialize)]
            struct Billing {
                url: String,
            }
            let billing: Billing = api
                .post(
                    "functions/v1/sync-billing",
                    Some(&access),
                    if annual {
                        json!({"action": action, "plan": "annual"})
                    } else {
                        json!({"action": action})
                    },
                )
                .await
                .map_err(|error| match error.code() {
                    "checkout_plan_in_progress" | "billing_plan_unavailable" => error.code().to_owned(),
                    _ => error.message(),
                })?;
            let url = billing_url(&billing.url, action)?;
            app.opener()
                .open_url(url.as_str(), None::<&str>)
                .map_err(|_| "Could not open the billing page in your browser.")?;
            Ok(state.view(true))
        }
        Action::SignOut => {
            pairing::clear();
            state.sign_out(&target)?;
            #[cfg(not(mobile))]
            project::clear_draft().await;
            Ok(Account::default())
        }
    }
}

#[cfg(all(test, not(mobile)))]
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

    #[cfg(not(mobile))]
    #[test]
    fn validates_otp_and_stripe_destinations() {
        assert_eq!(otp("012345").unwrap(), "012345");
        assert!(otp("01234e").is_err());
        assert!(otp("12345").is_err());
        assert!(billing_url("https://checkout.stripe.com/c/pay/cs_test_1", "checkout").is_ok());
        assert!(billing_url("https://billing.stripe.com/p/session/test_1", "portal").is_ok());
        assert!(billing_url("https://billing.stripe.com/p/session/test_1", "update_payment_method").is_ok());
        assert!(billing_url("https://checkout.stripe.com/c/pay/cs_test_1", "update_payment_method").is_err());
        assert!(billing_url("https://checkout.stripe.com.evil.test/", "checkout").is_err());
        assert!(billing_url("https://billing.stripe.com/", "checkout").is_err());
    }
}
