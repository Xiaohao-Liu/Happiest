use reqwest::{
    header::{HeaderValue, COOKIE},
    Client, Response, Url,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::Duration;
#[cfg(not(happiest_server))]
use zeroize::Zeroizing;

use super::{valid_id, Result};

#[derive(Clone, Deserialize, Serialize)]
pub struct Account {
    pub id: String,
    pub server: String,
    pub label: String,
}

#[derive(Deserialize, Serialize)]
pub struct Secret {
    pub cookie: String,
}

impl Drop for Secret {
    fn drop(&mut self) {
        use zeroize::Zeroize;
        self.cookie.zeroize();
    }
}

#[derive(Deserialize, Serialize)]
pub struct Choice {
    #[serde(alias = "_id")]
    pub id: String,
    pub name: String,
}

#[cfg(not(happiest_server))]
const KEYCHAIN: &str = "dev.happiest.prototype.overleaf";

#[cfg(not(happiest_server))]
pub fn credentials(account: &str) -> Result<Secret> {
    use security_framework::passwords::{generic_password, PasswordOptions};
    let bytes = Zeroizing::new(
        generic_password(PasswordOptions::new_generic_password(KEYCHAIN, account))
            .map_err(|_| "Connect the account again in Settings → Plugins → Overleaf.")?,
    );
    serde_json::from_slice(&bytes).map_err(|_| "Invalid Overleaf credentials in Keychain.".into())
}

#[cfg(not(happiest_server))]
pub fn save(account: &str, secret: &Secret) -> Result<()> {
    let bytes = Zeroizing::new(serde_json::to_vec(secret).map_err(|_| "Invalid credentials")?);
    security_framework::passwords::set_generic_password(KEYCHAIN, account, &bytes)
        .map_err(|_| "Could not save Overleaf credentials in Keychain.".into())
}

#[cfg(not(happiest_server))]
pub fn forget(account: &str) -> Result<()> {
    match security_framework::passwords::delete_generic_password(KEYCHAIN, account) {
        Ok(()) => Ok(()),
        Err(error) if error.code() == -25300 => Ok(()),
        _ => Err("Could not remove the Overleaf account from Keychain.".into()),
    }
}

pub fn server_url(server: &str) -> Result<Url> {
    let url = Url::parse(server.trim()).map_err(|_| "Enter a valid Overleaf HTTPS server.")?;
    if url.scheme() != "https"
        || url.host_str().is_none()
        || url.path() != "/"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("Enter the HTTPS server origin without a path or credentials.".into());
    }
    if url.host_str() == Some("overleaf.com") {
        return Url::parse("https://www.overleaf.com/")
            .map_err(|_| "Invalid Overleaf server".into());
    }
    Ok(url)
}

pub struct Web {
    client: Client,
    server: Url,
    cookie: HeaderValue,
}

