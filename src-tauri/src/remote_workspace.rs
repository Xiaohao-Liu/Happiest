//! Device-side workspace transport. Credentials and device tokens never enter the
//! WebView. A window is bound to one generation, even during connection changes.
mod files;
pub(crate) mod migration;
mod ports;
mod transport;

use crate::{credentials, ssh::Login, windows, AppState, SshError};
use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
    Engine,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    io::Write,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{ipc::Channel, AppHandle, Emitter, Manager, State, Webview};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tokio::sync::{oneshot, OnceCell};
use transport::Control;
use uuid::Uuid;
use zeroize::Zeroizing;

/// Even if a WebView misses a transition, direct calls to this Mac's machines,
/// credentials and LAN bridge must never run in the hosted workspace.
pub(crate) fn client_command(name: &str) -> bool {
    matches!(
        name,
        "workspace_call"
            | "workspace_config"
            | "workspace_migration"
            | "android_back"
            | "android_system_bars"
            | "android_room_notifications"
            | "open_web_link"
            | "room_drop_files"
            | "design_references"
            | "terminal_clipboard_write"
            | "set_preview_accelerator"
            | "set_space_preview_keys"
            | "open_web_preview_window"
            | "list_web_preview_windows"
            | "manage_web_preview_window"
            | "web_preview_layout"
            | "web_preview_action"
            | "web_preview_history"
            | "web_preview_design"
            | "menu_subscribe"
            | "menu_update"
            | "mac_panel"
            | "mac_form"
            | "window_seed"
            | "save_window_state"
            | "ownership_snapshot"
            | "claim_session"
            | "release_session"
            | "focus_owner_window"
            | "broadcast_shared_sync"
            | "create_workbench_window"
            | "set_new_window_accelerator"
            | "dia_browser_status"
            | "dia_design_publish"
            | "dia_design_take"
            | "dia_design_done"
            | "dia_browser_install"
            | "dia_browser_uninstall"
            | "dia_browser_revoke"
            | "dia_browser_reveal"
    )
}

#[cfg(target_os = "android")]
pub(crate) fn using_host(dir: &Path) -> bool {
    match std::fs::read(dir.join(RECORD)) {
        Ok(bytes) => serde_json::from_slice::<Option<Link>>(&bytes)
            .map(|link| link.is_some_and(|v| v.active))
            .unwrap_or(true),
        Err(error) => error.kind() != std::io::ErrorKind::NotFound,
    }
}

const RECORD: &str = "workspace-link.json";
#[derive(Clone, Serialize, Deserialize)]
struct Link {
    id: Uuid,
    cert: String,
    name: String,
    address: String,
    role: String,
    device: Uuid,
    #[serde(skip)]
    token: Zeroizing<String>,
    #[serde(default)]
    active: bool,
}
impl Link {
    fn account(&self) -> String {
        format!("happiest.workspace.device.{}", self.device)
    }
    fn display(&self) -> Value {
        json!({"id":self.id, "device":self.device, "name":self.name, "address":self.address, "role":self.role,
            "fingerprint":fingerprint(&self.cert).unwrap_or_default(), "active":self.active})
    }
}
fn fingerprint(cert: &str) -> Result<String, SshError> {
    let data = STANDARD.decode(cert).map_err(|_| "工作区证书无效。")?;
    if !(64..=4096).contains(&data.len()) {
        return Err("工作区证书无效。".into());
    }
    let hash = format!("{:x}", Sha256::digest(data));
    Ok(hash[..16]
        .as_bytes()
        .chunks(4)
        .map(|chunk| std::str::from_utf8(chunk).unwrap())
        .collect::<Vec<_>>()
        .join(" "))
}

