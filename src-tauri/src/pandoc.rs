use serde::Serialize;
use std::{
    env, fs,
    io::{Read, Seek, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

#[cfg(windows)]
const EXECUTABLE: &str = "pandoc.exe";
#[cfg(not(windows))]
const EXECUTABLE: &str = "pandoc";

#[derive(Clone, Copy, Serialize)]
struct Format {
    writer: &'static str,
    label: &'static str,
    extension: &'static str,
}

impl Format {
    fn reference_document(self) -> bool {
        matches!(self.writer, "docx" | "odt" | "pptx")
    }
}

// Offer general-purpose document writers, rather than bibliography writers, Pandoc's
// internal formats, or formats that require an external renderer or multiple output files.
const FORMATS: &[Format] = &[
    format("docx", "Word", "docx"),
    format("odt", "OpenDocument", "odt"),
    format("epub3", "EPUB 3", "epub"),
    format("pptx", "PowerPoint", "pptx"),
    format("rtf", "Rich Text", "rtf"),
    format("plain", "Plain Text", "txt"),
    format("gfm", "GitHub Markdown", "md"),
    format("commonmark", "CommonMark", "md"),
    format("asciidoc", "AsciiDoc", "adoc"),
    format("rst", "reStructuredText", "rst"),
    format("org", "Org Mode", "org"),
    format("textile", "Textile", "textile"),
    format("latex", "LaTeX Source", "tex"),
    format("typst", "Typst Source", "typ"),
    format("fb2", "FictionBook", "fb2"),
    format("docbook", "DocBook 4", "xml"),
    format("docbook5", "DocBook 5", "xml"),
    format("opml", "OPML Outline", "opml"),
    format("jira", "Jira Markup", "txt"),
    format("mediawiki", "MediaWiki Markup", "wiki"),
];

const fn format(writer: &'static str, label: &'static str, extension: &'static str) -> Format {
    Format {
        writer,
        label,
        extension,
    }
}

#[derive(Serialize)]
pub struct PandocInfo {
    version: String,
    formats: Vec<Format>,
}

#[derive(Serialize)]
pub struct ExportResult {
    warning: String,
}

fn executable_setting(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|dir| dir.join("pandoc-path.json"))
        .map_err(|error| error.to_string())
}

fn discover(setting: &Path) -> Option<PathBuf> {
    let saved = fs::read(setting)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<PathBuf>(&bytes).ok());
    if let Some(path) = saved.filter(|path| valid_executable(path)) {
        return Some(path);
    }
    let mut dirs: Vec<PathBuf> = env::var_os("PATH")
        .map(|paths| env::split_paths(&paths).collect())
        .unwrap_or_default();
    #[cfg(windows)]
    {
        for key in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Some(dir) = env::var_os(key) {
                dirs.push(PathBuf::from(dir).join("Pandoc"));
            }
        }
        if let Some(dir) = env::var_os("LOCALAPPDATA") {
            let dir = PathBuf::from(dir);
            dirs.push(dir.join("Pandoc"));
            dirs.push(dir.join("Programs").join("Pandoc"));
        }
    }
    #[cfg(not(windows))]
    dirs.extend(["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"].map(PathBuf::from));
    dirs.into_iter()
        .map(|dir| dir.join(EXECUTABLE))
        .find(|path| valid_executable(path))
}

fn valid_executable(path: &Path) -> bool {
    path.is_absolute()
        && path.file_name().is_some_and(|name| {
            if cfg!(windows) {
                name.eq_ignore_ascii_case(EXECUTABLE)
            } else {
                name == EXECUTABLE
            }
        })
        && path.is_file()
}

fn command(executable: &Path, directory: &Path) -> Command {
    let mut command = Command::new(executable);
    command.current_dir(directory).stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    command
}

fn run(command: &mut Command, seconds: u64) -> Result<String, String> {
    // File-backed streams let us wait with a timeout without blocking on a pipe.
    let mut diagnostics = tempfile::tempfile().map_err(|error| error.to_string())?;
    let mut child = command
        .stderr(diagnostics.try_clone().map_err(|error| error.to_string())?)
        .spawn()
        .map_err(|error| format!("Could not run Pandoc: {error}"))?;
    let deadline = Instant::now() + Duration::from_secs(seconds);
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(25)),
            result => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(result
                    .err()
                    .map_or_else(|| "Pandoc timed out.".into(), |error| error.to_string()));
            }
        }
    };
    let message = read_output(&mut diagnostics, 2048)?;
    if !status.success() {
        return Err(if message.is_empty() {
            format!("Pandoc failed ({status}).")
        } else {
            message
        });
    }
    Ok(message)
}

