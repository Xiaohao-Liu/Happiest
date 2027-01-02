use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};

use percent_encoding::percent_decode_str;
use tauri::{
    http::{Method, Request, Response, StatusCode},
    AppHandle, Manager, UriSchemeContext, UriSchemeResponder, Url, Wry,
};
use tokio::sync::Semaphore;
use uuid::Uuid;

use crate::{remote_files, ssh::Machine, AppState, SshError};
use tauri_plugin_opener::OpenerExt;

const ORIGIN: &str = "happiest-preview://localhost";
const CSP_SOURCE: &str = "happiest-preview:";

#[derive(Debug, PartialEq)]
pub struct FilePage {
    machine_id: String,
    path: String,
}

impl FilePage {
    // A persistent reference used by the app. The WebView only receives the separate, per-view URL.
    pub fn parse(url: &Url) -> Option<Self> {
        if url.scheme() != "happiest-html"
            || url.host_str() != Some("file")
            || url.path() != "/"
            || !url.username().is_empty()
            || url.password().is_some()
            || url.port().is_some()
        {
            return None;
        }
        let mut machine = None;
        let mut path = None;
        for (key, value) in url.query_pairs() {
            match key.as_ref() {
                "machine" if machine.is_none() => machine = Some(value.into_owned()),
                "path" if path.is_none() => path = Some(value.into_owned()),
                _ => return None,
            }
        }
        let machine_id = machine?;
        let path = path?;
        if !machine_id.is_empty()
            && machine_id.len() <= 256
            && path.starts_with('/')
            && path.len() <= 4096
            && !path.contains('\0')
            && matches!(extension(&path).as_str(), "html" | "htm")
        {
            Some(Self { machine_id, path })
        } else {
            None
        }
    }

    pub async fn download(&self, app: AppHandle) -> Result<(), SshError> {
        let workspace = app.state::<crate::remote_workspace::Remote>();
        if workspace.active() {
            return workspace.html_file(&app, &self.machine_id, &self.path, false).await;
        }
        let machine = app.state::<AppState>().machine(&self.machine_id)?;
        remote_files::download(app, &machine, &self.path, None).await?;
        Ok(())
    }

    pub async fn open_external(&self, app: &AppHandle) -> Result<(), SshError> {
        let workspace = app.state::<crate::remote_workspace::Remote>();
        if workspace.active() {
            return workspace.html_file(&app, &self.machine_id, &self.path, true).await;
        }
        let machine = app.state::<AppState>().machine(&self.machine_id)?;
        if machine.is_local() {
            let path = tokio::fs::canonicalize(&self.path)
                .await
                .map_err(|error| format!("无法读取 HTML 文件：{error}"))?;
            if !path.is_file()
                || !matches!(extension(&path.to_string_lossy()).as_str(), "html" | "htm")
            {
                return Err("无法打开 HTML 文件。".into());
            }
            app.opener()
                .open_path(path.to_string_lossy().as_ref(), None::<&str>)
                .map_err(|error| format!("无法在外部浏览器打开：{error}"))?;
            Ok(())
        } else {
            remote_files::open_external(app, &machine, &self.path, None).await
        }
    }
}

enum Source {
    Direct(Machine),
    Hosted(AppHandle, Uuid, String),
}
impl Source {
    async fn read(&self, path: &str, directory: &str) -> Result<Vec<u8>, SshError> {
        match self {
            Source::Direct(machine) => remote_files::preview(machine, path, Some(directory)).await,
            Source::Hosted(app, epoch, machine) =>
                app.state::<crate::remote_workspace::Remote>().html(app, *epoch, machine, path, directory).await,
        }
    }
}

struct Preview {
    owner: String,
    machine: Source,
    directory: String,
    name: String,
    initial: Mutex<Option<Vec<u8>>>,
}

pub struct Previews {
    entries: Mutex<HashMap<Uuid, Arc<Preview>>>,
    downloads: Arc<Semaphore>,
}

impl Default for Previews {
    fn default() -> Self {
        Self {
            entries: Mutex::new(HashMap::new()),
            downloads: Arc::new(Semaphore::new(16)),
        }
    }
}

impl Previews {
    pub async fn open(
        &self,
        state: &AppState,
        app: Option<&AppHandle>,
        owner: &str,
        file: FilePage,
    ) -> Result<Url, SshError> {
        let (directory, name) = file.path.rsplit_once('/').ok_or("HTML 文件路径无效。")?;
        let directory = if directory.is_empty() { "/" } else { directory };
        let machine = match app {
            Some(app) if app.state::<crate::remote_workspace::Remote>().active() =>
                Source::Hosted(app.clone(), app.state::<crate::remote_workspace::Remote>().epoch(), file.machine_id.clone()),
            _ => Source::Direct(state.machine(&file.machine_id)?),
        };
        let html = machine.read(&file.path, directory).await?;
        let token = Uuid::new_v4();
        let mut url = Url::parse(ORIGIN).expect("static preview origin");
        url.path_segments_mut()
            .expect("hierarchical preview origin")
            .push(&token.to_string())
            .push(name);
        self.close(owner);
        self.entries.lock().unwrap().insert(
            token,
            Arc::new(Preview {
                owner: owner.to_owned(),
                machine,
                directory: directory.to_owned(),
                name: name.to_owned(),
                initial: Mutex::new(Some(html)),
            }),
        );
        Ok(url)
    }

    fn resource(&self, owner: &str, path: &str) -> Option<(Arc<Preview>, String)> {
        let (token, relative) = resource_path(path)?;
        let entries = self.entries.lock().unwrap();
        let entry = entries
            .get(&token)
            .filter(|preview| preview.owner == owner)?;
        Some((entry.clone(), relative))
    }

