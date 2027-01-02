#[cfg(desktop)]
mod app_updates;
mod capture;
mod crash_reports;
#[cfg(windows)]
mod clipboard;
mod community;
#[cfg(desktop)]
mod document_export;
mod fonts;
#[cfg(windows)]
mod graphics;
mod http;
mod lode_sync;
#[cfg(desktop)]
mod local_mcp;
#[cfg(desktop)]
mod loose_file;
mod media;
mod mermaid_engine;
#[cfg(mobile)]
mod mobile_print;
#[cfg(mobile)]
mod mobile_projects;
mod note_save;
mod offline;
mod pdf_engine;
#[cfg(desktop)]
mod pdf_ocr;
mod project_archive;
#[cfg(desktop)]
mod project_backups;
#[cfg(desktop)]
mod project_git_badges;
#[cfg(desktop)]
mod project_git_clone;
#[cfg(desktop)]
mod project_git_import;
#[cfg(desktop)]
mod project_git_recovery;
mod project_move;
#[cfg(desktop)]
mod project_file_manager;
#[cfg(desktop)]
mod project_folders;
mod sample_project;
mod search_embeddings;
#[cfg(any(mobile, test))]
mod export_archive;
#[cfg(desktop)]
mod terminal;
#[cfg(desktop)]
mod tray;

#[cfg(desktop)]
#[tauri::command]
async fn open_detached_note(app: tauri::AppHandle, token: String) -> Result<(), String> {
    open_workspace_window(app, Some(token), false)
}

#[cfg(desktop)]
#[tauri::command]
async fn open_project_window(app: tauri::AppHandle, token: Option<String>) -> Result<(), String> {
    open_workspace_window(app, token, true)
}

#[cfg(desktop)]
fn open_workspace_window(
    app: tauri::AppHandle,
    token: Option<String>,
    project: bool,
) -> Result<(), String> {
    if token.as_deref().is_some_and(|token| {
        uuid::Uuid::parse_str(token).map_or(true, |id| !id.to_string().eq_ignore_ascii_case(token))
    }) {
        return Err("Invalid window transfer token.".into());
    }
    let (fragment, label, title, width, height, min_width, min_height) = if project {
        (
            "project",
            "project",
            "Lode",
            1320.0,
            880.0,
            760.0,
            520.0,
        )
    } else {
        (
            "detached",
            "note",
            "Opening note — Lode",
            950.0,
            740.0,
            560.0,
            420.0,
        )
    };
    let (label, path) = match token {
        Some(token) => (format!("{label}-{token}"), format!("index.html#{fragment}={token}")),
        None => (format!("project-new-{}", uuid::Uuid::new_v4()), "index.html".into()),
    };
    let url = tauri::WebviewUrl::App(path.into());
    let builder = tauri::WebviewWindowBuilder::new(&app, label, url)
        .title(title)
        .inner_size(width, height)
        .min_inner_size(min_width, min_height);
    let builder = if cfg!(windows) && project {
        builder
    } else {
        builder.disable_drag_drop_handler()
    };
    let window = builder.build().map_err(|error| error.to_string())?;
    #[cfg(windows)]
    if project {
        let _ = clipboard::allow_app_paste(&window);
    }
    #[cfg(windows)]
    crash_reports::watch_renderer(&window);
    #[cfg(not(windows))]
    let _ = window;
    Ok(())
}

#[cfg(windows)]
#[tauri::command]
fn first_launch_language() -> Option<&'static str> {
    if capture::portable_profile().is_some() {
        return Some("portable");
    }
    let marker = std::env::current_exe().ok()?.with_file_name("installer-language");
    match std::fs::read(marker).ok()?.as_slice() {
        b"1025" => Some("ar"),
        b"1028" => Some("zh-TW"),
        b"1031" => Some("de"),
        b"1033" => Some("en"),
        b"1034" => Some("es"),
        b"1036" => Some("fr"),
        b"1040" => Some("it"),
        b"1041" => Some("ja"),
        b"1042" => Some("ko"),
        b"1043" => Some("nl"),
        b"1045" => Some("pl"),
        b"1046" | b"2070" => Some("pt"),
        b"1049" => Some("ru"),
        b"1054" => Some("th"),
        b"1057" => Some("id"),
        b"1058" => Some("uk"),
        b"1066" => Some("vi"),
        b"1081" => Some("hi"),
        b"1093" => Some("bn"),
        b"2052" => Some("zh-CN"),
        _ => None,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    crash_reports::guard(run_app);
}

