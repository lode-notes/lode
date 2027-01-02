use std::{env, fs, path::PathBuf, process::Command};

fn build_community_runtime() {
    const SOURCE: &str = "src/community/runtime.ts";
    println!("cargo:rerun-if-changed={SOURCE}");
    let output = Command::new("node")
        .args([
            "--input-type=module",
            "--eval",
            "import { readFileSync } from 'node:fs';\n\
             import { stripTypeScriptTypes } from 'node:module';\n\
             process.stdout.write(stripTypeScriptTypes(readFileSync(process.argv[1], 'utf8')));",
            SOURCE,
        ])
        .output()
        .expect("Node.js 22.13 or newer is required to build Lode's plugin runtime");
    assert!(
        output.status.success(),
        "could not compile Lode's plugin runtime: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    let destination = PathBuf::from(env::var_os("OUT_DIR").expect("Cargo build output directory"));
    fs::write(destination.join("community-runtime.js"), output.stdout)
        .expect("could not write Lode's plugin runtime");
}

fn build_native_interface_messages() {
    const SCRIPT: &str = "../scripts/native-interface-messages.mjs";
    println!("cargo:rerun-if-changed={SCRIPT}");
    println!("cargo:rerun-if-changed=src/terminal.rs");
    println!("cargo:rerun-if-changed=../src/lib/locales");
    let output = Command::new("node")
        .arg(SCRIPT)
        .output()
        .expect("Node.js is required to build Lode's native interface catalogs");
    assert!(
        output.status.success(),
        "could not prepare Lode's native interface catalogs: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    let destination = PathBuf::from(env::var_os("OUT_DIR").expect("Cargo build output directory"));
    fs::write(destination.join("native-interface-messages.json"), output.stdout)
        .expect("could not write Lode's native interface catalogs");
}

fn main() {
    build_community_runtime();
    build_native_interface_messages();
    println!("cargo:rerun-if-env-changed=LODE_PLUGIN_CATALOG_REPO");
    println!("cargo:rerun-if-env-changed=LODE_THEME_CATALOG_REPO");
    println!("cargo:rerun-if-env-changed=LODE_SYNC_URL");
    println!("cargo:rerun-if-env-changed=LODE_SYNC_PUBLISHABLE_KEY");
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&[
                "crash_report_pending",
                "crash_report_decide",
                "crash_report_send",
                "first_launch_language",
                "check_app_update",
                "app_update",
                "mobile_projects",
                "mobile_export",
                "mobile_print_document",
                "open_detached_note",
                "open_project_window",
                "select_project_folder",
                "hide_to_tray",
                "set_tray_preferences",
                "open_sample_project",
                "save_project_text",
                "project_settings",
                "loose_file",
                "read_loose_pdf",
                "read_loose_docx",
                "read_dropped_file",
                "save_loose_file",
                "move_project_file",
                "take_capture_request",
                "shared_captures",
                "open_capture_window",
                "take_plugin_launches",
                "graphics_settings",
                "offline_mode",
                "save_capture_shortcut",
                "system_font_families",
                "open_pdf_attachment",
                "show_project_in_file_manager",
                "open_project_attachment",
                "export_project_archive",
                "project_backups",
                "clone_git_project",
                "list_git_clone_branches",
                "project_git_badges",
                "preview_git_import",
                "apply_git_import",
                "recover_git_history",
                "save_print_pdf",
                "prepare_pdf_engine",
                "prepare_mermaid_engine",
                "start_pdf_ocr",
                "recognize_pdf_page",
                "search_embeddings",
                "terminal_session",
                "mcp_workspace",
                "mcp_settings",
                "lode_sync_beta_available",
                "lode_sync_account",
                "lode_sync_project",
                "lode_sync_realtime",
                "lode_sync_mobile",
                "community_settings",
                "community_opt_in",
                "community_plugins",
                "community_catalog",
                "community_plugin_image",
                "style_catalog",
                "style_download",
                "community_install",
                "community_manage",
                "community_save_plugin_settings",
                "community_run",
                "community_reply",
                "community_stop_session",
                "community_activate_webview",
                "community_platform",
                "community_native_export",
                "community_mishkal",
                "community_espeak",
                "community_image_search",
                "community_calibre_books",
                "community_calibre_epub",
                "community_calendar",
                "community_native_git",
                "community_publish_preview",
                "community_mount",
                "community_manage_mounts",
                "community_ai_key",
                "community_ai_ask",
                "community_ai_research",
                "community_ai_model",
                "community_ai_list_models",
                "community_ai_model_options",
                "community_ai_cancel",
            ])),
    )
    .expect("could not build Lode's app manifest");
}
