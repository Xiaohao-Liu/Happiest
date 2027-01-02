// Shared by the native workbench and the headless engine. The adapters in lib.rs
// and server.rs supply the event channel, window identity and credential store.
#[derive(Default)]
struct AppState {
    machines: Arc<Mutex<HashMap<String, Machine>>>,
    terminal: Arc<Mutex<HashMap<String, Attachment>>>,
    temporary_terminal: Arc<Mutex<HashMap<String, Attachment>>>,
    removals: Arc<session_removal::Removals>,
    machine_store: Arc<Mutex<machine_store::MachineStore>>,
    #[cfg(not(happiest_server))]
    file_drop: Mutex<FileDropReceipts>,
    ssh_challenges: ssh::interactive_auth::Challenges,
}

#[cfg_attr(not(happiest_server), tauri::command)]
fn machine_store_load(state: State<'_, AppState>) -> machine_store::Snapshot {
    state.machine_store.lock().unwrap().snapshot()
}

#[cfg_attr(not(happiest_server), tauri::command)]
fn machine_store_save(state: State<'_, AppState>, profiles: Vec<serde_json::Value>) -> Result<(), SshError> {
    state.machine_store.lock().unwrap().save_profiles(profiles)?;
    state.update_group_restrictions();
    Ok(())
}

#[cfg_attr(not(happiest_server), tauri::command)]
fn machine_store_import(
    state: State<'_, AppState>,
    profiles: Vec<serde_json::Value>,
    host_keys: std::collections::BTreeMap<String, String>,
) -> Result<machine_store::Snapshot, SshError> {
    let result = state.machine_store.lock().unwrap().import(profiles, host_keys)?;
    state.update_group_restrictions();
    Ok(result)
}

#[cfg_attr(not(happiest_server), tauri::command)]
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
            && !(session_key.is_some() && existing.session_key == session_key
                && (!cfg!(happiest_server) || !existing.read_only && !attachment.read_only))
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

