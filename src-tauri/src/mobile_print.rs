use serde::Serialize;
use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    Manager, State, Wry,
};

pub fn init() -> TauriPlugin<Wry> {
    Builder::new("lode-print")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let handle = api.register_android_plugin("app.lode.mobile", "PrintPlugin")?;
            #[cfg(target_os = "ios")]
            let handle = lode_plugin_folders_ios::register_print(api)?;
            app.manage(handle);
            Ok(())
        })
        .build()
}

#[derive(Serialize)]
struct Document {
    name: String,
    html: String,
    slides: bool,
}

#[tauri::command]
pub async fn mobile_print_document(
    plugin: State<'_, PluginHandle<Wry>>,
    name: String,
    html: String,
    slides: bool,
) -> Result<(), String> {
    if name.is_empty()
        || name.chars().count() > 160
        || html.is_empty()
        || html.len() > 16 * 1024 * 1024
    {
        return Err("Invalid print document or rendered HTML exceeds 16 MiB.".into());
    }
    plugin
        .run_mobile_plugin_async::<()>("printDocument", Document { name, html, slides })
        .await
        .map_err(|error| error.to_string())
}