fn read_output(file: &mut fs::File, limit: u64) -> Result<String, String> {
    file.rewind().map_err(|error| error.to_string())?;
    let mut bytes = Vec::new();
    file.take(limit)
        .read_to_end(&mut bytes)
        .map_err(|error| error.to_string())?;
    Ok(String::from_utf8_lossy(&bytes).trim().to_owned())
}

fn info(executable: &Path) -> Result<PandocInfo, String> {
    let work = tempfile::tempdir().map_err(|error| error.to_string())?;
    let query = |arg: &str| -> Result<String, String> {
        let mut output = tempfile::tempfile().map_err(|error| error.to_string())?;
        run(
            command(executable, work.path())
                .arg(arg)
                .stdout(output.try_clone().map_err(|error| error.to_string())?),
            5,
        )?;
        read_output(&mut output, 64 * 1024)
    };
    let version = query("--version")?
        .lines()
        .next()
        .unwrap_or_default()
        .to_owned();
    if !version.starts_with("pandoc ") {
        return Err("This executable did not report a Pandoc version.".into());
    }
    let available = query("--list-output-formats")?;
    let formats = FORMATS
        .iter()
        .copied()
        .filter(|format| available.lines().any(|line| line == format.writer))
        .collect();
    Ok(PandocInfo { version, formats })
}

#[tauri::command]
pub async fn pandoc_status(app: tauri::AppHandle) -> Result<Option<PandocInfo>, String> {
    let setting = executable_setting(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        discover(&setting).as_deref().map(info).transpose()
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn locate_pandoc(window: tauri::WebviewWindow) -> Result<Option<PandocInfo>, String> {
    let (send, mut choice) = tauri::async_runtime::channel(1);
    let dialog = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Locate your Pandoc installation");
    #[cfg(windows)]
    let dialog = dialog.add_filter("Pandoc executable", &["exe"]);
    dialog.pick_file(move |file| {
        let _ = send.try_send(file);
    });
    let Some(path) = choice.recv().await.flatten() else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|error| error.to_string())?;
    if !valid_executable(&path) {
        return Err(format!(
            "Select {EXECUTABLE} from your Pandoc installation."
        ));
    }
    let setting = executable_setting(window.app_handle())?;
    tauri::async_runtime::spawn_blocking(move || {
        let detected = info(&path)?;
        fs::create_dir_all(setting.parent().ok_or("No Pandoc settings directory.")?)
            .and_then(|()| fs::write(setting, serde_json::to_vec(&path)?))
            .map_err(|error| format!("Could not remember the Pandoc location: {error}"))?;
        Ok(Some(detected))
    })
    .await
    .map_err(|error| error.to_string())?
}

fn has_extension(path: &Path, extension: &str) -> bool {
    path.extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case(extension))
}

