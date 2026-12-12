use std::{
    env,
    io::{self, Read, Write},
    path::PathBuf,
    process::{Child, Command, ExitStatus, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{
    ipc::{InvokeBody, Request},
    Manager, Resource, ResourceId, Webview,
};

const MAX_SIDE: usize = 4096;
const MAX_PIXELS: usize = 8_000_000;
const MAX_TEXT: usize = 512 * 1024;
const PAGE_TIMEOUT: Duration = Duration::from_secs(90);

struct PdfOcr {
    executable: PathBuf,
    language: String,
    cancelled: AtomicBool,
    page: Mutex<()>,
}

impl Resource for PdfOcr {
    fn close(self: Arc<Self>) {
        self.cancelled.store(true, Ordering::Relaxed);
    }
}

#[tauri::command]
pub fn start_pdf_ocr(webview: Webview, language: String) -> Result<ResourceId, String> {
    if !valid_language(&language) {
        return Err("Enter Tesseract language codes such as eng or eng+deu.".into());
    }
    let executable_name = format!("tesseract{}", env::consts::EXE_SUFFIX);
    // Use an absolute executable from PATH rather than letting the OS also search the working directory.
    let executable = env::var_os("PATH")
        .and_then(|path| env::split_paths(&path).filter(|dir| dir.is_absolute())
            .map(|dir| dir.join(&executable_name)).find(|file| file.is_file()))
        .ok_or("Tesseract was not found on PATH. Install Tesseract and restart Lode, or turn off OCR in Paste Lab.")?;
    Ok(webview.resources_table().add(PdfOcr {
        executable,
        language,
        cancelled: AtomicBool::new(false),
        page: Mutex::new(()),
    }))
}

fn valid_language(language: &str) -> bool {
    !language.is_empty()
        && language.len() <= 80
        && language.split('+').all(|code| {
            code.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
                && code
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
        })
}

#[tauri::command]
pub async fn recognize_pdf_page(webview: Webview, request: Request<'_>) -> Result<String, String> {
    let header = |name| {
        request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
    };
    let rid = header("x-lode-ocr-id")
        .and_then(|value| value.parse::<ResourceId>().ok())
        .ok_or("Invalid OCR session.")?;
    let ocr = webview
        .resources_table()
        .get::<PdfOcr>(rid)
        .map_err(|_| "OCR was cancelled.")?;
    let side = |name| {
        header(name)
            .and_then(|value| value.parse::<usize>().ok())
            .filter(|&value| (1..=MAX_SIDE).contains(&value))
            .ok_or("Invalid OCR page dimensions.")
    };
    let width = side("x-lode-ocr-width")?;
    let height = side("x-lode-ocr-height")?;
    // Accept only raw grayscale pixels of a bounded size. The backend writes the image header.
    let InvokeBody::Raw(pixels) = request.body() else {
        return Err("Invalid OCR page image.".into());
    };
    if pixels.len() != width * height || pixels.len() > MAX_PIXELS {
        return Err("Invalid OCR page image size.".into());
    }
    let pixels = pixels.clone();
    tauri::async_runtime::spawn_blocking(move || ocr.recognize(width, height, &pixels))
        .await
        .map_err(|_| "Could not run the OCR task.")?
}

impl PdfOcr {
    fn recognize(&self, width: usize, height: usize, pixels: &[u8]) -> Result<String, String> {
        let _page = self
            .page
            .try_lock()
            .map_err(|_| "This OCR session is already processing a page.")?;
        if self.cancelled.load(Ordering::Relaxed) {
            return Err("OCR was cancelled.".into());
        }
        let mut command = Command::new(&self.executable);
        command
            .args(["stdin", "stdout", "-l", &self.language, "--dpi", "216"])
            .current_dir(self.executable.parent().expect("absolute executable path"))
            .env("OMP_THREAD_LIMIT", "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000); // CREATE_NO_WINDOW
        }
        let mut child = command
            .spawn()
            .map_err(|_| "Could not start Tesseract. Check your local installation.")?;
        let mut stdin = child.stdin.take().unwrap();
        let stdout = child.stdout.take().unwrap();
        let stderr = child.stderr.take().unwrap();
        thread::scope(|scope| {
            // Drain both outputs while writing input so full pipes cannot deadlock the process.
            let input = scope.spawn(move || -> io::Result<()> {
                write!(stdin, "P5\n{width} {height}\n255\n")?;
                stdin.write_all(pixels)
            });
            let text = scope.spawn(move || read_output(stdout, MAX_TEXT));
            let errors = scope.spawn(move || read_output(stderr, 64 * 1024));
            let status = wait_for_page(&mut child, &self.cancelled)?;
            let errors = errors
                .join()
                .unwrap()
                .map_err(|_| "Could not read Tesseract diagnostics.")?;
            // Tesseract can exit successfully with one missing pack in a language combination.
            if String::from_utf8_lossy(&errors).contains("Failed loading language") {
                return Err(format!("Tesseract could not load the requested language data ({}). Install the matching tessdata_fast packs and check your TESSDATA_PREFIX if set.", self.language));
            }
            if !status.success() || input.join().unwrap().is_err() {
                return Err("Tesseract could not recognize this page. Check your installation and language data.".into());
            }
            let text = text
                .join()
                .unwrap()
                .map_err(|_| "Could not read Tesseract output.")?;
            if text.len() > MAX_TEXT {
                return Err("Tesseract returned too much text for one page.".into());
            }
            Ok(String::from_utf8_lossy(&text).into_owned())
        })
    }
}

fn read_output(output: impl Read, limit: usize) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    let mut output = output.take((limit + 1) as u64);
    output.read_to_end(&mut bytes)?;
    // Discard excess without closing the pipe early or allocating unbounded memory.
    io::copy(&mut output.into_inner(), &mut io::sink())?;
    Ok(bytes)
}

fn wait_for_page(child: &mut Child, cancelled: &AtomicBool) -> Result<ExitStatus, &'static str> {
    let start = Instant::now();
    let error = loop {
        if cancelled.load(Ordering::Relaxed) {
            break "OCR was cancelled.";
        }
        if start.elapsed() >= PAGE_TIMEOUT {
            break "Tesseract took too long to recognize a page.";
        }
        match child.try_wait() {
            Ok(Some(status)) => return Ok(status),
            Ok(None) => thread::sleep(Duration::from_millis(25)),
            Err(_) => break "Could not wait for Tesseract.",
        }
    };
    let _ = child.kill();
    let _ = child.wait();
    Err(error)
}
