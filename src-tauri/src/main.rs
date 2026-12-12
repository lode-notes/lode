#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod capture;
mod community;
#[cfg(windows)]
mod clipboard;
mod document_export;
mod fonts;
mod lode_sync;
mod media;
mod mermaid_engine;
mod pandoc;
mod pdf_engine;
mod pdf_ocr;
mod search_embeddings;
mod vault_git;

#[tauri::command]
async fn open_detached_note(app: tauri::AppHandle, token: String) -> Result<(), String> {
    if token.len() != 36
        || !token.bytes().enumerate().all(|(index, byte)| {
            if matches!(index, 8 | 13 | 18 | 23) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit()
            }
        })
    {
        return Err("Invalid detached note token.".into());
    }
    let url = tauri::WebviewUrl::App(format!("index.html#detached={token}").into());
    tauri::WebviewWindowBuilder::new(&app, format!("note-{token}"), url)
        .title("Opening note — Lode")
        .inner_size(950.0, 740.0)
        .min_inner_size(560.0, 420.0)
        .disable_drag_drop_handler()
        .build()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

fn main() {
    let context = tauri::generate_context!();
    #[cfg(windows)]
    let context = {
        use std::hash::{DefaultHasher, Hash, Hasher};
        use tauri::utils::config::AppDirectoriesOverride;

        let mut context = context;
        let config = context.config_mut();
        if let Some(profile) = capture::portable_profile() {
            // Each portable vault profile can have its own running instance.
            let mut hash = DefaultHasher::new();
            profile.to_string_lossy().to_lowercase().hash(&mut hash);
            config.identifier = format!("{}.portable-{:016x}", config.identifier, hash.finish());
            config.app.app_directories_override = Some(AppDirectoriesOverride::Root(profile));
        }
        context
    };

    let builder = tauri::Builder::default()
        .manage(capture::CaptureRequest::from_arguments())
        .manage(community::Community::new());
    #[cfg(windows)]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(capture::forward_launch))
        .setup(|app| Ok(clipboard::allow_app_paste(app)?));

    builder
        .register_asynchronous_uri_scheme_protocol("vault-media", |context, request, responder| {
            let scope = tauri_plugin_fs::FsExt::try_fs_scope(context.app_handle());
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(media::serve(scope, request));
            });
        })
        .register_asynchronous_uri_scheme_protocol("pdf-engine", |_context, request, responder| {
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(pdf_engine::serve(request));
            });
        })
        .register_asynchronous_uri_scheme_protocol(
            "mermaid-engine",
            |context, request, responder| {
                let app = context.app_handle().clone();
                tauri::async_runtime::spawn_blocking(move || {
                    responder.respond(mermaid_engine::serve(&app, request));
                });
            },
        )
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            open_detached_note,
            capture::take_capture_request,
            capture::save_capture_shortcut,
            fonts::system_font_families,
            document_export::open_pdf_attachment,
            document_export::save_print_pdf,
            pandoc::pandoc_status,
            pandoc::locate_pandoc,
            pandoc::export_with_pandoc,
            pdf_engine::prepare_pdf_engine,
            mermaid_engine::prepare_mermaid_engine,
            pdf_ocr::start_pdf_ocr,
            pdf_ocr::recognize_pdf_page,
            search_embeddings::search_embeddings,
            vault_git::vault_git,
            lode_sync::lode_sync_beta_available,
            lode_sync::lode_sync_account,
            lode_sync::lode_sync_project,
            community::community_settings,
            community::community_opt_in,
            community::community_plugins,
            community::catalog::community_catalog,
            community::catalog::community_plugin_image,
            community::catalog::themes::style_catalog,
            community::catalog::themes::style_download,
            community::community_install,
            community::community_manage,
            community::settings::community_save_plugin_settings,
            community::runtime::community_run,
            community::runtime::community_reply,
            community::ai::community_ai_key,
            community::ai::community_ai_ask,
            community::ai::community_ai_cancel,
        ])
        .run(context)
        .expect("could not run Lode");
}
