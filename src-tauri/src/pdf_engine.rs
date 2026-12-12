use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::sync::OnceLock;
use tauri::http::{header, Method, Request, Response, StatusCode};

// Use the locked npm dependency at build time. The WebView loads both assets on demand.
const MODULE: &[u8] = include_bytes!("../../node_modules/pdfjs-dist/legacy/build/pdf.min.mjs");
const WORKER: &[u8] =
    include_bytes!("../../node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs");

#[derive(Deserialize)]
struct Pin {
    bytes: usize,
    sha256: String,
}

#[derive(Deserialize)]
struct Engine {
    module: Pin,
    worker: Pin,
}

fn verified() -> bool {
    static VERIFIED: OnceLock<bool> = OnceLock::new();
    *VERIFIED.get_or_init(|| {
        let engine: Engine =
            serde_json::from_str(include_str!("../pdf-engine.json")).expect("PDF.js pins");
        [(MODULE, engine.module), (WORKER, engine.worker)]
            .into_iter()
            .all(|(data, pin)| {
                data.len() == pin.bytes && format!("{:x}", Sha256::digest(data)) == pin.sha256
            })
    })
}

#[tauri::command]
pub async fn prepare_pdf_engine() -> Result<tauri::ipc::Response, String> {
    if !verified() {
        return Err("The bundled PDF engine did not match the expected files.".into());
    }
    Ok(tauri::ipc::Response::new(WORKER.to_vec()))
}

// The worker is returned via IPC and started from a blob in the app's origin.
pub fn serve(request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let status = if request.method() != Method::GET {
        StatusCode::METHOD_NOT_ALLOWED
    } else if request.uri().path() != "/pdf.min.mjs" || request.uri().query().is_some() {
        StatusCode::NOT_FOUND
    } else if !verified() {
        StatusCode::INTERNAL_SERVER_ERROR
    } else {
        StatusCode::OK
    };
    let response = Response::builder()
        .status(status)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::CACHE_CONTROL, "no-store")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff");
    if status.is_success() {
        response
            .header(header::CONTENT_TYPE, "text/javascript")
            .body(MODULE.to_vec())
    } else {
        response.body(Vec::new())
    }
    .expect("PDF engine response")
}

#[cfg(test)]
mod tests {
    #[test]
    fn bundled_pdf_engine_assets_match_pins() {
        assert!(super::verified());
    }
}