fn valid_address(input: &str) -> bool {
    if input.len() > 300 || input.starts_with('-') || input.contains(char::is_whitespace) {
        return false;
    }
    if let Ok(addr) = input.parse::<std::net::SocketAddr>() {
        return addr.port() != 0 && !addr.ip().is_unspecified() && !addr.ip().is_multicast();
    }
    let Some((host, port)) = input.rsplit_once(':') else {
        return false;
    };
    port.parse::<u16>().is_ok_and(|p| p > 0)
        && !host.is_empty()
        && host.len() <= 253
        && host.bytes().any(|b| b.is_ascii_alphabetic())
        && host.trim_end_matches('.').split('.').all(|part| {
            !part.is_empty()
                && part.len() <= 63
                && !part.starts_with('-')
                && !part.ends_with('-')
                && part.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
}

fn invitation(code: &str) -> Result<(Link, String), SshError> {
    let invalid = "请粘贴完整的 Happiest Server 配对码。";
    let raw = code
        .trim()
        .strip_prefix("happiest-ws1.")
        .filter(|v| v.len() <= 12000)
        .ok_or(invalid)?;
    let data = URL_SAFE_NO_PAD.decode(raw).map_err(|_| invalid)?;
    let mut record: Value = serde_json::from_slice(&data).map_err(|_| invalid)?;
    let key = record["key"]
        .as_str()
        .filter(|s| s.len() == 43)
        .ok_or(invalid)?
        .to_owned();
    record["device"] = json!(Uuid::nil());
    record["active"] = json!(false);
    let link: Link = serde_json::from_value(record).map_err(|_| invalid)?;
    if !valid_address(&link.address)
        || link.name.is_empty()
        || link.name.chars().any(char::is_control)
        || link.name.len() > 320
        || !matches!(link.role.as_str(), "owner" | "control" | "view")
    {
        return Err(invalid.into());
    }
    fingerprint(&link.cert)?;
    Ok((link, key))
}

fn directory(app: &AppHandle) -> Result<PathBuf, SshError> {
    app.path()
        .app_data_dir()
        .map_err(|_| "无法访问客户端工作区配置。".into())
}
fn persist(path: &Path, value: &impl Serialize) -> Result<(), SshError> {
    let parent = path.parent().ok_or("无法访问工作区目录。")?;
    let save = || -> Result<(), Box<dyn std::error::Error>> {
        std::fs::create_dir_all(parent)?;
        let mut temp = tempfile::NamedTempFile::new_in(parent)?;
        serde_json::to_writer(&mut temp, value)?;
        temp.flush()?;
        temp.as_file().sync_all()?;
        temp.persist(path)?;
        #[cfg(unix)]
        std::fs::File::open(parent)?.sync_all()?;
        Ok(())
    };
    save().map_err(|_| "无法保存工作区状态。".into())
}
async fn confirm(app: &AppHandle, payload: &Value) -> bool {
    let Some(message) = payload["message"].as_str().filter(|s| s.len() <= 16384) else {
        return false;
    };
    let Some(action) = payload["action"].as_str().filter(|s| {
        matches!(
            *s,
            "删除" | "覆盖" | "清除本地副本" | "恢复本地副本" | "复制凭据"
        )
    }) else {
        return false;
    };
    let (send, receive) = oneshot::channel();
    app.dialog()
        .message(message)
        .title("Happiest · 远程工作区")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            action.to_owned(),
            "取消".into(),
        ))
        .show(move |ok| {
            let _ = send.send(ok);
        });
    receive.await.unwrap_or(false)
}
fn workbench(webview: &Webview) -> Result<(), SshError> {
    if windows::is_workbench_window(webview.label()) {
        Ok(())
    } else {
        Err("只允许从工作台操作远程工作区。".into())
    }
}