impl Web {
    pub fn new(server: &str, cookie: &str) -> Result<Self> {
        let mut header =
            HeaderValue::from_str(cookie).map_err(|_| "Enter a valid session cookie.")?;
        header.set_sensitive(true);
        let client = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(120))
            .connect_timeout(Duration::from_secs(8))
            .build()
            .map_err(|_| "Could not initialize the HTTPS connection.")?;
        Ok(Self {
            client,
            cookie: header,
            server: server_url(server)?,
        })
    }

    fn route(&self, path: &str) -> Result<Url> {
        let url = self
            .server
            .join(path)
            .map_err(|_| "Invalid Overleaf route")?;
        if url.origin() != self.server.origin() {
            return Err("Unexpected Overleaf origin.".into());
        }
        Ok(url)
    }

    async fn connected(response: reqwest::Result<Response>) -> Result<Response> {
        let response =
            response.map_err(|_| "Overleaf did not respond. Check the connection and retry.")?;
        if response.status().is_redirection() || matches!(response.status().as_u16(), 401 | 403) {
            return Err(
                "Overleaf returned a login or access error. Reconnect in plugin settings.".into(),
            );
        }
        if !response.status().is_success() {
            return Err(format!(
                "Overleaf returned HTTP {}.",
                response.status().as_u16()
            ));
        }
        Ok(response)
    }

    pub async fn identity(&self) -> Result<(String, String)> {
        let response = Self::connected(
            self.client
                .get(self.route("project")?)
                .header(COOKIE, self.cookie.clone())
                .send()
                .await,
        )
        .await?;
        let bytes = limited(response, 4 * 1024 * 1024).await?;
        let html = std::str::from_utf8(&bytes).map_err(|_| "Invalid Overleaf project page.")?;
        let meta = |name: &str| {
            let expression = format!(
                "<meta\\s+name=[\"']{name}[\"']\\s+content=[\"']([A-Za-z0-9_./+=:-]+)[\"']"
            );
            regex::Regex::new(&expression)
                .ok()?
                .captures(html)?
                .get(1)
                .map(|item| item.as_str().to_owned())
        };
        Ok((
            meta("ol-user_id")
                .filter(|id| valid_id(id))
                .ok_or("Overleaf session could not be verified.")?,
            meta("ol-csrfToken").ok_or("Overleaf did not supply a CSRF token.")?,
        ))
    }

    pub async fn projects(&self) -> Result<Vec<Choice>> {
        let response = Self::connected(
            self.client
                .get(self.route("user/projects")?)
                .header(COOKIE, self.cookie.clone())
                .send()
                .await,
        )
        .await?;
        let data: Value = serde_json::from_slice(&limited(response, 4 * 1024 * 1024).await?)
            .map_err(|_| "Invalid Overleaf project list.")?;
        let mut projects: Vec<Choice> = serde_json::from_value(
            data.get("projects")
                .cloned()
                .ok_or("Project list is missing")?,
        )
        .map_err(|_| "Invalid Overleaf projects.")?;
        projects.retain(|project| valid_id(&project.id));
        projects.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(projects)
    }

    pub(super) async fn realtime_ticket(
        &self,
        project: &str,
    ) -> Result<(String, String, HeaderValue)> {
        use reqwest::header::{ORIGIN, SET_COOKIE};
        let origin = self.server.origin().ascii_serialization();
        let mut url = self.route("socket.io/1/")?;
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis()
            .to_string();
        url.query_pairs_mut()
            .append_pair("projectId", project)
            .append_pair("t", &stamp);
        let response = Self::connected(
            self.client
                .get(url)
                .header(ORIGIN, &origin)
                .header(COOKIE, self.cookie.clone())
                .timeout(Duration::from_secs(8))
                .send()
                .await,
        )
        .await?;
        let mut cookies: std::collections::BTreeMap<String, String> = self
            .cookie
            .to_str()
            .unwrap_or_default()
            .split(';')
            .filter_map(|pair| pair.trim().split_once('='))
            .map(|(key, value)| (key.into(), value.into()))
            .collect();
        for value in response.headers().get_all(SET_COOKIE) {
            if let Some((key, value)) = value
                .to_str()
                .ok()
                .and_then(|value| value.split(';').next())
                .and_then(|pair| pair.trim().split_once('='))
            {
                cookies.insert(key.into(), value.into());
            }
        }
        let data = limited(response, 2048).await?;
        let handshake =
            std::str::from_utf8(&data).map_err(|_| "Invalid Overleaf realtime handshake.")?;
        let parts: Vec<_> = handshake.trim().split(':').collect();
        if parts.len() != 4
            || !valid_id(parts[0])
            || !parts[3].split(',').any(|item| item == "websocket")
        {
            return Err("Overleaf did not offer a compatible realtime WebSocket.".into());
        }
        let mut socket = self.route(&format!("socket.io/1/websocket/{}", parts[0]))?;
        socket
            .set_scheme("wss")
            .map_err(|_| "Invalid Overleaf realtime address.")?;
        socket.query_pairs_mut().append_pair("projectId", project);
        let mut cookie = HeaderValue::from_str(
            &cookies
                .into_iter()
                .map(|(key, value)| format!("{key}={value}"))
                .collect::<Vec<_>>()
                .join("; "),
        )
        .map_err(|_| "Invalid Overleaf realtime cookie.")?;
        cookie.set_sensitive(true);
        Ok((socket.to_string(), origin, cookie))
    }

    pub(super) async fn upload_file(
        &self,
        project: &str,
        folder: &str,
        name: &str,
        bytes: Vec<u8>,
        csrf: &str,
    ) -> Result<UploadedEntity> {
        let form = reqwest::multipart::Form::new()
            .text("targetFolderId", folder.to_owned())
            .text("name", name.to_owned())
            .text("type", "application/octet-stream")
            .part(
                "qqfile",
                reqwest::multipart::Part::bytes(bytes).file_name(name.to_owned()),
            );
        let response = Self::connected(
            self.client
                .post(self.route(&format!("project/{project}/upload?folder_id={folder}"))?)
                .header(COOKIE, self.cookie.clone())
                .header("X-Csrf-Token", csrf)
                .multipart(form)
                .send()
                .await,
        )
        .await?;
        let result: Value = serde_json::from_slice(&limited(response, 64 * 1024).await?)
            .map_err(|_| "Overleaf did not confirm the upload.")?;
        let id = result["entity_id"].as_str().filter(|id| valid_id(id));
        let kind = result["entity_type"]
            .as_str()
            .filter(|kind| matches!(*kind, "doc" | "file"));
        match (result["success"].as_bool(), id, kind) {
            (Some(true), Some(id), Some(kind)) => Ok(UploadedEntity {
                id: id.into(),
                kind: kind.into(),
            }),
            _ => Err("Overleaf did not confirm the upload.".into()),
        }
    }

    pub(super) async fn rename_upload(
        &self,
        project: &str,
        entity: UploadedEntity,
        name: &str,
        csrf: &str,
    ) -> Result<()> {
        let path = format!("project/{project}/{}/{}/rename", entity.kind, entity.id);
        let response = Self::connected(
            self.client
                .post(self.route(&path)?)
                .header(COOKIE, self.cookie.clone())
                .header("X-Csrf-Token", csrf)
                .json(&json!({"name":name}))
                .send()
                .await,
        )
        .await?;
        if response.status() == reqwest::StatusCode::NO_CONTENT {
            Ok(())
        } else {
            Err("Overleaf did not confirm the final filename.".into())
        }
    }

    pub(super) async fn download_file(&self, project: &str, file: &str) -> Result<Vec<u8>> {
        if !valid_id(project) || !valid_id(file) {
            return Err("Invalid Overleaf file identifier.".into());
        }
        download(
            self.client
                .get(self.route(&format!("project/{project}/file/{file}"))?)
                .header(COOKIE, self.cookie.clone()),
            super::MAX_PREVIEW,
            false,
        )
        .await
    }

    pub(super) async fn delete_entity(
        &self,
        project: &str,
        kind: &str,
        entity: &str,
        csrf: &str,
    ) -> Result<()> {
        if !valid_id(project) || !valid_id(entity) || !matches!(kind, "doc" | "file" | "folder") {
            return Err("Invalid Overleaf deletion target.".into());
        }
        let response = Self::connected(
            self.client
                .delete(self.route(&format!("project/{project}/{kind}/{entity}"))?)
                .header(COOKIE, self.cookie.clone())
                .header("X-Csrf-Token", csrf)
                .send()
                .await,
        )
        .await?;
        if response.status() != reqwest::StatusCode::NO_CONTENT {
            return Err("Overleaf did not confirm deletion.".into());
        }
        Ok(())
    }

    pub async fn download_source(&self, project: &str) -> Result<Vec<u8>> {
        let response = Self::connected(
            self.client
                .get(self.route(&format!("Project/{project}/download/zip"))?)
                .header(COOKIE, self.cookie.clone())
                .send()
                .await,
        )
        .await?;
        limited(response, super::snapshot::DOWNLOAD_LIMIT).await
    }

    pub async fn compile(&self, project: &str, user: &str) -> Result<Compiled> {
        let (actual_user, csrf) = self.identity().await?;
        if user != actual_user {
            return Err("The connected Overleaf account changed.".into());
        }
        let editor = uuid::Uuid::new_v4().to_string();
        let response = Self::connected(
            self.client
                .post(self.route(&format!(
                    "project/{project}/compile?auto_compile=true&file_line_errors=true"
                ))?)
                .header(COOKIE, self.cookie.clone())
                .header("X-Csrf-Token", csrf)
                .json(&json!({"check":"silent","editorId":editor,"draft":false,
                    "incrementalCompilesEnabled":true,"stopOnFirstError":false}))
                .send()
                .await,
        )
        .await
        .map_err(|error| format!("Compile request: {error}"))?;
        let data: Value = serde_json::from_slice(&limited(response, 1024 * 1024).await?)
            .map_err(|_| "Invalid Overleaf compile response.")?;
        let get = |name: &str| {
            data["outputFiles"].as_array().and_then(|files| {
                files
                    .iter()
                    .find(|file| file["path"].as_str() == Some(name))
            })
        };
        let log = match get("output.log") {
            Some(file) => self
                .output(&data, file, project, &editor, false)
                .await
                .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
                .unwrap_or_default(),
            None => String::new(),
        };
        if data["status"] != "success" {
            return Ok(Compiled {
                log,
                pdf: None,
                sync: None,
                error: None,
            });
        }
        let pdf_file = get("output.pdf");
        let sync = pdf_file.and_then(|file| SyncBuild::from_output(&data, file, &editor));
        let pdf = match pdf_file {
            Some(file) => self.output(&data, file, project, &editor, true).await,
            None => Err("Overleaf compiled without a PDF.".into()),
        };
        match pdf {
            Ok(pdf) => Ok(Compiled {
                log,
                pdf: Some(pdf),
                sync,
                error: None,
            }),
            Err(error) => Ok(Compiled {
                log,
                pdf: None,
                sync: None,
                error: Some(format!("PDF download: {error}")),
            }),
        }
    }

    pub(super) async fn sync_pdf(
        &self,
        project: &str,
        build: &SyncBuild,
        page: usize,
        h: f64,
        v: f64,
    ) -> Result<Vec<SyncLocation>> {
        let route = self.route(&format!("project/{project}/sync/pdf"))?;
        let mut request = self
            .client
            .get(route)
            .header(COOKIE, self.cookie.clone())
            .query(&[
                ("page", page.to_string()),
                ("h", format!("{h:.2}")),
                ("v", format!("{v:.2}")),
            ])
            .query(&[("buildId", &build.id), ("editorId", &build.editor)]);
        if let Some(server) = &build.server {
            request = request.query(&[("clsiserverid", server)]);
        }
        let response = Self::connected(request.timeout(Duration::from_secs(8)).send().await)
            .await
            .map_err(|_| {
                "Overleaf could not locate this point. Recompile the PDF and try again."
            })?;
        let data: Value = serde_json::from_slice(&limited(response, 128 * 1024).await?)
            .map_err(|_| "Overleaf returned invalid SyncTeX data.")?;
        let Some(entries) = data["code"].as_array() else {
            return Ok(Vec::new());
        };
        Ok(entries
            .iter()
            .take(64)
            .filter_map(SyncLocation::from_response)
            .collect())
    }

    async fn output(
        &self,
        data: &Value,
        file: &Value,
        project: &str,
        editor: &str,
        pdf: bool,
    ) -> Result<Vec<u8>> {
        let path = file["url"]
            .as_str()
            .ok_or("Overleaf did not supply a download path.")?;
        if !path.starts_with('/') || path.starts_with("//") || path.contains('\\') {
            return Err("Invalid Overleaf download path.".into());
        }
        let limit = if pdf { 32 * 1024 * 1024 } else { 1024 * 1024 };
        let build = file["build"].as_str().filter(|id| valid_id(id));
        let server = data["clsiServerId"].as_str();
        let group = data["compileGroup"].as_str();
        let editor = file["editorId"]
            .as_str()
            .filter(|id| uuid::Uuid::parse_str(id).is_ok())
            .unwrap_or(editor);
        let mut params = Vec::new();
        if let Some(server) = server {
            params.push(("clsiserverid", server));
        }
        if let Some(group) = group {
            params.push(("compileGroup", group));
        }

        if let (Some(_), Some(domain)) = (build, data["pdfDownloadDomain"].as_str()) {
            // Cloud may include a zone prefix in the download base. The CDN
            // authorizes the build URL itself and must never receive our cookie.
            if let Ok(url) = cdn_url(domain, path) {
                let request = self.client.get(url).query(&params);
                if let Ok(bytes) = download(request, limit, pdf).await {
                    return Ok(bytes);
                }
            }
        }

        params.push(("editorId", editor));
        let direct = self
            .client
            .get(self.route(path)?)
            .header(COOKIE, self.cookie.clone())
            .query(&params);
        match download(direct, limit, pdf).await {
            Ok(bytes) => Ok(bytes),
            Err(error) if pdf => {
                if let Some(build) = build {
                    let url = self.route(&format!(
                        "download/project/{project}/build/{build}/output/output.pdf"
                    ))?;
                    return download(
                        self.client
                            .get(url)
                            .header(COOKIE, self.cookie.clone())
                            .query(&params),
                        limit,
                        true,
                    )
                    .await;
                }
                Err(error)
            }
            Err(error) => Err(error),
        }
    }
}

