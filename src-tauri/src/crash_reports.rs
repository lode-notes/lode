//! No panic payloads, source locations, symbols, URLs, or memory dumps enter a report.
use serde::{Deserialize, Serialize};
use std::{
    cell::RefCell,
    fs,
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
};
use tauri::Manager;

const ENDPOINT: &str = "https://lode-support-alert.leodric.workers.dev/crash";
static DIRECTORY: OnceLock<PathBuf> = OnceLock::new();
static STORE: Mutex<()> = Mutex::new(());
static SENDING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
thread_local! { static TRACE: RefCell<Vec<String>> = const { RefCell::new(Vec::new()) }; }

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Report {
    app_version: String,
    os: String,
    os_version: String,
    category: String,
    stack: Vec<String>,
}

// Emit only literal categories; never attempt to redact arbitrary diagnostic text.
fn sanitize_stack(raw: &str) -> Vec<String> {
    raw.lines()
        .filter_map(|line| {
            let (_, symbol) = line.trim().split_once(": ")?;
            if symbol.starts_with("lode_lib::") {
                Some("app".into())
            } else if symbol.starts_with("std::") || symbol.starts_with("core::") {
                Some("rust".into())
            } else if symbol.starts_with("tauri::")
                || symbol.starts_with("tao::")
                || symbol.starts_with("wry::")
            {
                Some("runtime".into())
            } else {
                None
            }
        })
        .take(32)
        .collect()
}

fn valid_version(value: &str) -> bool {
    value.as_bytes().first().is_some_and(u8::is_ascii_digit)
        && value.len() <= 32
        && value.bytes().all(|b| b.is_ascii_digit() || b == b'.')
}

impl Report {
    fn valid(&self) -> bool {
        valid_version(&self.app_version)
            && matches!(
                self.os.as_str(),
                "windows" | "macos" | "linux" | "android" | "ios"
            )
            && (self.os_version == "unknown" || valid_version(&self.os_version))
            && matches!(
                self.category.as_str(),
                "fatal-panic" | "native-crash" | "renderer-crash"
            )
            && self.stack.len() <= 32
            && self
                .stack
                .iter()
                .all(|frame| matches!(frame.as_str(), "app" | "rust" | "runtime"))
    }
}

fn report(category: &str, stack: Vec<String>) -> Report {
    Report {
        app_version: env!("CARGO_PKG_VERSION").into(),
        os: std::env::consts::OS.into(),
        os_version: os_version(),
        category: category.into(),
        stack,
    }
}

#[cfg(windows)]
fn os_version() -> String {
    #[repr(C)]
    struct Version {
        size: u32,
        major: u32,
        minor: u32,
        build: u32,
        platform: u32,
        service: [u16; 128],
    }
    #[link(name = "ntdll")]
    extern "system" {
        fn RtlGetVersion(version: *mut Version) -> i32;
    }
    let mut v = Version {
        size: std::mem::size_of::<Version>() as u32,
        major: 0,
        minor: 0,
        build: 0,
        platform: 0,
        service: [0; 128],
    };
    if unsafe { RtlGetVersion(&mut v) } == 0 {
        format!("{}.{}.{}", v.major, v.minor, v.build)
    } else {
        "unknown".into()
    }
}

#[cfg(not(windows))]
fn os_version() -> String {
    // Never retain arbitrary hostnames or distribution strings.
    std::process::Command::new("uname")
        .arg("-r")
        .output()
        .ok()
        .filter(|output| output.status.success())
        .and_then(|output| String::from_utf8(output.stdout).ok())
        .map(|value| {
            value
                .chars()
                .take_while(|c| c.is_ascii_digit() || *c == '.')
                .take(32)
                .collect::<String>()
        })
        .filter(|value| valid_version(value))
        .unwrap_or_else(|| "unknown".into())
}

