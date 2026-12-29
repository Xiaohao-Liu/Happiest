#[cfg(any(target_os = "android", test))]
pub(crate) mod background;
mod todos;
mod room_files;
pub(crate) use todos::{cached_todos, todos_action, watch_shared_todos, watch_todos};
#[cfg(desktop)]
pub(crate) use todos::{check_draft_writer, publish_todos};
#[cfg(any(target_os = "macos", target_os = "android"))]
pub(crate) mod discovery;
#[cfg(desktop)]
pub(crate) mod host;
pub(crate) mod protocol;
pub(crate) mod terminal;
#[cfg(desktop)]
pub(crate) mod update_host;
#[cfg(target_os = "android")]
pub(crate) mod update_phone;
mod workspace;

use std::{
    path::{Path, PathBuf},
    sync::Mutex,
};

use serde::{de::DeserializeOwned, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager, State};

use crate::SshError;

use protocol::{Envelope, Link, PairCode, Request};
#[cfg(desktop)]
use workspace::Published;

#[derive(Default)]
pub struct LanState {
    phone: Mutex<Option<Link>>,
    #[cfg(target_os = "android")]
    android_download: tokio::sync::Mutex<()>,
    #[cfg(desktop)]
    host: tokio::sync::Mutex<Option<host::Host>>,
    #[cfg(desktop)]
    published: std::sync::Arc<Mutex<Published>>,
}

#[cfg(target_os = "macos")]
pub(crate) fn publish_skills(state: &LanState, board: &Value) {
    // The phone needs only status projections, not the files or the import catalog.
    let mut shared = board.clone();
    if let Some(library) = shared["library"].as_array_mut() {
        for item in library { item["files"] = Value::Null; }
    }
    if let Some(remotes) = shared["remotes"].as_object_mut() {
        for remote in remotes.values_mut() {
            if let Some(rows) = remote["rows"].as_array_mut() {
                rows.retain(|row| board["library"].as_array().is_some_and(|library| library.iter().any(|item| item["name"] == row["name"])));
            }
        }
    }
    state.published.lock().unwrap().skills = shared;
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneStatus {
    paired: bool,
    address: Option<String>,
    display_name: Option<String>,
    same_mac: bool,
}

fn storage(app: &AppHandle, name: &str) -> Result<PathBuf, SshError> {
    app.path()
        .app_data_dir()
        .map(|path| path.join(name))
        .map_err(|_| "无法访问 Happiest 本地配对存储。".into())
}

fn load<T: DeserializeOwned>(path: &Path) -> Option<T> {
    serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

fn save(path: &Path, value: &impl Serialize) -> Result<(), SshError> {
    use std::io::Write;
    let result = (|| {
        let parent = path
            .parent()
            .ok_or_else(|| std::io::Error::other("missing app data directory"))?;
        std::fs::create_dir_all(parent)?;
        let mut file = tempfile::NamedTempFile::new_in(parent)?;
        serde_json::to_writer(&mut file, value)?;
        file.flush()?;
        file.persist(path).map_err(|error| error.error)?;
        Ok::<_, std::io::Error>(())
    })();
    result.map_err(|_| "无法保存局域网配对。".into())
}

fn delete(path: &Path) -> Result<(), SshError> {
    match std::fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err("无法删除局域网配对记录。".into()),
    }
}

const PHONE_RECORD: &str = "lan-phone.json";

impl LanState {
    pub fn restore_phone(&self, app: &AppHandle) {
        if let Ok(path) = storage(app, PHONE_RECORD) {
            *self.phone.lock().unwrap() = load(&path);
        }
    }

    pub fn link(&self) -> Result<Link, SshError> {
        self.phone
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "请先扫码配对 Mac。".into())
    }
}

impl Link {
    pub(crate) async fn verify_paired_endpoint(&self) -> Result<(), SshError> {
        self.request(Request::Workspace).await.map(|_| ())
    }

    async fn request(&self, request: Request) -> Result<(terminal::ClientStream, Value), SshError> {
        protocol::open(
            &self.addresses,
            self.port,
            &self.certificate,
            Envelope {
                token: Some(self.token),
                request,
            },
        )
        .await
    }
}