#[derive(Default)]
struct Session {
    link: Option<Link>,
    epoch: Uuid,
    damaged: bool,
}
#[derive(Default)]
pub struct Remote {
    session: Mutex<Session>,
    changes: tokio::sync::Mutex<()>,
    controls: Mutex<HashMap<String, Arc<OnceCell<Control>>>>,
    ports: ports::Ports,
    forwarding: tokio::sync::Mutex<()>,
    migration: Mutex<Option<migration::LocalCopy>>,
    #[cfg(target_os = "macos")]
    local_services: Mutex<Vec<tauri::async_runtime::JoinHandle<()>>>,
}
impl Remote {
    #[cfg(target_os = "macos")]
    pub fn start_services(&self, app: &AppHandle) {
        if self.active() {
            return;
        }
        let mut tasks = self.local_services.lock().unwrap();
        if tasks.is_empty() {
            tasks.push(crate::overleaf::install(app));
            tasks.push(tauri::async_runtime::spawn(
                crate::lan::discovery::advertise_mac(),
            ));
        }
    }
    pub fn restore(&self, app: &AppHandle) {
        let path = directory(app).map(|dir| dir.join(RECORD));
        let mut session = self.session.lock().unwrap();
        session.epoch = Uuid::new_v4();
        match path.and_then(|path| match std::fs::read(path) {
            Ok(bytes) => serde_json::from_slice::<Option<Link>>(&bytes)
                .map_err(|_| SshError::from("配对记录损坏。")),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            _ => Err("无法读取工作区配对记录。".into()),
        }) {
            Ok(link) => session.link = link,
            Err(_) => session.damaged = true,
        }
    }
    pub fn epoch(&self) -> Uuid {
        self.session.lock().unwrap().epoch
    }
    fn require_epoch(&self, input: &Value) -> Result<(), SshError> {
        // Settings in a second Mac window can be stale even while both
        // windows remain in local mode. Check again after acquiring changes.
        if input["epoch"] != self.epoch().to_string() {
            return Err("工作区配对已变化，请重新核对主机。".into());
        }
        Ok(())
    }

    #[cfg(target_os = "macos")]
    pub async fn html_file(
        &self,
        app: &AppHandle,
        machine: &str,
        path: &str,
        external: bool,
    ) -> Result<(), SshError> {
        let command = if external {
            "remote_open_external"
        } else {
            "remote_download"
        };
        files::transfer(
            app,
            self,
            self.epoch(),
            command,
            json!({"machineId":machine,"path":path}),
        )
        .await
        .map(drop)
    }

    #[cfg(target_os = "macos")]
    pub async fn html(
        &self,
        app: &AppHandle,
        epoch: Uuid,
        machine: &str,
        path: &str,
        root: &str,
    ) -> Result<Vec<u8>, SshError> {
        let result = self
            .invoke(
                app,
                epoch,
                "html/assets",
                "remote_preview".into(),
                json!({"machineId":machine,"path":path,"root":root}),
                None,
            )
            .await?;
        STANDARD
            .decode(result.as_str().ok_or("预览内容无效。")?)
            .map_err(|_| "文件预览未完整接收。".into())
    }

