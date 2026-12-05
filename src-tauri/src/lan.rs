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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneStatus {
    paired: bool,
    address: Option<String>,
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
        address: link.as_ref().and_then(|link| link.manual_address.clone()),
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
    };
    save(&storage(&app, PHONE_RECORD)?, &link)?;
    *state.phone.lock().unwrap() = Some(link);
    Ok(PhoneStatus {
        paired: true,
        address: manual_address.map(str::to_owned),
        same_mac: previous.is_some(),
    })
}

#[tauri::command]
pub fn lan_phone_forget(app: AppHandle, state: State<'_, LanState>) -> Result<(), SshError> {
    delete(&storage(&app, PHONE_RECORD)?)?;
    state.phone.lock().unwrap().take();
    Ok(())
}

#[tauri::command]
pub async fn lan_phone_call(
    state: State<'_, LanState>,
    request: Request,
) -> Result<Value, SshError> {
    let link = state.link()?;
    let workspace = matches!(request, Request::Workspace | Request::SyncWorkspace { .. });
    let (stream, mut response) = link.request(request).await?;
    if workspace && response.get("mac").is_some() && !response["mac"].is_null() {
        if let Ok(peer) = stream.get_ref().get_ref().0.peer_addr() {
            response["mac"]["address"] = Value::String(peer.ip().to_string());
        }
    }
    Ok(response)
}

#[tauri::command]
pub async fn lan_mac_file_preview(
    state: State<'_, LanState>, session_id: String, path: String,
) -> Result<tauri::ipc::Response, SshError> {
    use futures_util::StreamExt;
    use tokio::time::{timeout, Duration};

    let (mut stream, size) = state.link()?.request(Request::MacFiles {
        session_id, action: protocol::MacFileAction::Preview { path },
    }).await?;
    let size = size.as_u64().filter(|len| *len <= crate::remote_files::PREVIEW_LIMIT)
        .ok_or("Mac 返回了无效的文件预览大小。")?;
    let bytes = timeout(Duration::from_secs(30), stream.next()).await
        .ok().flatten().and_then(Result::ok)
        .filter(|bytes| bytes.len() as u64 == size)
        .ok_or("未能从 Mac 读取完整的文件预览。")?;
    Ok(tauri::ipc::Response::new(bytes.to_vec()))
}