#[tauri::command]
pub async fn export_with_pandoc(
    window: tauri::WebviewWindow,
    writer: String,
    html: String,
    name: String,
    use_reference: bool,
) -> Result<Option<ExportResult>, String> {
    let format = *FORMATS
        .iter()
        .find(|format| format.writer == writer)
        .ok_or("Unsupported export format.")?;
    let executable = discover(&executable_setting(window.app_handle())?)
        .ok_or("Pandoc was not found. Install it or select Locate Pandoc.")?;
    let reference = if use_reference && format.reference_document() {
        let (send, mut choice) = tauri::async_runtime::channel(1);
        window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title(format!("Choose a reference .{}", format.extension))
            .add_filter(format.label, &[format.extension])
            .pick_file(move |file| {
                let _ = send.try_send(file);
            });
        let Some(path) = choice.recv().await.flatten() else {
            return Ok(None);
        };
        let path = path.into_path().map_err(|error| error.to_string())?;
        if !has_extension(&path, format.extension) || !path.is_file() {
            return Err(format!(
                "Choose an existing .{} reference file.",
                format.extension
            ));
        }
        Some(path)
    } else {
        None
    };

    let (send, mut choice) = tauri::async_runtime::channel(1);
    window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title(format!("Export {}", format.label))
        .set_file_name(format!("{name}.{}", format.extension))
        .add_filter(format.label, &[format.extension])
        .save_file(move |file| {
            let _ = send.try_send(file);
        });
    let Some(path) = choice.recv().await.flatten() else {
        return Ok(None);
    };
    let destination = path.into_path().map_err(|error| error.to_string())?;
    if !has_extension(&destination, format.extension) {
        return Err(format!(
            "Choose a file name ending in .{}.",
            format.extension
        ));
    }
    if let Some(path) = &reference {
        if let (Ok(input), Ok(output)) = (fs::canonicalize(path), fs::canonicalize(&destination)) {
            if input == output {
                return Err(
                    "Choose a different destination to keep the reference document unchanged."
                        .into(),
                );
            }
        }
    }
    tauri::async_runtime::spawn_blocking(move || {
        convert(
            &executable,
            format,
            &html,
            reference.as_deref(),
            &destination,
        )
        .map(Some)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn convert(
    executable: &Path,
    format: Format,
    html: &str,
    reference: Option<&Path>,
    destination: &Path,
) -> Result<ExportResult, String> {
    let work = tempfile::tempdir().map_err(|error| error.to_string())?;
    let mut input = tempfile::tempfile().map_err(|error| error.to_string())?;
    input
        .write_all(html.as_bytes())
        .and_then(|()| input.rewind())
        .map_err(|error| error.to_string())?;
    // Stage beside the destination; failed conversions never truncate an existing export.
    let output = tempfile::NamedTempFile::new_in(destination.parent().ok_or("No export folder.")?)
        .map_err(|error| format!("Could not write to the export folder: {error}"))?;
    let mut command = command(executable, work.path());
    command
        .env_remove("PANDOC_DATA_DIRS")
        .args([
            "--sandbox",
            "--from=html",
            "--to",
            format.writer,
            "--standalone",
            "--output=-",
            "--data-dir",
        ])
        .arg(work.path())
        .stdin(input)
        .stdout(output.reopen().map_err(|error| error.to_string())?);
    if let Some(path) = reference {
        command.arg("--reference-doc").arg(path);
    }
    if format.writer == "pptx" {
        command.arg("--slide-level=1");
    }
    if format.writer == "epub3" {
        command.arg("--toc");
    }
    let warning = run(&mut command, 90)?;
    output
        .persist(destination)
        .map_err(|error| format!("Could not save the export: {error}"))?;
    Ok(ExportResult { warning })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "requires a user-installed Pandoc"]
    fn installed_pandoc_exports_notes_and_slides() {
        let work = tempfile::tempdir().unwrap();
        let executable = discover(&work.path().join("pandoc-path.json")).expect("install Pandoc");
        let info = info(&executable).unwrap();
        let html = concat!(
            "<!doctype html><html><head></head><body>",
            "<h1>First slide</h1><p>Some <strong>formatted</strong> café text.</p>",
            "<img alt='sample' src='data:image/png;base64,",
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aTf8AAAAASUVORK5CYII='>",
            "<h1></h1><p>Untitled slide</p><h1>Third slide</h1><p>Last words</p></body></html>",
        );
        let has_entry =
            |bytes: &[u8], name: &[u8]| bytes.windows(name.len()).any(|part| part == name);
        let epub = html.replace("<head>", "<head><title>Example</title>");
        for format in &info.formats {
            let html = if format.writer == "epub3" {
                &epub
            } else {
                html
            };
            let path = work
                .path()
                .join(format!("{}.{}", format.writer, format.extension));
            let result = convert(&executable, *format, html, None, &path)
                .unwrap_or_else(|error| panic!("{}: {error}", format.writer));
            let bytes = fs::read(&path).unwrap();
            assert!(!bytes.is_empty(), "{}: empty export", format.writer);
            let entry: &[u8] = match format.writer {
                "docx" => b"word/media/",
                "odt" => b"Pictures/",
                "epub3" => b".png",
                "pptx" => b"ppt/media/",
                _ => continue,
            };
            assert!(
                bytes.starts_with(b"PK\x03\x04") && has_entry(&bytes, entry),
                "{}: missing packaged image ({})",
                format.writer,
                result.warning
            );
            if format.writer == "pptx" {
                assert!(has_entry(&bytes, b"ppt/slides/slide3.xml"));
                assert!(!has_entry(&bytes, b"ppt/slides/slide4.xml"));
            }
            if format.reference_document() {
                let output = work
                    .path()
                    .join(format!("from reference.{}", format.extension));
                convert(&executable, *format, html, Some(&path), &output)
                    .unwrap_or_else(|error| panic!("{} reference: {error}", format.writer));
                assert!(fs::read(&output).unwrap().starts_with(b"PK\x03\x04"));
            }
        }
    }
}