    pub fn active(&self) -> bool {
        let s = self.session.lock().unwrap();
        s.damaged || s.link.as_ref().is_some_and(|v| v.active)
    }
    fn description(&self) -> Value {
        let s = self.session.lock().unwrap();
        json!({"link":s.link.as_ref().map(Link::display), "epoch":s.epoch,"damaged":s.damaged})
    }
    pub fn storage(&self, base: PathBuf) -> PathBuf {
        let s = self.session.lock().unwrap();
        if let Some(link) = s.link.as_ref().filter(|v| v.active) {
            base.join("workspace-windows").join(link.id.to_string())
        } else {
            base
        }
    }
    fn matches(&self, epoch: Uuid, active: bool) -> bool {
        let s = self.session.lock().unwrap();
        !s.damaged && s.epoch == epoch && s.link.as_ref().is_some_and(|l| l.active == active)
    }
    async fn link(&self, app: &AppHandle) -> Result<Link, SshError> {
        let mut link = self
            .session
            .lock()
            .unwrap()
            .link
            .clone()
            .ok_or("当前设备尚未配对主机。")?;
        if link.token.is_empty() {
            let Login::Password { password } = credentials::load(app, &link.account())
                .await
                .map_err(|_| "无法读取设备授权，请解锁钥匙串或重新配对。")?
            else {
                return Err("请重新配对远程主机。".into());
            };
            link.token = Zeroizing::new(password);
            let mut s = self.session.lock().unwrap();
            if let Some(current) = s.link.as_mut().filter(|v| v.device == link.device) {
                current.token = link.token.clone();
            } else {
                return Err("工作区已切换。".into());
            }
        }
        Ok(link)
    }
    async fn replace(
        &self,
        app: &AppHandle,
        link: Option<Link>,
        reload: bool,
    ) -> Result<Value, SshError> {
        let dir = directory(app)?;
        persist(&dir.join(RECORD), &link)?;
        let active = link.as_ref().is_some_and(|l| l.active);
        {
            let mut session = self.session.lock().unwrap();
            session.link = link;
            session.epoch = Uuid::new_v4();
            session.damaged = false;
        }
        self.ports.clear();
        for (_, slot) in self.controls.lock().unwrap().drain() {
            if let Some(control) = slot.get() {
                control.stop();
            }
        }
        if reload {
            let state = app.state::<AppState>();
            state.terminal.lock().unwrap().clear();
            state.temporary_terminal.lock().unwrap().clear();
            state.machines.lock().unwrap().clear();
            state.file_drop.lock().unwrap().entries.clear();
            app.state::<crate::todos::Watch>().clear();
            if active {
                app.state::<crate::lan::LanState>().suspend_phone();
                #[cfg(target_os = "macos")]
                {
                    for task in self.local_services.lock().unwrap().drain(..) {
                        task.abort();
                    }
                    app.state::<crate::overleaf::Overleaf>().close_workspace();
                }
            }
            self.migration.lock().unwrap().take();
            if !active {
                load_local(app, &dir);
                #[cfg(target_os = "macos")]
                self.start_services(app);
                app.state::<crate::lan::LanState>().restore_phone(app);
                #[cfg(desktop)]
                crate::lan::host::reload_workspace(app);
            }
            app.state::<crate::forwarding::Tunnels>().clear();
            #[cfg(desktop)]
            if active {
                crate::lan::host::suspend_for_workspace(app).await;
            } else {
                tauri::async_runtime::spawn(crate::lan::host::restore_host(app.clone()));
            }
            #[cfg(any(target_os = "macos", mobile))]
            crate::very_happy::socket::close_all();
            #[cfg(target_os = "macos")]
            {
                let storage = self.storage(dir);
                let _ = std::fs::create_dir_all(&storage);
                app.state::<windows::WindowManager>()
                    .switch_storage(&storage);
                crate::web_preview::switch_workspace(app);
            }
        }
        let result = self.description();
        let _ = app.emit("workspace-changed", &result);
        Ok(result)
    }

