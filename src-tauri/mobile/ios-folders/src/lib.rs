use serde::de::DeserializeOwned;
use tauri::{
    plugin::{PluginApi, PluginHandle},
    Runtime,
};

tauri::ios_plugin_binding!(init_lode_plugin_folders);

pub fn register<R: Runtime, C: DeserializeOwned>(
    api: PluginApi<R, C>,
) -> tauri::Result<PluginHandle<R>> {
    Ok(api.register_ios_plugin(init_lode_plugin_folders)?)
}
