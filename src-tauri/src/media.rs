use percent_encoding::percent_decode_str;
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
};
use tauri::{
    http::{header, Method, Request, Response, StatusCode},
    scope::fs::Scope,
};

const MAX_RANGE: u64 = 1024 * 1024;

pub fn serve(scope: Option<Scope>, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    match media_response(scope, &request) {
        Ok(response) => response,
        Err(status) => Response::builder().status(status).body(Vec::new()).unwrap(),
    }
}

fn media_response(
    scope: Option<Scope>,
    request: &Request<Vec<u8>>,
) -> Result<Response<Vec<u8>>, StatusCode> {
    if !matches!(*request.method(), Method::GET | Method::HEAD) {
        return Err(StatusCode::METHOD_NOT_ALLOWED);
    }
    let scope = scope.ok_or(StatusCode::FORBIDDEN)?;
    let encoded = request
        .uri()
        .path()
        .strip_prefix('/')
        .ok_or(StatusCode::BAD_REQUEST)?;
    let decoded = percent_decode_str(encoded)
        .decode_utf8()
        .map_err(|_| StatusCode::BAD_REQUEST)?;
    let original = Path::new(decoded.as_ref());
    if !original.is_absolute() || !scope.is_allowed(original) {
        return Err(StatusCode::FORBIDDEN);
    }
    let path = dunce::canonicalize(original).map_err(|_| StatusCode::NOT_FOUND)?;
    if !path.is_file() || !scope.is_allowed(&path) {
        return Err(StatusCode::FORBIDDEN);
    }
    let content_type = match path
        .extension()
        .and_then(|extension| extension.to_str())
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        Some("mp3") => "audio/mpeg",
        Some("wav") => "audio/wav",
        Some("flac") => "audio/flac",
        Some("m4a") => "audio/mp4",
        Some("ogg" | "oga" | "opus") => "audio/ogg",
        Some("mp4" | "m4v") => "video/mp4",
        Some("webm") => "video/webm",
        Some("ogv") => "video/ogg",
        Some("mov") => "video/quicktime",
        _ => return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE),
    };
    let io_error = |_| StatusCode::INTERNAL_SERVER_ERROR;
    let mut file = File::open(path).map_err(io_error)?;
    let length = file.metadata().map_err(io_error)?.len();
    let mut response = Response::builder()
        .header(header::CONTENT_TYPE, content_type)
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(header::ACCEPT_RANGES, "bytes");
    let (start, count) = if let Some(range) = request.headers().get(header::RANGE) {
        let Some((start, end)) = range
            .to_str()
            .ok()
            .and_then(|value| byte_range(value, length))
        else {
            return response
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{length}"))
                .body(Vec::new())
                .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR);
        };
        response = response.status(StatusCode::PARTIAL_CONTENT).header(
            header::CONTENT_RANGE,
            format!("bytes {start}-{end}/{length}"),
        );
        (start, end - start + 1)
    } else {
        if request.method() == Method::GET && length > MAX_RANGE {
            return Err(StatusCode::BAD_REQUEST);
        }
        (0, length)
    };
    let mut body = Vec::new();
    if request.method() == Method::GET {
        file.seek(SeekFrom::Start(start)).map_err(io_error)?;
        file.take(count).read_to_end(&mut body).map_err(io_error)?;
    }
    response
        .header(header::CONTENT_LENGTH, count)
        .body(body)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
}

fn byte_range(header: &str, length: u64) -> Option<(u64, u64)> {
    let last = length.checked_sub(1)?;
    let (start, end) = header.strip_prefix("bytes=")?.split_once('-')?;
    let (start, end) = match (start, end) {
        ("", suffix) => {
            let count: u64 = suffix.parse().ok()?;
            (length.saturating_sub(count.min(MAX_RANGE)), last)
        }
        (start, "") => (start.parse().ok()?, last),
        (start, end) => (start.parse().ok()?, last.min(end.parse().ok()?)),
    };
    (start <= end).then(|| (start, end.min(start.saturating_add(MAX_RANGE - 1))))
}