    pub async fn close_window(&self, window: &str) {
        let mut controls = self.controls.lock().unwrap();
        // File operations and preview requests use a separate socket so a
        // slow read never blocks input. Both belong to this window.
        controls.retain(|name, slot| {
            if name == window
                || name
                    .strip_prefix(window)
                    .is_some_and(|s| s.starts_with('/'))
            {
                if let Some(client) = slot.get() {
                    client.stop();
                }
                return false;
            }
            true
        });
    }
    async fn control(
        &self,
        app: &AppHandle,
        epoch: Uuid,
        window: &str,
    ) -> Result<Control, SshError> {
        if !self.matches(epoch, true) {
            return Err("工作区已切换。".into());
        }
        // A new preview or a reconnect only waits on its own socket. Never
        // delay input to a healthy terminal behind a different TLS handshake.
        let slot = {
            let mut clients = self.controls.lock().unwrap();
            let entry = clients.entry(window.to_owned()).or_default();
            if entry.get().is_some_and(Control::closed) {
                *entry = Arc::default();
            }
            entry.clone()
        };
        let client = slot
            .get_or_try_init(|| async {
                let link = self.link(app).await?;
                let client = Control::connect(app.clone(), &link).await?;
                if !window.contains('/') {
                    let (name, owner, watch) = (window.to_owned(), app.clone(), client.clone());
                    let watched = Arc::downgrade(&slot);
                    tokio::spawn(async move {
                        watch.disconnected().await;
                        let state = owner.state::<Remote>();
                        if state.matches(epoch, true)
                            && state
                                .controls
                                .lock()
                                .unwrap()
                                .get(&name)
                                .is_some_and(|current| watched.ptr_eq(&Arc::downgrade(current)))
                        {
                            let _ = owner.emit(
                                "workspace-disconnected",
                                json!({"epoch":epoch, "window":name}),
                            );
                        }
                    });
                }
                Ok::<_, SshError>(client)
            })
            .await?;
        let current = self
            .controls
            .lock()
            .unwrap()
            .get(window)
            .is_some_and(|item| Arc::ptr_eq(item, &slot));
        if !current || !self.matches(epoch, true) {
            client.stop();
            return Err(transport::offline());
        }
        Ok(client.clone())
    }
    async fn invoke(
        &self,
        app: &AppHandle,
        epoch: Uuid,
        window: &str,
        command: String,
        args: Value,
        events: Option<Channel<Value>>,
    ) -> Result<Value, SshError> {
        let port_change = command.contains("port_forward") || command == "workspace_forwards";
        let _forwarding = if port_change {
            Some(self.forwarding.lock().await)
        } else {
            None
        };
        let id = Uuid::new_v4();
        let client = self.control(app, epoch, window).await?;
        let staged = matches!(
            command.as_str(),
            "terminal_stage_tied" | "terminal_auto_tied"
        );
        let response = client.call(id, command.clone(), args.clone(), events).await;
        if !self.matches(epoch, true) {
            return Err("操作期间工作区已变化，请核对远程状态。".into());
        }
        if staged && matches!(response, Err(SshError::SyncUnavailable { .. })) {
            // Query the exact request. Never send the draft a second time.
            if let Ok(control) = self.control(app, epoch, window).await {
                let answer = control
                    .call(
                        Uuid::new_v4(),
                        "workspace_delivery".into(),
                        json!({"id":id}),
                        None,
                    )
                    .await;
                if let Ok(status) = answer {
                    if status == "filled" {
                        return Ok(json!(true));
                    }
                    if status == "refused" {
                        return Ok(json!(false));
                    }
                }
            }
        }
        let mut result = response?;
        if port_change {
            let link = self.link(app).await?;
            if !self.matches(epoch, true) {
                return Err("工作区已切换。".into());
            }
            self.ports
                .apply(&link, &command, &args, &mut result)
                .await?;
            if !self.matches(epoch, true) {
                self.ports.clear();
                return Err("工作区已切换。".into());
            }
        }
        Ok(result)
    }
}

