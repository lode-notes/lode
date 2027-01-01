use serde::de::DeserializeOwned;
use tauri::{
    plugin::{mobile::PluginInvokeError, PluginApi, PluginHandle},
    Runtime,
};

tauri::ios_plugin_binding!(init_lode_plugin_folders);
tauri::ios_plugin_binding!(init_lode_print);

pub fn register<R: Runtime, C: DeserializeOwned>(
    api: PluginApi<R, C>,
) -> Result<PluginHandle<R>, PluginInvokeError> {
    api.register_ios_plugin(init_lode_plugin_folders)
}

pub fn register_print<R: Runtime, C: DeserializeOwned>(
    api: PluginApi<R, C>,
) -> Result<PluginHandle<R>, PluginInvokeError> {
    api.register_ios_plugin(init_lode_print)
}
