use std::{
    collections::VecDeque,
    sync::{Arc, Mutex},
    time::Duration,
};

use percent_encoding::percent_decode_str;
use tauri::{
    http::{Method, Request, Response, StatusCode},
    Manager, State, UriSchemeContext, UriSchemeResponder, Wry,
};
use tokio::sync::Semaphore;
use uuid::Uuid;

use crate::{remote_files, ssh::Machine, AppState, SshError};

const ORIGIN: &str = "happiest-preview://localhost";
const CSP_SOURCE: &str = "happiest-preview:";

struct Preview {
    machine: Machine,
    directory: String,
    name: String,
    html: Vec<u8>,
}

pub struct Previews {
    entries: Mutex<VecDeque<(Uuid, Arc<Preview>)>>,
    downloads: Arc<Semaphore>,
}

impl Default for Previews {
    fn default() -> Self {
        Self {
            entries: Mutex::new(VecDeque::new()),
            downloads: Arc::new(Semaphore::new(16)),
        }
    }
}

#[tauri::command]
pub async fn start_html_preview(
    state: State<'_, AppState>,
    previews: State<'_, Previews>,
    machine_id: String,
    path: String,
    root: Option<String>,
) -> Result<(Uuid, String), SshError> {
    let (directory, name) = path.rsplit_once('/').unwrap_or((".", &path));
    let directory = if directory.is_empty() { "/" } else { directory };
    if !matches!(extension(name).as_str(), "html" | "htm") {
        return Err("HTML 文件路径无效。".into());
    }
    let machine = state.machine(&machine_id)?;
    let html = remote_files::preview(&machine, &path, root.as_deref()).await?;
    let token = Uuid::new_v4();
    let mut url = tauri::Url::parse(ORIGIN).expect("static preview origin");
    url.path_segments_mut()
        .expect("hierarchical preview origin")
        .push(&token.to_string())
        .push(name);
    let preview = Arc::new(Preview {
        machine,
        directory: directory.to_owned(),
        name: name.to_owned(),
        html,
    });
    let mut entries = previews.entries.lock().unwrap();
    if entries.len() >= 8 {
        entries.pop_front();
    }
    entries.push_back((token, preview));
    Ok((token, url.to_string()))
}

#[tauri::command]
pub fn close_html_preview(previews: State<'_, Previews>, token: Uuid) {
    previews
        .entries
        .lock()
        .unwrap()
        .retain(|(id, _)| *id != token);
}

pub fn serve(
    context: UriSchemeContext<'_, Wry>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let previews = context.app_handle().state::<Previews>();
    let route = request
        .uri()
        .path()
        .strip_prefix('/')
        .and_then(|path| path.split_once('/'));
    let preview = route.and_then(|(token, path)| {
        let token = Uuid::parse_str(token).ok()?;
        let relative_path = path
            .split('/')
            .map(|part| {
                let part = percent_decode_str(part).decode_utf8().ok()?;
                if part.is_empty()
                    || matches!(&*part, "." | "..")
                    || part.contains(['/', '\\', '\0'])
                {
                    return None;
                }
                Some(part)
            })
            .collect::<Option<Vec<_>>>()?
            .join("/");
        let entries = previews.entries.lock().unwrap();
        let (_, preview) = entries.iter().find(|(id, _)| *id == token)?;
        Some((preview.clone(), relative_path))
    });
    let downloads = previews.downloads.clone();
    tauri::async_runtime::spawn(async move {
        let resource = async {
            if request.method() != Method::GET {
                return None;
            }
            let (preview, relative_path) = preview?;
            if relative_path == preview.name {
                return Some(("text/html", preview.html.clone()));
            }
            let mime = asset_type(&relative_path)?;
            let path = format!(
                "{}/{}",
                preview.directory.trim_end_matches('/'),
                relative_path
            );
            let _permit = downloads.acquire().await.ok()?;
            let bytes = tokio::time::timeout(
                Duration::from_secs(12),
                remote_files::preview(&preview.machine, &path, Some(&preview.directory)),
            )
            .await
            .ok()?
            .ok()?;
            Some((mime, bytes))
        }
        .await;
        let (status, mime, bytes) = match resource {
            Some((mime, bytes)) => (StatusCode::OK, mime, bytes),
            None => (StatusCode::NOT_FOUND, "text/plain", Vec::new()),
        };
        // The document has an opaque origin and can only load assets from this protocol.
        let policy = format!(
            "sandbox allow-scripts; default-src 'none'; script-src {CSP_SOURCE} 'unsafe-inline'; \
             style-src {CSP_SOURCE} 'unsafe-inline'; img-src {CSP_SOURCE} data: blob:; \
             font-src {CSP_SOURCE} data:; media-src {CSP_SOURCE} blob:; base-uri 'none'; form-action 'none'"
        );
        responder.respond(
            Response::builder()
                .status(status)
                .header("Content-Type", text_content_type(mime, &bytes))
                .header("Content-Security-Policy", policy)
                .header("Access-Control-Allow-Origin", "*")
                .header("X-Content-Type-Options", "nosniff")
                .header("Cache-Control", "no-store")
                .body(bytes)
                .expect("valid preview response"),
        );
    });
}

fn text_content_type(mime: &'static str, bytes: &[u8]) -> &'static str {
    // Keep the browser's encoding detection for files that are not UTF-8.
    if std::str::from_utf8(bytes).is_err() {
        return mime;
    }
    match mime {
        "text/html" => "text/html; charset=utf-8",
        "text/css" => "text/css; charset=utf-8",
        "text/javascript" => "text/javascript; charset=utf-8",
        _ => mime,
    }
}

fn extension(path: &str) -> String {
    path.rsplit_once('.')
        .map_or(String::new(), |(_, ext)| ext.to_ascii_lowercase())
}

fn asset_type(path: &str) -> Option<&'static str> {
    Some(match extension(path).as_str() {
        "css" => "text/css",
        "js" | "mjs" => "text/javascript",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "ico" => "image/x-icon",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        _ => return None,
    })
}