pub(crate) fn guard(run: impl FnOnce()) {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        TRACE.with(|trace| {
            *trace.borrow_mut() =
                sanitize_stack(&std::backtrace::Backtrace::force_capture().to_string())
        });
        previous(info);
    }));
    if let Err(payload) = std::panic::catch_unwind(std::panic::AssertUnwindSafe(run)) {
        // Only a panic escaping the app entry point is a crash. Caught task panics
        // and ordinary frontend errors never create a report.
        if let Some(directory) = DIRECTORY.get() {
            let data = report("fatal-panic", TRACE.with(|trace| trace.borrow().clone()));
            let _ = save(
                &directory.join(format!("{}.pending", uuid::Uuid::new_v4())),
                &data,
            );
        }
        std::panic::resume_unwind(payload);
    }
}

fn save(path: &Path, report: &Report) -> Result<(), String> {
    if !report.valid() {
        return Err("Invalid crash report".into());
    }
    let bytes = serde_json::to_vec(report).map_err(|_| "Could not save crash report")?;
    let mut temp = tempfile::NamedTempFile::new_in(path.parent().ok_or("Invalid crash directory")?)
        .map_err(|_| "Could not save crash report")?;
    use std::io::Write;
    temp.write_all(&bytes)
        .and_then(|()| temp.as_file().sync_all())
        .map_err(|_| "Could not save crash report")?;
    temp.persist(path)
        .map_err(|_| "Could not save crash report")?;
    Ok(())
}

fn read(path: &Path) -> Option<Report> {
    if fs::symlink_metadata(path).ok()?.len() > 4096 {
        return None;
    }
    let report: Report = serde_json::from_slice(&fs::read(path).ok()?).ok()?;
    report.valid().then_some(report)
}

fn files(directory: &Path, extension: &str) -> Vec<PathBuf> {
    let mut paths: Vec<_> = fs::read_dir(directory)
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| {
            path.extension().is_some_and(|ext| ext == extension)
                && path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .is_some_and(|s| uuid::Uuid::parse_str(s).is_ok())
        })
        .collect();
    paths.sort();
    paths
}

pub(crate) fn initialize(app: &tauri::AppHandle) {
    if let Ok(root) = app.path().app_data_dir() {
        let directory = root.join("crash-reports");
        if fs::create_dir_all(&directory).is_ok() {
            // Windows reserves an empty file for fatal handling. A normal exit
            // leaves it empty; it is never treated as evidence of a crash.
            for extension in ["pending", "consented"] {
                let paths = files(&directory, extension);
                let mut retained = 0;
                for path in paths {
                    if read(&path).is_none() || retained >= 5 {
                        let _ = fs::remove_file(path);
                    } else {
                        retained += 1;
                    }
                }
            }
            let _ = DIRECTORY.set(directory.clone());
            #[cfg(windows)]
            {
                native::initialize(&directory);
                for window in app.webview_windows().values() {
                    watch_renderer(window);
                }
            }
        }
    }
}

#[cfg(windows)]
pub(crate) fn watch_renderer(window: &tauri::WebviewWindow) {
    use webview2_com::{
        Microsoft::Web::WebView2::Win32::{
            COREWEBVIEW2_PROCESS_FAILED_KIND,
            COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED,
            COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
        },
        ProcessFailedEventHandler,
    };
    static RECORDED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    let _ = window.with_webview(|view| unsafe {
        let Ok(webview) = view.controller().CoreWebView2() else {
            return;
        };
        let handler = ProcessFailedEventHandler::create(Box::new(|_, args| {
            let Some(args) = args else {
                return Ok(());
            };
            let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
            args.ProcessFailedKind(&mut kind)?;
            // Ignore hangs, GPU recovery, and utility/child process failures.
            if (kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED
                || kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED)
                && !RECORDED.swap(true, std::sync::atomic::Ordering::Relaxed)
            {
                if let Some(directory) = DIRECTORY.get() {
                    let _ = save(
                        &directory.join(format!("{}.pending", uuid::Uuid::new_v4())),
                        &report("renderer-crash", vec![]),
                    );
                }
            }
            Ok(())
        }));
        let _ = webview.add_ProcessFailed(&handler, &mut 0);
    });
}

#[derive(Serialize)]
pub(crate) struct Pending {
    id: String,
    report: Report,
}