#[tauri::command]
pub async fn workspace_config(
    app: AppHandle,
    webview: Webview,
    state: State<'_, Remote>,
    action: String,
    input: Option<Value>,
) -> Result<Value, SshError> {
    workbench(&webview)?;
    let input = input.unwrap_or(Value::Null);
    if action == "status" {
        return Ok(state.description());
    }
    let _changes = state.changes.lock().await;
    state.require_epoch(&input)?;
    match action.as_str() {
        "inspect" | "pair" => {
            let (mut link, key) = invitation(input["code"].as_str().unwrap_or(""))?;
            if action == "inspect" {
                return Ok(link.display());
            }
            if state.active() || state.session.lock().unwrap().link.is_some() {
                return Err("请先断开已有配对。".into());
            }
            let name = input["name"]
                .as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or("请输入设备名称。")?;
            let (_, paired) =
                transport::open(&link, json!({"type":"pair","key":key,"name":name})).await?;
            link.device =
                serde_json::from_value(paired["id"].clone()).map_err(|_| "设备授权无效。")?;
            if paired["role"] != link.role {
                return Err("设备权限与邀请不一致。".into());
            }
            link.token = Zeroizing::new(
                paired["token"]
                    .as_str()
                    .filter(|s| s.len() == 43)
                    .ok_or("设备授权无效。")?
                    .to_string(),
            );
            let encoded = Zeroizing::new(
                serde_json::to_vec(&Login::Password {
                    password: link.token.to_string(),
                })
                .map_err(|_| "无法保存设备授权。")?,
            );
            credentials::save(&app, &link.account(), &encoded).await?;
            state.replace(&app, Some(link), false).await
        }
        "forget" => {
            let previous = state.session.lock().unwrap().link.clone();
            if let Some(link) = previous {
                if link.active {
                    return Err("请先返回本地工作区。".into());
                }
                credentials::forget(&app, &link.account()).await?;
            }
            let damaged = state.session.lock().unwrap().damaged;
            state.replace(&app, None, damaged).await
        }
        "recover" if cfg!(target_os = "macos") => {
            // Leave the local workbench before touching a cleared backup.
            // Other windows must stop publishing local snapshots first.
            let mut link = state
                .session
                .lock()
                .unwrap()
                .link
                .clone()
                .filter(|link| !link.active && link.role == "owner")
                .ok_or("请在已配对的原 Mac 上打开备份。")?;
            migration::check_recovery(&directory(&app)?, link.id, &input)?;
            link.active = true;
            state.replace(&app, Some(link), true).await
        }
        "address" | "remote" | "test" => {
            let mut link = state.link(&app).await?;
            if action == "address" {
                link.address = input["address"]
                    .as_str()
                    .map(str::trim)
                    .filter(|v| valid_address(v))
                    .ok_or("请填写主机名或 IP 和端口。")?
                    .into();
            }
            let (mut wire, _) = transport::open(&link, json!({"type":"control"})).await?;
            let snapshot = tokio::time::timeout(
                Duration::from_secs(10),
                transport::exchange(
                    &mut wire,
                    &json!({"id":Uuid::new_v4(),"command":"workspace_snapshot","args":{}}),
                ),
            )
            .await
            .map_err(|_| transport::offline())??;
            if action == "test" {
                return Ok(snapshot);
            }
            link.active |= action == "remote";
            let reload = link.active;
            state.replace(&app, Some(link), reload).await
        }
        "local" => {
            let mut link = state
                .session
                .lock()
                .unwrap()
                .link
                .clone()
                .ok_or("请先检查配对记录。")?;
            link.active = false;
            state.replace(&app, Some(link), true).await
        }
        _ => Err("未知的工作区操作。".into()),
    }
}

#[tauri::command]
pub async fn workspace_call(
    app: AppHandle,
    webview: Webview,
    state: State<'_, Remote>,
    epoch: Uuid,
    command: String,
    params: Value,
    events: Option<tauri::ipc::JavaScriptChannelId>,
) -> Result<tauri::ipc::Response, SshError> {
    workbench(&webview)?;
    if !state.matches(epoch, true) {
        return Err("工作区已切换，请重新打开。".into());
    }
    let events = events.map(|id| id.channel_on(webview.clone()));
    #[cfg(target_os = "macos")]
    let mut params = params;
    #[cfg(target_os = "macos")]
    if command == "overleaf_ui" && params["operation"]["kind"] == "queueUpload" {
        if let Some(id) = params["operation"]["dropId"].as_str() {
            let paths = app
                .state::<AppState>()
                .file_drop
                .lock()
                .unwrap()
                .take(id, std::time::Instant::now())
                .ok_or("请重新拖入文件。")?;
            params["operation"]["files"] = crate::overleaf::upload_inputs(paths).await?;
            params["operation"]["dropId"] = Value::Null;
            if !state.matches(epoch, true) {
                return Err("工作区已切换。".into());
            }
        }
    }
    let value = if files::is_transfer(&command, &params) {
        files::transfer(&app, &state, epoch, &command, params).await?
    } else {
        let binary = matches!(command.as_str(), "remote_preview" | "room_artifact_preview");
        let overleaf = command == "overleaf_ui";
        #[cfg(target_os = "macos")]
        let export = overleaf && params["operation"]["kind"] == "exportPdf";
        let channel = if binary || overleaf || command == "upload_session_file" {
            format!("{}/files", webview.label())
        } else {
            webview.label().to_owned()
        };
        let value = state
            .invoke(&app, epoch, &channel, command, params, events)
            .await?;
        #[cfg(target_os = "macos")]
        if export {
            let name =
                crate::overleaf::pdf_export::filename(value["name"].as_str().unwrap_or("Overleaf"));
            let bytes = STANDARD
                .decode(value["pdf"].as_str().ok_or("编译结果无效。")?)
                .map_err(|_| "PDF 接收失败。")?;
            let Some(path) = crate::remote_files::download_destination(&app, &name).await? else {
                return Ok(tauri::ipc::Response::new("false".to_owned()));
            };
            if !state.matches(epoch, true) {
                return Err("工作区已切换。".into());
            }
            crate::remote_files::save_download_choice(&app, bytes.as_slice(), path).await?;
            return Ok(tauri::ipc::Response::new("true".to_owned()));
        }
        if binary {
            let bytes = STANDARD
                .decode(value.as_str().ok_or("预览响应无效。")?)
                .map_err(|_| "预览文件不完整。")?;
            return Ok(tauri::ipc::Response::new(bytes));
        }
        value
    };
    Ok(tauri::ipc::Response::new(value.to_string()))
}