    pub fn close(&self, owner: &str) {
        self.entries
            .lock()
            .unwrap()
            .retain(|_, preview| preview.owner != owner);
    }

    pub fn close_window(&self, label: &str) {
        let prefix = format!("web-preview-content-{label}-");
        self.entries
            .lock()
            .unwrap()
            .retain(|_, preview| !preview.owner.starts_with(&prefix));
    }
}

pub fn serve(
    context: UriSchemeContext<'_, Wry>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let previews = context.app_handle().state::<Previews>();
    let resource = if request.method() == Method::GET && request.uri().host() == Some("localhost") {
        previews.resource(context.webview_label(), request.uri().path())
    } else {
        None
    };
    let downloads = previews.downloads.clone();
    tauri::async_runtime::spawn(async move {
        let resource = match resource {
            Some((preview, relative)) => load_resource(&preview, &relative, &downloads).await,
            None => None,
        };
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
                .header("Referrer-Policy", "no-referrer")
                .header("Cache-Control", "no-store")
                .body(bytes)
                .expect("valid preview response"),
        );
    });
}

async fn load_resource(
    preview: &Preview,
    relative: &str,
    downloads: &Semaphore,
) -> Option<(&'static str, Vec<u8>)> {
    let mime = if relative == preview.name {
        let initial = preview.initial.lock().unwrap().take();
        if let Some(html) = initial {
            return Some(("text/html", html));
        }
        "text/html"
    } else {
        asset_type(relative)?
    };
    let path = format!("{}/{}", preview.directory.trim_end_matches('/'), relative);
    let _permit = downloads.acquire().await.ok()?;
    let bytes = tokio::time::timeout(
        Duration::from_secs(12),
        preview.machine.read(&path, &preview.directory),
    )
    .await
    .ok()?
    .ok()?;
    Some((mime, bytes))
}

fn resource_path(path: &str) -> Option<(Uuid, String)> {
    let (token, path) = path.strip_prefix('/')?.split_once('/')?;
    let relative = path
        .split('/')
        .map(|part| {
            let part = percent_decode_str(part).decode_utf8().ok()?;
            if part.is_empty() || matches!(&*part, "." | "..") || part.contains(['/', '\\', '\0']) {
                return None;
            }
            Some(part)
        })
        .collect::<Option<Vec<_>>>()?
        .join("/");
    Some((Uuid::parse_str(token).ok()?, relative))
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn logical_file_addresses_are_distinct_from_served_tokens() {
        let url = Url::parse("happiest-html://file/?machine=local&path=%2Ftmp%2Freport+%23.HTML")
            .unwrap();
        assert_eq!(FilePage::parse(&url).unwrap().path, "/tmp/report #.HTML");
        for invalid in [
            "file:///tmp/report.html",
            "happiest-preview://localhost/anything/report.html",
            "happiest-html://file/?machine=local&path=../report.html",
            "happiest-html://file/?machine=local&path=/tmp/report.pdf",
            "happiest-html://file/?machine=local&machine=other&path=/tmp/report.html",
        ] {
            assert!(
                FilePage::parse(&Url::parse(invalid).unwrap()).is_none(),
                "{invalid}"
            );
        }
    }

    #[tokio::test]
    async fn an_html_view_serves_scoped_assets_and_loads_the_latest_file_on_refresh() {
        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path().join("report");
        std::fs::create_dir_all(root.join("assets")).unwrap();
        let document = root.join("中文 #.html");
        std::fs::write(&document, "初始内容").unwrap();
        std::fs::write(root.join("assets/style.css"), "body { color: blue; }").unwrap();
        std::fs::write(root.join("assets/main.js"), "document.title = '更新';").unwrap();
        std::fs::write(fixture.path().join("outside.css"), "private").unwrap();
        std::os::unix::fs::symlink(
            fixture.path().join("outside.css"),
            root.join("assets/outside.css"),
        )
        .unwrap();

        let state = AppState::default();
        let previews = Previews::default();
        let owner = "web-preview-content-main-fixture";
        let url = previews
            .open(
                &state,
                None,
                owner,
                FilePage {
                    machine_id: crate::LOCAL_MACHINE.into(),
                    path: document.to_str().unwrap().into(),
                },
            )
            .await
            .unwrap();
        let (preview, relative) = previews.resource(owner, url.path()).unwrap();
        assert!(previews.resource("another-window", url.path()).is_none());
        assert_eq!(relative, "中文 #.html");
        assert_eq!(
            load_resource(&preview, &relative, &previews.downloads)
                .await
                .unwrap()
                .1,
            "初始内容".as_bytes()
        );
        std::fs::write(document, "刷新内容").unwrap();
        assert_eq!(
            load_resource(&preview, &relative, &previews.downloads)
                .await
                .unwrap()
                .1,
            "刷新内容".as_bytes()
        );
        let css = url.join("assets/style.css").unwrap();
        let (_, css_path) = previews.resource(owner, css.path()).unwrap();
        assert_eq!(
            load_resource(&preview, &css_path, &previews.downloads)
                .await
                .unwrap()
                .0,
            "text/css"
        );
        assert_eq!(
            load_resource(&preview, "assets/main.js", &previews.downloads)
                .await
                .unwrap()
                .0,
            "text/javascript"
        );
        assert!(
            load_resource(&preview, "assets/outside.css", &previews.downloads)
                .await
                .is_none()
        );
        let prefix = url.path().rsplit_once('/').unwrap().0;
        assert!(previews
            .resource(owner, &format!("{prefix}/%2e%2e/outside.css"))
            .is_none());
        previews.close_window("main");
        assert!(previews.resource(owner, url.path()).is_none());
    }
}
