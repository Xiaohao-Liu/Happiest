mod agent_usage;
#[cfg(target_os = "android")]
mod android_back;
mod credentials;
#[cfg(target_os = "macos")]
mod dia_browser;
mod forwarding;
#[cfg(target_os = "macos")]
mod html_preview;
mod lan;
mod machine_store;
mod remote_files;
mod remote_status;
mod session_removal;
mod ssh;
#[cfg(target_os = "macos")]
mod trackpad;
#[cfg(target_os = "macos")]
mod web_preview;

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

struct FileDrop {
    paths: Vec<PathBuf>,
    received: Instant,
}

#[derive(Default)]
struct AppState {
    machines: Arc<Mutex<HashMap<String, Machine>>>,
    terminal: Arc<Mutex<Option<Attachment>>>,
    temporary_terminal: Arc<Mutex<Option<Attachment>>>,
    removals: Arc<session_removal::Removals>,
    machine_store: Arc<Mutex<machine_store::MachineStore>>,
    file_drop: Mutex<Option<FileDrop>>,
}

#[tauri::command]
fn machine_store_load(state: State<'_, AppState>) -> machine_store::Snapshot {
    state.machine_store.lock().unwrap().snapshot()
}

#[tauri::command]
fn machine_store_save(state: State<'_, AppState>, profiles: Vec<serde_json::Value>) -> Result<(), SshError> {
    state.machine_store.lock().unwrap().save_profiles(profiles)
}

#[tauri::command]
fn machine_store_import(
    state: State<'_, AppState>,
    profiles: Vec<serde_json::Value>,
    host_keys: std::collections::BTreeMap<String, String>,
) -> Result<machine_store::Snapshot, SshError> {
    state.machine_store.lock().unwrap().import(profiles, host_keys)
}

#[tauri::command]
fn session_removals(state: State<'_, AppState>) -> std::collections::BTreeSet<String> {
    state.removals.keys()
}

impl AppState {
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
    id: String,
    read_only: bool,
    session: Option<TerminalSession>,
    sender: mpsc::Sender<TerminalCommand>,
    _stop: oneshot::Sender<()>,
}

struct TerminalSession {
    id: String,
    settings_machine: Option<Machine>,
}

enum TerminalCommand {
    Input(Vec<u8>),
    StageTied(String, oneshot::Sender<Result<(), SshError>>),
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
) -> Result<Connection, SshError> {
    let account = credentials::account(&host, port, &username);
    let using_saved = login.is_none();
    let login = match login {
        Some(login) => login,
        None => credentials::load(&app, &account).await?,
    };
    let to_store = if remember && !using_saved {
        Some(Zeroizing::new(
            serde_json::to_vec(&login).map_err(|_| "无法准备 SSH 凭据。")?,
        ))
    } else {
        None
    };
    // Only a fingerprint the user just confirmed comes from the UI; saved pins stay in Rust.
    let expected = trusted
        .clone()
        .or_else(|| state.machine_store.lock().unwrap().host_key(&host, port));
    let (pin_host, pin_port) = (host.clone(), port);
    let machine = Machine::new(host, port, username, login, expected)?;
    state.removals.retry_legacy(&machine, &account).await;
    let listing = machine.sessions().await?;
    if let Some(fingerprint) = &trusted {
        if let Err(error) = state
            .machine_store
            .lock()
            .unwrap()
            .trust_host_key(&pin_host, pin_port, fingerprint)
        {
            eprintln!("无法保存主机指纹 {error:?}");
        }
    }
    state
        .machines
        .lock()
        .unwrap()
        .insert(account.clone(), machine.clone());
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
        warning,
    })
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
    state.removals.retry_legacy(&machine, &machine_id).await;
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
    payload: serde_json::Value,
) -> Result<serde_json::Value, SshError> {
    state.machine(&machine_id)?.tied_exchange(&group, &operation, payload).await
}

