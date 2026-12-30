#[cfg(desktop)]
mod experiments;
mod tailscale;
#[cfg(target_os = "macos")]
mod overleaf;
mod agent_usage;
#[cfg(target_os = "android")]
mod android_back;
mod credentials;
mod very_happy;
#[cfg(target_os = "macos")]
mod dia_browser;
mod forwarding;
#[cfg(target_os = "macos")]
mod html_preview;
mod lan;
mod machine_store;
mod machine_groups;
#[cfg(target_os = "macos")]
pub mod ssh_key_migration;
mod remote_files;
mod file_open;
mod remote_status;
mod session_removal;
mod ssh;
mod terminal_clipboard;
mod todos;
mod todos_model;
mod overview_brief;
#[cfg(target_os = "macos")]
mod autopilot;
#[cfg(target_os = "macos")]
mod trackpad;
#[cfg(target_os = "macos")]
mod mac_panels;
#[cfg(target_os = "macos")]
mod menu_bar;
#[cfg(target_os = "macos")]
mod space_keys;
#[cfg(target_os = "macos")]
mod web_preview;
#[cfg(target_os = "macos")]
mod web_preview_design;
#[cfg(target_os = "macos")]
mod web_preview_note;
mod tied_room;
mod windows;

use std::{
    collections::HashMap,
    future::Future,
    path::PathBuf,
    time::{Duration, Instant},
    sync::{Arc, Mutex},
};

use base64::{engine::general_purpose::STANDARD, Engine};
use russh::ChannelMsg;
use serde::Serialize;
use ssh::{Agent, Login, Machine, SessionListing, SshError};
use tauri::{ipc::Channel, Manager, State, WindowEvent};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::{mpsc, oneshot};
use zeroize::Zeroizing;

const LOCAL_MACHINE: &str = "local";

#[tauri::command]
fn open_web_link(app: tauri::AppHandle, url: String) -> Result<(), SshError> {
    let url = tauri::Url::parse(&url).map_err(|_| "网址无效。")?;
    if !matches!(url.scheme(), "http" | "https") || url.host().is_none() {
        return Err("仅支持 HTTP 和 HTTPS 链接。".into());
    }
    app.opener()
        .open_url(url.to_string(), None::<&str>)
        .map_err(|error| format!("无法打开浏览器：{error}").into())
}

const FILE_DROP_TTL: Duration = Duration::from_secs(30);
const MAX_FILE_DROP_RECEIPTS: usize = 32;

struct FileDrop {
    paths: Vec<PathBuf>,
    received: Instant,
}

#[derive(Default)]
struct FileDropReceipts {
    entries: HashMap<String, FileDrop>,
}

impl FileDropReceipts {
    fn prune(&mut self, now: Instant) {
        self.entries
            .retain(|_, entry| now.saturating_duration_since(entry.received) <= FILE_DROP_TTL);
    }

    fn record(&mut self, paths: Vec<PathBuf>, now: Instant) -> Option<String> {
        if !(1..=64).contains(&paths.len()) {
            return None;
        }
        self.prune(now);
        if self.entries.len() >= MAX_FILE_DROP_RECEIPTS {
            if let Some(oldest) = self
                .entries
                .iter()
                .min_by_key(|(_, entry)| entry.received)
                .map(|(id, _)| id.clone())
            {
                self.entries.remove(&oldest);
            }
        }
        let id = uuid::Uuid::new_v4().to_string();
        self.entries.insert(id.clone(), FileDrop { paths, received: now });
        Some(id)
    }

    fn take(&mut self, id: &str, now: Instant) -> Option<Vec<PathBuf>> {
        self.prune(now);
        self.entries.remove(id).map(|entry| entry.paths)
    }
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeFileDragPosition {
    x: f64,
    y: f64,
}

#[derive(Clone, serde::Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum NativeFileDragEvent {
    Enter {
        position: NativeFileDragPosition,
        count: usize,
    },
    Over {
        position: NativeFileDragPosition,
    },
    Drop {
        id: String,
        position: NativeFileDragPosition,
        names: Vec<String>,
    },
    Leave,
}

#[derive(Default)]
struct AppState {
    machines: Arc<Mutex<HashMap<String, Machine>>>,
    terminal: Arc<Mutex<HashMap<String, Attachment>>>,
    temporary_terminal: Arc<Mutex<HashMap<String, Attachment>>>,
    removals: Arc<session_removal::Removals>,
    machine_store: Arc<Mutex<machine_store::MachineStore>>,
    file_drop: Mutex<FileDropReceipts>,
    ssh_challenges: ssh::interactive_auth::Challenges,
}

#[tauri::command]
fn machine_store_load(state: State<'_, AppState>) -> machine_store::Snapshot {
    state.machine_store.lock().unwrap().snapshot()
}

#[tauri::command]
fn machine_store_save(state: State<'_, AppState>, profiles: Vec<serde_json::Value>) -> Result<(), SshError> {
    state.machine_store.lock().unwrap().save_profiles(profiles)?;
    state.update_group_restrictions();
    Ok(())
}

#[tauri::command]
fn machine_store_import(
    state: State<'_, AppState>,
    profiles: Vec<serde_json::Value>,
    host_keys: std::collections::BTreeMap<String, String>,
) -> Result<machine_store::Snapshot, SshError> {
    let result = state.machine_store.lock().unwrap().import(profiles, host_keys)?;
    state.update_group_restrictions();
    Ok(result)
}

#[tauri::command]
fn session_removals(state: State<'_, AppState>) -> std::collections::BTreeSet<String> {
    state.removals.keys()
}

impl AppState {
    fn update_group_restrictions(&self) {
        let members = machine_groups::member_ids(self.machine_store.lock().unwrap().profiles());
        for (id, machine) in self.machines.lock().unwrap().iter() {
            machine.set_group_member(members.contains(id));
        }
        for attachments in [&self.terminal, &self.temporary_terminal] {
            attachments.lock().unwrap().retain(|_, attachment| {
                !attachment.agent_machine.as_ref().is_some_and(Machine::is_group_member)
            });
        }
    }

    fn machine(&self, id: &str) -> Result<Machine, SshError> {
        machine_for(&self.machines, id)
    }
}

fn machine_for(machines: &Mutex<HashMap<String, Machine>>, id: &str) -> Result<Machine, SshError> {
    if id == LOCAL_MACHINE {
        return Ok(Machine::local());
    }
    machines
        .lock()
        .unwrap()
        .get(id)
        .cloned()
        .ok_or_else(|| "请先连接 SSH。".into())
}

struct Attachment {
    parked: bool,
    window: String,
    slot: u32,
    session_key: Option<String>,
    read_only: bool,
    session: Option<TerminalSession>,
    agent_machine: Option<Machine>,
    sender: mpsc::Sender<TerminalCommand>,
    _stop: oneshot::Sender<()>,
}

fn insert_desktop_attachment(
    attachments: &mut HashMap<String, Attachment>,
    attachment_id: String,
    attachment: Attachment,
) -> Result<(), SshError> {
    if attachments.contains_key(&attachment_id) {
        return Err("终端连接标识已在使用。".into());
    }
    let window = attachment.window.clone();
    let slot = attachment.slot;
    let session_key = attachment.session_key.clone();
    // Replace any previous attachment on the same (window, slot) AND enforce that at most
    // one desktop attachment exists for a given session_key across all windows.
    attachments.retain(|_, existing| {
        !(existing.window == window && existing.slot == slot && !existing.parked)
            && !(session_key.is_some() && existing.session_key == session_key)
    });
    attachments.insert(attachment_id, attachment);
    Ok(())
}

struct TerminalSession {
    id: String,
    settings_machine: Option<Machine>,
}

