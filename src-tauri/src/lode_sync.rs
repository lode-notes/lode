use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub(crate) enum Action {
    Account,
    SendCode { email: String },
    VerifyCode { email: String, code: String },
    SignInPassword { email: String, password: zeroize::Zeroizing<String> },
    Refresh,
    Preferences {
        account_id: Option<uuid::Uuid>,
        note_view: Option<PreferenceEdit<NoteView>>,
        markdown_lint: Option<PreferenceEdit<bool>>,
    },
    BillingStatus,
    Checkout,
    CheckoutAnnual,
    Portal,
    UpdatePaymentMethod,
    SignOut,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Account {
    signed_in: bool,
    email: Option<String>,
    usage: Option<Usage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    billing: Option<BillingStatus>,
    #[serde(skip_serializing_if = "Option::is_none")]
    preferences: Option<AccountPreferences>,
}

#[derive(Deserialize)]
pub(crate) struct PreferenceEdit<T> {
    value: T,
    revision: u32,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum NoteView {
    Live,
    Source,
    Split,
    Read,
}

#[derive(Serialize)]
struct AccountPreferences {
    id: uuid::Uuid,
    values: serde_json::Value,
}

#[derive(Deserialize, Serialize)]
struct BillingStatus {
    state: BillingState,
    checkout: Option<CheckoutOffer>,
    #[serde(default)]
    annual_checkout: bool,
    monthly_amount: Option<u32>,
    next_charge_at: Option<String>,
    cancellation_at: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum BillingState {
    None,
    Active,
    PaymentDue,
    Canceling,
    Canceled,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum CheckoutOffer {
    Trial,
    Paid,
}

#[derive(Clone, Deserialize, Serialize)]
struct Usage {
    can_write: bool,
    paid_until: Option<String>,
    trial_until: Option<String>,
    retain_until: Option<String>,
    bytes_used: u64,
    bytes_limit: u64,
    attachment_bytes_limit: u64,
}

#[tauri::command]
pub(crate) fn lode_sync_beta_available() -> bool {
    #[cfg(any(windows, target_os = "macos", target_os = "linux", mobile))]
    return windows_beta::configured().is_some();
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux", mobile)))]
    false
}

#[tauri::command]
pub(crate) async fn lode_sync_account(
    app: tauri::AppHandle,
    action: Action,
) -> Result<Account, String> {
    #[cfg(any(windows, target_os = "macos", target_os = "linux", mobile))]
    return windows_beta::account(app, action).await;
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux", mobile)))]
    {
        let _ = (app, action);
        Err("Lode Sync account setup is not enabled in this build.".into())
    }
}

#[tauri::command]
pub(crate) fn lode_sync_realtime(
    window: tauri::WebviewWindow,
    projects: Vec<uuid::Uuid>,
    on_change: tauri::ipc::Channel<()>,
) {
    #[cfg(any(windows, target_os = "macos", target_os = "linux", mobile))]
    windows_beta::realtime::subscribe(window.label(), projects, Some(on_change));
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux", mobile)))]
    let _ = (window, projects, on_change);
}

pub(crate) fn close_realtime(window: &str) {
    #[cfg(any(windows, target_os = "macos", target_os = "linux", mobile))]
    windows_beta::realtime::subscribe(window, Vec::new(), None);
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux", mobile)))]
    let _ = window;
}

#[derive(Deserialize)]
#[serde(
    tag = "type",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
#[cfg_attr(not(any(windows, target_os = "macos", target_os = "linux")), allow(dead_code))]
pub(crate) enum ProjectAction {
    PairDevice {
        project_id: uuid::Uuid,
        pairing: PairingAction,
    },
    NameProject {
        project_id: uuid::Uuid,
        name: String,
    },
    Tick {
        root: String,
    },
    TrackNoteMove {
        root: String,
        from: String,
        to: String,
    },
    TrackAttachmentTrash {
        root: String,
        path: String,
    },
    Catalog {
        root: String,
    },
    Prepare {
        root: String,
        folders: Vec<String>,
        excluded_notes: Vec<String>,
        attachments: bool,
        #[serde(default)]
        automatic_attachments: bool,
        #[serde(default)]
        follow_attachment_changes: bool,
        passphrase: String,
        exclusive: bool,
    },
    Confirm {
        root: String,
        draft_id: String,
        recovery_saved: bool,
    },
    Discard {
        draft_id: String,
    },
    Retry {
        root: String,
    },
    List,
    DeleteCloudProject {
        project_id: String,
        confirmation: String,
    },
    DisconnectMissingProject {
        root: String,
        project_id: String,
    },
    Unlock {
        project_id: String,
        secret: String,
        recovery: bool,
    },
    PreviewLink {
        root: String,
        project_id: String,
    },
    Link {
        root: String,
        project_id: String,
        exclusive: bool,
        preview_id: uuid::Uuid,
    },
    OpenCloudProject {
        parent: String,
        name: String,
        project_id: String,
        #[serde(default)]
        recovery_copy: bool,
    },
    ExportCloudProject {
        project_id: uuid::Uuid,
        name: String,
    },
    CloudExportStatus {
        project_id: uuid::Uuid,
    },
    CancelCloudExport {
        project_id: uuid::Uuid,
    },
    ListProjectBackups {
        project_id: uuid::Uuid,
    },
    OpenProjectBackup {
        project_id: uuid::Uuid,
        backup_id: uuid::Uuid,
        parent: String,
        name: String,
    },
    LocateMovedProject {
        root: String,
        project_id: uuid::Uuid,
    },
    RebuildSync {
        root: String,
    },
    VerifySync {
        root: String,
    },
    UploadCatalog {
        root: String,
    },
    PreviewUpload {
        root: String,
        folders: Vec<String>,
        excluded_notes: Vec<String>,
        previous_exclusions: Vec<String>,
        previous_exclusion_review_needed: bool,
        attachments: bool,
        #[serde(default)]
        automatic_attachments: bool,
        #[serde(default)]
        follow_attachment_changes: bool,
        exclusive: bool,
    },
    ConfirmUpload {
        root: String,
        draft_id: String,
    },
    SetPaused {
        root: String,
        paused: bool,
    },
    ListAttachments {
        root: String,
    },
    DownloadAttachment {
        root: String,
        item_id: String,
        revision: String,
    },
    AttachmentUploadCatalog {
        root: String,
    },
    AttachmentReviews {
        root: String,
    },
    ResolveAttachmentReview {
        root: String,
        item_id: uuid::Uuid,
        revision: String,
        delete_cloud: bool,
    },
    QueueAttachment {
        root: String,
        path: String,
    },
    ResumeAttachmentUpload {
        root: String,
        operation_id: uuid::Uuid,
        approval_id: uuid::Uuid,
    },
    CancelAttachmentUpload {
        root: String,
        operation_id: String,
    },
    HistoryItems {
        root: String,
    },
    Activity {
        root: String,
    },
    NoteReview {
        root: String,
        path: String,
        keep_both: bool,
    },
    NoteConflicts {
        root: String,
        path: String,
        #[serde(default)]
        keep: Option<String>,
        #[serde(default)]
        trashed: Vec<String>,
    },
    HistoryPage {
        root: String,
        item_id: String,
        before: Option<String>,
    },
    CompareHistory {
        root: String,
        item_id: String,
        before: String,
        after: String,
    },
    RestoreRevision {
        root: String,
        item_id: String,
        revision: String,
        current_revision: String,
    },
}

#[derive(Deserialize)]
#[serde(tag = "step", rename_all = "snake_case")]
pub(crate) enum PairingAction {
    Request,
    Approve { code: String, fingerprint: String },
    Accept { code: String, fingerprint: String },
}

#[tauri::command]
pub(crate) async fn lode_sync_project(
    window: tauri::WebviewWindow,
    action: ProjectAction,
) -> Result<serde_json::Value, String> {
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    return windows_beta::project::dispatch(window, action).await;
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        let _ = (window, action);
        Err("Lode Sync project setup is not enabled in this build.".into())
    }
}

#[cfg(target_os = "android")]
pub(crate) use windows_beta::android_credentials_plugin;
#[cfg(target_os = "android")]
pub(crate) use windows_beta::plugin_secret;

#[cfg(mobile)]
#[tauri::command]
pub(crate) async fn lode_sync_mobile(
    app: tauri::AppHandle,
    action: windows_beta::mobile::Action,
) -> Result<serde_json::Value, String> {
    windows_beta::mobile::dispatch(app, action).await
}

#[cfg(any(windows, target_os = "macos", target_os = "linux", mobile))]
mod windows_beta;

#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
pub(crate) use windows_beta::project::{has_project_binding, known_cloud_attachments};