#[tauri::command]
async fn end_session(
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
) -> Result<(), SshError> {
    state.removals.end(&state.machine(&machine_id)?, &machine_id, &session_id).await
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
    agent_usage::read(&state.machine(&machine_id)?, refresh_claude.unwrap_or(false), quota_agents.as_deref(), quota_only.unwrap_or(false)).await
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
async fn drop_session_files(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
    paths: Vec<PathBuf>,
) -> Result<remote_files::FileDropResult, SshError> {
    if paths.is_empty() || paths.len() > 64 {
        return Err("每次可拖入 1 至 64 个文件。".into());
    }
    {
        let mut drop = state.file_drop.lock().unwrap();
        if !drop.as_ref().is_some_and(|receipt| {
            receipt.received.elapsed() <= Duration::from_secs(30) && receipt.paths == paths
        }) {
            return Err("无法确认拖入的文件，请重新拖入。".into());
        }
        drop.take();
    }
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
            .as_ref()
            .filter(|attachment| attachment.id == attachment_id && !attachment.read_only)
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
    state
        .machine(&machine_id)?
        .session_terminal_state(&session_id)
        .await
}

#[tauri::command]
async fn attach(
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
    attachment_id: String,
    cols: u32,
    rows: u32,
    read_only: bool,
    events: Channel<TerminalEvent>,
) -> Result<(), SshError> {
    let machine = state.machine(&machine_id)?;
    start_terminal(
        state.terminal.clone(),
        attachment_id,
        read_only,
        Some(TerminalSession {
            id: session_id.clone(),
            settings_machine: Some(machine.clone()),
        }),
        events,
        machine.attach(&session_id, cols, rows, read_only),
    )
    .await
}

#[tauri::command]
async fn open_temporary_terminal(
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
        attachment_id,
        false,
        None,
        events,
        machine.temporary_terminal(cols, rows, agent, cwd),
    )
    .await
}