pub(crate) fn load_local(app: &AppHandle, directory: &Path) {
    if let Err(error) = app.state::<AppState>().removals.load(&directory) {
        eprintln!("无法迁移旧会话归档 {error}");
    }
    match crate::machine_store::MachineStore::load(directory.join("machines.json")) {
        Ok(store) => *app.state::<AppState>().machine_store.lock().unwrap() = store,
        Err(error) => eprintln!("无法加载机器列表 {error:?}"),
    }
    if let Err(error) = app
        .state::<crate::forwarding::Tunnels>()
        .load(directory.join("port-forwards.json"))
    {
        eprintln!("无法加载端口转发 {error:?}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn addresses_and_client_boundary() {
        for address in [
            "100.90.1.7:46987",
            "my-pc:46987",
            "pc.example.ts.net:443",
            "[fd7a:115c:a1e0::1]:46987",
        ] {
            assert!(valid_address(address));
        }
        for address in [
            "pc:0",
            "0.0.0.0:80",
            "x\n.net:1",
            "pc:65536",
            "https://pc:80",
            "user@pc:42",
            "a..b:99",
        ] {
            assert!(!valid_address(address));
        }
        for command in [
            "terminal_input",
            "machine_store_save",
            "lan_phone_call",
            "vh_account",
            "open_local_directory",
            "machine_store_import",
            "overleaf_ui",
        ] {
            assert!(!client_command(command));
        }
        for command in [
            "workspace_call",
            "workspace_migration",
            "terminal_clipboard_write",
            "web_preview_action",
        ] {
            assert!(client_command(command));
        }
    }

    #[test]
    fn previously_paired_window_cannot_select_or_migrate_a_replacement_host() {
        let remote = Remote::default();
        let mut input = json!({"epoch":remote.epoch()});
        remote.require_epoch(&input).unwrap();
        remote.session.lock().unwrap().epoch = Uuid::new_v4();
        assert!(remote.require_epoch(&input).is_err());
        assert!(remote.require_epoch(&json!({})).is_err());
        input["epoch"] = json!(remote.epoch());
        remote.require_epoch(&input).unwrap();
    }
    #[test]
    fn device_authorization_never_leaves_native_storage() {
        let code = json!({"id":Uuid::new_v4(),"name":"test","role":"owner","key":"x".repeat(43),
            "address":"test.ts.net:123","cert":STANDARD.encode([1;64])});
        let (mut link, _) = invitation(&format!(
            "happiest-ws1.{}",
            URL_SAFE_NO_PAD.encode(code.to_string())
        ))
        .unwrap();
        link.token = Zeroizing::new("must not serialize".into());
        let record = serde_json::to_value(&link).unwrap();
        assert!(record.get("token").is_none());
        assert!(link.display().get("token").is_none());
        assert!(link.display().get("key").is_none());
        assert!(link.display().get("cert").is_none());
        assert!(invitation("happiest-ws1.broken").is_err());
        let state = Remote::default();
        link.active = true;
        let old = Uuid::new_v4();
        *state.session.lock().unwrap() = Session {
            link: Some(link),
            epoch: old,
            damaged: false,
        };
        assert!(state.matches(old, true));
        state.session.lock().unwrap().epoch = Uuid::new_v4();
        assert!(!state.matches(old, true));
        state.session.lock().unwrap().damaged = true;
        assert!(state.active());
    }
}
