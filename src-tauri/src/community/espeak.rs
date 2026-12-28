use super::native_helpers::{official_session, wait_for_helper};
use super::{error, read_limited, Permission, Result};
use std::{
    env,
    fs::File,
    io::{Seek, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::Duration,
};
use tauri::{ipc::Response, WebviewWindow};

const MAX_TEXT: usize = 1_024;
const MAX_WAV: usize = 4 * 1024 * 1024;

fn executable() -> Result<PathBuf> {
    let name = format!("espeak-ng{}", env::consts::EXE_SUFFIX);
    #[cfg(windows)]
    for variable in ["ProgramW6432", "ProgramFiles", "ProgramFiles(x86)"] {
        if let Some(directory) = env::var_os(variable).map(PathBuf::from) {
            let file = directory.join("eSpeak NG").join(&name);
            if file.is_absolute() && file.is_file() {
                return Ok(file);
            }
        }
    }
    env::var_os("PATH")
        .and_then(|path| {
            env::split_paths(&path)
                .filter(|directory| directory.is_absolute())
                .map(|directory| directory.join(&name))
                .find(|file| file.is_file())
        })
        .ok_or_else(|| {
            "Install eSpeak NG, make sure espeak-ng is on PATH, then restart Lode. See the Writing Tools guide.".into()
        })
}

fn validate(text: &str, voice: &str, rate: u16) -> Result<()> {
    if text.trim().is_empty()
        || text.len() > MAX_TEXT
        || text
            .chars()
            .any(|ch| ch.is_control() && !matches!(ch, '\t' | '\n' | '\r'))
    {
        return Err("Select a short passage of text (up to 1,024 UTF-8 bytes).".into());
    }
    if voice.len() > 48
        || !voice.starts_with(|ch: char| ch.is_ascii_alphabetic())
        || !voice
            .bytes()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, b'-' | b'+'))
    {
        return Err("Enter an eSpeak NG voice code, such as en-us, fr, or cmn.".into());
    }
    if !(100..=300).contains(&rate) {
        return Err("Choose a speaking rate from 100 to 300 words per minute.".into());
    }
    Ok(())
}

fn run(executable: &Path, text: &str, voice: &str, rate: u16, audio: bool) -> Result<Vec<u8>> {
    let mut input = tempfile::tempfile().map_err(error)?;
    input.write_all(text.as_bytes()).map_err(error)?;
    input.rewind().map_err(error)?;
    let mut output = tempfile::tempfile().map_err(error)?;
    let stage = tempfile::tempdir().map_err(error)?;
    let wav = Path::new("speech.wav");
    let mut command = Command::new(executable);
    command
        .current_dir(stage.path())
        .args(["--stdin", "-b", "1", "-v", voice, "-s"])
        .arg(rate.to_string())
        .stdin(Stdio::from(input))
        .stdout(output.try_clone().map_err(error)?)
        .stderr(Stdio::null());
    if audio {
        command.arg("-w").arg(wav);
    } else {
        command.args(["-q", "--ipa"]);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW

        // The upstream Windows installer puts voice data next to the executable.
        if let Some(directory) = executable.parent() {
            if directory.join("espeak-ng-data").is_dir() {
                command.env("ESPEAK_DATA_PATH", directory);
            }
        }
    }
    wait_for_helper(
        &mut command.spawn().map_err(error)?,
        "eSpeak NG",
        Duration::from_secs(10),
    )
    .map_err(|detail| {
        format!("{detail} Check that the selected voice is installed (espeak-ng --voices).")
    })?;
    if audio {
        read_limited(File::open(stage.path().join(wav)).map_err(error)?, MAX_WAV)
    } else {
        output.rewind().map_err(error)?;
        read_limited(output, MAX_TEXT * 8)
    }
}

#[tauri::command]
pub async fn community_espeak(
    window: WebviewWindow,
    token: String,
    text: String,
    voice: String,
    rate: u16,
    audio: bool,
) -> Result<Response> {
    validate(&text, &voice, rate)?;
    tauri::async_runtime::spawn_blocking(move || {
        let identity = official_session(&window, &token, "lode-tools.spell-check")?;
        if !identity.project_grants.contains(&Permission::EditorRead) {
            return Err("eSpeak NG requires the Writing Tools editor read grant.".into());
        }
        let result = run(&executable()?, &text, &voice, rate, audio)?;
        official_session(&window, &token, "lode-tools.spell-check")?;
        Ok(Response::new(result))
    })
    .await
    .map_err(error)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn espeak_rejects_argument_like_voices_and_large_input() {
        for voice in ["", "-q", "en/us", "fr -w", "../en"] {
            assert!(validate("hello", voice, 175).is_err());
        }
        assert!(validate(&"é".repeat(513), "fr", 175).is_err());
        assert!(validate("hello\0there", "en-us", 175).is_err());
        assert!(validate("hello", "en-us", 99).is_err());
        assert!(validate("你好\n世界", "cmn", 175).is_ok());
    }

    #[test]
    #[ignore = "requires a local eSpeak NG install"]
    fn espeak_returns_utf8_ipa_and_a_complete_wav() {
        let engine = executable().unwrap();
        let ipa = run(&engine, "bonjour", "fr", 175, false).unwrap();
        assert!(std::str::from_utf8(&ipa).unwrap().contains('ʒ'));
        let wav = run(&engine, "bonjour", "fr", 175, true).unwrap();
        assert_eq!(&wav[..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(
            u32::from_le_bytes(wav[4..8].try_into().unwrap()) as usize + 8,
            wav.len()
        );
    }
}