async fn start_terminal(
    active: Arc<Mutex<Option<Attachment>>>,
    attachment_id: String,
    read_only: bool,
    session: Option<TerminalSession>,
    events: Channel<TerminalEvent>,
    open: impl Future<Output = Result<ssh::Terminal, SshError>>,
) -> Result<(), SshError> {
    let (sender, mut receiver) = mpsc::channel(64);
    let (stop, mut stopped) = oneshot::channel();

    *active.lock().unwrap() = Some(Attachment {
        id: attachment_id.clone(),
        read_only,
        session,
        sender,
        _stop: stop,
    });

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
        loop {
            tokio::select! {
                _ = &mut stopped => break,
                _ = scrolls.join_next(), if !scrolls.is_empty() => {},
                message = terminal.receive() => match message {
                    Some(ChannelMsg::Data { data } | ChannelMsg::ExtendedData { data, .. }) => {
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
                        Some(TerminalCommand::Input(bytes)) => terminal.input(bytes).await,
                        Some(TerminalCommand::StageTied(text, reply)) => {
                            let result = terminal.stage_tied(text).await;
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
        terminal.close().await;
        clear_attachment(&active, &attachment_id);
        let _ = events.send(TerminalEvent::Closed);
    });
    Ok(())
}

fn clear_attachment(active: &Mutex<Option<Attachment>>, id: &str) {
    let mut active = active.lock().unwrap();
    if active.as_ref().is_some_and(|terminal| terminal.id == id) {
        active.take();
    }
}

#[tauri::command]
fn detach(state: State<'_, AppState>, attachment_id: String) {
    clear_attachment(&state.terminal, &attachment_id);
    clear_attachment(&state.temporary_terminal, &attachment_id);
}

fn terminal_command(state: &AppState, id: &str, command: TerminalCommand) -> Result<(), SshError> {
    let active = state.terminal.lock().unwrap();
    let temporary = state.temporary_terminal.lock().unwrap();
    let terminal = active
        .as_ref()
        .filter(|attachment| {
            attachment.id == id
                && (!attachment.read_only || matches!(command, TerminalCommand::Resize(..)))
        })
        .or_else(|| temporary.as_ref().filter(|attachment| attachment.id == id))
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
async fn terminal_stage_tied(
    state: State<'_, AppState>,
    attachment_id: String,
    session_id: String,
    text: String,
) -> Result<(), SshError> {
    let (reply, result) = oneshot::channel();
    {
        let active = state.terminal.lock().unwrap();
        let attachment = active.as_ref().filter(|item| item.id == attachment_id && !item.read_only
            && item.session.as_ref().is_some_and(|session| session.id == session_id))
            .ok_or("目标终端已切换或进入只读模式。")?;
        attachment.sender.try_send(TerminalCommand::StageTied(text, reply))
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
            .as_ref()
            .filter(|terminal| terminal.id == attachment_id && !terminal.read_only)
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        );
    #[cfg(target_os = "macos")]
    let builder = builder
        .manage(html_preview::Previews::default())
        .register_asynchronous_uri_scheme_protocol("happiest-preview", html_preview::serve)
        .menu(|app| {
            use tauri::menu::{Menu, MenuItem};

            let menu = Menu::default(app)?;
            for item in menu.items()? {
                if let Some(submenu) = item.as_submenu() {
                    if submenu.text()? == "View" {
                        submenu.append(&MenuItem::with_id(app, "refresh-preview", "Refresh Preview", true, Some("Super+R"))?)?;
                        break;
                    }
                }
            }
            Ok(menu)
        })
        .on_menu_event(|app, event| {
            use tauri::{Emitter, EventTarget};

            if event.id() == "refresh-preview" {
                if let Some(window) = app.get_focused_window() {
                    let _ = app.emit_to(EventTarget::webview(window.label()), "refresh-preview", ());
                }
            }
        });
    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_barcode_scanner::init());
    #[cfg(target_os = "android")]
    let builder = builder
        .plugin(lan::update_phone::plugin())
        .plugin(android_back::plugin())
        .plugin(credentials::plugin());
    let builder = builder.manage(forwarding::Tunnels::default());
    builder
        .manage(lan::LanState::default())
        .setup(|app| {
            #[cfg(target_os = "macos")]
            trackpad::install(app.handle().clone());
            #[cfg(target_os = "macos")]
            tauri::async_runtime::spawn(Machine::reap_detached_codex_servers());
            #[cfg(target_os = "macos")]
            tauri::async_runtime::spawn_blocking(dia_browser::upgrade);
            if let Ok(directory) = app.path().app_data_dir() {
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
            if window.label() == "main" {
                if let WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                    *window.state::<AppState>().file_drop.lock().unwrap() = (1..=64).contains(&paths.len())
                        .then(|| FileDrop { paths: paths.clone(), received: Instant::now() });
                }
            }
            if window.label() == "main" && matches!(event, WindowEvent::Destroyed) {
                #[cfg(target_os = "macos")]
                trackpad::remove();
                window.state::<AppState>().terminal.lock().unwrap().take();
                window.state::<AppState>().temporary_terminal.lock().unwrap().take();
                window.state::<forwarding::Tunnels>().clear();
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
            lan::lan_phone_status,
            lan::lan_phone_pair,
            lan::lan_phone_forget,
            lan::lan_phone_call,
            lan::lan_mac_file_preview,
            lan::terminal::lan_mac_attach,
            #[cfg(target_os = "android")]
            lan::discovery::discover_macs,
            can_remember_credentials,
            local_machine,
            install_missing_agents,
            connect,
            machine_store_load,
            machine_store_save,
            machine_store_import,
            forget_credential,
            probe_machine,
            list_sessions,
            open_web_link,
            #[cfg(target_os = "macos")]
            dia_browser::dia_browser_status,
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
            web_preview::open_web_preview_window,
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
            machine_status,
            machine_agent_usage,
            remote_directory,
            remote_browse_path,
            remote_recent,
            remote_preview,
            remote_read_text,
            remote_save_text,
            #[cfg(target_os = "macos")]
            html_preview::start_html_preview,
            #[cfg(target_os = "macos")]
            html_preview::close_html_preview,
            remote_download,
            remote_open_external,
            open_local_directory,
            remote_file_change,
            add_session_file,
            upload_session_file,
            drop_session_files,
            codex_session_models,
            apply_agent_setting,
            session_terminal_state,
            attach,
            open_temporary_terminal,
            detach,
            terminal_input,
            terminal_stage_tied,
            terminal_resize,
            terminal_scroll_history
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
        .run(tauri::generate_context!())
        .expect("Happiest failed to launch");
}