#[tauri::command]
pub(crate) fn crash_report_pending(
    window: tauri::WebviewWindow,
) -> Result<Option<Pending>, String> {
    if window.label() != "main" {
        return Err("Main window required".into());
    }
    let _lock = STORE.lock().map_err(|_| "Crash storage unavailable")?;
    Ok(DIRECTORY.get().and_then(|dir| {
        files(dir, "pending").into_iter().find_map(|path| {
            Some(Pending {
                id: path.file_stem()?.to_str()?.into(),
                report: read(&path)?,
            })
        })
    }))
}

#[tauri::command]
pub(crate) fn crash_report_decide(
    window: tauri::WebviewWindow,
    id: String,
    consent: bool,
) -> Result<(), String> {
    if window.label() != "main"
        || uuid::Uuid::parse_str(&id).map_or(true, |uuid| uuid.to_string() != id)
    {
        return Err("Invalid crash report request".into());
    }
    let _lock = STORE.lock().map_err(|_| "Crash storage unavailable")?;
    let dir = DIRECTORY.get().ok_or("Crash storage unavailable")?;
    decide_record(dir, &id, consent)
}

fn decide_record(dir: &Path, id: &str, consent: bool) -> Result<(), String> {
    let pending = dir.join(format!("{id}.pending"));
    if read(&pending).is_none() {
        return Err("Crash report unavailable".into());
    }
    if consent {
        fs::rename(&pending, dir.join(format!("{id}.consented")))
    } else {
        fs::remove_file(pending)
    }
    .map_err(|_| "Could not save crash decision".into())
}

#[tauri::command]
pub(crate) async fn crash_report_send(window: tauri::WebviewWindow) -> Result<bool, String> {
    if window.label() != "main" {
        return Err("Main window required".into());
    }
    let _sending = SENDING.lock().await;
    let Some(dir) = DIRECTORY.get() else {
        return Ok(true);
    };
    let client = crate::http::client_builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|_| "Crash delivery unavailable")?;
    for path in files(dir, "consented") {
        let Some(report) = read(&path) else {
            continue;
        };
        let id = path
            .file_stem()
            .and_then(|s| s.to_str())
            .ok_or("Invalid crash report")?;
        // This explicit per-report consent allows this one request in Offline mode.
        // No project, account, cookie, credential, or device identifier is attached.
        let response = client
            .post(ENDPOINT)
            .header("content-type", "application/json")
            .header("idempotency-key", id)
            .body(serde_json::to_vec(&report).map_err(|_| "Invalid crash report")?)
            .send()
            .await;
        if !response.is_ok_and(|response| response.status() == reqwest::StatusCode::NO_CONTENT) {
            return Ok(false);
        }
        fs::remove_file(path).map_err(|_| "Could not clear delivered crash report")?;
    }
    Ok(true)
}