pub(super) struct UploadedEntity {
    id: String,
    kind: String,
}

#[derive(Clone)]
pub(super) struct SyncBuild {
    id: String,
    editor: String,
    server: Option<String>,
}

impl SyncBuild {
    fn from_output(data: &Value, file: &Value, editor: &str) -> Option<Self> {
        let id = file["build"]
            .as_str()
            .filter(|id| valid_id(id))
            .or_else(|| {
                file["url"]
                    .as_str()?
                    .split_once("/build/")?
                    .1
                    .split('/')
                    .next()
                    .filter(|id| valid_id(id))
            })?;
        let editor = file["editorId"]
            .as_str()
            .filter(|id| uuid::Uuid::parse_str(id).is_ok())
            .unwrap_or(editor);
        Some(Self {
            id: id.into(),
            editor: editor.into(),
            server: data["clsiServerId"]
                .as_str()
                .filter(|server| server.len() <= 256)
                .map(str::to_owned),
        })
    }
}

#[derive(Serialize)]
pub(super) struct SyncLocation {
    path: String,
    line: u64,
    column: u64,
}

impl SyncLocation {
    fn from_response(entry: &Value) -> Option<Self> {
        let mut path = entry["file"].as_str()?;
        while let Some(rest) = path.strip_prefix("./") {
            path = rest;
        }
        super::valid_path(path).ok()?;
        let line = entry["line"]
            .as_u64()
            .filter(|line| (1..=1_000_000).contains(line))?;
        let column = entry["column"]
            .as_u64()
            .filter(|column| *column <= 1_000_000)
            .unwrap_or(0);
        Some(Self {
            path: path.into(),
            line,
            column,
        })
    }
}

