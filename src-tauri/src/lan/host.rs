use std::{
    collections::{HashMap, HashSet},
    net::{IpAddr, Ipv4Addr},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::{
    net::{TcpListener, TcpStream},
    sync::{watch, Semaphore},
    time::timeout,
};
use tokio_rustls::{
    rustls::{
        self,
        pki_types::{CertificateDer, PrivatePkcs8KeyDer},
    },
    TlsAcceptor,
};

use super::{
    load,
    protocol::{
        self, is_lan, AndroidDevice, Envelope, MacTerminalAction, PairCode, Reply, Request, HANDSHAKE_TIMEOUT,
        PORT, SERVER_NAME,
    },
    save, storage,
    update_host::{DeviceStatus, Devices},
    workspace::{LocalMac, Metadata, Published, SessionDetails},
    LanState,
};
use crate::{session_removal::SessionRecord, AppState, SshError};

const HOST_RECORD: &str = "lan-host.json";
/// Connections from an address are dropped for a while after this many failed pairings or tokens.
const FAILURE_LIMIT: u32 = 8;
const FAILURE_WINDOW: Duration = Duration::from_secs(600);
const WORKSPACE_RECORD: &str = "lan-workspace.json";
const OFFER_SECONDS: u64 = 120;

#[derive(Deserialize, Serialize)]
struct Identity {
    certificate: String,
    private_key: Vec<u8>,
    devices: HashSet<uuid::Uuid>,
    #[serde(default)]
    terminal_devices: HashSet<uuid::Uuid>,
    #[serde(default)]
    public_access: bool,
    #[serde(default)]
    paused: bool,
    #[serde(default)]
    device_records: HashMap<uuid::Uuid, PairedDevice>,
}

#[derive(Clone, Deserialize, Serialize)]
struct PairedDevice {
    id: uuid::Uuid,
    info: Option<AndroidDevice>,
}

impl Default for PairedDevice {
    fn default() -> Self {
        Self { id: uuid::Uuid::new_v4(), info: None }
    }
}

impl Identity {
    fn generate() -> Result<Self, SshError> {
        let pair = rcgen::generate_simple_self_signed(vec![SERVER_NAME.to_owned()])
            .map_err(|_| "无法为 Mac 生成配对证书。")?;
        Ok(Self {
            certificate: URL_SAFE_NO_PAD.encode(pair.cert.der()),
            private_key: pair.signing_key.serialize_der(),
            devices: HashSet::new(),
            terminal_devices: HashSet::new(),
            public_access: false,
            paused: false,
            device_records: HashMap::new(),
        })
    }

    fn load(path: &Path) -> Result<Option<Self>, SshError> {
        let Some(mut identity) = load::<Self>(path) else { return Ok(None) };
        if identity.devices.iter().any(|token| !identity.device_records.contains_key(token)) {
            for token in &identity.devices {
                identity.device_records.entry(*token).or_default();
            }
            save(path, &identity)?;
        }
        Ok(Some(identity))
    }

    fn pause(&mut self, path: &Path) -> Result<(), SshError> {
        if self.paused {
            return Ok(());
        }
        self.paused = true;
        if let Err(error) = save(path, self) {
            self.paused = false;
            return Err(error);
        }
        Ok(())
    }

    fn status(&self, active: bool, mut clients: Vec<DeviceStatus>) -> HostStatus {
        let reported: HashSet<_> = clients.iter().map(|device| device.id).collect();
        clients.extend(self.devices.iter().filter_map(|token| {
            let device = self.device_records.get(token)?;
            (!reported.contains(&device.id)).then(|| DeviceStatus::offline(device.id, device.info.as_ref()))
        }));
        DeviceStatus::sort(&mut clients);
        HostStatus { active, devices: self.devices.len(), clients, public_access: self.public_access }
    }

    fn revoke(&mut self, path: &Path, id: uuid::Uuid) -> Result<uuid::Uuid, SshError> {
        let token = self.device_records.iter().find_map(|(token, record)|
            (record.id == id && self.devices.contains(token)).then_some(*token)
        ).ok_or("找不到此配对设备。")?;
        let record = self.device_records.remove(&token).expect("record resolved above");
        self.devices.remove(&token);
        let terminal = self.terminal_devices.remove(&token);
        if let Err(error) = save(path, self) {
            self.device_records.insert(token, record);
            self.devices.insert(token);
            if terminal {
                self.terminal_devices.insert(token);
            }
            return Err(error);
        }
        Ok(token)
    }

    fn acceptor(&self) -> Result<TlsAcceptor, SshError> {
        let cert = URL_SAFE_NO_PAD
            .decode(&self.certificate)
            .map_err(|_| "Mac 配对证书无效。")?;
        let config = rustls::ServerConfig::builder_with_provider(Arc::new(
            rustls::crypto::ring::default_provider(),
        ))
        .with_safe_default_protocol_versions()
        .map_err(|_| "无法初始化 Mac 加密连接。")?
        .with_no_client_auth()
        .with_single_cert(
            vec![CertificateDer::from(cert)],
            PrivatePkcs8KeyDer::from(self.private_key.clone()).into(),
        )
        .map_err(|_| "Mac 配对证书无效。")?;
        Ok(TlsAcceptor::from(Arc::new(config)))
    }
}

pub struct Host {
    shared: Arc<HostShared>,
    stop: watch::Sender<bool>,
}

struct HostShared {
    app: Option<AppHandle>,
    path: PathBuf,
    authorization: Mutex<Authorization>,
    workspace_path: PathBuf,
    published: Arc<Mutex<Published>>,
    removals: Arc<crate::session_removal::Removals>,
    machines: Arc<Mutex<HashMap<String, crate::ssh::Machine>>>,
    devices: Devices,
    terminal_slots: Semaphore,
    guard: Guard,
}

#[derive(Default)]
struct Guard {
    failures: Mutex<HashMap<IpAddr, (u32, Instant)>>,
    seen: Mutex<HashMap<uuid::Uuid, (Instant, IpAddr)>>,
}

impl Guard {
    fn blocked(&self, address: IpAddr) -> bool {
        let mut failures = self.failures.lock().unwrap();
        match failures.get(&address) {
            Some((_, since)) if since.elapsed() > FAILURE_WINDOW => {
                failures.remove(&address);
                false
            }
            Some((count, _)) => *count >= FAILURE_LIMIT,
            None => false,
        }
    }

    fn fail(&self, address: IpAddr) {
        let mut failures = self.failures.lock().unwrap();
        if failures.len() >= 4096 {
            failures.retain(|_, (_, since)| since.elapsed() <= FAILURE_WINDOW);
        }
        let entry = failures.entry(address).or_insert((0, Instant::now()));
        if entry.1.elapsed() > FAILURE_WINDOW {
            *entry = (0, Instant::now());
        }
        entry.0 += 1;
    }

    fn touch(&self, token: uuid::Uuid, address: IpAddr) {
        self.seen.lock().unwrap().insert(token, (Instant::now(), address));
    }
}

struct Authorization {
    identity: Identity,
    offer: Option<(uuid::Uuid, Instant)>,
    stopped: bool,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostStatus {
    active: bool,
    devices: usize,
    clients: Vec<DeviceStatus>,
    public_access: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Offer {
    code: String,
    expires_in: u64,
    devices: usize,
}

fn addresses(allow_public: bool) -> Result<Vec<Ipv4Addr>, SshError> {
    let mut adapters = if_addrs::get_if_addrs().map_err(|_| "无法读取 Mac 的局域网地址。")?;
    adapters.sort_by_key(|adapter| if adapter.name.starts_with("en") { 0 } else { 1 });
    let mut seen = HashSet::new();
    let addresses: Vec<_> = adapters
        .into_iter()
        .filter_map(|adapter| match adapter.ip() {
            IpAddr::V4(address) if is_lan(address) && seen.insert(address) => Some(address),
            _ => None,
        })
        .take(4)
        .collect();
    if addresses.is_empty() && !allow_public {
        return Err("Mac 尚未连接到有 IPv4 地址的局域网。".into());
    }
    Ok(addresses)
}

impl Host {
    async fn start(path: PathBuf, identity: Identity, app: &AppHandle) -> Result<Self, SshError> {
        let acceptor = identity.acceptor()?;
        let listener = TcpListener::bind((Ipv4Addr::UNSPECIFIED, PORT))
            .await
            .map_err(|error| format!("无法开启局域网同步：{error}"))?;
        save(&path, &identity)?;
        let shared = Arc::new(HostShared {
            app: Some(app.clone()),
            path,
            authorization: Mutex::new(Authorization {
                identity,
                offer: None,
                stopped: false,
            }),
            workspace_path: storage(app, WORKSPACE_RECORD)?,
            published: app.state::<LanState>().published.clone(),
            removals: app.state::<AppState>().removals.clone(),
            machines: app.state::<AppState>().machines.clone(),
            devices: Devices::default(),
            terminal_slots: Semaphore::new(12),
            guard: Guard::default(),
        });
        let (stop, stopped) = watch::channel(false);
        tokio::spawn(serve(listener, acceptor, shared.clone(), stopped));
        Ok(Self { shared, stop })
    }

    fn offer(&self, addresses: Vec<Ipv4Addr>, public_access: bool) -> Result<Offer, SshError> {
        let mut auth = self.shared.authorization.lock().unwrap();
        if auth.identity.public_access != public_access {
            let previous = auth.identity.public_access;
            auth.identity.public_access = public_access;
            if let Err(error) = save(&self.shared.path, &auth.identity) {
                auth.identity.public_access = previous;
                return Err(error);
            }
        }
        let key = uuid::Uuid::new_v4();
        auth.offer = Some((key, Instant::now() + Duration::from_secs(OFFER_SECONDS)));
        let code = PairCode {
            addresses,
            port: PORT,
            certificate: auth.identity.certificate.clone(),
            key,
            public_access,
        }
        .encode()?;
        Ok(Offer {
            code,
            expires_in: OFFER_SECONDS,
            devices: auth.identity.devices.len(),
        })
    }

    pub fn devices(&self) -> &Devices {
        &self.shared.devices
    }
}

// Suspend the local relay without changing its saved pairing or pause bit.
pub(crate) async fn suspend_for_workspace(app: &AppHandle) {
    let state = app.state::<LanState>();
    let mut current = state.host.lock().await;
    if let Some(host) = current.take() {
        host.shared.authorization.lock().unwrap().stopped = true;
        let _ = host.stop.send(true);
    }
}

pub async fn restore_host(app: AppHandle) {
    let Ok(path) = storage(&app, HOST_RECORD) else {
        return;
    };
    let state = app.state::<LanState>();
    let mut host = state.host.lock().await;
    if app.state::<crate::remote_workspace::Remote>().active() { return; }
    let Ok(Some(identity)) = Identity::load(&path) else { return };
    if identity.paused {
        return;
    }
    if host.is_none() {
        *host = Host::start(path, identity, &app).await.ok();
    }
}

#[tauri::command]
pub async fn lan_host_offer(
    app: AppHandle,
    state: State<'_, LanState>,
    allow_public: Option<bool>,
) -> Result<Offer, SshError> {
    let allow_public = allow_public.unwrap_or(false);
    let addresses = addresses(allow_public)?;
    let mut host = state.host.lock().await;
    if host.is_none() {
        let path = storage(&app, HOST_RECORD)?;
        let mut identity = Identity::load(&path)?.map(Ok).unwrap_or_else(Identity::generate)?;
        identity.paused = false;
        *host = Some(Host::start(path, identity, &app).await?);
    }
    host.as_ref()
        .expect("started host")
        .offer(addresses, allow_public)
}

#[tauri::command]
pub async fn lan_host_status(app: AppHandle, state: State<'_, LanState>) -> Result<HostStatus, SshError> {
    let host = state.host.lock().await;
    if let Some(host) = host.as_ref() {
        let auth = host.shared.authorization.lock().unwrap();
        let clients = host.devices().status(&host.shared.guard.seen.lock().unwrap());
        return Ok(auth.identity.status(true, clients));
    }
    let path = storage(&app, HOST_RECORD)?;
    Ok(Identity::load(&path)?.map(|identity| identity.status(false, Vec::new())).unwrap_or_default())
}

/// Revokes one paired phone without stopping sync for the others.
#[tauri::command]
pub async fn lan_host_revoke(app: AppHandle, state: State<'_, LanState>, id: uuid::Uuid) -> Result<(), SshError> {
    let host = state.host.lock().await;
    if let Some(host) = host.as_ref() {
        let mut auth = host.shared.authorization.lock().unwrap();
        let token = auth.identity.revoke(&host.shared.path, id)?;
        host.devices().forget(token);
        host.shared.guard.seen.lock().unwrap().remove(&token);
    } else {
        let path = storage(&app, HOST_RECORD)?;
        let mut identity = Identity::load(&path)?.ok_or("找不到此配对设备。")?;
        identity.revoke(&path, id)?;
    }
    Ok(())
}

pub(crate) fn reload_workspace(app: &AppHandle) {
    *app.state::<LanState>().published.lock().unwrap() = Published::default();
    load_workspace(app);
}

pub fn load_workspace(app: &AppHandle) {
    if let Ok(path) = storage(app, WORKSPACE_RECORD) {
        if let Some(saved) = load(&path) {
            app.state::<LanState>().published.lock().unwrap().metadata = saved;
        }
    }
}

#[tauri::command]
pub fn lan_host_publish(
    app: AppHandle,
    state: State<'_, LanState>,
    mut workspace: Metadata,
    details: HashMap<String, SessionDetails>,
    mac: Option<LocalMac>,
    session_catalog: Option<HashMap<String, Vec<SessionRecord>>>,
) -> Result<(), SshError> {
    let path = storage(&app, WORKSPACE_RECORD)?;
    let mut published = state.published.lock().unwrap();
    workspace.session_removals.extend(app.state::<AppState>().removals.keys());
    published.merge(&path, workspace)?;
    published.details = details;
    if let Some(mac) = mac {
        published.mac = Some(mac);
    }
    if let Some(catalog) = session_catalog {
        published.update_session_catalog(catalog);
    }
    published.prune_removed();
    Ok(())
}

#[tauri::command]
pub fn lan_host_publish_spaces(
    app: AppHandle, state: State<'_, LanState>, mut spaces: super::workspace::SharedSpaces,
) -> Result<(), SshError> {
    spaces.active = None;
    if !spaces.valid() { return Err("空间或 Tied 设置包含无效同步记录。".into()); }
    let path = storage(&app, WORKSPACE_RECORD)?;
    let changed = state.published.lock().unwrap().merge(&path, Metadata {
        spaces: Some(spaces), session_removals: app.state::<AppState>().removals.keys(), ..Metadata::default()
    })?;
    if changed { let _ = app.emit("lan-workspace-updated", ()); }
    Ok(())
}

#[tauri::command]
pub fn lan_host_workspace(
    app: AppHandle,
    state: State<'_, LanState>,
    sessions: State<'_, AppState>,
) -> Result<Metadata, SshError> {
    let path = storage(&app, WORKSPACE_RECORD)?;
    let mut published = state.published.lock().unwrap();
    published.merge(&path, Metadata {
        session_removals: sessions.removals.keys(),
        ..Metadata::default()
    })?;
    Ok(published.metadata.clone())
}

#[tauri::command]
pub async fn lan_host_stop(app: AppHandle, state: State<'_, LanState>) -> Result<(), SshError> {
    let mut host = state.host.lock().await;
    let path = storage(&app, HOST_RECORD)?;
    if let Some(current) = host.as_ref() {
        let mut auth = current.shared.authorization.lock().unwrap();
        auth.identity.pause(&path)?;
        auth.stopped = true;
        let _ = current.stop.send(true);
    } else if let Some(mut identity) = Identity::load(&path)? {
        identity.pause(&path)?;
    }
    host.take();
    Ok(())
}

async fn serve(
    listener: TcpListener,
    acceptor: TlsAcceptor,
    shared: Arc<HostShared>,
    mut stopped: watch::Receiver<bool>,
) {
    let limit = Arc::new(Semaphore::new(24));
    loop {
        let socket = tokio::select! {
            _ = stopped.changed() => break,
            accepted = listener.accept() => match accepted { Ok(value) => value, Err(_) => break },
        };
        let (stream, peer) = socket;
        if shared.guard.blocked(peer.ip()) {
            continue;
        }
        if !matches!(peer.ip(), IpAddr::V4(address) if is_lan(address) || cfg!(test) && address.is_loopback()
            || shared.authorization.lock().unwrap().identity.public_access)
        {
            continue;
        }
        let Ok(permit) = limit.clone().try_acquire_owned() else {
            continue;
        };
        let (acceptor, shared, mut stop) = (acceptor.clone(), shared.clone(), stopped.clone());
        tokio::spawn(async move {
            let _permit = permit;
            tokio::select! {
                biased;
                _ = stop.wait_for(|stopped| *stopped) => {}
                _ = handle(stream, acceptor, shared, peer.ip()) => {}
            }
        });
    }
}

impl HostShared {
    fn artifact_machine(&self, session: &str, file: &super::RoomArtifact) -> Result<crate::ssh::Machine, SshError> {
        let machine_id = {
            let published = self.published.lock().unwrap();
            let spaces = published.metadata.spaces.as_ref().ok_or("Mac 尚未载入 Tied 组。")?;
            let anchor = spaces.ties.iter().find(|group| group.id == file.group)
                .and_then(|group| group.members.first()).and_then(|member| spaces.assignments.get(&member.key))
                .ok_or("未找到 Tied 组所在的机器。")?;
            if anchor.session.id != session || session != file.anchor || anchor.session.machine_id != file.machine_id {
                return Err("Tied 组已变更，请同步后重试。".into());
            }
            anchor.session.machine_id.clone()
        };
        crate::machine_for(&self.machines, &machine_id)
    }

    async fn tied_settings(&self, group: &str, operation: &str, mut payload: serde_json::Value) -> Reply {
        if !matches!(operation, "coord_archive_view" | "read" | "ensure" | "setup" | "disable" | "hosts_save" | "hosts_probe" |
            "hosts_discover" | "hosts_registered" | "hosts_trust" | "memory_refresh" | "memory_save" | "memory_undo" | "coordinate" | "council_ui")
            && !crate::tied_room::PHONE_OPERATIONS.contains(&operation) {
            return Err("无效的 Tied 设置操作。".into());
        }
        let machine_id = {
            let published = self.published.lock().unwrap();
            let spaces = published.metadata.spaces.as_ref().ok_or("Mac 尚未载入 Tied 组。")?;
            let saved = spaces.ties.iter().find(|entry| entry.id == group).ok_or("Tied 组尚未同步到 Mac。")?;
            let anchor = spaces.assignments.get(&saved.members.first().ok_or("Tied 组无成员。")?.key)
                .ok_or("未找到 Tied 组所在的机器。")?;
            if matches!(operation, "setup" | "ensure") {
                let members = payload["members"].as_object().ok_or("缺少 Tied 成员。")?;
                if !members.keys().all(|id| spaces.assignments.values().any(|assignment|
                    assignment.space == anchor.space && assignment.session.machine_id == anchor.session.machine_id &&
                    assignment.session.id == *id)) {
                    return Err("先同步新增成员的会话，再保存 Tied 设置。".into());
                }
            }
            let id = &anchor.session.machine_id;
            let profiles = serde_json::to_value(&published.metadata.profiles).unwrap_or_default();
            crate::machine_groups::augment_tied_read(profiles.as_array().map_or(&[], Vec::as_slice), id, operation, &mut payload);
            anchor.session.machine_id.clone()
        };
        if operation == "coord_archive_view" {
            return Ok(crate::ssh::coord_archive::view(uuid::Uuid::parse_str(group).map_err(|_|"无效的 Tied 组。")?, &payload)?);
        }
        if let Some(fields) = payload.as_object_mut() { fields.remove("observed"); }
        crate::machine_for(&self.machines, &machine_id)?.tied_exchange(group, operation, payload).await
    }

    async fn bridge_action(&self, group: &str, operation: &str, payload: serde_json::Value) -> Reply {
        if !matches!(operation, "bridge_ack" | "bridge_relay" | "bridge_reject" | "bridge_release" | "bridge_finish") {
            return Err("无效的跨组审批操作。".into());
        }
        let (machine_id, delivery) = {
            let published = self.published.lock().unwrap();
            let spaces = published.metadata.spaces.as_ref().ok_or("Mac 尚未载入 Tied 组。")?;
            let source = spaces.ties.iter().find(|item| item.id == group).ok_or("发送组已移除。")?;
            let request = published.tied_bridges["pending"][group].as_array()
                .and_then(|inbox| inbox.iter().find(|item| item["id"] == payload["id"]))
                .ok_or("此任务已不在跨组收件箱。")?;
            let mut delivery = None;
            if matches!(operation, "bridge_ack" | "bridge_relay" | "bridge_finish") {
                if operation == "bridge_relay" && (request["bridge"]["targetKey"] != payload["targetKey"]
                    || request["bridge"]["targetGroup"] != payload["targetGroup"] || request["sender"] != payload["sender"]) {
                    return Err("中转请求已变更。".into());
                }
                let dest = request["bridge"]["targetGroup"].as_str().and_then(|id| spaces.ties.iter().find(|item| item.id == id))
                    .ok_or("目标组已移除。")?;
                if !source.external.as_ref().is_some_and(|external| external.targets.contains(&dest.id))
                    || !dest.external.as_ref().is_some_and(|external| request["bridge"]["targetKey"] == external.liaison
                        && request["bridge"]["targetName"] == external.name
                        && spaces.ties.iter().filter(|group| group.external.as_ref().is_some_and(|data|
                            data.name.to_lowercase() == external.name.to_lowercase())).count() == 1
                        && dest.members.iter().any(|member| member.key == external.liaison)) {
                    return Err("桥接或对接人已变更。".into());
                }
                if operation == "bridge_finish" {
                    if let Some(key) = request["bridge"]["targetKey"].as_str() {
                        if let Some(assignment) = spaces.assignments.get(key) {
                            delivery = Some((dest.id.clone(), assignment.session.machine_id.clone(),
                                json!({"id": payload["id"], "liaison": assignment.session.id, "chain": request["bridge"]["chain"]})));
                        }
                    }
                }
            }
            (spaces.assignments.get(&source.members.first().ok_or("发送组无成员。")?.key)
                .ok_or("未找到发送组所在的机器。")?.session.machine_id.clone(), delivery)
        };
        let machine = crate::machine_for(&self.machines, &machine_id)?;
        if operation == "bridge_relay" {
            return machine.relay_tied(group, payload, &self.machines, &machine_id).await;
        }
        let result = machine.tied_exchange(group, operation, payload).await?;
        if let Some((group, machine, event)) = delivery {
            if let Ok(target) = crate::machine_for(&self.machines, &machine) {
                let _ = target.tied_exchange(&group, "bridge_receive", event).await;
            }
        }
        Ok(result)
    }

    fn todo_writer(&self, expected: &str) -> Result<(crate::ssh::Machine, String), SshError> {
        let [machine, session] = {
            let published = self.published.lock().unwrap();
            let current = published.todos.borrow();
            let writer = current.as_ref().filter(|board| board.enabled && board.accepts_instructions)
                .and_then(|board| board.writer_key.as_deref()).ok_or("Mac 上的 Todos 尚未配置写入会话。")?;
            if expected != writer {
                return Err("Mac 上的 Todos 写入会话已更换，请同步后重试。".into());
            }
            crate::session_removal::parse_key(writer).ok_or("无效的 Todos 写入会话。")?
        };
        if self.removals.contains(&machine, &session) {
            return Err("Todos 写入会话已移除。".into());
        }
        Ok((crate::machine_for(&self.machines, &machine)?, session))
    }

    fn allowed(&self, token: Option<uuid::Uuid>) -> bool {
        let auth = self.authorization.lock().unwrap();
        !auth.stopped && token.is_some_and(|token| auth.identity.devices.contains(&token))
    }

    fn enroll(&self, key: uuid::Uuid, previous: Option<uuid::Uuid>) -> Reply {
        let mut auth = self.authorization.lock().unwrap();
        if auth.stopped
            || !auth
                .offer
                .is_some_and(|(expected, expiry)| expected == key && expiry > Instant::now())
        {
            return Err("配对码已使用或过期，请在 Mac 上重新生成。".into());
        }
        if let Some(token) = previous.filter(|token| auth.identity.devices.contains(token)) {
            if auth.identity.terminal_devices.insert(token) {
                if let Err(error) = save(&self.path, &auth.identity) {
                    auth.identity.terminal_devices.remove(&token);
                    return Err(error);
                }
            }
            auth.offer = None;
            return Ok(json!(token));
        }
        if auth.identity.devices.len() >= 12 {
            return Err("已达到配对设备上限。请先在 Mac 上取消配对一台设备。".into());
        }
        let token = uuid::Uuid::new_v4();
        auth.identity.devices.insert(token);
        auth.identity.terminal_devices.insert(token);
        auth.identity.device_records.insert(token, PairedDevice::default());
        if let Err(error) = save(&self.path, &auth.identity) {
            auth.identity.devices.remove(&token);
            auth.identity.terminal_devices.remove(&token);
            auth.identity.device_records.remove(&token);
            return Err(error);
        }
        auth.offer = None;
        Ok(json!(token))
    }

    fn report(&self, token: uuid::Uuid, info: AndroidDevice, ready: Option<uuid::Uuid>) -> Reply {
        let info = Devices::clean_info(info)?;
        let mut auth = self.authorization.lock().unwrap();
        if auth.stopped || !auth.identity.devices.contains(&token) {
            return Err("配对已失效，请重新扫描 Mac 二维码。".into());
        }
        let records = &mut auth.identity.device_records;
        let previous = records.get(&token).cloned();
        let record = records.entry(token).or_default();
        if record.info.as_ref().is_some_and(|previous| previous.package != info.package) {
            return Err("此配对的应用版本类型已改变，请重新配对。".into());
        }
        let id = record.id;
        if record.info.as_ref() != Some(&info) {
            record.info = Some(info.clone());
            if let Err(error) = save(&self.path, &auth.identity) {
                if let Some(previous) = previous {
                    auth.identity.device_records.insert(token, previous);
                } else {
                    auth.identity.device_records.remove(&token);
                }
                return Err(error);
            }
        }
        self.devices.report(token, id, info, ready)
    }

    fn dispatch(&self, request: Request, terminal_allowed: bool) -> Reply {
        match request {
            Request::Workspace | Request::SyncWorkspace { .. } => {
                let mut published = self.published.lock().unwrap();
                let mut workspace = match request {
                    Request::SyncWorkspace { workspace } => workspace,
                    _ => Metadata::default(),
                };
                // The host records local removals only after an authorized terminal action.
                workspace.session_removals.retain(|key| {
                    crate::session_removal::parse_key(key).is_some_and(|[machine, _]| machine != "local")
                });
                workspace.session_removals.extend(self.removals.keys());
                let changed = published.merge(&self.workspace_path, workspace)?;
                let snapshot = published.snapshot(terminal_allowed);
                drop(published);
                if changed {
                    if let Some(app) = &self.app { let _ = app.emit("lan-workspace-updated", ()); }
                }
                Ok(snapshot)
            }
            _ => Err("局域网同步只支持机器和会话记录。".into()),
        }
    }
}

async fn handle(
    socket: TcpStream,
    acceptor: TlsAcceptor,
    shared: Arc<HostShared>,
    address: IpAddr,
) -> std::io::Result<()> {
    socket.set_nodelay(true)?;
    let stream = timeout(HANDSHAKE_TIMEOUT, acceptor.accept(socket)).await??;
    let mut stream = protocol::frame(stream, true);
    let Envelope { token, request } =
        timeout(HANDSHAKE_TIMEOUT, protocol::receive(&mut stream)).await??;
    if let Request::Pair { key } = request {
        let reply = shared.enroll(key, token);
        match &reply {
            Ok(value) => {
                if let Some(token) = value.as_str().and_then(|id| uuid::Uuid::parse_str(id).ok()) {
                    shared.guard.touch(token, address);
                }
            }
            Err(_) => shared.guard.fail(address),
        }
        return protocol::send(&mut stream, &reply).await;
    }
    let Some(token) = token.filter(|token| shared.allowed(Some(*token))) else {
        shared.guard.fail(address);
        return protocol::send(
            &mut stream,
            &Reply::Err("配对已失效，请重新扫描 Mac 二维码。".into()),
        )
        .await;
    };
    shared.guard.touch(token, address);
    let terminal_allowed = shared
        .authorization
        .lock()
        .unwrap()
        .identity
        .terminal_devices
        .contains(&token);
    match request {
        Request::AndroidReport { device, ready } => {
            protocol::send(&mut stream, &shared.report(token, device, ready)).await
        }
        Request::AndroidDownload { id } => shared.devices.download(&mut stream, token, id).await,
        Request::MacTerminal { .. } | Request::MacFiles { .. } | Request::MacTodos { .. }
            | Request::WatchMacTodos | Request::WatchSharedTodos | Request::SendSharedTodo { .. }
            | Request::ReadExperiments | Request::ReadTiedBridges | Request::TiedBridgeAction { .. } | Request::TiedSettings { .. } if !terminal_allowed => {
            protocol::send(
                &mut stream,
                &Reply::Err("请重新扫描 Mac 二维码，授权访问本机终端。".into()),
            )
            .await
        }
        Request::MacTerminal {
            action:
                MacTerminalAction::Attach {
                    session_id,
                    cols,
                    rows,
                    read_only,
                },
        } => {
            let Ok(_permit) = shared.terminal_slots.try_acquire() else {
                return protocol::send(&mut stream, &Reply::Err("Mac 上的终端连接数已满。".into()))
                    .await;
            };
            super::terminal::serve(&mut stream, &session_id, cols, rows, read_only).await
        }
        Request::MacTerminal { action } => {
            let reply = super::terminal::action(action, &shared.removals).await;
            stream
                .codec_mut()
                .set_max_frame_length(protocol::LARGE_FRAME);
            protocol::send(&mut stream, &reply).await
        }
        Request::MacFiles { session_id, action } => {
            stream.codec_mut().set_max_frame_length(protocol::LARGE_FRAME);
            let machine = match &action {
                protocol::MacFileAction::RoomPreview { request } | protocol::MacFileAction::RoomDownload { request } => match shared.artifact_machine(&session_id, request) {
                    Ok(machine) => Some(machine),
                    Err(error) => return protocol::send(&mut stream, &Reply::Err(error)).await,
                },
                _ => None,
            };
            super::terminal::serve_files(&mut stream, &session_id, action, machine).await
        }
        Request::ReadExperiments => {
            stream.codec_mut().set_max_frame_length(protocol::LARGE_FRAME);
            protocol::send(&mut stream, &Reply::Ok(crate::experiments::shared())).await
        }
        Request::MacTodos { action } => {
            let reply = if let crate::todos::Action::Draft { writer_key, .. } = &action {
                match shared.todo_writer(writer_key) {
                    Ok((machine, _)) => machine.todos_action(action).await,
                    Err(error) => Err(error),
                }
            } else {
                crate::ssh::Machine::local().todos_action(action).await
            };
            protocol::send(&mut stream, &reply).await
        }
        Request::WatchMacTodos => {
            let Ok(_permit) = shared.terminal_slots.try_acquire() else {
                return protocol::send(&mut stream, &Reply::Err("Mac 的连接数已满。".into())).await;
            };
            super::todos::serve(&mut stream, || shared.allowed(Some(token))).await
        }
        Request::WatchSharedTodos => {
            let Ok(_permit) = shared.terminal_slots.try_acquire() else {
                return protocol::send(&mut stream, &Reply::Err("Mac 的连接数已满。".into())).await;
            };
            let board = shared.published.lock().unwrap().todos.subscribe();
            super::todos::serve_shared(&mut stream, board, || shared.allowed(Some(token))).await
        }
        Request::SendSharedTodo { writer_key, today, instruction } => {
            let reply = match shared.todo_writer(&writer_key) {
                Ok((machine, session_id)) => machine.todos_action(crate::todos::Action::RequestUpdate {
                    session_id, today: Some(today), instruction,
                }).await,
                Err(error) => Err(error),
            };
            protocol::send(&mut stream, &reply).await
        }
        Request::ReadTiedBridges => {
            let board = shared.published.lock().unwrap().tied_bridges.clone();
            stream.codec_mut().set_max_frame_length(protocol::LARGE_FRAME);
            protocol::send(&mut stream, &Reply::Ok(board)).await
        }
        Request::TiedBridgeAction { group, operation, payload } => {
            let reply = shared.bridge_action(&group, &operation, payload).await;
            protocol::send(&mut stream, &reply).await
        }
        Request::TiedSettings { group, operation, payload } => {
            let reply = if operation == "room_upload" {
                stream.codec_mut().set_max_frame_length(protocol::ROOM_UPLOAD_FRAME);
                protocol::send(&mut stream, &Reply::Ok(json!({"ready": true}))).await?;
                let post: serde_json::Value = timeout(Duration::from_secs(30), protocol::receive(&mut stream)).await??;
                if post.get("attachments").is_none() {
                    Err("缺少附件。".into())
                } else {
                    shared.tied_settings(&group, "room_user", post).await
                }
            } else {
                shared.tied_settings(&group, &operation, payload).await
            };
            stream.codec_mut().set_max_frame_length(protocol::LARGE_FRAME);
            protocol::send(&mut stream, &reply).await
        }
        request => {
            let reply = shared.dispatch(request, terminal_allowed).map(|mut value| {
                if let Some(mac) = value.get_mut("mac").filter(|mac| mac.is_object()) {
                    mac["terminalAccess"] = serde_json::Value::Bool(terminal_allowed);
                }
                value
            });
            stream
                .codec_mut()
                .set_max_frame_length(protocol::LARGE_FRAME);
            protocol::send(&mut stream, &reply).await
        }
    }
}

pub(crate) type HostStream = tokio_util::codec::Framed<
    tokio_rustls::server::TlsStream<TcpStream>,
    tokio_util::codec::LengthDelimitedCodec,
>;

#[cfg(test)]
#[path = "room_preview_tests.rs"]
mod room_preview_tests;
#[cfg(test)]
#[path = "weak_network_relay_bench.rs"]
mod weak_network_relay_bench;

#[cfg(test)]
mod tests {
    #[test]
    fn revoking_a_pairing_while_sync_is_off_persists() {
        use super::*;

        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join(HOST_RECORD);
        let removed = uuid::Uuid::new_v4();
        let kept = uuid::Uuid::new_v4();
        let mut identity = Identity::generate().unwrap();
        identity.devices.extend([removed, kept]);
        identity.terminal_devices.extend([removed, kept]);
        // An older record has pairing tokens but no public device IDs.
        save(&path, &identity).unwrap();
        let mut identity = Identity::load(&path).unwrap().unwrap();
        let id = identity.device_records[&removed].id;
        assert_ne!(id, removed);
        identity.device_records.get_mut(&kept).unwrap().info = Some(AndroidDevice {
            model: "Tablet".into(), manufacturer: "Example".into(),
            package: "dev.happiest.prototype".into(), version: "0.2.8".into(), version_code: 2008,
        });
        identity.pause(&path).unwrap();

        let mut paused = Identity::load(&path).unwrap().unwrap();
        assert!(paused.paused);
        let rows = serde_json::to_value(paused.status(false, Vec::new())).unwrap();
        assert_eq!(rows["devices"], 2);
        assert!(rows["clients"].as_array().unwrap().iter().all(|row| row["online"] == false));
        assert!(rows["clients"].as_array().unwrap().iter().any(|row| row["model"] == "Tablet"));
        assert_eq!(paused.revoke(&path, id).unwrap(), removed);

        let after = Identity::load(&path).unwrap().unwrap();
        assert!(after.paused);
        assert_eq!(after.devices, HashSet::from([kept]));
        assert_eq!(after.terminal_devices, HashSet::from([kept]));
        assert_eq!(after.status(false, Vec::new()).clients.len(), 1);
    }

    use super::*;
    use futures_util::StreamExt;

    #[tokio::test]
    #[ignore = "provide an Android build with HAPPIEST_TEST_APK"]
    async fn offers_the_signed_apk_only_to_the_selected_device() {
        use crate::lan::{
            protocol::{AndroidDevice, AndroidUpdate},
            update_host::stage_file,
        };
        use sha2::{Digest, Sha256};
        let apk = std::path::PathBuf::from(std::env::var_os("HAPPIEST_TEST_APK").unwrap());
        let folder = tempfile::tempdir().unwrap();
        let mut identity = Identity::generate().unwrap();
        let target = uuid::Uuid::new_v4();
        let other = uuid::Uuid::new_v4();
        identity.devices.extend([target, other]);
        let cert = identity.certificate.clone();
        let acceptor = identity.acceptor().unwrap();
        let shared = Arc::new(HostShared {
            app: None,
            path: folder.path().join("host.json"),
            removals: Default::default(),
            machines: Default::default(),
            authorization: Mutex::new(Authorization {
                identity,
                offer: None,
                stopped: false,
            }),
            workspace_path: folder.path().join("workspace.json"),
            published: Default::default(),
            devices: Devices::default(),
            terminal_slots: Semaphore::new(12),
            guard: Guard::default(),
        });
        let socket = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let port = socket.local_addr().unwrap().port();
        let (stop, stopped) = watch::channel(false);
        let runner = tokio::spawn(serve(socket, acceptor, shared.clone(), stopped));
        let open = |token, request| {
            let cert = cert.clone();
            async move {
                protocol::open(
                    &[Ipv4Addr::LOCALHOST],
                    port,
                    &cert,
                    Envelope { token, request },
                )
                .await
            }
        };
        let mut device = AndroidDevice {
            model: "Pixel 7".into(),
            manufacturer: "Google".into(),
            package: "dev.happiest.prototype".into(),
            version: "0.0.1".into(),
            version_code: 1,
        };
        let report = |device, ready| Request::AndroidReport { device, ready };
        let (_, response) = open(Some(target), report(device.clone(), None))
            .await
            .unwrap();
        assert!(response.is_null());
        let mut hd = device.clone();
        hd.package.push_str(".hd");
        open(Some(other), report(hd, None)).await.unwrap();
        let statuses = serde_json::to_value(shared.devices.status(&Default::default())).unwrap();
        let statuses = statuses.as_array().unwrap();
        let public_id = |variant| {
            serde_json::from_value(
                statuses
                    .iter()
                    .find(|row| row["variant"] == variant)
                    .unwrap()["id"]
                    .clone(),
            )
            .unwrap()
        };
        assert_ne!(public_id("phone"), target);
        assert!(shared
            .devices
            .stage(public_id("hd"), stage_file(&apk).unwrap())
            .is_err());
        shared
            .devices
            .stage(public_id("phone"), stage_file(&apk).unwrap())
            .unwrap();

        let (_, update) = open(Some(target), report(device.clone(), None))
            .await
            .unwrap();
        let update: AndroidUpdate = serde_json::from_value(update).unwrap();
        assert!(
            open(Some(other), Request::AndroidDownload { id: update.id })
                .await
                .is_err()
        );
        let (mut payload, metadata) =
            open(Some(target), Request::AndroidDownload { id: update.id })
                .await
                .unwrap();
        assert_eq!(
            serde_json::from_value::<AndroidUpdate>(metadata).unwrap(),
            update
        );
        let mut received = 0_u64;
        let mut digest = Sha256::new();
        while received < update.size {
            let chunk = payload.next().await.unwrap().unwrap();
            received += chunk.len() as u64;
            digest.update(chunk);
        }
        assert_eq!(received, std::fs::metadata(&apk).unwrap().len());
        assert_eq!(format!("{:x}", digest.finalize()), update.sha256);
        open(Some(target), report(device.clone(), Some(update.id)))
            .await
            .unwrap();
        assert!(serde_json::to_value(shared.devices.status(&Default::default()))
            .unwrap()
            .as_array()
            .unwrap()
            .iter()
            .any(|row| row["update"]["status"] == "downloaded"));
        device.version_code = update.version_code;
        device.version = update.version;
        let (_, response) = open(Some(target), report(device, None)).await.unwrap();
        assert!(response.is_null());
        assert!(serde_json::to_value(shared.devices.status(&Default::default()))
            .unwrap()
            .as_array()
            .unwrap()
            .iter()
            .any(|row| row["update"]["status"] == "installed"));
        assert!(shared
            .devices
            .stage(public_id("phone"), stage_file(&apk).unwrap())
            .is_err());
        stop.send(true).unwrap();
        runner.await.unwrap();
    }

    #[tokio::test]
    async fn paired_devices_exchange_records_and_gain_mac_terminal_access() {
        use crate::lan::workspace::{LocalMac, PinRecord, Profile, RecentSession};
        use crate::{session_removal::SessionRecord, ssh::Agent};

        let folder = tempfile::tempdir().unwrap();
        let workspace_path = folder.path().join("workspace.json");
        let identity = Identity::generate().unwrap();
        let cert = identity.certificate.clone();
        let acceptor = identity.acceptor().unwrap();
        let key = uuid::Uuid::new_v4();
        let mac = Profile { gateway_id: None, machine_group: None, tailscale: None,
            host: "studio.local".into(),
            port: "22".into(),
            username: "developer".into(),
            local: true,
            name: Some("仅 Mac 本机".into()),
            updated_at: 1,
        };
        let server = Profile { gateway_id: None, machine_group: None, tailscale: None,
            host: "server.local".into(),
            port: "22".into(),
            username: "dev".into(),
            local: false,
            name: Some("Mac 添加".into()),
            updated_at: 1,
        };
        let mut published = Published::default();
        let mac_session_id = format!("claude-{}", uuid::Uuid::new_v4());
        published.mac = Some(LocalMac {
            name: "Mac Studio".into(),
            username: "developer".into(),
            sessions: vec![RecentSession {
                session: SessionRecord {
                    machine_id: "local".into(),
                    id: mac_session_id.clone(),
                    agent_session_id: None,
                    title: Some("Mac 上的会话".into()),
                    cwd: "/work".into(),
                    agent: Agent::Claude,
                    created_at: None,
                },
                last_opened_at: 2,
            }],
        });
        published
            .merge(
                &workspace_path,
                Metadata {
                    profiles: vec![mac, server],
                    ..Metadata::default()
                },
            )
            .unwrap();
        let shared = Arc::new(HostShared {
            app: None,
            path: folder.path().join("host.json"),
            workspace_path: workspace_path.clone(),
            authorization: Mutex::new(Authorization {
                identity,
                offer: Some((key, Instant::now() + Duration::from_secs(60))),
                stopped: false,
            }),
            published: Arc::new(Mutex::new(published)),
            removals: Default::default(),
            machines: Default::default(),
            devices: Devices::default(),
            terminal_slots: Semaphore::new(12),
            guard: Guard::default(),
        });
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let (stop, stopped) = watch::channel(false);
        let host = tokio::spawn(serve(listener, acceptor, shared.clone(), stopped));
        let other_certificate = Identity::generate().unwrap().certificate;
        assert!(matches!(
            protocol::open(
                &[Ipv4Addr::LOCALHOST],
                port,
                &other_certificate,
                Envelope {
                    token: None,
                    request: Request::Pair { key }
                },
            )
            .await,
            Err(SshError::SyncUnavailable { .. })
        ));
        let open = |token, request| {
            let cert = cert.clone();
            async move {
                protocol::open(
                    &[Ipv4Addr::LOCALHOST],
                    port,
                    &cert,
                    Envelope { token, request },
                )
                .await
            }
        };
        assert!(open(None, Request::Workspace).await.is_err());
        let (_, token) = open(None, Request::Pair { key }).await.unwrap();
        let token = serde_json::from_value(token).unwrap();
        assert!(open(None, Request::Pair { key }).await.is_err());
        let replacement = uuid::Uuid::new_v4();
        shared.authorization.lock().unwrap().offer =
            Some((replacement, Instant::now() + Duration::from_secs(60)));
        let (_, same_token) = open(Some(token), Request::Pair { key: replacement })
            .await
            .unwrap();
        assert_eq!(same_token, json!(token));
        assert_eq!(
            shared.authorization.lock().unwrap().identity.devices.len(),
            1
        );
        let (_, first) = open(Some(token), Request::Workspace).await.unwrap();
        assert_eq!(first["profiles"].as_array().unwrap().len(), 1);
        assert_eq!(first["profiles"][0]["name"], "Mac 添加");
        assert!(first["profiles"][0].get("credential").is_none());
        assert_eq!(first["mac"]["username"], "developer");
        assert_eq!(first["mac"]["sessions"][0]["id"], mac_session_id);
        assert_eq!(first["mac"]["terminalAccess"], true);

        // A paired reader follows the Mac's published board, even when the
        // configured writer and its files live on an SSH machine.
        let state = LanState { published: shared.published.clone(), ..LanState::default() };
        let board = crate::todos::SharedTodos {
            enabled: true,
            writer_key: Some(crate::session_removal::key("dev@server", &mac_session_id)),
            accepts_instructions: true,
            snapshot: Some(json!({"content":{"version":2,"date":"2026-12-07","items":[],
                "plans":[{"date":"2026-12-08","summary":"Review"}]},"done":[],"updatedAt":7})),
        };
        assert!(open(None, Request::WatchSharedTodos).await.is_err());
        assert!(open(None, Request::ReadExperiments).await.is_err());
        let (_, experiments) = open(Some(token), Request::ReadExperiments).await.unwrap();
        assert_eq!(experiments, json!({"enabled": false, "records": []}));
        super::super::publish_todos(&state, board.clone());
        super::super::publish_todos(&state, crate::todos::SharedTodos { snapshot: None, ..board.clone() });
        // A cold Android job has only its private data directory and the saved pairing.
        {
            use super::super::{background, protocol::Link, PHONE_RECORD};
            let phone = tempfile::tempdir().unwrap();
            let dir = phone.path();
            let link = Link { addresses: vec![Ipv4Addr::LOCALHOST], port, certificate: cert.clone(),
                token, manual_address: None, display_name: None };
            super::super::save(&dir.join(PHONE_RECORD), &link).unwrap();
            let mut pending = Metadata::default();
            pending.machine_removals.insert("background@removed:22".into(), 100);
            let older = background::begin_live();
            background::exchange(dir, &link, Some(pending)).unwrap();
            background::finish_live(dir, older);
            background::sync(dir, || true).await.unwrap();
            let snapshot = background::exchange(dir, &link, None).unwrap().unwrap();
            assert_eq!(snapshot["mac"]["address"], "127.0.0.1");
            assert_eq!(snapshot["machineRemovals"]["background@removed:22"], 100);
            let cache: serde_json::Value = super::super::load(&dir.join("lan-todos.json")).unwrap();
            assert_eq!(cache["board"], json!(board));
            let other = Link { token: uuid::Uuid::new_v4(), ..link.clone() };
            assert!(background::exchange(dir, &other, None).unwrap().is_none());
            background::clear(dir);
            let mut checks = 0;
            background::sync(dir, || { checks += 1; checks < 3 }).await.unwrap();
            assert!(background::exchange(dir, &link, None).unwrap().is_none());
        }
        let send_todo = |writer_key| Request::SendSharedTodo {
            writer_key, today: "2026-12-08".into(), instruction: Some("调整下午的行程".into()),
        };
        let writer_key = board.writer_key.clone().unwrap();
        assert!(open(None, send_todo(writer_key.clone())).await.is_err());
        let stale = open(Some(token), send_todo(crate::session_removal::key("local", &mac_session_id))).await.err().unwrap();
        assert!(matches!(stale, SshError::Message { message } if message.contains("写入会话已更换")));
        let offline = open(Some(token), send_todo(writer_key)).await.err().unwrap();
        assert!(matches!(offline, SshError::Message { message } if message.contains("请先连接 SSH")));
        let (mut stream, _) = open(Some(token), Request::WatchSharedTodos).await.unwrap();
        let read_board = |reply: Reply| serde_json::from_value::<crate::todos::SharedTodos>(reply.unwrap()).unwrap();
        assert_eq!(serde_json::to_value(read_board(protocol::receive(&mut stream).await.unwrap())).unwrap(),
            serde_json::to_value(&board).unwrap());
        super::super::publish_todos(&state, crate::todos::SharedTodos { enabled: false, ..board });
        let disabled = read_board(timeout(Duration::from_secs(2), protocol::receive(&mut stream)).await.unwrap().unwrap());
        assert!(!disabled.enabled && disabled.writer_key.is_none() && disabled.snapshot.is_none());
        drop(stream);

        let profile = Profile { gateway_id: None, machine_group: None, tailscale: None,
            host: "phone-server.local".into(),
            port: "2222".into(),
            username: "dev".into(),
            local: false,
            name: Some("手机添加".into()),
            updated_at: 2,
        };
        let session = SessionRecord {
            machine_id: crate::credentials::account(&profile.host, 2222, "dev"),
            id: format!("codex-{}", uuid::Uuid::new_v4()),
            agent_session_id: None,
            title: Some("手机打开".into()),
            cwd: "/work".into(),
            agent: Agent::Codex,
            created_at: None,
        };
        let recent = RecentSession {
            session: session.clone(),
            last_opened_at: 3,
        };
        let (_, response) = open(
            Some(token),
            Request::SyncWorkspace {
                workspace: Metadata {
                    profiles: vec![profile],
                    recent: vec![recent],
                    ..Metadata::default()
                },
            },
        )
        .await
        .unwrap();
        assert_eq!(response["profiles"].as_array().unwrap().len(), 2);
        assert_eq!(response["recent"][0]["id"], session.id);
        let mac_session = SessionRecord {
            machine_id: "local".into(),
            id: mac_session_id,
            agent: Agent::Claude,
            ..session.clone()
        };
        for (updated_at, pinned, expected) in [(3, true, true), (5, false, false), (4, true, false)]
        {
            let (_, snapshot) = open(
                Some(token),
                Request::SyncWorkspace {
                    workspace: Metadata {
                        pins: vec![PinRecord {
                            session: mac_session.clone(),
                            pinned,
                            updated_at,
                        }],
                        ..Metadata::default()
                    },
                },
            )
            .await
            .unwrap();
            assert_eq!(snapshot["pins"][0]["pinned"], expected);
        }
        assert!(!load::<Metadata>(&workspace_path).unwrap().pins[0].pinned);
        assert_eq!(
            load::<Metadata>(&workspace_path).unwrap().recent[0]
                .session
                .id,
            session.id
        );
        shared.published.lock().unwrap().update_session_catalog(
            [(session.machine_id.clone(), vec![session.clone()])].into_iter().collect()
        );
        let removed_key = session.key();
        let (_, removed) = open(Some(token), Request::SyncWorkspace {
            workspace: Metadata {
                session_removals: [removed_key.clone()].into_iter().collect(),
                ..Metadata::default()
            },
        }).await.unwrap();
        assert_eq!(removed["sessionRemovals"], json!([&removed_key]));
        assert_eq!(removed["recent"], json!([]));
        assert_eq!(removed["sessionCatalog"][&session.machine_id], json!([]));
        let (_, stale) = open(Some(token), Request::SyncWorkspace {
            workspace: Metadata {
                recent: vec![RecentSession { session: session.clone(), last_opened_at: 100 }],
                pins: vec![PinRecord { session, pinned: true, updated_at: 100 }],
                ..Metadata::default()
            },
        }).await.unwrap();
        assert_eq!(stale["sessionRemovals"], json!([&removed_key]));
        assert_eq!(stale["recent"], json!([]));
        assert!(stale["pins"].as_array().unwrap().iter().all(|pin| pin["machineId"] == "local"));
        assert!(load::<Metadata>(&workspace_path).unwrap().session_removals.contains(&removed_key));
        assert!(open(Some(token), Request::Unsupported).await.is_err());
        stop.send(true).unwrap();
        host.await.unwrap();
    }
    #[tokio::test]
    #[ignore = "requires tmux and an isolated TMUX_TMPDIR"]
    async fn paired_phone_drives_a_mac_session_without_ssh() {
        use crate::lan::{protocol::MacFileAction, terminal::PairedTerminal, workspace::LocalMac};
        use crate::ssh::{Machine, Terminal};
        use futures_util::StreamExt;

        assert!(std::env::var_os("TMUX_TMPDIR").is_some());
        const TMUX: &str = "tmux -u -L happiest-prototype -f /dev/null";
        let folder = tempfile::tempdir().unwrap();
        let mut identity = Identity::generate().unwrap();
        // `legacy` paired before Mac terminal access existed; `phone` scanned a new code.
        let (legacy, phone) = (uuid::Uuid::new_v4(), uuid::Uuid::new_v4());
        identity.devices.extend([legacy, phone]);
        identity.terminal_devices.insert(phone);
        let cert = identity.certificate.clone();
        let acceptor = identity.acceptor().unwrap();
        let mut published = Published::default();
        published.mac = Some(LocalMac {
            name: "Mac Studio".into(),
            username: "developer".into(),
            sessions: Vec::new(),
        });
        let shared = Arc::new(HostShared {
            app: None,
            path: folder.path().join("host.json"),
            removals: Default::default(),
            machines: Default::default(),
            authorization: Mutex::new(Authorization {
                identity,
                offer: None,
                stopped: false,
            }),
            workspace_path: folder.path().join("workspace.json"),
            published: Arc::new(Mutex::new(published)),
            devices: Devices::default(),
            terminal_slots: Semaphore::new(12),
            guard: Guard::default(),
        });
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let (stop, stopped) = watch::channel(false);
        let host = tokio::spawn(serve(listener, acceptor, shared, stopped));
        let open = |token, action| {
            let cert = cert.clone();
            async move {
                protocol::open(
                    &[Ipv4Addr::LOCALHOST],
                    port,
                    &cert,
                    Envelope {
                        token: Some(token),
                        request: Request::MacTerminal { action },
                    },
                )
                .await
            }
        };
        let workspace = |token| {
            let cert = cert.clone();
            async move {
                protocol::open(
                    &[Ipv4Addr::LOCALHOST],
                    port,
                    &cert,
                    Envelope {
                        token: Some(token),
                        request: Request::Workspace,
                    },
                )
                .await
                .unwrap()
                .1
            }
        };
        assert_eq!(workspace(legacy).await["mac"]["terminalAccess"], false);
        assert_eq!(workspace(phone).await["mac"]["terminalAccess"], true);
        let mut relocated = protocol::Link {
            addresses: vec![Ipv4Addr::LOCALHOST], port, certificate: cert.clone(), token: phone,
            manual_address: None, display_name: Some("My Mac".into()),
        };
        assert!(relocated.verify_paired_endpoint().await.is_ok());
        relocated.token = uuid::Uuid::new_v4();
        assert!(relocated.verify_paired_endpoint().await.is_err());
        relocated.token = phone;
        relocated.certificate = Identity::generate().unwrap().certificate;
        assert!(relocated.verify_paired_endpoint().await.is_err());
        assert!(open(legacy, MacTerminalAction::List { background_activity: true }).await.is_err());

        let background = format!("claude-{}", uuid::Uuid::new_v4());
        let machine = Machine::local();
        machine.capture(format!(
            "{TMUX} new-session -d -s {background} cat \\; set-option -t {background} @happiest-agent-activity background"
        )).await.unwrap();
        for (background_activity, expected) in [(false, "unknown"), (true, "background")] {
            let (_, listing) = open(phone, MacTerminalAction::List { background_activity }).await.unwrap();
            let session = listing["sessions"].as_array().unwrap().iter().find(|session| session["id"] == background).unwrap();
            assert_eq!(session["activity"], expected);
        }
        machine.end_session(&background).await.unwrap();

        let id = format!("codex-{}", uuid::Uuid::new_v4());
        let project = folder.path().join("project");
        std::fs::create_dir(&project).unwrap();
        machine
            .capture(format!("{TMUX} new-session -d -x 80 -y 24 -s {id} -c '{}' cat", project.display()))
            .await
            .unwrap();
        let bytes = vec![123; 512 * 1024];
        std::fs::write(project.join("报告.pdf"), &bytes).unwrap();
        std::fs::write(folder.path().join("outside.txt"), b"outside").unwrap();
        std::os::unix::fs::symlink("../outside.txt", project.join("escape.txt")).unwrap();
        let files = |token, action| {
            let cert = cert.clone();
            let session_id = id.clone();
            async move {
                protocol::open(&[Ipv4Addr::LOCALHOST], port, &cert, Envelope {
                    token: Some(token),
                    request: Request::MacFiles { session_id, action },
                }).await
            }
        };
        let list = || MacFileAction::List { path: String::new() };
        assert!(files(legacy, list()).await.is_err());
        let (_, listing) = files(phone, list()).await.unwrap();
        let cwd = listing["path"].as_str().unwrap();
        assert_eq!(std::path::Path::new(cwd), project.canonicalize().unwrap());
        assert!(listing["root"].is_null());
        let (_, scoped) = files(phone, MacFileAction::ProjectList { path: cwd.into(), cursor: None }).await.unwrap();
        assert_eq!(scoped["root"], cwd);
        assert!(files(legacy, MacFileAction::ProjectList { path: cwd.into(), cursor: None }).await.is_err());
        assert!(files(phone, MacFileAction::ProjectList { path: format!("{cwd}/.."), cursor: None }).await.is_err());
        let (_, selected) = files(phone, MacFileAction::ProjectBrowse { path: format!("{cwd}/报告.pdf") }).await.unwrap();
        assert_eq!(selected["kind"], "file");
        let (mut stream, size) = files(phone, MacFileAction::ProjectPreview { path: format!("{cwd}/报告.pdf"), chunked: false }).await.unwrap();
        assert_eq!(size, serde_json::json!(bytes.len()));
        assert_eq!(stream.next().await.unwrap().unwrap().as_ref(), bytes.as_slice());
        let deleted = format!("{cwd}/deleted.md");
        let check = || MacFileAction::MissingPaths { paths: vec![format!("{cwd}/报告.pdf"), deleted.clone()] };
        assert!(files(legacy, check()).await.is_err());
        let (_, missing) = files(phone, check()).await.unwrap();
        assert_eq!(missing, json!([deleted]));
        let (_, recent) = files(phone, MacFileAction::Recent).await.unwrap();
        assert_eq!(recent["entries"][0]["name"], "报告.pdf");
        assert_eq!(recent["entries"].as_array().unwrap().len(), 1);
        let (_, selected) = files(phone, MacFileAction::Browse { path: "报告.pdf".into(), base: String::new() }).await.unwrap();
        let path = selected["value"]["path"].as_str().unwrap().to_owned();
        let (download, size) = files(phone, MacFileAction::Download { path:path.clone() }).await.unwrap();
        let mut saved = Vec::new();
        tokio::io::AsyncReadExt::read_to_end(&mut crate::lan::room_files::received_file(download, size.as_u64().unwrap()), &mut saved).await.unwrap();
        assert_eq!(saved, bytes);
        let (mut stream, size) = files(phone, MacFileAction::Preview { path, chunked: false }).await.unwrap();
        assert_eq!(size, serde_json::json!(bytes.len()));
        assert_eq!(stream.next().await.unwrap().unwrap().as_ref(), bytes.as_slice());
        let (_, parent) = files(phone, MacFileAction::List { path: format!("{cwd}/..") }).await.unwrap();
        let parent = parent["path"].as_str().unwrap();
        let outside = format!("{parent}/outside.txt");
        let (_, selected) = files(phone, MacFileAction::Browse { path: "../outside.txt".into(), base: String::new() }).await.unwrap();
        assert_eq!(selected["value"]["path"], outside);
        for path in [outside, format!("{cwd}/escape.txt")] {
            assert!(files(phone, MacFileAction::ProjectBrowse { path: path.clone() }).await.is_err());
            assert!(files(phone, MacFileAction::ProjectPreview { path: path.clone(), chunked: false }).await.is_err());
            let (mut stream, size) = files(phone, MacFileAction::Preview { path, chunked: false }).await.unwrap();
            assert_eq!(size, serde_json::json!(7));
            assert_eq!(stream.next().await.unwrap().unwrap().as_ref(), b"outside");
        }
        let state = |token| {
            let id = id.clone();
            let open = &open;
            async move {
                open(token, MacTerminalAction::State { session_id: id })
                    .await
                    .unwrap()
                    .1
            }
        };
        async fn read_until(terminal: &mut Terminal, needle: &str) -> String {
            let mut screen = String::new();
            timeout(Duration::from_secs(6), async {
                while !screen.contains(needle) {
                    match terminal.receive().await {
                        Some(russh::ChannelMsg::Data { data }) => {
                            screen.push_str(&String::from_utf8_lossy(&data))
                        }
                        other => panic!("Mac terminal ended early: {:?}", other.is_some()),
                    }
                }
            })
            .await
            .unwrap_or_else(|_| panic!("missing {needle:?} in {screen:?}"));
            screen
        }
        let attach = |read_only| {
            let id = id.clone();
            let open = &open;
            async move {
                let (stream, reply) = open(
                    phone,
                    MacTerminalAction::Attach {
                        session_id: id,
                        cols: 80,
                        rows: 24,
                        read_only,
                    },
                )
                .await
                .unwrap();
                assert!(reply.is_null());
                Terminal::paired(PairedTerminal::new(stream))
            }
        };

        let mut terminal = attach(false).await;
        terminal.input(b"relay-typed\r".to_vec()).await.unwrap();
        read_until(&mut terminal, "relay-typed").await;
        let copy_script = folder.path().join("copy.sh");
        std::fs::write(&copy_script, "sleep 0.3\nprintf '\\033]52;c;cmVsYXktb3NjNTI=\\007'\nsleep 0.2\n").unwrap();
        machine.capture(format!("{TMUX} new-window -t '{id}:' /bin/sh '{}'", copy_script.display())).await.unwrap();
        read_until(&mut terminal, "cmVsYXktb3NjNTI=").await;
        terminal.stage_tied("[Tied from Audit test]\nrelay-staged".to_owned()).await.unwrap();
        read_until(&mut terminal, "relay-staged").await;
        terminal.resize(100, 30).await.unwrap();
        timeout(Duration::from_secs(4), async {
            loop {
                let current = state(phone).await;
                if current["windowCols"] == 100 && current["attached"] == true {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
        })
        .await
        .expect("resize reaches the Mac tmux window");
        terminal.close().await;
        drop(terminal);
        timeout(Duration::from_secs(4), async {
            while state(phone).await["attached"] != false {
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
        })
        .await
        .expect("closing the phone terminal detaches its Mac tmux client");

        let mut viewer = attach(true).await;
        viewer.input(b"viewer-typed\r".to_vec()).await.unwrap();
        machine
            .capture(format!("{TMUX} send-keys -t '{id}:' mac-typed Enter"))
            .await
            .unwrap();
        let screen = read_until(&mut viewer, "mac-typed").await;
        assert!(!screen.contains("viewer-typed"));
        viewer.close().await;
        drop(viewer);

        assert!(open(legacy, MacTerminalAction::End { session_id: id.clone() }).await.is_err());
        assert!(!state(phone).await.is_null());
        open(phone, MacTerminalAction::End { session_id: id.clone() }).await.unwrap();
        assert!(state(phone).await.is_null());
        assert_eq!(workspace(phone).await["sessionRemovals"], json!([crate::session_removal::key("local", &id)]));
        open(phone, MacTerminalAction::End { session_id: id }).await.unwrap();
        stop.send(true).unwrap();
        host.await.unwrap();
    }
    #[tokio::test]
    #[ignore = "requires tmux and an isolated TMUX_TMPDIR; waits out the 45 s silence limit"]
    async fn silent_phone_is_released_from_the_mac_session() {
        use crate::lan::terminal::{HEARTBEAT, SILENCE_LIMIT};
        use crate::ssh::Machine;

        assert!(std::env::var_os("TMUX_TMPDIR").is_some());
        const TMUX: &str = "tmux -u -L happiest-prototype -f /dev/null";
        let folder = tempfile::tempdir().unwrap();
        let mut identity = Identity::generate().unwrap();
        let phone = uuid::Uuid::new_v4();
        identity.devices.insert(phone);
        identity.terminal_devices.insert(phone);
        let cert = identity.certificate.clone();
        let acceptor = identity.acceptor().unwrap();
        let shared = Arc::new(HostShared {
            app: None,
            path: folder.path().join("host.json"),
            removals: Default::default(),
            machines: Default::default(),
            authorization: Mutex::new(Authorization {
                identity,
                offer: None,
                stopped: false,
            }),
            workspace_path: folder.path().join("workspace.json"),
            published: Default::default(),
            devices: Devices::default(),
            terminal_slots: Semaphore::new(1),
            guard: Guard::default(),
        });
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let (stop, stopped) = watch::channel(false);
        let host = tokio::spawn(serve(listener, acceptor, shared.clone(), stopped));
        let id = format!("claude-{}", uuid::Uuid::new_v4());
        let machine = Machine::local();
        machine
            .capture(format!("{TMUX} new-session -d -s {id} cat"))
            .await
            .unwrap();
        let attached = || {
            machine.capture(format!(
                "{TMUX} display-message -p -t '{id}:' '#{{session_attached}}'"
            ))
        };
        // A phone that attaches and then never speaks again, as after sleep or a network change.
        let (mut silent, _) = protocol::open(
            &[Ipv4Addr::LOCALHOST],
            port,
            &cert,
            Envelope {
                token: Some(phone),
                request: Request::MacTerminal {
                    action: MacTerminalAction::Attach {
                        session_id: id.clone(),
                        cols: 80,
                        rows: 24,
                        read_only: false,
                    },
                },
            },
        )
        .await
        .unwrap();
        timeout(Duration::from_secs(4), async {
            while attached().await.unwrap().trim() != "1" {
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
        })
        .await
        .expect("the phone attaches to the Mac session");
        let started = Instant::now();
        // The Mac keeps an idle link alive with empty frames.
        let keepalive = timeout(HEARTBEAT * 2, async {
            loop {
                let frame = silent.next().await.unwrap().unwrap();
                if frame.is_empty() {
                    break;
                }
            }
        })
        .await;
        assert!(keepalive.is_ok(), "expected a keepalive frame");
        timeout(SILENCE_LIMIT + Duration::from_secs(10), async {
            while attached().await.unwrap().trim() != "0" {
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        })
        .await
        .expect("the Mac drops a phone that stopped pinging");
        assert!(started.elapsed() >= SILENCE_LIMIT - Duration::from_secs(1));
        // The released slot is available again.
        assert!(shared.terminal_slots.try_acquire().is_ok());
        machine
            .capture(format!("{TMUX} kill-session -t '={id}'"))
            .await
            .unwrap();
        stop.send(true).unwrap();
        host.await.unwrap();
    }
}