#[cfg(windows)]
mod native {
    use super::*;
    use std::os::windows::io::{AsRawHandle, IntoRawHandle};
    struct Prepared {
        handle: usize,
        bytes: Vec<u8>,
    }
    static PREPARED: OnceLock<Prepared> = OnceLock::new();
    #[link(name = "kernel32")]
    extern "system" {
        fn SetUnhandledExceptionFilter(
            filter: unsafe extern "system" fn(*mut std::ffi::c_void) -> i32,
        ) -> usize;
        fn WriteFile(
            handle: usize,
            bytes: *const u8,
            count: u32,
            written: *mut u32,
            overlapped: *mut std::ffi::c_void,
        ) -> i32;
        fn FlushFileBuffers(handle: usize) -> i32;
    }
    unsafe extern "system" fn fatal(_exception: *mut std::ffi::c_void) -> i32 {
        // Preopened file and preencoded constant fields: no heap, locks, stack
        // inspection or exception memory access in a compromised process.
        if let Some(prepared) = PREPARED.get() {
            let mut written = 0;
            unsafe {
                WriteFile(
                    prepared.handle,
                    prepared.bytes.as_ptr(),
                    prepared.bytes.len() as u32,
                    &mut written,
                    std::ptr::null_mut(),
                );
                FlushFileBuffers(prepared.handle);
            }
        }
        0 // Continue normal OS crash handling.
    }
    pub(super) fn initialize(directory: &Path) {
        let path = directory.join(format!("{}.pending", uuid::Uuid::new_v4()));
        let Ok(file) = fs::File::create(path) else {
            return;
        };
        let Ok(bytes) = serde_json::to_vec(&report("native-crash", vec![])) else {
            return;
        };
        let handle = file.as_raw_handle() as usize;
        if PREPARED.set(Prepared { handle, bytes }).is_ok() {
            // Kept open for the lifetime of the process, including fatal handling.
            let _ = file.into_raw_handle();
            unsafe {
                SetUnhandledExceptionFilter(fatal);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn crash_reports_allowlist_drops_private_diagnostics() {
        let stack = sanitize_stack("0: lode_lib::editor::save\n at C:\\Secret\\note.md:12\n1: https://secret.test/key\n2: std::panicking::begin\n3: customer note contents");
        assert_eq!(stack, ["app", "rust"]);
        let mut data = report("fatal-panic", stack);
        assert!(data.valid());
        data.stack.push("C:\\private\\note.md".into());
        assert!(!data.valid());
        data.stack.clear();
        data.os_version = "project secret".into();
        assert!(!data.valid());
    }
    #[test]
    fn crash_reports_require_valid_local_record() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("report.pending");
        fs::write(&path, b"{\"note\":\"secret\"}").unwrap();
        assert!(read(&path).is_none());
        save(&path, &report("fatal-panic", vec![])).unwrap();
        assert!(read(&path).is_some());
        assert!(files(dir.path(), "consented").is_empty());
    }

    #[test]
    fn crash_reports_only_queue_the_specific_consented_crash() {
        let dir = tempfile::tempdir().unwrap();
        let first = uuid::Uuid::new_v4().to_string();
        let second = uuid::Uuid::new_v4().to_string();
        assert!(decide_record(dir.path(), &first, true).is_err());
        for id in [&first, &second] {
            save(
                &dir.path().join(format!("{id}.pending")),
                &report("fatal-panic", vec![]),
            )
            .unwrap();
        }
        assert!(files(dir.path(), "consented").is_empty());
        decide_record(dir.path(), &first, true).unwrap();
        assert_eq!(
            files(dir.path(), "consented"),
            [dir.path().join(format!("{first}.consented"))]
        );
        assert_eq!(
            files(dir.path(), "pending"),
            [dir.path().join(format!("{second}.pending"))]
        );
        // Consent survives a fresh read; declining removes the other report.
        assert!(read(&dir.path().join(format!("{first}.consented"))).is_some());
        decide_record(dir.path(), &second, false).unwrap();
        assert!(files(dir.path(), "pending").is_empty());
        assert!(decide_record(dir.path(), &second, true).is_err());
    }

    #[test]
    fn crash_reports_process_helper() {
        let Ok(mode) = std::env::var("LODE_CRASH_TEST_MODE") else {
            return;
        };
        let directory = PathBuf::from(std::env::var_os("LODE_CRASH_TEST_DIRECTORY").unwrap());
        DIRECTORY.set(directory).unwrap();
        guard(|| match mode.as_str() {
            "fatal" => panic!("private note C:\\Users\\secret\\note.md https://secret.test/key"),
            "caught" => {
                let _ = std::panic::catch_unwind(|| panic!("private caught error"));
            }
            _ => (),
        });
    }

    #[test]
    fn crash_reports_record_only_panics_escaping_entry_point() {
        for mode in ["normal", "caught", "fatal"] {
            let dir = tempfile::tempdir().unwrap();
            let output = std::process::Command::new(std::env::current_exe().unwrap())
                .args([
                    "--exact",
                    "crash_reports::tests::crash_reports_process_helper",
                ])
                .env("LODE_CRASH_TEST_MODE", mode)
                .env("LODE_CRASH_TEST_DIRECTORY", dir.path())
                .output()
                .unwrap();
            let records = files(dir.path(), "pending");
            assert_eq!(output.status.success(), mode != "fatal");
            assert_eq!(records.len(), usize::from(mode == "fatal"));
            for path in records {
                assert!(read(&path).is_some());
                let text = fs::read_to_string(path).unwrap();
                for private in ["private note", "secret", "note.md", "https://"] {
                    assert!(!text.contains(private));
                }
            }
        }
    }
}
