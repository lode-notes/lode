use super::native_helpers::{official_session, wait_for_helper};
use super::{error, read_limited, Manager, Permission, Result};
use std::{
    io::{Seek, Write},
    path::Path,
    process::{Command, Stdio},
    time::Duration,
};
use tauri::WebviewWindow;

const MAX_INPUT: usize = 1_024;
const SCRIPT: &str = "import sys\nfrom mishkal.tashkeel import TashkeelClass\nsys.stdout.write(TashkeelClass().tashkeel(sys.stdin.read()).strip())";

fn vocalize(home: &Path, text: &str) -> Result<String> {
    let environment = home.join(".lode-mishkal");
    let python = environment.join(if cfg!(windows) {
        "Scripts/python.exe"
    } else {
        "bin/python"
    });
    if !environment.join("pyvenv.cfg").is_file() || !python.is_file() {
        return Err(
            "Finish the local Mishkal setup described in the Lode Writing Tools guide.".into(),
        );
    }
    let mut input = tempfile::tempfile().map_err(error)?;
    input.write_all(text.as_bytes()).map_err(error)?;
    input.rewind().map_err(error)?;
    let mut output = tempfile::tempfile().map_err(error)?;
    let mut command = Command::new(python);
    command
        .current_dir(environment)
        .args(["-I", "-X", "utf8", "-c", SCRIPT])
        .stdin(Stdio::from(input))
        .stdout(output.try_clone().map_err(error)?)
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    wait_for_helper(
        &mut command.spawn().map_err(error)?,
        "Mishkal",
        Duration::from_secs(15),
    )?;
    output.rewind().map_err(error)?;
    String::from_utf8(read_limited(output, MAX_INPUT * 4)?).map_err(error)
}

#[tauri::command]
pub async fn community_mishkal(
    window: WebviewWindow,
    token: String,
    text: String,
) -> Result<String> {
    if text.trim().is_empty()
        || text.len() > MAX_INPUT
        || !text
            .chars()
            .any(|character| matches!(character, '\u{0621}'..='\u{064a}'))
        || text
            .chars()
            .any(|character| character.is_control() && character != '\t')
    {
        return Err("Choose a short line of Arabic text.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let identity = official_session(&window, &token, "lode-tools.spell-check")?;
        if !identity
            .project_grants
            .contains(&Permission::EditorExtensions)
        {
            return Err("Mishkal requires the Writing Tools editor extension grant.".into());
        }
        let result = vocalize(&window.path().home_dir().map_err(error)?, &text)?;
        official_session(&window, &token, "lode-tools.spell-check")?;
        Ok(result)
    })
    .await
    .map_err(error)?
}