pub struct Compiled {
    pub log: String,
    pub(super) sync: Option<SyncBuild>,
    pub pdf: Option<Vec<u8>>,
    pub error: Option<String>,
}

fn cdn_url(base: &str, path: &str) -> Result<Url> {
    let origin = Url::parse(base).map_err(|_| "Invalid compile download URL.")?;
    if origin.scheme() != "https"
        || origin.host_str().is_none()
        || !origin.username().is_empty()
        || origin.password().is_some()
        || origin.query().is_some()
        || origin.fragment().is_some()
    {
        return Err("Invalid compile download origin.".into());
    }
    let url = Url::parse(&format!("{}{path}", origin.as_str().trim_end_matches('/')))
        .map_err(|_| "Invalid compile download URL.")?;
    if url.origin() != origin.origin() {
        return Err("Invalid compile download origin.".into());
    }
    Ok(url)
}

async fn download(request: reqwest::RequestBuilder, limit: usize, pdf: bool) -> Result<Vec<u8>> {
    let bytes = limited(Web::connected(request.send().await).await?, limit).await?;
    if pdf && !bytes.starts_with(b"%PDF-") {
        return Err("Overleaf did not return a valid PDF.".into());
    }
    Ok(bytes)
}

async fn limited(mut response: Response, limit: usize) -> Result<Vec<u8>> {
    let mut buffer = Vec::new();
    while let Some(bytes) = response
        .chunk()
        .await
        .map_err(|_| "Overleaf download was interrupted.")?
    {
        if buffer.len() + bytes.len() > limit {
            return Err("Overleaf response exceeds the size limit.".into());
        }
        buffer.extend_from_slice(&bytes);
    }
    Ok(buffer)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use tokio::{
        io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
        net::TcpListener,
    };
    use tokio_rustls::{
        rustls::{
            self,
            pki_types::{PrivateKeyDer, PrivatePkcs8KeyDer},
        },
        TlsAcceptor,
    };

    #[tokio::test]
    async fn verifies_online_identity_lists_projects_and_downloads_pdf_through_tls() {
        let certificate = rcgen::generate_simple_self_signed(vec!["localhost".into()]).unwrap();
        let trusted = reqwest::Certificate::from_der(certificate.cert.der()).unwrap();
        let config = rustls::ServerConfig::builder_with_provider(Arc::new(
            rustls::crypto::ring::default_provider(),
        ))
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_no_client_auth()
        .with_single_cert(
            vec![certificate.cert.der().clone()],
            PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(
                certificate.signing_key.serialize_der(),
            )),
        )
        .unwrap();
        let _provider = rustls::crypto::ring::default_provider().install_default();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let server = Url::parse(&format!(
            "https://localhost:{}/",
            listener.local_addr().unwrap().port()
        ))
        .unwrap();
        let web = Web {
            client: Client::builder()
                .add_root_certificate(trusted)
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(5))
                .build()
                .unwrap(),
            server: server.clone(),
            cookie: HeaderValue::from_static("overleaf_session2=fixture"),
        };
        let acceptor = TlsAcceptor::from(Arc::new(config));
        let cdn = format!("{}zone/eu", server);
        let edited = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let archived_edit = edited.clone();
        let task = tokio::spawn(async move {
            let mut compile_calls = 0;
            let mut compiled_editor = String::new();
            for _ in 0..29 {
                let (stream, _) = listener.accept().await.unwrap();
                let stream = acceptor.accept(stream).await.unwrap();
                let mut stream = BufReader::new(stream);
                let mut request = String::new();
                stream.read_line(&mut request).await.unwrap();
                let mut headers = String::new();
                loop {
                    let mut line = String::new();
                    stream.read_line(&mut line).await.unwrap();
                    if line == "\r\n" {
                        break;
                    }
                    headers.push_str(&line.to_lowercase());
                }
                let body_size = headers
                    .lines()
                    .find_map(|line| line.strip_prefix("content-length: "))
                    .and_then(|text| text.parse::<usize>().ok())
                    .unwrap_or(0);
                let mut body = vec![0; body_size];
                if body_size > 0 {
                    stream.read_exact(&mut body).await.unwrap();
                }
                let target = request.split_whitespace().nth(1).unwrap();
                let path = target.split('?').next().unwrap();
                if matches!(
                    path,
                    "/project/project-01/doc/source" | "/project/project-01/file/blocked"
                ) {
                    assert!(request.starts_with("DELETE "));
                    assert!(headers.contains("cookie: overleaf_session2=fixture"));
                    assert!(headers.contains("x-csrf-token: fixture-token"));
                    let status = if path.ends_with("/blocked") {
                        "409 Conflict"
                    } else {
                        "204 No Content"
                    };
                    stream
                        .write_all(format!("HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes())
                        .await
                        .unwrap();
                    stream.shutdown().await.unwrap();
                    continue;
                }
                if [
                    "/zone/eu/project/project-01/user/user-01/build/build-abc/output/output.pdf",
                    "/project/project-01/user/user-01/build/build-abc/output/output.pdf",
                ]
                .contains(&path)
                {
                    if path.starts_with("/zone/") {
                        assert!(!headers.contains("cookie:"));
                    } else {
                        assert!(
                            headers.contains("cookie: overleaf_session2=fixture")
                                && target.contains("editorId=")
                        );
                    }
                    stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await.unwrap();
                    stream.shutdown().await.unwrap();
                    continue;
                }
                if path == "/socket.io/1/" {
                    assert!(
                        target.contains("projectId=project-01")
                            && headers.contains("cookie: overleaf_session2=fixture")
                    );
                    let handshake = "socket-fixture:15:60:websocket";
                    stream.write_all(format!("HTTP/1.1 200 OK\r\nSet-Cookie: route=backend; HttpOnly; Secure\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{handshake}", handshake.len()).as_bytes()).await.unwrap();
                    stream.shutdown().await.unwrap();
                    continue;
                }
                if target == "/Project/project-01/download/zip" {
                    assert!(headers.contains("cookie: overleaf_session2=fixture"));
                    let text = if archived_edit.load(std::sync::atomic::Ordering::Acquire) {
                        "Collaborator edit"
                    } else {
                        "Cookie snapshot"
                    };
                    let body = super::super::tests::source_zip(&[
                        ("main.tex", "Cookie snapshot"),
                        ("blocked.pdf", text),
                        ("spare.png", "Spare"),
                    ]);
                    stream.write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: application/zip\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()).as_bytes()).await.unwrap();
                    stream.write_all(&body).await.unwrap();
                    stream.shutdown().await.unwrap();
                    continue;
                }
                if target == "/project/project-01/file/picture" {
                    assert!(headers.contains("cookie: overleaf_session2=fixture"));
                    let body = b"\x89PNG\r\n\x1a\nfixture";
                    stream.write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()).as_bytes()).await.unwrap();
                    stream.write_all(body).await.unwrap();
                    stream.shutdown().await.unwrap();
                    continue;
                }
                if path.ends_with("/rename") {
                    let payload: Value = serde_json::from_slice(&body).unwrap();
                    assert!(request.starts_with("POST"));
                    assert!(headers.contains("cookie: overleaf_session2=fixture"));
                    assert!(headers.contains("x-csrf-token: fixture-token"));
                    let status = match path {
                        "/project/project-01/file/picture/rename" => {
                            assert_eq!(payload["name"], "picture.png");
                            "204 No Content"
                        }
                        "/project/project-01/file/blocked/rename" => {
                            assert_eq!(payload["name"], "blocked.pdf");
                            "409 Conflict"
                        }
                        _ => panic!("Unexpected rename path {path}"),
                    };
                    stream.write_all(format!("HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes()).await.unwrap();
                    stream.shutdown().await.unwrap();
                    continue;
                }
                let (kind, body): (&str, String) = match path {
                    "/project" => {
                        assert!(headers.contains("cookie: overleaf_session2=fixture"));
                        (
                            "text/html",
                            r#"<meta name="ol-user_id" content="user-01"><meta name="ol-csrfToken" content="fixture-token">"#.into(),
                        )
                    }
                    "/user/projects" => (
                        "application/json",
                        r#"{"projects":[{"_id":"project-01","name":"Fixture"}]}"#.into(),
                    ),
                    "/project/project-01/sync/pdf" => {
                        assert!(request.starts_with("GET"));
                        assert!(headers.contains("cookie: overleaf_session2=fixture"));
                        for param in [
                            "buildId=build-abc",
                            "clsiserverid=server-id",
                            "page=3",
                            "h=42.00",
                            "v=37.50",
                        ] {
                            assert!(target.contains(param), "{target}");
                        }
                        assert!(target.contains(&format!("editorId={compiled_editor}")));
                        (
                            "application/json",
                            json!({"code": [
                                {"file":"../unsafe.tex","line":1,"column":5},
                                {"file":"./sections/intro.tex","line":24,"column":6},
                                {"file":"invalid.tex","line":0,"column":0}
                            ]})
                            .to_string(),
                        )
                    }
                    "/project/project-01/upload" => {
                        assert!(
                            request.starts_with("POST") && target.ends_with("folder_id=assets-id")
                        );
                        assert!(headers.contains("x-csrf-token: fixture-token"));
                        assert!(headers.contains("cookie: overleaf_session2=fixture"));
                        assert!(headers.contains("content-type: multipart/form-data; boundary="));
                        let raw = String::from_utf8_lossy(&body);
                        assert!(
                            raw.contains("name=\"qqfile\"")
                                && raw.contains("name=\"targetFolderId\"")
                        );
                        assert!(raw.contains("Happiest-pending-"));
                        assert!(!raw.contains("picture.png") && !raw.contains("blocked.pdf"));
                        let good = raw.contains(".png");
                        if good {
                            assert!(body.windows(4).any(|bytes| bytes == b"P\0NG"));
                        } else {
                            assert!(raw.contains(".pdf"));
                        }
                        (
                            "application/json",
                            if good {
                                r#"{"success":true,"entity_id":"picture","entity_type":"file"}"#
                                    .into()
                            } else {
                                r#"{"success":true,"entity_id":"blocked","entity_type":"file"}"#
                                    .into()
                            },
                        )
                    }
                    "/project/project-01/compile" => {
                        assert!(target.contains("file_line_errors=true"));
                        let payload: Value = serde_json::from_slice(&body).unwrap();
                        assert!(payload.get("rootResourcePath").is_none());
                        assert!(
                            uuid::Uuid::parse_str(payload["editorId"].as_str().unwrap()).is_ok()
                        );
                        assert!(
                            request.starts_with("POST")
                                && headers.contains("x-csrf-token: fixture-token")
                        );
                        compile_calls += 1;
                        if compile_calls == 1 {
                            compiled_editor = payload["editorId"].as_str().unwrap().to_owned();
                            (
                                "application/json",
                                json!({"status":"success","compileGroup":"standard","clsiServerId":"server-id","pdfDownloadDomain":cdn,
                                    "outputFiles":[{"path":"output.pdf","build":"build-abc","url":"/project/project-01/user/user-01/build/build-abc/output/output.pdf"}]}).to_string(),
                            )
                        } else {
                            (
                                "application/json",
                                r#"{"status":"failure","outputFiles":[{"path":"output.log","url":"/build/log"}]}"#.into(),
                            )
                        }
                    }
                    "/download/project/project-01/build/build-abc/output/output.pdf" => {
                        assert!(
                            headers.contains("cookie: overleaf_session2=fixture")
                                && target.contains("editorId=")
                                && target.contains("clsiserverid=server-id")
                        );
                        ("application/pdf", "%PDF-1.7\nFixture".into())
                    }
                    "/build/log" => (
                        "text/plain",
                        "main.tex:15: Undefined control sequence".into(),
                    ),
                    _ => panic!("Unexpected fixture route {target}"),
                };
                stream.write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).as_bytes()).await.unwrap();
                stream.shutdown().await.unwrap();
            }
        });
        assert_eq!(
            web.identity().await.unwrap(),
            ("user-01".into(), "fixture-token".into())
        );
        assert!(web
            .delete_entity("project-01", "project", "source", "fixture-token")
            .await
            .is_err());
        web.delete_entity("project-01", "doc", "source", "fixture-token")
            .await
            .unwrap();
        assert_eq!(web.projects().await.unwrap()[0].id, "project-01");
        let (socket, origin, cookie) = web.realtime_ticket("project-01").await.unwrap();
        assert_eq!(origin, server.origin().ascii_serialization());
        let socket = Url::parse(&socket).unwrap();
        assert_eq!(socket.scheme(), "wss");
        assert_eq!(socket.host_str(), server.host_str());
        assert_eq!(socket.port(), server.port());
        assert_eq!(socket.path(), "/socket.io/1/websocket/socket-fixture");
        assert_eq!(
            cookie.to_str().unwrap(),
            "overleaf_session2=fixture; route=backend"
        );
        assert!(cookie.is_sensitive());
        assert_eq!(
            web.download_file("project-01", "picture").await.unwrap(),
            b"\x89PNG\r\n\x1a\nfixture"
        );
        assert!(web.download_file("project-01", "../picture").await.is_err());
        let bytes = web.download_source("project-01").await.unwrap();
        let mut snapshot = super::super::snapshot::Snapshot::parse(bytes).unwrap();
        assert_eq!(snapshot.read("main.tex").unwrap(), "Cookie snapshot");
        let base = snapshot.version;
        use crate::overleaf::tests::{grant, project};
        let project = project(web, "user-01", "project-01");
        let mut first = grant();
        first.project = project.clone();
        let mut second = grant();
        second.project = project.clone();
        let (success, coalesced) = tokio::join!(
            project.compile(&first, true, None),
            project.compile(&second, true, None),
        );
        let success = success.unwrap();
        assert_eq!(success, coalesced.unwrap());
        assert_eq!(success["version"], base.to_string());
        assert_eq!(success["pdf"], "JVBERi0xLjcKRml4dHVyZQ==");
        let pdf_revision = success["pdfRevision"].as_str().unwrap();
        let cached = project
            .compile(&first, false, Some(pdf_revision.into()))
            .await
            .unwrap();
        assert!(cached["pdf"].is_null());
        assert_eq!(cached["sourceVersion"], base);
        assert_eq!(cached["pdfRevision"], pdf_revision);
        assert_eq!(cached["stale"], false);
        project.compile.lock().await.finished = None;
        let failure = project.compile(&first, true, None).await.unwrap();
        assert_eq!(failure["pdf"], success["pdf"]);
        assert_eq!(failure["pdfRevision"], pdf_revision);
        assert_eq!(failure["stale"], true);
        assert_eq!(failure["log"], "main.tex:15: Undefined control sequence");
        assert!(project
            .sync_pdf(&first, "older", 3, 42.0, 37.5)
            .await
            .is_err());
        let jump = project
            .sync_pdf(&first, pdf_revision, 3, 42.0, 37.5)
            .await
            .unwrap();
        assert_eq!(
            jump,
            json!([{"path":"sections/intro.tex","line":24,"column":6}])
        );
        use crate::overleaf::{deletions, live, review, uploads};
        first.binding.live = true;
        first.binding.writable = true;
        let (live, _) = live::tests::review_socket("cookie").await;
        project.realtime.lock().await.socket = Some(live);
        let targets = || {
            [
                ("main.tex", "Remove obsolete draft"),
                ("blocked.pdf", "Superseded print proof"),
                ("spare.png", "Duplicate figure"),
            ]
            .into_iter()
            .map(|(path, description)| deletions::Input {
                path: path.into(),
                description: description.into(),
            })
            .collect::<Vec<_>>()
        };
        let deletion =
            review::propose_deletions(&first, "first", "clean-up".into(), targets(), false)
                .await
                .unwrap();
        assert_eq!(deletion["deletions"].as_array().unwrap().len(), 3);
        assert_eq!(
            deletion["deletions"][1]["description"],
            "Superseded print proof"
        );
        assert_eq!(
            review::propose_deletions(&first, "first", "clean-up".into(), targets(), false)
                .await
                .unwrap(),
            deletion
        );
        let mut changed = targets();
        changed[1].description = "A different reason".into();
        assert!(
            review::propose_deletions(&first, "first", "clean-up".into(), changed, false)
                .await
                .is_err()
        );
        edited.store(true, std::sync::atomic::Ordering::Release);
        let decision = review::decide(
            &first,
            "first",
            "clean-up",
            deletion["revision"].as_str().unwrap(),
            review::Decision::Approve { block: None },
        )
        .await
        .unwrap();
        assert_eq!(decision["status"], "conflicted");
        assert_eq!(decision["deletions"][0]["status"], "conflicted");
        let mut partial = deletions::Deletion::new(&first, 2, targets(), false)
            .await
            .unwrap();
        partial.apply(&first, "fixture-token").await.unwrap();
        let outcome = partial.view("partial", "first");
        assert_eq!(outcome["status"], "unconfirmed");
        assert_eq!(outcome["deletions"][0]["status"], "applied");
        assert_eq!(outcome["deletions"][1]["status"], "unconfirmed");
        assert_eq!(outcome["deletions"][2]["status"], "skipped");
        let (live, _) = live::tests::review_socket("cookie").await;
        project.realtime.lock().await.socket = Some(live);

        let files = serde_json::from_value(json!([
            {"name":"picture.png","data":"UABORw=="},
            {"name":"blocked.pdf","data":"UERG"},
            {"name":"untouched.svg","data":"U1ZH"}
        ]))
        .unwrap();
        let data = uploads::Prepared::new("assets", "Upload figures".into(), files).unwrap();
        let mut batch = uploads::Batch::new(&first, 1, "assets".into(), data)
            .await
            .unwrap();
        let queued = batch.view("figures", "first");
        assert_eq!(queued["status"], "pending");
        assert_eq!(queued["path"], "assets");
        assert_eq!(queued["files"][0]["status"], "pending");
        batch.transfer(&first, "fixture-token").await.unwrap();
        let result = batch.view("figures", "first");
        assert_eq!(result["status"], "unconfirmed");
        assert_eq!(result["files"][0]["status"], "applied");
        assert_eq!(result["files"][1]["status"], "unconfirmed");
        assert_eq!(result["files"][2]["status"], "skipped");
        assert!(result["files"][0]["temporary"].is_null());
        assert!(result["files"][1]["temporary"]
            .as_str()
            .unwrap()
            .ends_with(".pdf"));
        assert_eq!(batch.size(), 0);
        task.await.unwrap();
    }
}