#[tauri::command]
pub fn lan_phone_status(state: State<'_, LanState>) -> PhoneStatus {
    let link = state.phone.lock().unwrap();
    PhoneStatus {
        paired: link.is_some(),
        address: link.as_ref().and_then(|link| link.manual_address.clone().or_else(|| {
            link.addresses.first().map(|address| format!("{address}:{}", link.port))
        })),
        display_name: link.as_ref().and_then(|link| link.display_name.clone()),
        same_mac: false,
    }
}

#[tauri::command]
pub async fn lan_phone_pair(
    app: AppHandle,
    state: State<'_, LanState>,
    code: String,
    address: Option<String>,
) -> Result<PhoneStatus, SshError> {
    let code = PairCode::decode(&code)?;
    let previous = state
        .link()
        .ok()
        .filter(|link| link.certificate == code.certificate);
    let manual_address = address
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let (addresses, port) = if let Some(address) = manual_address {
        let (ip, port) = protocol::manual_target(address)?;
        if !protocol::is_lan(ip) && !code.public_access {
            return Err("请在 Mac 上勾选允许公网连接，再生成新的配对码。".into());
        }
        (vec![ip], port)
    } else {
        (code.addresses, code.port)
    };
    if addresses.is_empty() {
        return Err("请先输入可访问 Mac 的 IPv4 地址。".into());
    }
    let (_, token) = protocol::open(
        &addresses,
        port,
        &code.certificate,
        Envelope {
            token: previous.as_ref().map(|link| link.token),
            request: Request::Pair { key: code.key },
        },
    )
    .await?;
    let token = serde_json::from_value(token).map_err(|_| "Mac 返回了无效的配对结果。")?;
    let link = Link {
        addresses,
        port,
        certificate: code.certificate,
        token,
        manual_address: manual_address.map(str::to_owned),
        display_name: previous.as_ref().and_then(|link| link.display_name.clone()),
    };
    let mut current = state.phone.lock().unwrap();
    save(&storage(&app, PHONE_RECORD)?, &link)?;
    let display_name = link.display_name.clone();
    #[cfg(target_os = "android")]
    if let Ok(dir) = app.path().app_data_dir() {
        background::clear(&dir);
        todos::clear_cache(&app);
    }
    *current = Some(link);
    Ok(PhoneStatus {
        paired: true,
        address: manual_address.map(str::to_owned),
        display_name,
        same_mac: previous.is_some(),
    })
}

#[tauri::command]
pub async fn lan_phone_edit(
    app: AppHandle,
    state: State<'_, LanState>,
    address: String,
    display_name: String,
) -> Result<PhoneStatus, SshError> {
    let display_name = display_name.trim();
    if display_name.chars().count() > 64 || display_name.chars().any(char::is_control) {
        return Err("请输入不超过 64 个字符的显示名称。".into());
    }
    let previous = state.link()?;
    let mut candidate = previous.clone();
    if !address.trim().is_empty() {
        let (ip, port) = protocol::manual_target(&address)?;
        candidate.addresses = vec![ip];
        candidate.port = port;
        candidate.manual_address = Some(address.trim().to_owned());
    }
    candidate.display_name = (!display_name.is_empty()).then(|| display_name.to_owned());
    if candidate.addresses != previous.addresses || candidate.port != previous.port {
        // Workspace authenticates the existing device token after TLS verifies the
        // paired certificate. No credentials are sent to a different certificate.
        candidate.verify_paired_endpoint().await.map_err(|_| {
            SshError::from("无法确认新地址属于已配对的 Mac。请核对地址、网络和 Mac 同步设置。")
        })?;
    }
    let mut link = state.phone.lock().unwrap();
    if !link.as_ref().is_some_and(|active| active.token == previous.token
        && active.certificate == previous.certificate && active.addresses == previous.addresses
        && active.port == previous.port && active.display_name == previous.display_name)
    {
        return Err("配对连接已改变，请重新打开编辑窗口。".into());
    }
    save(&storage(&app, PHONE_RECORD)?, &candidate)?;
    let result = PhoneStatus {
        paired: true, address: candidate.manual_address.clone(),
        display_name: candidate.display_name.clone(), same_mac: true,
    };
    *link = Some(candidate);
    Ok(result)
}