#[cfg_attr(not(happiest_server), tauri::command)]
fn can_remember_credentials() -> bool {
    cfg!(any(
        happiest_server,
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

#[cfg_attr(not(happiest_server), tauri::command)]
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

#[cfg_attr(not(happiest_server), tauri::command)]
async fn install_missing_agents(
    state: State<'_, AppState>,
    machine_id: String,
    agent: Option<Agent>,
) -> Result<ssh::provision::ProvisionResult, SshError> {
    let machine = state.machine(&machine_id)?;
    ssh::provision::install_missing(&machine, agent).await
}

#[cfg(any(happiest_server, target_os = "macos"))]
#[cfg_attr(not(happiest_server), tauri::command)]
async fn ssh_config_aliases() -> Vec<ssh::config::SshAlias> {
    ssh::config::aliases().await
}

#[cfg_attr(not(happiest_server), tauri::command)]
fn answer_ssh_challenge(state: State<'_, AppState>, id: String, answers: Option<Vec<String>>) -> Result<(), SshError> {
    state.ssh_challenges.respond(&id, answers)
}

#[cfg_attr(not(happiest_server), tauri::command)]
async fn connect(
    app: AppHandle,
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

#[cfg_attr(not(happiest_server), tauri::command)]
async fn verify_ssh_host(
    state: State<'_, AppState>, host: String, port: u16, username: String, trusted: Option<String>, proxy_jump: Option<String>, gateway_id: Option<String>,
) -> Result<(), SshError> {
    let expected = state.machine_store.lock().unwrap().host_key(&host, port).or(trusted);
    Machine::new(host, port, username, Login::Interactive, expected)?.with_proxy_jump(proxy_jump)
        .with_gateway(machine_groups::gateway(&state, gateway_id.as_deref())?)?.verify_host().await
}

#[cfg_attr(not(happiest_server), tauri::command)]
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

#[cfg_attr(not(happiest_server), tauri::command)]
async fn forget_credential(
    app: AppHandle,
    host: String,
    port: u16,
    username: String,
) -> Result<(), String> {
    credentials::forget(&app, &credentials::account(&host, port, &username)).await
}

#[cfg_attr(not(happiest_server), tauri::command)]
async fn list_sessions(
    state: State<'_, AppState>,
    machine_id: String,
) -> Result<SessionListing, SshError> {
    let machine = state.machine(&machine_id)?;
    if !machine.is_group_member() { state.removals.retry_legacy(&machine, &machine_id).await; }
    machine.sessions().await
}

#[cfg_attr(not(happiest_server), tauri::command)]
async fn local_session_history(
    agent: Agent,
    cursor: Option<String>,
) -> Result<ssh::history::HistoryPage, SshError> {
    ssh::history::list(agent, cursor).await
}

#[cfg_attr(not(happiest_server), tauri::command)]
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

#[cfg_attr(not(happiest_server), tauri::command)]
async fn create_session(
    state: State<'_, AppState>,
    machine_id: String,
    agent: Agent,
    cwd: String,
    tied: Option<ssh::TiedLaunch>,
) -> Result<String, SshError> {
    state.machine(&machine_id)?.create_with_tie(agent, cwd, tied).await
}

#[cfg_attr(not(happiest_server), tauri::command)]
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

#[cfg_attr(not(happiest_server), tauri::command)]
async fn git_tools(state: State<'_, AppState>, machine_id: String, operation: String, payload: serde_json::Value) -> Result<serde_json::Value, SshError> {
    state.machine(&machine_id)?.git_tools(&operation, payload).await
}

#[cfg_attr(not(happiest_server), tauri::command)]
async fn rotation_context(
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
) -> Result<serde_json::Value, SshError> {
    state.machine(&machine_id)?.rotation_context(&session_id).await
}

#[cfg_attr(not(happiest_server), tauri::command)]
async fn archive_workspace(state: State<'_, AppState>, machine_id: String, operation: String, payload: serde_json::Value) -> Result<serde_json::Value, SshError> {
    state.machine(&machine_id)?.archive_workspace(&operation, payload).await
}

#[cfg_attr(not(happiest_server), tauri::command)]
async fn end_session(
    _app: AppHandle,
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
) -> Result<(), SshError> {
    let machine = state.machine(&machine_id)?;
    state.removals.end(&machine, &machine_id, &session_id).await?;
    #[cfg(all(not(happiest_server), target_os = "macos"))]
    if machine.is_local() { _app.state::<overleaf::Overleaf>().revoke(&session_id); }
    Ok(())
}

#[cfg_attr(not(happiest_server), tauri::command)]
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

#[cfg_attr(not(happiest_server), tauri::command)]
async fn machine_status(
    state: State<'_, AppState>,
    machine_id: String,
) -> Result<remote_status::MachineStatus, SshError> {
    remote_status::status(&state.machine(&machine_id)?).await
}

#[cfg_attr(not(happiest_server), tauri::command)]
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

#[cfg_attr(not(happiest_server), tauri::command)]
async fn remote_directory(
    state: State<'_, AppState>,
    machine_id: String,
    path: String,
    root: Option<String>,
    cursor: Option<String>,
) -> Result<remote_files::Directory, SshError> {
    remote_files::list_page(&state.machine(&machine_id)?, &path, root.as_deref(), cursor.as_deref()).await
}

#[cfg_attr(not(happiest_server), tauri::command)]
async fn remote_browse_path(
    state: State<'_, AppState>,
    machine_id: String,
    path: String,
    base: String,
    root: Option<String>,
) -> Result<remote_files::BrowsePath, SshError> {
    remote_files::browse_path(&state.machine(&machine_id)?, &path, &base, root.as_deref()).await
}

#[cfg_attr(not(happiest_server), tauri::command)]
async fn remote_missing_paths(
    state: State<'_, AppState>,
    machine_id: String,
    paths: Vec<String>,
) -> Result<Vec<String>, SshError> {
    remote_files::missing_paths(&state.machine(&machine_id)?, paths).await
}

#[cfg_attr(not(happiest_server), tauri::command)]
async fn remote_recent(
    state: State<'_, AppState>,
    machine_id: String,
    root: String,
    since: u64,
) -> Result<remote_files::Directory, SshError> {
    remote_files::recent(&state.machine(&machine_id)?, &root, since).await
}

#[cfg_attr(not(happiest_server), tauri::command)]
async fn remote_read_text(
    state: State<'_, AppState>,
    machine_id: String,
    path: String,
    root: Option<String>,
) -> Result<remote_files::TextFile, SshError> {
    remote_files::read_text(&state.machine(&machine_id)?, &path, root.as_deref()).await
}

#[cfg_attr(not(happiest_server), tauri::command)]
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

#[cfg_attr(not(happiest_server), tauri::command)]
async fn codex_session_models(
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
) -> Result<Vec<ssh::CodexModel>, SshError> {
    state.machine(&machine_id)?.codex_models(&session_id).await
}

#[cfg_attr(not(happiest_server), tauri::command)]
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

#[cfg(not(happiest_server))]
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

#[cfg_attr(not(happiest_server), tauri::command)]
async fn attach(
    webview: Webview,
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

#[cfg_attr(not(happiest_server), tauri::command)]
async fn open_temporary_terminal(
    webview: Webview,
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

    runtime::spawn(async move {
        let mut scrolls = tokio::task::JoinSet::new();
        // Keep the parser in the webview frozen. Resume by replaying the exact
        // byte stream in order, or reconnect if a complete replay is too big.
        let mut backlog: Option<Vec<u8>> = None;
        let expiry = tokio::time::sleep(Duration::ZERO);
        tokio::pin!(expiry);
        loop {
            // Continuous output must not starve keystrokes and resizes.
            if !matches!(stopped.try_recv(), Err(oneshot::error::TryRecvError::Empty)) { break; }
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

#[cfg_attr(not(happiest_server), tauri::command)]
fn set_terminal_parked(
    webview: Webview,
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

#[cfg_attr(not(happiest_server), tauri::command)]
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

#[cfg_attr(not(happiest_server), tauri::command)]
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

#[cfg_attr(not(happiest_server), tauri::command)]
async fn terminal_auto_tied(
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
    text: String,
) -> Result<bool, SshError> {
    let key = format!("{machine_id}:{session_id}");
    if !cfg!(happiest_server) && state.terminal.lock().unwrap().values().any(|item| {
        item.read_only && item.session_key.as_deref() == Some(key.as_str())
    }) {
        return Ok(false);
    }
    state.machine(&machine_id)?.stage_ready_tied(&session_id, &text).await
}

#[cfg_attr(not(happiest_server), tauri::command)]
async fn terminal_stage_tied(
    webview: Webview,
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
            (cfg!(any(happiest_server, target_os = "macos")) || Agent::from_session(&session.id) == Some(Agent::Antigravity))
                .then(|| session.settings_machine.clone()).flatten().map(|machine| (machine, session_id))
        });
        attachment.sender.try_send(TerminalCommand::StageTied(text, target, reply))
            .map_err(|_| "终端暂时无法接收输入。")?;
    }
    result.await.map_err(|_| "终端连接已关闭。")?
}

#[cfg_attr(not(happiest_server), tauri::command)]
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

#[cfg_attr(not(happiest_server), tauri::command)]
fn terminal_resize(
    state: State<'_, AppState>,
    attachment_id: String,
    cols: u32,
    rows: u32,
) -> Result<(), SshError> {
    terminal_command(&state, &attachment_id, TerminalCommand::Resize(cols, rows))
}
