use serde::Serialize;
use std::{
    env, fs, io,
    path::{Path, PathBuf},
};

pub struct Graphics {
    preference: Option<PathBuf>,
    enabled_at_launch: bool,
}

impl Graphics {
    pub fn configure(identifier: &str, portable: Option<&Path>) -> Self {
        let directory = portable.map(Path::to_path_buf).or_else(|| {
            env::var_os("LOCALAPPDATA").map(|local| PathBuf::from(local).join(identifier))
        });
        let graphics = Self::read(directory.map(|dir| dir.join("software-rendering")));
        if !graphics.enabled_at_launch {
            // WebView2 appends these to Wry's defaults, for every window in this process.
            let key = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS";
            let mut arguments = env::var_os(key).unwrap_or_default();
            arguments.push(" --disable-gpu");
            env::set_var(key, arguments);
        }
        graphics
    }

    fn read(preference: Option<PathBuf>) -> Self {
        let enabled_at_launch = !preference.as_deref().is_some_and(Path::is_file);
        Self {
            preference,
            enabled_at_launch,
        }
    }

    fn settings(&self, enabled: Option<bool>) -> io::Result<GraphicsSettings> {
        let path = self.preference.as_deref().ok_or_else(|| {
            io::Error::new(
                io::ErrorKind::NotFound,
                "No local settings folder is available",
            )
        })?;
        match enabled {
            Some(true) => match fs::remove_file(path) {
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                result => result?,
            },
            Some(false) => {
                if let Some(directory) = path.parent() {
                    fs::create_dir_all(directory)?;
                }
                fs::OpenOptions::new()
                    .write(true)
                    .create(true)
                    .truncate(false)
                    .open(path)?;
            }
            None => {}
        }
        Ok(GraphicsSettings {
            enabled: !path.is_file(),
            enabled_at_launch: self.enabled_at_launch,
        })
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphicsSettings {
    enabled: bool,
    enabled_at_launch: bool,
}

#[tauri::command]
pub fn graphics_settings(
    graphics: tauri::State<'_, Graphics>,
    enabled: Option<bool>,
) -> Result<GraphicsSettings, String> {
    graphics
        .settings(enabled)
        .map_err(|error| format!("Could not access graphics preferences: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn graphics_preference_takes_effect_next_launch() {
        let profile = tempfile::tempdir().unwrap();
        let path = profile.path().join("profile").join("software-rendering");
        let automatic = Graphics::read(Some(path.clone()));
        let settings = automatic.settings(Some(false)).unwrap();
        assert!(!settings.enabled);
        assert!(settings.enabled_at_launch);

        let software = Graphics::read(Some(path));
        let settings = software.settings(None).unwrap();
        assert!(!settings.enabled_at_launch);
        assert!(!settings.enabled);
        assert!(software.settings(Some(true)).unwrap().enabled);
        assert!(software.settings(Some(true)).unwrap().enabled);
    }
}