#[tauri::command]
pub fn lan_phone_forget(app: AppHandle, state: State<'_, LanState>) -> Result<(), SshError> {
    let mut current = state.phone.lock().unwrap();
    delete(&storage(&app, PHONE_RECORD)?)?;
    #[cfg(target_os = "android")]
    if let Ok(dir) = app.path().app_data_dir() { background::clear(&dir); }
    current.take();
    todos::clear_cache(&app);
    Ok(())
}

#[tauri::command]
pub async fn lan_phone_call(
    app: AppHandle,
    state: State<'_, LanState>,
    request: Request,
) -> Result<Value, SshError> {
    let link = state.link()?;
    #[cfg(target_os = "android")]
    let revision = matches!(request, Request::SyncWorkspace { .. }).then(background::begin_live);
    let result = link.call(request).await?;
    #[cfg(target_os = "android")]
    if let Some(revision) = revision {
        if let Ok(dir) = app.path().app_data_dir() { background::finish_live(&dir, revision); }
    }
    #[cfg(not(target_os = "android"))]
    let _ = app;
    Ok(result)
}

impl Link {
    async fn call(&self, request: Request) -> Result<Value, SshError> {
        let workspace = matches!(request, Request::Workspace | Request::SyncWorkspace { .. });
        let (stream, mut response) = self.request(request).await?;
        if workspace && response["mac"].is_object() {
            if let Ok(peer) = stream.get_ref().get_ref().0.peer_addr() {
                response["mac"]["address"] = Value::String(peer.ip().to_string());
            }
        }
        Ok(response)
    }
}

#[tauri::command]
pub fn tied_claim_bridge_relay(state: State<'_, LanState>, window: tauri::Window) -> bool {
    #[cfg(desktop)]
    {
        let mut published = state.published.lock().unwrap();
        let now = std::time::Instant::now();
        if published.tied_bridge_relay.as_ref().is_some_and(|(owner, last)| {
            owner != window.label() && now.duration_since(*last) < std::time::Duration::from_secs(20)
        }) {
            return false;
        }
        published.tied_bridge_relay = Some((window.label().to_owned(), now));
        true
    }
    #[cfg(not(desktop))]
    { let _ = (state, window); false }
}

#[tauri::command]
pub fn tied_publish_bridges(state: State<'_, LanState>, window: tauri::Window, snapshot: Value) -> Result<(), SshError> {
    #[cfg(desktop)]
    {
        if snapshot.to_string().len() > 192 * 1024 {
            return Err("跨组收件箱数据过大。".into());
        }
        let mut published = state.published.lock().unwrap();
        if published.tied_bridge_relay.as_ref().is_some_and(|(owner, _)| owner == window.label()) {
            published.tied_bridges = snapshot;
        }
    }
    #[cfg(not(desktop))]
    let _ = (state, window, snapshot);
    Ok(())
}

/// The Tied Room scheduler window publishes pending decision cards; phones notify about new ones.
#[tauri::command]
pub fn tied_publish_room_asks(
    state: State<'_, LanState>,
    scheduler: State<'_, crate::tied_room::Scheduler>,
    window: tauri::Window,
    asks: Value,
) -> Result<(), SshError> {
    #[cfg(desktop)]
    {
        let asks = crate::tied_room::checked_room_asks(asks)?;
        if scheduler.owns(window.label()) {
            state.published.lock().unwrap().room_asks = asks;
        }
    }
    #[cfg(not(desktop))]
    let _ = (state, scheduler, window, asks);
    Ok(())
}