enum TerminalCommand {
    Park(bool),
    Input(Vec<u8>),
    StageTied(String, Option<(Machine, String)>, oneshot::Sender<Result<bool, SshError>>),
    Resize(u32, u32),
    Scroll(String, i32, oneshot::Sender<Result<(), SshError>>),
    ApplySetting(
        (Machine, String),
        ssh::agent_settings::Selection,
        oneshot::Sender<Result<(), SshError>>,
    ),
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum TerminalEvent {
    Data { data: String },
    Closed,
}

#[derive(Serialize)]
struct Connection {
    #[serde(flatten)]
    listing: SessionListing,
    remembered: bool,
    warning: Option<String>,
}

#[tauri::command]
fn can_remember_credentials() -> bool {
    cfg!(any(
        target_os = "macos",
        target_os = "ios",
        target_os = "android"
    ))
}

#[derive(Serialize)]
struct LocalMachine {
    host: String,
    username: String,
    listing: SessionListing,
}

#[tauri::command]
async fn local_machine(state: State<'_, AppState>) -> Result<LocalMachine, SshError> {
    let machine = Machine::local();
    state.removals.retry_legacy(&machine, LOCAL_MACHINE).await;
    let (identity, listing) = tokio::join!(
        machine.capture("hostname -s; id -un".into()),
        machine.sessions()
    );
    let identity = identity.unwrap_or_default();
    let mut lines = identity.lines().filter(|line| !line.trim().is_empty());
    Ok(LocalMachine {
        host: lines.next().unwrap_or("localhost").to_owned(),
        username: lines.next().unwrap_or("本机用户").to_owned(),
        listing: listing?,
    })
}

#[tauri::command]
async fn install_missing_agents(
    state: State<'_, AppState>,
    machine_id: String,
    agent: Option<Agent>,
) -> Result<ssh::provision::ProvisionResult, SshError> {
    let machine = state.machine(&machine_id)?;
    ssh::provision::install_missing(&machine, agent).await
}

#[cfg(target_os = "macos")]
#[tauri::command]
async fn ssh_config_aliases() -> Vec<ssh::config::SshAlias> {
    ssh::config::aliases().await
}

#[tauri::command]
fn answer_ssh_challenge(state: State<'_, AppState>, id: String, answers: Option<Vec<String>>) -> Result<(), SshError> {
    state.ssh_challenges.respond(&id, answers)
}

#[tauri::command]
async fn connect(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    tunnels: State<'_, forwarding::Tunnels>,
    host: String,
    port: u16,
    username: String,
    login: Option<Login>,
    remember: bool,
    trusted: Option<String>,
    proxy_jump: Option<String>,
    gateway_id: Option<String>,
    interactive: bool,
    challenges: Channel<ssh::interactive_auth::Challenge>,
) -> Result<Connection, SshError> {
    let account = credentials::account(&host, port, &username);
    // Only a fingerprint the user just confirmed comes from the UI; saved pins stay in Rust.
    let pin = state.machine_store.lock().unwrap().host_key(&host, port);
    let trusted = trusted.filter(|fingerprint| pin.as_ref().is_none_or(|saved| saved == fingerprint));
    let expected = pin.or_else(|| trusted.clone());
    let gateway = machine_groups::gateway(&state, gateway_id.as_deref())?;
    let make = |login| Machine::new(host.clone(), port, username.clone(), login, expected.clone())?
        .with_proxy_jump(proxy_jump.clone()).with_gateway(gateway.clone());
    let (mut machine, using_saved, upgrade, mut to_store) = match login {
        Some(login) => {
            let upgrade = interactive && matches!(&login, Login::Password { .. });
            let to_store = if remember && !matches!(&login, Login::Interactive) {
                Some(Zeroizing::new(serde_json::to_vec(&login).map_err(|_| "无法准备 SSH 凭据。")?))
            } else { None };
            (make(login)?, false, upgrade, to_store)
        }
        None => {
            let key_machine = make(Login::Keyless { identity_file: None })?;
            match key_machine.verify_login().await {
                Ok(()) => (key_machine, false, false, None),
                Err(error @ SshError::HostKey { .. }) => return Err(error),
                Err(key_error) => {
                    let login = credentials::load(&app, &account).await.map_err(|_| key_error)?;
                    let upgrade = interactive && matches!(&login, Login::Password { .. });
                    (make(login)?, true, upgrade, None)
                }
            }
        }
    };
    if interactive {
        machine.interactive_connect(&state.ssh_challenges, &challenges).await?;
    }
    let mut key_warning = None;
    if upgrade {
        match machine.enable_key_login().await {
            Ok((key_machine, key_login)) => {
                machine = key_machine;
                if remember || using_saved {
                    to_store = Some(Zeroizing::new(serde_json::to_vec(&key_login).map_err(|_| "无法保存 SSH 免密设置。")?));
                }
            }
            Err(_) => key_warning = Some("密码登录成功，但未能配置 SSH 免密。当前连接仍可使用。".to_owned()),
        }
    }
    machine.set_group_member(machine_groups::member_ids(state.machine_store.lock().unwrap().profiles()).contains(&account));
    if !machine.is_group_member() { state.removals.retry_legacy(&machine, &account).await; }
    let listing = machine.sessions().await?;
    if let Some(fingerprint) = &trusted {
        if let Err(error) = state
            .machine_store
            .lock()
            .unwrap()
            .trust_host_key(&host, port, fingerprint)
        {
            eprintln!("无法保存主机指纹 {error:?}");
        }
    }
    if let Some(previous) = state.machines.lock().unwrap().insert(account.clone(), machine.clone()) {
        if machine.is_group_member() { previous.set_group_member(true); }
    }
    state.update_group_restrictions();
    tunnels.restore_machine(&account, &machine);

    let (remembered, warning) = match to_store {
        Some(data) => match credentials::save(&app, &account, &data).await {
            Ok(()) => (true, None),
            Err(message) => (false, Some(message)),
        },
        None => (using_saved, None),
    };
    Ok(Connection {
        listing,
        remembered,
        warning: warning.or(key_warning),
    })
}

#[tauri::command]
async fn verify_ssh_host(
    state: State<'_, AppState>, host: String, port: u16, username: String, trusted: Option<String>, proxy_jump: Option<String>, gateway_id: Option<String>,
) -> Result<(), SshError> {
    let expected = state.machine_store.lock().unwrap().host_key(&host, port).or(trusted);
    Machine::new(host, port, username, Login::Interactive, expected)?.with_proxy_jump(proxy_jump)
        .with_gateway(machine_groups::gateway(&state, gateway_id.as_deref())?)?.verify_host().await
}

#[tauri::command]
async fn probe_machine(host: String, port: u16) -> bool {
    let host = host.trim().trim_start_matches('[').trim_end_matches(']');
    if port == 0 || host.is_empty() || host.len() > 253 {
        return false;
    }
    matches!(
        tokio::time::timeout(
            std::time::Duration::from_secs(3),
            tokio::net::TcpStream::connect((host, port)),
        )
        .await,
        Ok(Ok(_))
    )
}

#[cfg(test)]
#[tokio::test]
async fn machine_probe_checks_the_saved_endpoint_without_credentials() {
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
        .await
        .unwrap();
    let port = listener.local_addr().unwrap().port();
    assert!(probe_machine("127.0.0.1".into(), port).await);
    let closed = tokio::net::TcpSocket::new_v4().unwrap();
    closed.bind("127.0.0.1:0".parse().unwrap()).unwrap();
    assert!(!probe_machine("127.0.0.1".into(), closed.local_addr().unwrap().port()).await);
    assert!(!probe_machine("127.0.0.1".into(), 0).await);
}

#[tauri::command]
async fn forget_credential(
    app: tauri::AppHandle,
    host: String,
    port: u16,
    username: String,
) -> Result<(), String> {
    credentials::forget(&app, &credentials::account(&host, port, &username)).await
}

#[tauri::command]
async fn list_sessions(
    state: State<'_, AppState>,
    machine_id: String,
) -> Result<SessionListing, SshError> {
    let machine = state.machine(&machine_id)?;
    if !machine.is_group_member() { state.removals.retry_legacy(&machine, &machine_id).await; }
    machine.sessions().await
}

#[tauri::command]
async fn local_session_history(
    agent: Agent,
    cursor: Option<String>,
) -> Result<ssh::history::HistoryPage, SshError> {
    ssh::history::list(agent, cursor).await
}

#[tauri::command]
async fn resume_local_session(
    state: State<'_, AppState>,
    agent: Agent,
    history_id: String,
    cwd: String,
) -> Result<String, SshError> {
    Machine::local()
        .resume_local_with_removals(agent, &history_id, &cwd, &state.removals)
        .await
}

#[tauri::command]
async fn create_session(
    state: State<'_, AppState>,
    machine_id: String,
    agent: Agent,
    cwd: String,
    tied: Option<ssh::TiedLaunch>,
) -> Result<String, SshError> {
    state.machine(&machine_id)?.create_with_tie(agent, cwd, tied).await
}

#[tauri::command]
async fn tied_exchange(
    state: State<'_, AppState>,
    machine_id: String,
    group: String,
    operation: String,
    mut payload: serde_json::Value,
) -> Result<serde_json::Value, SshError> {
    if operation == "coord_archive_view" {
        return ssh::coord_archive::view(uuid::Uuid::parse_str(&group).map_err(|_|"无效的 Tied 组。")?, &payload);
    }
    if operation == "bridge_relay" {
        return state.machine(&machine_id)?.relay_tied(&group, payload, &state.machines, &machine_id).await;
    }
    machine_groups::augment_tied_read(state.machine_store.lock().unwrap().profiles(), &machine_id, &operation, &mut payload);
    state.machine(&machine_id)?.tied_exchange(&group, &operation, payload).await
}

#[tauri::command]
async fn git_tools(state: State<'_, AppState>, machine_id: String, operation: String, payload: serde_json::Value) -> Result<serde_json::Value, SshError> {
    state.machine(&machine_id)?.git_tools(&operation, payload).await
}

#[tauri::command]
async fn rotation_context(
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
) -> Result<serde_json::Value, SshError> {
    state.machine(&machine_id)?.rotation_context(&session_id).await
}

#[tauri::command]
async fn archive_workspace(state: State<'_, AppState>, machine_id: String, operation: String, payload: serde_json::Value) -> Result<serde_json::Value, SshError> {
    state.machine(&machine_id)?.archive_workspace(&operation, payload).await
}

#[tauri::command]
async fn end_session(
    _app: tauri::AppHandle,
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
) -> Result<(), SshError> {
    let machine = state.machine(&machine_id)?;
    state.removals.end(&machine, &machine_id, &session_id).await?;
    #[cfg(target_os = "macos")]
    if machine.is_local() { _app.state::<overleaf::Overleaf>().revoke(&session_id); }
    Ok(())
}

#[tauri::command]
async fn resume_exited_session(
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
    saved: Option<ssh::SavedAgentSession>,
) -> Result<(), SshError> {
    if state.removals.contains(&machine_id, &session_id) {
        return Err("该会话已结束并移除。".into());
    }
    state.machine(&machine_id)?.resume_exited_session(&session_id, saved).await
}

#[tauri::command]
async fn machine_status(
    state: State<'_, AppState>,
    machine_id: String,
) -> Result<remote_status::MachineStatus, SshError> {
    remote_status::status(&state.machine(&machine_id)?).await
}

#[tauri::command]
async fn machine_agent_usage(
    state: State<'_, AppState>,
    machine_id: String,
    refresh_claude: Option<bool>,
    quota_agents: Option<Vec<Agent>>,
    quota_only: Option<bool>,
) -> Result<agent_usage::Usage, SshError> {
    let machine = state.machine(&machine_id)?;
    machine.require_agent_machine()?;
    agent_usage::read(&machine, refresh_claude.unwrap_or(false), quota_agents.as_deref(), quota_only.unwrap_or(false)).await
}

#[tauri::command]
async fn remote_directory(
    state: State<'_, AppState>,
    machine_id: String,
    path: String,
    root: Option<String>,
) -> Result<remote_files::Directory, SshError> {
    remote_files::list(&state.machine(&machine_id)?, &path, root.as_deref()).await
}

#[tauri::command]
async fn remote_browse_path(
    state: State<'_, AppState>,
    machine_id: String,
    path: String,
    base: String,
    root: Option<String>,
) -> Result<remote_files::BrowsePath, SshError> {
    remote_files::browse_path(&state.machine(&machine_id)?, &path, &base, root.as_deref()).await
}

#[tauri::command]
async fn remote_missing_paths(
    state: State<'_, AppState>,
    machine_id: String,
    paths: Vec<String>,
) -> Result<Vec<String>, SshError> {
    remote_files::missing_paths(&state.machine(&machine_id)?, paths).await
}

#[tauri::command]
async fn remote_recent(
    state: State<'_, AppState>,
    machine_id: String,
    root: String,
    since: u64,
) -> Result<remote_files::Directory, SshError> {
    remote_files::recent(&state.machine(&machine_id)?, &root, since).await
}

#[tauri::command]
async fn remote_preview(
    state: State<'_, AppState>,
    machine_id: String,
    path: String,
    root: Option<String>,
) -> Result<tauri::ipc::Response, SshError> {
    let bytes = remote_files::preview(&state.machine(&machine_id)?, &path, root.as_deref()).await?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
async fn remote_read_text(
    state: State<'_, AppState>,
    machine_id: String,
    path: String,
    root: Option<String>,
) -> Result<remote_files::TextFile, SshError> {
    remote_files::read_text(&state.machine(&machine_id)?, &path, root.as_deref()).await
}

#[tauri::command]
async fn remote_save_text(
    state: State<'_, AppState>,
    machine_id: String,
    path: String,
    root: Option<String>,
    revision: String,
    text: String,
) -> Result<(), SshError> {
    remote_files::save_text(&state.machine(&machine_id)?, &path, root.as_deref(), &revision, &text).await
}

#[tauri::command]
async fn remote_download(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    machine_id: String,
    path: String,
    root: Option<String>,
) -> Result<bool, SshError> {
    remote_files::download(app, &state.machine(&machine_id)?, &path, root.as_deref()).await
}

#[tauri::command]
async fn open_local_directory(
    app: tauri::AppHandle,
    path: String,
    root: Option<String>,
) -> Result<(), SshError> {
    remote_files::open_local_directory(&app, &path, root.as_deref()).await
}

#[tauri::command]
async fn remote_open_external(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    machine_id: String,
    path: String,
    root: Option<String>,
) -> Result<(), SshError> {
    remote_files::open_external(&app, &state.machine(&machine_id)?, &path, root.as_deref()).await
}

#[tauri::command]
async fn remote_file_change(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    machine_id: String,
    root: Option<String>,
    change: remote_files::FileChange,
) -> Result<bool, SshError> {
    remote_files::change(app, &state.machine(&machine_id)?, root.as_deref(), change).await
}

#[tauri::command]
async fn add_session_file(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
) -> Result<Option<String>, SshError> {
    let machine = state.machine(&machine_id)?;
    let directory = machine.session_directory(&session_id).await?;
    remote_files::upload_file(app, &machine, Some(&directory), "").await
}

#[tauri::command]
async fn upload_session_file(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
    name: String,
    data: String,
) -> Result<Option<String>, SshError> {
    // Bound clipboard and WebView file data before allocating the decoded buffer.
    const MAX_BYTES: usize = 24 * 1024 * 1024;
    if data.len() > MAX_BYTES.div_ceil(3) * 4 {
        return Err("每个文件不能超过 24 MiB。".into());
    }
    let bytes = STANDARD.decode(data).map_err(|_| "无法读取文件数据。")?;
    let machine = state.machine(&machine_id)?;
    let directory = machine.session_directory(&session_id).await?;
    remote_files::upload_bytes(&app, &machine, &directory, &name, &bytes).await
}

#[tauri::command]
async fn room_drop_files(
    webview: tauri::Webview,
    state: State<'_, AppState>,
    drop_id: String,
) -> Result<Vec<serde_json::Value>, String> {
    if !windows::is_workbench_window(webview.label()) { return Err("Invalid window".into()); }
    let paths = state.file_drop.lock().unwrap().take(&drop_id, Instant::now()).ok_or("Invalid drop")?;
    if paths.len() > 4 { return Err("最多添加 4 个附件。".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        use base64::{engine::general_purpose::STANDARD, Engine};
        use std::io::Read;
        let mut left = 4 * 1024 * 1024;
        paths.into_iter().map(|path| -> Result<_, String> {
            if !path.symlink_metadata().is_ok_and(|m| m.is_file()) { return Err("只支持普通文件。".into()); }
            let mut options = std::fs::OpenOptions::new();
            options.read(true);
            #[cfg(unix)]
            std::os::unix::fs::OpenOptionsExt::custom_flags(&mut options, libc::O_NOFOLLOW | libc::O_NONBLOCK);
            let file = options.open(&path).map_err(|e| e.to_string())?;
            if !file.metadata().is_ok_and(|m| m.is_file()) { return Err("只支持普通文件。".into()); }
            let mut bytes = Vec::new();
            file.take(left + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
            if bytes.len() as u64 > left { return Err("附件合计不能超过 4 MiB。".into()); }
            left -= bytes.len() as u64;
            Ok(serde_json::json!({"name":path.file_name().unwrap().to_string_lossy(), "data":STANDARD.encode(bytes)}))
        }).collect()
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn design_references(
    webview: tauri::Webview,
    state: State<'_, AppState>,
    drop_id: String,
) -> Result<Vec<String>, String> {
    if !windows::is_workbench_window(webview.label()) { return Err("Invalid window".into()); }
    let paths = state.file_drop.lock().unwrap().take(&drop_id, Instant::now()).ok_or("Invalid drop")?;
    if paths.len() > 3 { return Err("Too many references".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::Read;
        const LIMIT: u64 = 20 * 1024 * 1024;
        paths.into_iter().map(|path| {
            let metadata = path.symlink_metadata().map_err(|e| e.to_string())?;
            if !metadata.is_file() || metadata.len() > LIMIT { return Err("Invalid file".into()); }
            let mut bytes = Vec::new();
            std::fs::File::open(path).map_err(|e| e.to_string())?.take(LIMIT + 1)
                .read_to_end(&mut bytes).map_err(|e| e.to_string())?;
            let mime = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") { "png" }
                else if bytes.starts_with(b"\xff\xd8\xff") { "jpeg" }
                else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") { "webp" }
                else { return Err("Unsupported image".into()); };
            if bytes.len() as u64 > LIMIT { return Err("Image too large".into()); }
            Ok(format!("data:image/{mime};base64,{}", STANDARD.encode(bytes)))
        }).collect::<Result<Vec<_>, String>>()
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn drop_session_files(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
    drop_id: String,
) -> Result<remote_files::FileDropResult, SshError> {
    let paths = state
        .file_drop
        .lock()
        .unwrap()
        .take(&drop_id, Instant::now())
        .ok_or("无法确认拖入的文件，请重新拖入。")?;
    let machine = state.machine(&machine_id)?;
    let directory = machine.session_directory(&session_id).await?;
    remote_files::upload_dropped_files(&app, &machine, &directory, paths).await
}

#[tauri::command]
async fn codex_session_models(
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
) -> Result<Vec<ssh::CodexModel>, SshError> {
    state.machine(&machine_id)?.codex_models(&session_id).await
}

#[tauri::command]
async fn apply_agent_setting(
    state: State<'_, AppState>,
    attachment_id: String,
    selection: ssh::agent_settings::Selection,
) -> Result<(), SshError> {
    let (reply, result) = oneshot::channel();
    {
        let active = state.terminal.lock().unwrap();
        let attachment = active
            .get(&attachment_id)
            .filter(|attachment| !attachment.parked && !attachment.read_only)
            .ok_or("当前终端无法输入。")?;
        let target = attachment
            .session
            .as_ref()
            .and_then(|session| Some((session.settings_machine.clone()?, session.id.clone())))
            .ok_or("此终端没有 Agent 会话。")?;
        attachment
            .sender
            .try_send(TerminalCommand::ApplySetting(target, selection, reply))
            .map_err(|_| "终端暂时无法接收输入。")?;
    }
    result.await.map_err(|_| "终端连接已关闭。")?
}

#[tauri::command]
async fn session_terminal_state(
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
) -> Result<Option<ssh::SessionTerminalState>, SshError> {
    let machine = state.machine(&machine_id)?;
    // A different window may have left a warm client behind. A cold open
    // must not mistake our own retiring client for an external writer.
    let key = format!("{machine_id}:{session_id}");
    let retired = {
        let mut active = state.terminal.lock().unwrap();
        let before = active.len();
        active.retain(|_, item| !item.parked || item.session_key.as_deref() != Some(&key));
        active.len() != before
    };
    let latest = machine.session_terminal_state(&session_id).await?;
    if retired && latest.as_ref().is_some_and(|session| session.attached) {
        tokio::time::sleep(Duration::from_millis(100)).await;
        return machine.session_terminal_state(&session_id).await;
    }
    Ok(latest)
}

#[tauri::command]
async fn attach(
    webview: tauri::Webview,
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
    attachment_id: String,
    cols: u32,
    rows: u32,
    read_only: bool,
    slot: Option<u32>,
    events: Channel<TerminalEvent>,
) -> Result<(), SshError> {
    let machine = state.machine(&machine_id)?;
    let session_key = Some(format!("{machine_id}:{session_id}"));
    start_terminal(
        state.terminal.clone(),
        webview.label().to_owned(),
        attachment_id,
        slot.unwrap_or(0),
        session_key,
        read_only,
        Some(TerminalSession {
            id: session_id.clone(),
            settings_machine: Some(machine.clone()),
        }),
        Some(machine.clone()),
        events,
        machine.attach(&session_id, cols, rows, read_only),
    )
    .await
}

#[tauri::command]
async fn open_temporary_terminal(
    webview: tauri::Webview,
    state: State<'_, AppState>,
    machine_id: String,
    attachment_id: String,
    cols: u32,
    rows: u32,
    agent: Option<Agent>,
    cwd: Option<String>,
    events: Channel<TerminalEvent>,
) -> Result<(), SshError> {
    let machine = state.machine(&machine_id)?;
    start_terminal(
        state.temporary_terminal.clone(),
        webview.label().to_owned(),
        attachment_id,
        0,
        None,
        false,
        None,
        agent.map(|_| machine.clone()),
        events,
        machine.temporary_terminal(cols, rows, agent, cwd),
    )
    .await
}

async fn start_terminal(
    active: Arc<Mutex<HashMap<String, Attachment>>>,
    window: String,
    attachment_id: String,
    slot: u32,
    session_key: Option<String>,
    read_only: bool,
    session: Option<TerminalSession>,
    agent_machine: Option<Machine>,
    events: Channel<TerminalEvent>,
    open: impl Future<Output = Result<ssh::Terminal, SshError>>,
) -> Result<(), SshError> {
    let (sender, mut receiver) = mpsc::channel(64);
    let (stop, mut stopped) = oneshot::channel();

    if let Some(machine) = &agent_machine { machine.require_agent_machine()?; }
    {
        let mut attachments = active.lock().unwrap();
        insert_desktop_attachment(
            &mut attachments,
            attachment_id.clone(),
            Attachment {
                parked: false,
                window,
                slot,
                session_key,
                read_only,
                session,
                agent_machine,
                sender,
                _stop: stop,
            },
        )?;
    }

    let mut terminal = tokio::select! {
        biased;
        _ = &mut stopped => return Ok(()),
        terminal = open => match terminal {
            Ok(terminal) => terminal,
            Err(error) => {
                clear_attachment(&active, &attachment_id);
                return Err(error);
            }
        },
    };

    tauri::async_runtime::spawn(async move {
        let mut scrolls = tokio::task::JoinSet::new();
        // Keep the parser in the webview frozen. Resume by replaying the exact
        // byte stream in order, or reconnect if a complete replay is too big.
        let mut backlog: Option<Vec<u8>> = None;
        let expiry = tokio::time::sleep(Duration::ZERO);
        tokio::pin!(expiry);
        loop {
            tokio::select! {
                _ = &mut stopped => break,
                _ = &mut expiry, if backlog.is_some() => break,
                _ = scrolls.join_next(), if !scrolls.is_empty() => {},
                message = terminal.receive() => match message {
                    Some(ChannelMsg::Data { data } | ChannelMsg::ExtendedData { data, .. }) => {
                        if let Some(bytes) = &mut backlog {
                            if bytes.len() + data.len() > 128 * 1024 { break; }
                            bytes.extend_from_slice(&data);
                            continue;
                        }
                        let event = TerminalEvent::Data { data: STANDARD.encode(data) };
                        if events.send(event).is_err() {
                            break;
                        }
                    }
                    None | Some(ChannelMsg::Close | ChannelMsg::Eof | ChannelMsg::Failure) => break,
                    _ => {}
                },
                command = receiver.recv() => {
                    let result = match command {
                        Some(TerminalCommand::Park(parked)) => {
                            if parked {
                                expiry.as_mut().reset(tokio::time::Instant::now() + Duration::from_secs(300));
                                backlog = Some(Vec::new());
                            } else if let Some(bytes) = backlog.take().filter(|data| !data.is_empty()) {
                                if events.send(TerminalEvent::Data { data: STANDARD.encode(bytes) }).is_err() {
                                    break;
                                }
                            }
                            Ok(())
                        }
                        Some(TerminalCommand::Input(bytes)) => terminal.input(bytes).await,
                        Some(TerminalCommand::StageTied(text, target, reply)) => {
                            let result = if let Some((machine, session_id)) = target {
                                tokio::select! {
                                    biased;
                                    _ = &mut stopped => break,
                                    result = machine.stage_ready_tied(&session_id, &text) => result,
                                }
                            } else {
                                terminal.stage_tied(text).await
                            };
                            let _ = reply.send(result);
                            Ok(())
                        }
                        Some(TerminalCommand::Resize(cols, rows)) => terminal.resize(cols, rows).await,
                        Some(TerminalCommand::Scroll(session, lines, reply)) => {
                            let operation = terminal.scroll_history(&session, lines);
                            scrolls.spawn(async move { let _ = reply.send(operation.await); });
                            Ok(())
                        }
                        Some(TerminalCommand::ApplySetting(target, selection, reply)) => {
                            let result = tokio::select! {
                                biased;
                                _ = &mut stopped => break,
                                result = target.0.apply_agent_setting(&terminal, &target.1, selection) => result,
                            };
                            let _ = reply.send(result);
                            Ok(())
                        }
                        None => break,
                    };
                    if result.is_err() {
                        break;
                    }
                },
            }
        }

        scrolls.abort_all();
        clear_attachment(&active, &attachment_id);
        let _ = events.send(TerminalEvent::Closed);
        terminal.close().await;
    });
    Ok(())
}

fn clear_attachment(active: &Mutex<HashMap<String, Attachment>>, id: &str) {
    active.lock().unwrap().remove(id);
}

fn change_parking(
    active: &mut HashMap<String, Attachment>,
    window: &str,
    slot: u32,
    id: &str,
    key: &str,
    parked: bool,
) -> bool {
    if !parked && active.values().any(|item| item.window == window && item.slot == slot && !item.parked) {
        return false;
    }
    let Some(item) = active.get_mut(id) else { return false };
    if item.window != window || item.slot != slot || item.session_key.as_deref() != Some(key)
        || item.read_only || item.parked == parked || item.sender.try_send(TerminalCommand::Park(parked)).is_err()
    {
        return false;
    }
    item.parked = parked;
    true
}

#[tauri::command]
fn set_terminal_parked(
    webview: tauri::Webview,
    state: State<'_, AppState>,
    slot: u32,
    attachment_id: String,
    machine_id: String,
    session_id: String,
    parked: bool,
) -> bool {
    change_parking(&mut state.terminal.lock().unwrap(), webview.label(), slot,
        &attachment_id, &format!("{machine_id}:{session_id}"), parked)
}

#[tauri::command]
fn detach(state: State<'_, AppState>, attachment_id: String) {
    clear_attachment(&state.terminal, &attachment_id);
    clear_attachment(&state.temporary_terminal, &attachment_id);
}

fn terminal_command(state: &AppState, id: &str, command: TerminalCommand) -> Result<(), SshError> {
    let active = state.terminal.lock().unwrap();
    let temporary = state.temporary_terminal.lock().unwrap();
    let terminal = active.get(id)
        .filter(|attachment| !attachment.parked && (!attachment.read_only || matches!(command, TerminalCommand::Resize(..))))
        .or_else(|| temporary.get(id))
        .ok_or("当前终端无法输入。")?;
    terminal
        .sender
        .try_send(command)
        .map_err(|_| "终端暂时无法接收输入。".into())
}

#[tauri::command]
fn terminal_input(
    state: State<'_, AppState>,
    attachment_id: String,
    data: String,
) -> Result<(), SshError> {
    if data.len() > 262_144 {
        return Err("粘贴内容过大。".into());
    }
    terminal_command(&state, &attachment_id, TerminalCommand::Input(data.into_bytes()))
}

#[tauri::command]
async fn terminal_auto_tied(
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
    text: String,
) -> Result<bool, SshError> {
    let key = format!("{machine_id}:{session_id}");
    if state.terminal.lock().unwrap().values().any(|item| {
        item.read_only && item.session_key.as_deref() == Some(key.as_str())
    }) {
        return Ok(false);
    }
    state.machine(&machine_id)?.stage_ready_tied(&session_id, &text).await
}

#[tauri::command]
async fn terminal_stage_tied(
    webview: tauri::Webview,
    state: State<'_, AppState>,
    attachment_id: String,
    session_id: String,
    text: String,
) -> Result<bool, SshError> {
    let (reply, result) = oneshot::channel();
    {
        let active = state.terminal.lock().unwrap();
        let Some(attachment) = active.get(&attachment_id).filter(|item| item.window == webview.label() && !item.parked && !item.read_only
            && item.session.as_ref().is_some_and(|session| session.id == session_id))
            else { return Ok(false); };
        let target = attachment.session.as_ref().and_then(|session| {
            (cfg!(target_os = "macos") || Agent::from_session(&session.id) == Some(Agent::Antigravity))
                .then(|| session.settings_machine.clone()).flatten().map(|machine| (machine, session_id))
        });
        attachment.sender.try_send(TerminalCommand::StageTied(text, target, reply))
            .map_err(|_| "终端暂时无法接收输入。")?;
    }
    result.await.map_err(|_| "终端连接已关闭。")?
}

#[tauri::command]
async fn terminal_scroll_history(
    state: State<'_, AppState>,
    attachment_id: String,
    lines: i32,
) -> Result<(), SshError> {
    let (reply, result) = oneshot::channel();
    {
        let active = state.terminal.lock().unwrap();
        let attachment = active
            .get(&attachment_id)
            .filter(|terminal| !terminal.parked && !terminal.read_only)
            .ok_or("当前终端无法滚动会话历史。")?;
        let session = attachment.session.as_ref().ok_or("此终端没有会话历史。")?;
        attachment
            .sender
            .try_send(TerminalCommand::Scroll(
                session.id.clone(),
                lines.clamp(-120, 120),
                reply,
            ))
            .map_err(|_| "终端暂时无法接收输入。")?;
    }
    result.await.map_err(|_| "终端连接已关闭。")?
}

#[tauri::command]
fn terminal_resize(
    state: State<'_, AppState>,
    attachment_id: String,
    cols: u32,
    rows: u32,
) -> Result<(), SshError> {
    terminal_command(&state, &attachment_id, TerminalCommand::Resize(cols, rows))
}

#[cfg(target_os = "macos")]
#[tauri::command]
fn set_preview_accelerator(app: tauri::AppHandle, accelerator: Option<String>, design: Option<String>) -> Result<(), SshError> {
    let valid = |value: &Option<String>| !value.as_ref().is_some_and(|value| value.len() > 64 || !value.chars().all(|c| c.is_ascii_alphanumeric() || c == '+'));
    if !valid(&accelerator) || !valid(&design) {
        return Err("预览快捷键无效。".into());
    }
    if let Some(menu) = app.menu() {
        for entry in menu.items().map_err(|error| error.to_string())? {
            let Some(submenu) = entry.as_submenu() else { continue };
            for (id, value) in [("refresh-preview", &accelerator), ("preview-design", &design)] {
                if let Some(item) = submenu.get(id).as_ref().and_then(|item| item.as_menuitem()) {
                    item.set_accelerator(value.as_deref()).map_err(|error| error.to_string())?;
                }
            }
        }
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        );
    #[cfg(target_os = "android")]
    let builder = builder.plugin(tauri_plugin_fs::init()).plugin(file_open::plugin());
    #[cfg(target_os = "macos")]
    let builder = builder
        .manage(html_preview::Previews::default())
        .register_asynchronous_uri_scheme_protocol("happiest-preview", html_preview::serve)
        .menu(|app| {
            use tauri::menu::{Menu, MenuItem};

            let menu = Menu::default(app)?;
            for item in menu.items()? {
                if let Some(submenu) = item.as_submenu() {
                    let text = submenu.text()?;
                    if text == "File" {
                        submenu.prepend(&MenuItem::with_id(app, "new-window", "New Window", true, Some("Super+Shift+N"))?)?;
                    } else if text == "View" {
                        submenu.append(&MenuItem::with_id(app, "refresh-preview", "Refresh Preview", true, Some("Super+R"))?)?;
                        submenu.append(&MenuItem::with_id(app, "preview-design", "Web Preview Design Mode", true, Some("Alt+Shift+D"))?)?;
                    }
                }
            }
            Ok(menu)
        })
        .on_menu_event(|app, event| {
            use tauri::{Emitter, EventTarget};

            if event.id() == "refresh-preview" || event.id() == "preview-design" {
                if let Some(window) = app.get_focused_window() {
                    let _ = app.emit_to(EventTarget::webview(window.label()), event.id().as_ref(), ());
                }
            } else if event.id() == "new-window" {
                if let Some(window) = app.get_focused_window().filter(|w| windows::is_workbench_window(w.label())) {
                    let _ = app.emit_to(EventTarget::webview(window.label()), "new-window-request", ());
                } else if let Some(main) = app.get_webview_window("main") {
                    let _ = app.emit_to(EventTarget::webview(main.label()), "new-window-request", ());
                }
            }
        });
    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_barcode_scanner::init());
    #[cfg(target_os = "android")]
    let builder = builder
        .plugin(lan::update_phone::plugin())
        .plugin(android_back::plugin())
        .plugin(credentials::plugin())
        .plugin(terminal_clipboard::plugin());
    let builder = builder.manage(forwarding::Tunnels::default()).manage(todos::Watch::default()).manage(todos_model::Monitor::default())
        .manage(overview_brief::BriefGate::default());
    #[cfg(target_os = "macos")]
    let builder = builder.manage(menu_bar::MenuBar::default()).manage(web_preview::PreviewWindows::default()).manage(web_preview_design::PreviewDesign::default()).manage(web_preview_note::PreviewNotes::default()).manage(space_keys::SpaceKeys::default());
    #[cfg(target_os = "macos")]
    let builder = builder.manage(overleaf::Overleaf::default());

    builder
        .manage(lan::LanState::default())
        .manage(tied_room::Scheduler::default())
        .manage(windows::WindowManager::default())
        .setup(|app| {
            #[cfg(target_os = "macos")]
            trackpad::install(app.handle().clone());
            #[cfg(target_os = "macos")]
            web_preview::load_web_preview_windows(app.handle());
            #[cfg(target_os = "macos")]
            tauri::async_runtime::spawn(Machine::reap_detached_codex_servers());
            #[cfg(target_os = "macos")]
            tauri::async_runtime::spawn_blocking(dia_browser::upgrade);
            if let Ok(directory) = app.path().app_data_dir() {
                app.state::<windows::WindowManager>().set_storage_dir(&directory);
                if let Err(error) = app.state::<AppState>().removals.load(&directory) {
                    eprintln!("无法迁移旧会话归档 {error}");
                }
                match machine_store::MachineStore::load(directory.join("machines.json")) {
                    Ok(store) => *app.state::<AppState>().machine_store.lock().unwrap() = store,
                    Err(error) => eprintln!("无法加载机器列表 {error:?}"),
                }
                if let Err(error) = app.state::<forwarding::Tunnels>().load(directory.join("port-forwards.json")) {
                    eprintln!("无法加载端口转发 {error:?}");
                }
            }
            #[cfg(target_os = "macos")]
            windows::restore_saved_windows(app.handle());
            #[cfg(target_os = "macos")]
            overleaf::install(app.handle());
            app.state::<lan::LanState>().restore_phone(app.handle());
            #[cfg(target_os = "macos")]
            tauri::async_runtime::spawn(lan::discovery::advertise_mac());
            #[cfg(desktop)]
            {
                lan::host::load_workspace(app.handle());
                tauri::async_runtime::spawn(lan::host::restore_host(app.handle().clone()));
            }
            Ok(())
        })
        .manage(AppState::default())
        .on_window_event(|window, event| {
            #[cfg(target_os = "macos")]
            if matches!(event, WindowEvent::Destroyed) {
                web_preview::window_destroyed(window);
            }
            if windows::is_workbench_window(window.label()) {
                match event {
                    WindowEvent::Focused(true) => {
                        window.state::<windows::WindowManager>().note_focus(window.label());
                    }
                    #[cfg(target_os = "macos")]
                    WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
                        let scale = window.scale_factor().unwrap_or(1.0);
                        if let (Ok(pos), Ok(size)) = (window.outer_position(), window.inner_size()) {
                            window.state::<windows::WindowManager>().update_bounds(
                                window.label(),
                                (pos.x as f64 / scale).round() as i32,
                                (pos.y as f64 / scale).round() as i32,
                                (size.width as f64 / scale).round() as u32,
                                (size.height as f64 / scale).round() as u32,
                            );
                        }
                    }
                    WindowEvent::DragDrop(drag) => {
                        use tauri::{Emitter, EventTarget};
                        let payload = match drag {
                            tauri::DragDropEvent::Enter { paths, position } => Some(NativeFileDragEvent::Enter {
                                position: NativeFileDragPosition { x: position.x, y: position.y },
                                count: paths.len(),
                            }),
                            tauri::DragDropEvent::Over { position } => Some(NativeFileDragEvent::Over {
                                position: NativeFileDragPosition { x: position.x, y: position.y },
                            }),
                            tauri::DragDropEvent::Drop { paths, position } => {
                                let names = paths
                                    .iter()
                                    .map(|path| {
                                        path.file_name()
                                            .map(|name| name.to_string_lossy().into_owned())
                                            .unwrap_or_default()
                                    })
                                    .collect();
                                window
                                    .state::<AppState>()
                                    .file_drop
                                    .lock()
                                    .unwrap()
                                    .record(paths.clone(), Instant::now())
                                    .map(|id| NativeFileDragEvent::Drop {
                                        id,
                                        position: NativeFileDragPosition { x: position.x, y: position.y },
                                        names,
                                    })
                            }
                            tauri::DragDropEvent::Leave => Some(NativeFileDragEvent::Leave),
                            _ => None,
                        };
                        if let Some(payload) = payload {
                            let _ = window.app_handle().emit_to(
                                EventTarget::webview(window.label()),
                                "happiest-file-drag",
                                payload,
                            );
                        }
                    }
                    WindowEvent::Destroyed => {
                        let label = window.label();
                        window.state::<todos::Watch>().close_window(label);
                        #[cfg(any(target_os = "macos", mobile))]
                        very_happy::socket::close_window(label);
                        lan::release_bridge_relay(&window.state::<lan::LanState>(), label);
                        tied_room::release(&window.state::<tied_room::Scheduler>(), label);
                        window.state::<AppState>().terminal.lock().unwrap().retain(|_, a| a.window != label);
                        window.state::<AppState>().temporary_terminal.lock().unwrap().retain(|_, a| a.window != label);
                        #[cfg(target_os = "macos")]
                        space_keys::forget(window.app_handle(), label);
                        let remaining = windows::handle_window_destroyed(window.app_handle(), label);
                        #[cfg(target_os = "macos")]
                        menu_bar::closed(window.app_handle(), label, remaining);
                        if remaining == 0 {
                            window.state::<forwarding::Tunnels>().clear();
                        }
                    }
                    _ => {}
                }
            }
        })
        .invoke_handler({
            let dispatch: Box<dyn Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync> = Box::new(tauri::generate_handler![
            #[cfg(desktop)]
            lan::host::lan_host_offer,
            #[cfg(desktop)]
            lan::host::lan_host_status,
            #[cfg(desktop)]
            lan::host::lan_host_publish,
            #[cfg(desktop)]
            lan::host::lan_host_publish_spaces,
            #[cfg(desktop)]
            lan::host::lan_host_workspace,
            #[cfg(desktop)]
            lan::host::lan_host_stop,
            #[cfg(desktop)]
            lan::host::lan_host_revoke,
            #[cfg(desktop)]
            lan::update_host::lan_host_stage_update,
            #[cfg(target_os = "android")]
            lan::update_phone::lan_android_check,
            #[cfg(target_os = "android")]
            lan::update_phone::lan_android_download,
            #[cfg(target_os = "android")]
            lan::update_phone::lan_android_install,
            #[cfg(target_os = "android")]
            android_back::android_back,
            #[cfg(target_os = "android")]
            android_back::android_system_bars,
            #[cfg(target_os = "android")]
            android_back::android_background_sync,
            #[cfg(target_os = "android")]
            android_back::android_room_notifications,
            #[cfg(target_os = "android")]
            lan::background::lan_background_cache,
            lan::lan_phone_status,
            lan::lan_phone_pair,
            lan::lan_phone_edit,
            lan::lan_phone_forget,
            lan::lan_phone_call,
            #[cfg(desktop)]
            experiments::experiments_action,
            #[cfg(desktop)]
            experiments::experiments_publish,
            todos::todos_action,
            todos::todos_watch,
            todos::todos_unwatch,
            todos::todos_publish,
            todos::todos_phone_cache,
            todos::todos_phone_watch,
            todos_model::todos_models,
            todos_model::todos_associate,
            overview_brief::overview_brief,
            #[cfg(target_os = "macos")]
            autopilot::autopilot_check,
            lan::lan_mac_file_preview,
            lan::room_artifact_preview,
            lan::room_artifact_action,
            lan::terminal::lan_mac_attach,
            #[cfg(target_os = "android")]
            lan::discovery::discover_macs,
            can_remember_credentials,
            local_machine,
            install_missing_agents,
            connect,
            #[cfg(target_os = "macos")]
            ssh_config_aliases,
            #[cfg(target_os = "macos")]
            tailscale::tailscale_status,
            #[cfg(target_os = "macos")]
            tailscale::tailscale_login,
            answer_ssh_challenge,
            verify_ssh_host,
            machine_store_load,
            machine_groups::probe_gateway_machine,
            machine_store_save,
            machine_store_import,
            forget_credential,
            probe_machine,
            list_sessions,
            open_web_link,
            #[cfg(target_os = "macos")]
            dia_browser::dia_browser_status,
            #[cfg(target_os = "macos")]
            dia_browser::dia_design_publish,
            #[cfg(target_os = "macos")]
            dia_browser::dia_design_take,
            #[cfg(target_os = "macos")]
            dia_browser::dia_design_done,
            #[cfg(target_os = "macos")]
            overleaf::overleaf_ui,
            #[cfg(target_os = "macos")]
            dia_browser::dia_browser_install,
            #[cfg(target_os = "macos")]
            dia_browser::dia_browser_uninstall,
            #[cfg(target_os = "macos")]
            dia_browser::dia_browser_revoke,
            #[cfg(target_os = "macos")]
            dia_browser::dia_browser_reveal,
            #[cfg(target_os = "macos")]
            web_preview::web_preview_layout,
            #[cfg(target_os = "macos")]
            web_preview::web_preview_action,
            #[cfg(target_os = "macos")]
            web_preview::web_preview_history,
            #[cfg(target_os = "macos")]
            web_preview_design::web_preview_design,
            #[cfg(target_os = "macos")]
            menu_bar::menu_subscribe,
            #[cfg(target_os = "macos")]
            menu_bar::menu_update,
            #[cfg(target_os = "macos")]
            mac_panels::mac_panel,
            #[cfg(target_os = "macos")]
            mac_panels::mac_form,
            #[cfg(target_os = "macos")]
            space_keys::set_space_preview_keys,
            #[cfg(target_os = "macos")]
            web_preview::open_web_preview_window,
            #[cfg(target_os = "macos")]
            web_preview::list_web_preview_windows,
            #[cfg(target_os = "macos")]
            web_preview::manage_web_preview_window,
            forwarding::list_port_forwards,
            forwarding::start_port_forward,
            forwarding::rename_port_forward,
            forwarding::retry_port_forward,
            forwarding::stop_port_forward,
            session_removals,
            local_session_history,
            resume_local_session,
            resume_exited_session,
            create_session,
            tied_exchange,
            end_session,
            rotation_context,
            archive_workspace,
            git_tools,
            machine_status,
            machine_agent_usage,
            remote_directory,
            remote_browse_path,
            remote_recent,
            remote_missing_paths,
            remote_preview,
            remote_read_text,
            remote_save_text,
            remote_download,
            remote_open_external,
            open_local_directory,
            remote_file_change,
            add_session_file,
            upload_session_file,
            room_drop_files,
            design_references,
            drop_session_files,
            codex_session_models,
            apply_agent_setting,
            session_terminal_state,
            attach,
            set_terminal_parked,
            open_temporary_terminal,
            detach,
            terminal_input,
            terminal_clipboard::terminal_clipboard_write,
            #[cfg(target_os = "macos")]
            set_preview_accelerator,
            #[cfg(any(target_os = "macos", mobile))]
            very_happy::account::vh_account,
            #[cfg(any(target_os = "macos", mobile))]
            very_happy::socket::vh_socket_open,
            #[cfg(any(target_os = "macos", mobile))]
            very_happy::socket::vh_socket_write,
            #[cfg(any(target_os = "macos", mobile))]
            very_happy::socket::vh_socket_close,
            very_happy::vh_bind,
            very_happy::vh_reply,
            very_happy::vh_output,
            terminal_auto_tied,
            terminal_stage_tied,
            tied_room::tied_room_claim,
            tied_room::tied_room_wake,
            lan::tied_publish_room_asks,
            lan::tied_publish_bridges,
            lan::tied_read_bridges,
            lan::tied_claim_bridge_relay,
            terminal_resize,
            terminal_scroll_history,
            windows::window_seed,
            windows::save_window_state,
            windows::ownership_snapshot,
            windows::claim_session,
            windows::release_session,
            windows::focus_owner_window,
            windows::broadcast_shared_sync,
            #[cfg(target_os = "macos")]
            windows::create_workbench_window,
            #[cfg(target_os = "macos")]
            windows::set_new_window_accelerator
            ]);
            move |invoke: tauri::ipc::Invoke<tauri::Wry>| {
                #[cfg(target_os = "macos")]
                if !web_preview::allows_app_command(invoke.message.webview_ref().label(), invoke.message.command()) {
                    invoke.resolver.reject("This preview cannot access Happiest commands.");
                    return true;
                }
                dispatch(invoke)
            }
        })
        .build({
            let context = tauri::generate_context!();
            #[cfg(target_os = "macos")]
            let context = {
                let mut context = context;
                if let Some(main) = context.config_mut().app.windows.iter_mut().find(|w| w.label == "main") {
                    let pos = windows::traffic_lights();
                    main.traffic_light_position = Some(tauri::utils::config::LogicalPosition { x: pos.x, y: pos.y });
                }
                context
            };
            context
        })
        .expect("Happiest failed to launch")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if matches!(_event, tauri::RunEvent::Exit) { trackpad::remove(); }
            #[cfg(target_os = "macos")]
            if matches!(_event, tauri::RunEvent::ExitRequested { .. }) {
                let windows = _app.webview_windows();
                _app.state::<windows::WindowManager>().save_live_windows(windows.keys().map(String::as_str));
            }
        });
}

#[cfg(test)]
mod file_drop_tests {
    use super::*;

    #[test]
    fn receipts_are_single_use_expire_and_reject_unknown_ids() {
        let mut receipts = FileDropReceipts::default();
        let t0 = Instant::now();

        // Unknown id is rejected.
        assert!(receipts.take("unknown-id", t0).is_none());

        // Empty or oversized drops are not recorded.
        assert!(receipts.record(vec![], t0).is_none());
        let too_many = (0..65).map(|i| PathBuf::from(format!("/tmp/f{i}"))).collect();
        assert!(receipts.record(too_many, t0).is_none());

        // Valid drop produces a token usable exactly once.
        let paths_a = vec![PathBuf::from("/tmp/中文 文件.txt"), PathBuf::from("/tmp/b.png")];
        let paths_b = vec![PathBuf::from("/tmp/c.pdf")];
        let id_a = receipts.record(paths_a.clone(), t0).expect("id_a");
        let id_b = receipts.record(paths_b.clone(), t0).expect("id_b");
        assert_ne!(id_a, id_b);

        // Second drop does not overwrite the first drop's receipt.
        assert_eq!(receipts.take(&id_a, t0 + Duration::from_secs(5)), Some(paths_a));
        // Second consumption of the same token fails.
        assert!(receipts.take(&id_a, t0 + Duration::from_secs(6)).is_none());

        // Expired token (> 30s) is rejected.
        assert!(receipts.take(&id_b, t0 + FILE_DROP_TTL + Duration::from_secs(1)).is_none());
    }
}

#[cfg(test)]
mod terminal_slot_tests {
    use super::*;

    #[test]
    fn parked_terminal_survives_slot_reuse_but_rejects_stale_input_and_takeover() {
        let state = AppState::default();
        let mut active = state.terminal.lock().unwrap();
        let mut receivers = Vec::new();
        for id in ["first", "second"] {
            let (sender, receiver) = mpsc::channel(8);
            receivers.push(receiver);
            let (stop, _) = oneshot::channel();
            insert_desktop_attachment(&mut active, id.into(), Attachment {
                parked: false, window: "main".into(), slot: 1, session_key: Some(id.into()),
                read_only: false, session: None, agent_machine: None, sender, _stop: stop,
            }).unwrap();
            if id == "first" { assert!(change_parking(&mut active, "main", 1, id, id, true)); }
        }
        assert_eq!(active.len(), 2);
        assert!(!change_parking(&mut active, "main", 1, "first", "first", false));
        drop(active);
        assert!(terminal_command(&state, "first", TerminalCommand::Input(vec![1])).is_err());
        let mut active = state.terminal.lock().unwrap();
        active.remove("second");
        assert!(!change_parking(&mut active, "other", 1, "first", "first", false));
        assert!(!change_parking(&mut active, "main", 1, "first", "other", false));
        assert!(change_parking(&mut active, "main", 1, "first", "first", false));
        assert!(matches!(receivers[0].try_recv(), Ok(TerminalCommand::Park(true))));
        assert!(matches!(receivers[0].try_recv(), Ok(TerminalCommand::Park(false))));
    }

    #[cfg(target_os = "macos")]
    #[tokio::test]
    #[ignore = "requires tmux and an isolated TMUX_TMPDIR"]
    async fn parked_tmux_replays_then_drops_a_flood_without_ending_the_session() {
        use tokio::time::{sleep, timeout};
        assert!(std::env::var_os("TMUX_TMPDIR").is_some());
        let machine = Machine::local();
        let id = format!("codex-{}", uuid::Uuid::new_v4());
        let tmux = "tmux -u -L happiest-prototype -f /dev/null";
        let script = r#"stty -echo; echo READY; read a; echo FIRST; sleep .05; echo SECOND; read b; yes 0123456789abcdef | head -n 30000; sleep 30"#;
        machine.capture(format!("{tmux} new-session -d -s {id} '{script}'")).await.unwrap();
        let active = Arc::new(Mutex::new(HashMap::new()));
        let (tx, mut rx) = mpsc::unbounded_channel();
        let events = Channel::new(move |body| {
            let value = body.deserialize::<serde_json::Value>().unwrap();
            let _ = tx.send(value["data"].as_str().map(|s| STANDARD.decode(s).unwrap()));
            Ok(())
        });
        let key = format!("local:{id}");
        start_terminal(active.clone(), "main".into(), "client".into(), 0, Some(key.clone()),
            false, None, None, events, machine.attach(&id, 80, 24, false)).await.unwrap();
        let park = |value| assert!(change_parking(&mut active.lock().unwrap(), "main", 0, "client", &key, value));
        timeout(Duration::from_secs(5), async {
            let mut screen = Vec::new();
            while !String::from_utf8_lossy(&screen).contains("READY") {
                screen.extend(rx.recv().await.unwrap().unwrap());
            }
        }).await.unwrap();
        park(true);
        sleep(Duration::from_millis(100)).await;
        while rx.try_recv().is_ok() {}
        machine.capture(format!("{tmux} send-keys -t '{id}:' Enter")).await.unwrap();
        sleep(Duration::from_millis(300)).await;
        assert!(rx.try_recv().is_err());
        park(false);
        let bytes = timeout(Duration::from_secs(3), rx.recv()).await.unwrap().unwrap().unwrap();
        let replay = String::from_utf8_lossy(&bytes);
        assert!(replay.find("FIRST").unwrap() < replay.find("SECOND").unwrap());
        park(true);
        sleep(Duration::from_millis(100)).await;
        machine.capture(format!("{tmux} send-keys -t '{id}:' Enter")).await.unwrap();
        assert!(timeout(Duration::from_secs(8), rx.recv()).await.unwrap().unwrap().is_none());
        assert!(active.lock().unwrap().is_empty());
        assert!(machine.session_terminal_state(&id).await.unwrap().is_some());
        machine.capture(format!("{tmux} kill-session -t '={id}'")).await.unwrap();
    }

    #[tokio::test]
    async fn retained_space_slot_reaches_open_without_evicting_visible_slot() {
        let active = Arc::new(Mutex::new(HashMap::new()));
        let (sender, _) = mpsc::channel(2);
        let (stop, _stopped) = oneshot::channel();
        active.lock().unwrap().insert("visible".into(), Attachment {
            parked: false,
            window: "main".into(), slot: 0, session_key: Some("local:visible".into()), read_only: false,
            session: None, agent_machine: None, sender, _stop: stop,
        });
        let observed = active.clone();
        let result = start_terminal(active.clone(), "main".into(), "retained".into(), 300,
            Some("local:retained".into()), false, None, None, Channel::new(|_| Ok(())), async move {
                let entries = observed.lock().unwrap();
                assert!(entries.contains_key("visible"));
                assert_eq!(entries["retained"].slot, 300);
                Err::<ssh::Terminal, SshError>("fixture reached terminal open".into())
            }).await;
        assert!(matches!(result, Err(SshError::Message { message }) if message == "fixture reached terminal open"));
        assert!(active.lock().unwrap().contains_key("visible"));
        assert!(!active.lock().unwrap().contains_key("retained"));
    }

    #[test]
    fn terminal_input_and_detach_use_the_attachment_id() {
        let state = AppState::default();
        let mut receivers = Vec::new();
        for (slot, id) in [(0, "upper"), (1, "lower")] {
            let (sender, receiver) = mpsc::channel(2);
            let (stop, _) = oneshot::channel();
            state.terminal.lock().unwrap().insert(id.into(), Attachment {
                parked: false,
                window: "main".into(), slot, session_key: None, read_only: false, session: None, agent_machine: None, sender, _stop: stop,
            });
            receivers.push(receiver);
        }
        terminal_command(&state, "lower", TerminalCommand::Input(b"b".to_vec())).unwrap();
        terminal_command(&state, "upper", TerminalCommand::Input(b"a".to_vec())).unwrap();
        assert!(matches!(receivers[0].try_recv(), Ok(TerminalCommand::Input(bytes)) if bytes == b"a"));
        assert!(matches!(receivers[1].try_recv(), Ok(TerminalCommand::Input(bytes)) if bytes == b"b"));
        clear_attachment(&state.terminal, "upper");
        assert!(terminal_command(&state, "upper", TerminalCommand::Input(vec![0])).is_err());
        assert!(terminal_command(&state, "lower", TerminalCommand::Input(vec![1])).is_ok());
    }

    #[test]
    fn single_desktop_attachment_per_session_evicts_previous_window() {
        let mut attachments = HashMap::new();
        let make = |window: &str, slot: u32, session_key: &str| {
            let (sender, _rx) = mpsc::channel(2);
            let (stop, _stopped) = oneshot::channel();
            Attachment {
                parked: false,
                window: window.into(),
                slot,
                session_key: Some(session_key.into()),
                read_only: false,
                session: None,
                agent_machine: None,
                sender,
                _stop: stop,
            }
        };

        insert_desktop_attachment(&mut attachments, "att-main".into(), make("main", 0, "local:s1")).unwrap();
        insert_desktop_attachment(&mut attachments, "att-other-session".into(), make("workbench-1", 1, "local:s2")).unwrap();
        assert_eq!(attachments.len(), 2);

        // Second window attaching the same session_key evicts main's attachment; never two attachments for local:s1.
        insert_desktop_attachment(&mut attachments, "att-win1".into(), make("workbench-1", 0, "local:s1")).unwrap();
        assert!(!attachments.contains_key("att-main"));
        assert!(attachments.contains_key("att-win1"));
        assert!(attachments.contains_key("att-other-session"));
        let count_s1 = attachments
            .values()
            .filter(|a| a.session_key.as_deref() == Some("local:s1"))
            .count();
        assert_eq!(count_s1, 1);
    }
}