fn run_app() {
    let context = tauri::generate_context!();
    #[cfg(windows)]
    let (context, graphics) = {
        use std::hash::{DefaultHasher, Hash, Hasher};
        use tauri::utils::config::AppDirectoriesOverride;

        let mut context = context;
        let config = context.config_mut();
        let portable = capture::portable_profile();
        if let Some(profile) = &portable {
            // Each portable vault profile can have its own running instance.
            let mut hash = DefaultHasher::new();
            profile.to_string_lossy().to_lowercase().hash(&mut hash);
            config.identifier = format!("{}.portable-{:016x}", config.identifier, hash.finish());
            config.app.app_directories_override = Some(AppDirectoriesOverride::Root(profile.clone()));
        }
        for window in &mut config.app.windows {
            window.drag_drop_enabled = true;
        }
        let graphics = graphics::Graphics::configure(&config.identifier, portable.as_deref());
        (context, graphics)
    };
    #[cfg(desktop)]
    let (context, loose_files, startup_document) = {
        let mut context = context;
        let (loose_files, document) = loose_file::LooseFiles::from_arguments();
        if document.is_some() {
            if let Some(main) = context
                .config_mut()
                .app
                .windows
                .iter_mut()
                .find(|window| window.label == "main")
            {
                main.create = false;
            }
        }
        (context, loose_files, document)
    };

    let builder = tauri::Builder::default()
        .manage(capture::CaptureRequests::from_arguments())
        .manage(community::Community::new())
        .on_window_event(|window, event| {
            use tauri::Manager;
            if matches!(event, tauri::WindowEvent::Destroyed) {
                window.state::<community::Community>().close_window(window.label());
                lode_sync::close_realtime(window.label());
                #[cfg(desktop)]
                {
                    window.state::<local_mcp::LocalMcp>().close_window(window.label());
                    window.state::<loose_file::LooseFiles>().close_window(window.label());
                    window.state::<terminal::Terminals>().close_window(window.label());
                    tray::forget_window(window.app_handle(), window.label());
                    project_backups::close_window(window.app_handle(), window.label());
                    capture::close_capture_window(window);
                }
            }
        });
    #[cfg(desktop)]
    let builder = builder.manage(terminal::Terminals::default())
        .manage(local_mcp::LocalMcp::default())
        .manage(app_updates::AppUpdates::default())
        .manage(capture::PluginLaunches::from_arguments())
        .manage(loose_files)
        .manage(tray::Tray::default())
        .manage(project_backups::Backups::default())
        .on_menu_event(tray::on_menu_event)
        .plugin(tauri_plugin_single_instance::init(capture::forward_launch))
        .plugin(tauri_plugin_updater::Builder::new().build());
    #[cfg(target_os = "android")]
    let builder = builder.plugin(lode_sync::android_credentials_plugin());
    let builder = builder.plugin(tauri_plugin_deep_link::init());
    #[cfg(mobile)]
    let builder = builder
        .plugin(mobile_print::init())
        .plugin(capture::mobile_shortcuts())
        .plugin(community::platform::mobile_folders::init());
    #[cfg(windows)]
    let builder = builder.manage(graphics).on_webview_event(|webview, event| {
        if let tauri::WebviewEvent::DragDrop(tauri::DragDropEvent::Drop { paths, position, .. }) = event {
            loose_file::LooseFiles::record_drop(webview, paths, position);
        }
    });

    let builder = builder.setup(move |app| {
        crash_reports::initialize(app.handle());
        offline::initialize(app.handle());
        #[cfg(desktop)]
        {
            capture::register_global_links(app.handle());
            tray::watch_minimized_windows(app.handle());
            project_backups::start(app.handle().clone());
            if let Some(path) = startup_document {
                loose_file::open_loose_window(app.handle(), path)?;
            }
        }
        #[cfg(windows)]
        {
            use tauri::Manager;
            if let Some(window) = app.get_webview_window("main") {
                clipboard::allow_app_paste(&window)?;
            }
        }
        Ok(())
    });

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
            crash_reports::crash_report_pending,
            crash_reports::crash_report_decide,
            crash_reports::crash_report_send,
            offline::offline_mode,
            #[cfg(windows)]
            first_launch_language,
            #[cfg(desktop)]
            app_updates::check_app_update,
            #[cfg(desktop)]
            app_updates::app_update,
            sample_project::open_sample_project,
            note_save::save_project_text,
            note_save::project_settings,
            #[cfg(desktop)]
            loose_file::loose_file,
            #[cfg(desktop)]
            loose_file::read_loose_pdf,
            #[cfg(desktop)]
            loose_file::read_loose_docx,
            #[cfg(windows)]
            loose_file::read_dropped_file,
            #[cfg(desktop)]
            loose_file::save_loose_file,
            project_move::move_project_file,
            #[cfg(mobile)]
            mobile_projects::mobile_projects,
            #[cfg(mobile)]
            mobile_projects::mobile_export,
            #[cfg(mobile)]
            mobile_print::mobile_print_document,
            #[cfg(desktop)]
            open_detached_note,
            #[cfg(desktop)]
            open_project_window,
            #[cfg(desktop)]
            project_folders::select_project_folder,
            #[cfg(desktop)]
            tray::hide_to_tray,
            #[cfg(desktop)]
            tray::set_tray_preferences,
            capture::take_capture_request,
            #[cfg(target_os = "ios")]
            capture::shared_captures,
            #[cfg(desktop)]
            capture::open_capture_window,
            #[cfg(desktop)]
            capture::take_plugin_launches,
            #[cfg(windows)]
            graphics::graphics_settings,
            #[cfg(desktop)]
            capture::save_capture_shortcut,
            fonts::system_font_families,
            #[cfg(desktop)]
            document_export::open_pdf_attachment,
            #[cfg(desktop)]
            project_file_manager::show_project_in_file_manager,
            #[cfg(desktop)]
            project_file_manager::open_project_attachment,
            #[cfg(desktop)]
            project_archive::export_project_archive,
            #[cfg(desktop)]
            project_backups::project_backups,
            #[cfg(desktop)]
            project_git_clone::clone_git_project,
            #[cfg(desktop)]
            project_git_clone::list_git_clone_branches,
            #[cfg(desktop)]
            project_git_badges::project_git_badges,
            #[cfg(desktop)]
            project_git_import::preview_git_import,
            #[cfg(desktop)]
            project_git_import::apply_git_import,
            #[cfg(desktop)]
            project_git_recovery::recover_git_history,
            #[cfg(desktop)]
            document_export::save_print_pdf,
            pdf_engine::prepare_pdf_engine,
            mermaid_engine::prepare_mermaid_engine,
            #[cfg(desktop)]
            pdf_ocr::start_pdf_ocr,
            #[cfg(desktop)]
            pdf_ocr::recognize_pdf_page,
            search_embeddings::search_embeddings,
            #[cfg(desktop)]
            terminal::terminal_session,
            #[cfg(desktop)]
            local_mcp::mcp_workspace,
            #[cfg(desktop)]
            local_mcp::mcp_settings,
            lode_sync::lode_sync_beta_available,
            lode_sync::lode_sync_account,
            lode_sync::lode_sync_project,
            lode_sync::lode_sync_realtime,
            #[cfg(mobile)]
            lode_sync::lode_sync_mobile,
            community::catalog::themes::style_catalog,
            community::catalog::themes::style_download,
            community::community_settings,
            community::community_opt_in,
            community::community_plugins,
            community::catalog::community_catalog,
            community::catalog::community_plugin_image,
            community::community_install,
            community::community_manage,
            community::settings::community_save_plugin_settings,
            community::runtime::community_run,
            community::runtime::community_reply,
            community::runtime::community_stop_session,
            community::webview::community_activate_webview,
            community::platform::community_platform,
            #[cfg(desktop)]
            community::native_export::community_native_export,
            #[cfg(desktop)]
            community::mishkal::community_mishkal,
            #[cfg(desktop)]
            community::espeak::community_espeak,
            #[cfg(desktop)]
            community::image_search::community_image_search,
            #[cfg(desktop)]
            community::calibre::community_calibre_books,
            #[cfg(desktop)]
            community::calibre::community_calibre_epub,
            #[cfg(desktop)]
            community::native_helpers::community_calendar,
            #[cfg(desktop)]
            community::native_git::community_native_git,
            #[cfg(desktop)]
            community::publish_preview::community_publish_preview,
            #[cfg(desktop)]
            community::mounts::community_mount,
            #[cfg(desktop)]
            community::mounts::community_manage_mounts,
            community::ai::community_ai_key,
            community::ai::community_ai_ask,
            community::ai::community_ai_research,
            #[cfg(desktop)]
            community::ai::ollama::community_ai_model,
            community::ai::models::community_ai_list_models,
            community::ai::options::community_ai_model_options,
            community::ai::community_ai_cancel,
        ])
        .build(context)
        .expect("could not build Lode")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            {
                use tauri::{Emitter, Manager};
                match _event {
                    tauri::RunEvent::Opened { urls } => {
                        for path in urls.iter().filter_map(|url| url.to_file_path().ok()) {
                            loose_file::forward_launch(_app, path);
                        }
                    }
                    tauri::RunEvent::Reopen { has_visible_windows: false, .. } => tray::open(_app),
                    tauri::RunEvent::ExitRequested { code: None, api, .. }
                        if !_app.webview_windows().is_empty()
                            && _app.state::<app_updates::AppUpdates>().ready_to_install() =>
                    {
                        api.prevent_exit();
                        let _ = _app.emit("tray-quit-requested", ());
                    }
                    _ => {}
                }
            }
        });
}