pub(crate) fn release_bridge_relay(state: &LanState, window: &str) {
    #[cfg(desktop)]
    {
        let mut published = state.published.lock().unwrap();
        if published.tied_bridge_relay.as_ref().is_some_and(|(owner, _)| owner == window) {
            published.tied_bridge_relay = None;
        }
    }
    #[cfg(not(desktop))]
    let _ = (state, window);
}

#[tauri::command]
pub fn tied_read_bridges(state: State<'_, LanState>) -> Value {
    #[cfg(desktop)]
    return state.published.lock().unwrap().tied_bridges.clone();
    #[cfg(not(desktop))]
    { let _ = state; Value::Null }
}

#[tauri::command]
pub async fn lan_mac_file_preview(
    state: State<'_, LanState>, session_id: String, path: String,
) -> Result<tauri::ipc::Response, SshError> {
    file_bytes(&state, session_id, protocol::MacFileAction::Preview { path }).await
}

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomArtifact {
    group: String,
    room_id: String,
    task: Option<String>,
    machine_id: String,
    anchor: String,
    path: String,
}

impl RoomArtifact {
    async fn verify(&self, machine: &crate::ssh::Machine) -> Result<String, SshError> {
        let path = &self.path;
        if machine.relay().is_some() && path.contains("/attachments/") && path.contains("/happiest/tied/") {
            return Err("Room 附件仅支持本机和 SSH 机器。".into());
        }
        if !path.starts_with('/') || path.starts_with("//") || path.chars().any(char::is_control)
            || path.split('/').any(|part| part == "..") || path.len() > 4096
            || uuid::Uuid::parse_str(&self.room_id).is_err()
        {
            return Err("无效的交付物地址。".into());
        }
        // A summary, a phone-supplied path or an earlier round's T-1 is never proof of registration.
        let verified = machine.tied_exchange(&self.group, "room_view", serde_json::json!({
            "roomId": self.room_id, "task": self.task, "artifact": path,
        })).await?;
        if verified["registered"] != true {
            return Err("未能核对交付物，请刷新 Room 后重试。".into());
        }
        let parent = path.rsplit_once('/').map(|(dir, _)| dir).filter(|dir| !dir.is_empty()).unwrap_or("/");
        Ok(parent.to_owned())
    }

    async fn read(&self, machine: &crate::ssh::Machine) -> Result<Vec<u8>, SshError> {
        let parent = self.verify(machine).await?;
        crate::remote_files::preview(machine, &self.path, Some(&parent)).await
    }
}

#[tauri::command]
pub async fn room_artifact_preview(
    app: State<'_, crate::AppState>, state: State<'_, LanState>, request: RoomArtifact, relay: bool,
) -> Result<tauri::ipc::Response, SshError> {
    if relay {
        return file_bytes(&state, request.anchor.clone(), protocol::MacFileAction::RoomPreview { request }).await;
    }
    let machine = app.machine(&request.machine_id)?;
    request.read(&machine).await.map(tauri::ipc::Response::new)
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RoomFileAction { Download, OpenExternal }

#[tauri::command]
pub async fn room_artifact_action(
    app: AppHandle, machines: State<'_, crate::AppState>, state: State<'_, LanState>,
    request: RoomArtifact, relay: bool, action: RoomFileAction,
) -> Result<bool, SshError> {
    room_files::action(app, &machines, &state, request, relay, action).await
}

async fn file_bytes(
    state: &LanState, session_id: String, action: protocol::MacFileAction,
) -> Result<tauri::ipc::Response, SshError> {
    use futures_util::StreamExt;
    use tokio::time::{timeout, Duration};

    let (mut stream, size) = state.link()?.request(Request::MacFiles { session_id, action }).await?;
    let size = size.as_u64().filter(|len| *len <= crate::remote_files::PREVIEW_LIMIT)
        .ok_or("Mac 返回了无效的文件预览大小。")?;
    let bytes = timeout(Duration::from_secs(30), stream.next()).await
        .ok().flatten().and_then(Result::ok)
        .filter(|bytes| bytes.len() as u64 == size)
        .ok_or("未能从 Mac 读取完整的文件预览。")?;
    Ok(tauri::ipc::Response::new(bytes.to_vec()))
}
