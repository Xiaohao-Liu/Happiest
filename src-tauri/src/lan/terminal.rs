use std::{collections::VecDeque, sync::Arc, time::Duration};

use futures_util::{
    stream::{SplitSink, SplitStream},
    SinkExt, StreamExt,
};
use tokio::{
    sync::Mutex,
    task::JoinHandle,
    time::{interval_at, timeout, timeout_at, Instant, MissedTickBehavior},
};
use tokio_util::codec::{Framed, LengthDelimitedCodec};

use super::{
    protocol::{self, MacTerminalAction, MacTerminalCommand, PhoneStream, Request},
    LanState,
};
use crate::{ssh::Terminal, AppState, SshError, TerminalEvent, TerminalSession};

pub(crate) type ClientStream = Framed<PhoneStream, LengthDelimitedCodec>;
/// Frame size for chunked previews: about two seconds at 1 Mbit/s, so progress moves and a stall is noticed.
const PREVIEW_FRAME: usize = 256 * 1024;
const TIED_ACK_PREFIX: &[u8] = b"\x00happiest-tied-ack:";
const TIED_WAIT_PREFIX: &[u8] = b"\x00happiest-tied-wait:";
fn tied_ack(id: uuid::Uuid, staged: bool) -> bytes::Bytes {
    let mut frame = if staged { TIED_ACK_PREFIX } else { TIED_WAIT_PREFIX }.to_vec();
    frame.extend_from_slice(id.as_bytes());
    frame.into()
}

fn is_tied_reply(frame: &[u8]) -> bool {
    frame.starts_with(TIED_ACK_PREFIX) || frame.starts_with(TIED_WAIT_PREFIX)
}

const IO_TIMEOUT: Duration = Duration::from_secs(5);
/// Both ends speak at least this often, so a phone that sleeps or changes networks
/// does not leave a silent tmux client attached on the Mac.
pub(crate) const HEARTBEAT: Duration = Duration::from_secs(15);
pub(crate) const SILENCE_LIMIT: Duration = Duration::from_secs(45);

type Outgoing = Arc<Mutex<SplitSink<ClientStream, bytes::Bytes>>>;

pub struct PairedTerminal {
    outgoing: Outgoing,
    incoming: SplitStream<ClientStream>,
    buffered: VecDeque<bytes::Bytes>,
    last_frame: Instant,
    heartbeat: JoinHandle<()>,
}

impl PairedTerminal {
    pub(crate) fn new(stream: ClientStream) -> Self {
        let (outgoing, incoming) = stream.split();
        let outgoing: Outgoing = Arc::new(Mutex::new(outgoing));
        let heartbeat = tokio::spawn({
            let outgoing = outgoing.clone();
            async move {
                let mut ticks = interval_at(Instant::now() + HEARTBEAT, HEARTBEAT);
                ticks.set_missed_tick_behavior(MissedTickBehavior::Delay);
                loop {
                    ticks.tick().await;
                    if send_command(&outgoing, &MacTerminalCommand::Ping)
                        .await
                        .is_err()
                    {
                        break;
                    }
                }
            }
        });
        Self {
            outgoing,
            incoming,
            buffered: VecDeque::new(),
            last_frame: Instant::now(),
            heartbeat,
        }
    }

    pub async fn receive(&mut self) -> Option<russh::ChannelMsg> {
        if let Some(data) = self.buffered.pop_front() {
            return Some(russh::ChannelMsg::Data { data });
        }
        loop {
            // The deadline is stored, so re-polling this future after another select branch
            // wins does not extend the silence window.
            let frame = timeout_at(self.last_frame + SILENCE_LIMIT, self.incoming.next())
                .await
                .ok()??
                .ok()?;
            self.last_frame = Instant::now();
            // Empty frames are the Mac's keepalive.
            if !frame.is_empty() && !is_tied_reply(&frame) {
                return Some(russh::ChannelMsg::Data {
                    data: frame.freeze(),
                });
            }
        }
    }

    pub(crate) async fn stage_tied(&mut self, text: String) -> Result<bool, SshError> {
        let id = uuid::Uuid::new_v4();
        let expected = tied_ack(id, true);
        let not_ready = tied_ack(id, false);
        self.send(MacTerminalCommand::StageTied { id, text }).await?;
        let deadline = Instant::now() + IO_TIMEOUT;
        let mut bytes = 0;
        loop {
            let frame = timeout_at(deadline, self.incoming.next()).await
                .map_err(|_| "Mac 未确认终端写入。")?
                .and_then(Result::ok).ok_or("Mac 终端连接已断开。")?.freeze();
            self.last_frame = Instant::now();
            if frame == expected {
                return Ok(true);
            }
            if frame == not_ready { return Ok(false); }
            if !frame.is_empty() && !is_tied_reply(&frame) {
                bytes += frame.len();
                self.buffered.push_back(frame);
                if bytes > 262_144 {
                    return Err("Mac 未确认终端写入。".into());
                }
            }
        }
    }

    pub fn send(
        &self,
        command: MacTerminalCommand,
    ) -> impl std::future::Future<Output = Result<(), SshError>> + Send + 'static {
        let outgoing = self.outgoing.clone();
        async move { send_command(&outgoing, &command).await }
    }

    pub async fn close(&self) {
        self.heartbeat.abort();
        let _ = timeout(Duration::from_secs(2), async {
            self.outgoing.lock().await.close().await
        })
        .await;
    }
}

impl Drop for PairedTerminal {
    fn drop(&mut self) {
        self.heartbeat.abort();
    }
}

async fn send_command(outgoing: &Outgoing, command: &MacTerminalCommand) -> Result<(), SshError> {
    let frame = protocol::encode(command).map_err(|_| "无法编码终端输入。")?;
    timeout(IO_TIMEOUT, async {
        outgoing.lock().await.send(frame).await
    })
    .await
    .map_err(|_| "连接 Mac 终端超时。")?
    .map_err(|_| "Mac 终端连接已断开。".into())
}

#[tauri::command]
pub async fn lan_mac_attach(
    state: tauri::State<'_, AppState>,
    lan: tauri::State<'_, LanState>,
    session_id: String,
    attachment_id: String,
    cols: u32,
    rows: u32,
    read_only: bool,
    slot: Option<u32>,
    events: tauri::ipc::Channel<TerminalEvent>,
) -> Result<(), SshError> {
    let link = lan.link()?;
    crate::start_terminal(
        state.terminal.clone(),
        "main".to_owned(),
        attachment_id,
        slot.unwrap_or(0),
        None,
        read_only,
        Some(TerminalSession {
            id: session_id.clone(),
            settings_machine: None,
        }),
        None,
        events,
        async move {
            let (stream, _) = link
                .request(Request::MacTerminal {
                    action: MacTerminalAction::Attach {
                        session_id,
                        cols,
                        rows,
                        read_only,
                    },
                })
                .await?;
            Ok(Terminal::paired(PairedTerminal::new(stream)))
        },
    )
    .await
}

#[cfg(desktop)]
pub async fn serve(
    stream: &mut super::host::HostStream,
    id: &str,
    cols: u32,
    rows: u32,
    read_only: bool,
) -> std::io::Result<()> {
    use crate::ssh::Machine;
    use base64::{engine::general_purpose::STANDARD, Engine};

    let mut terminal = match Machine::local().attach(id, cols, rows, read_only).await {
        Ok(terminal) => terminal,
        Err(error) => return protocol::send(stream, &protocol::Reply::Err(error)).await,
    };
    protocol::send(stream, &protocol::Reply::Ok(serde_json::Value::Null)).await?;
    let mut last_command = Instant::now();
    let mut keepalive = interval_at(Instant::now() + HEARTBEAT, HEARTBEAT);
    keepalive.set_missed_tick_behavior(MissedTickBehavior::Delay);
    loop {
        let mut ended = false;
        tokio::select! {
            message = terminal.receive() => {
                match message {
                    Some(russh::ChannelMsg::Data { data } | russh::ChannelMsg::ExtendedData { data, .. }) => {
                        if !data.is_empty() {
                            timeout(IO_TIMEOUT, stream.send(data)).await??;
                            keepalive.reset();
                        }
                    }
                    None | Some(russh::ChannelMsg::Close | russh::ChannelMsg::Eof | russh::ChannelMsg::Failure) => ended = true,
                    _ => {}
                }
            }
            _ = keepalive.tick() => {
                timeout(IO_TIMEOUT, stream.send(bytes::Bytes::new())).await??;
            }
            command = timeout_at(last_command + SILENCE_LIMIT, protocol::receive(stream)) => {
                // The phone pings while attached; silence means it slept or lost the network.
                let Ok(Ok(command)) = command else { break };
                last_command = Instant::now();
                let result = match command {
                    MacTerminalCommand::Input { data } if !read_only => {
                        match STANDARD.decode(data) {
                            Ok(bytes) if bytes.len() <= 262_144 => terminal.input(bytes).await,
                            _ => break,
                        }
                    }
                    MacTerminalCommand::StageTied { id: request_id, text } if !read_only => {
                        let result = if crate::ssh::Agent::from_session(id) == Some(crate::ssh::Agent::Antigravity) {
                            Machine::local().stage_antigravity_tied(id, &text).await
                        } else {
                            terminal.stage_tied(text).await
                        };
                        match result {
                            Ok(staged) => {
                                timeout(IO_TIMEOUT, stream.send(tied_ack(request_id, staged))).await??;
                                Ok(())
                            }
                            Err(error) => Err(error),
                        }
                    }
                    MacTerminalCommand::Resize { cols, rows } => terminal.resize(cols, rows).await,
                    MacTerminalCommand::Scroll { lines } if !read_only => terminal.scroll_history(id, lines.clamp(-120, 120)).await,
                    MacTerminalCommand::Ping => Ok(()),
                    _ => Ok(()),
                };
                if result.is_err() { break; }
            }
        }
        if ended {
            break;
        }
    }
    terminal.close().await;
    Ok(())
}

#[cfg(desktop)]
pub async fn serve_files(
    stream: &mut super::host::HostStream,
    session_id: &str,
    action: protocol::MacFileAction,
    room_machine: Option<crate::ssh::Machine>,
) -> std::io::Result<()> {
    use protocol::{MacFileAction, Reply};
    use crate::{remote_files, ssh::Machine};

    static FILE_SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(4);
    // A cancelled preview frees its slot once its connection closes; wait a moment for one instead of refusing.
    let Ok(Ok(_permit)) = timeout(Duration::from_secs(8), FILE_SLOTS.acquire()).await else {
        return protocol::send(stream, &Reply::Err("Mac 正在读取其他文件，请稍后重试。".into())).await;
    };
    let chunked = matches!(action, MacFileAction::Preview { chunked: true, .. } | MacFileAction::ProjectPreview { chunked: true, .. });
    if let protocol::MacFileAction::RoomDownload { request } = &action {
        let Some(machine) = room_machine else {
            return protocol::send(stream, &Reply::Err("未找到交付物所在的机器。".into())).await;
        };
        return super::room_files::serve_download(stream, &machine, &request.path, Some(request), session_id).await;
    }
    if let MacFileAction::Download { path } = &action {
        return super::room_files::serve_download(stream, &Machine::local(), path, None, session_id).await;
    }
    let read = async {
        // A closed Room is readable even after its terminal has exited.
        let (machine, cwd, since) = if matches!(action, MacFileAction::RoomPreview { .. }) {
            (room_machine.ok_or("未找到交付物所在的机器。")?, String::new(), 0)
        } else {
            let machine = Machine::local();
            let (cwd, since) = machine.session_file_context(session_id).await?;
            (machine, cwd, since)
        };
        let result = match action {
            MacFileAction::Download { .. } | MacFileAction::RoomDownload { .. } => return Err("无效的文件传输。".into()),
            MacFileAction::RoomPreview { request } => {
                let bytes = request.read(&machine).await?;
                return Ok((serde_json::json!(bytes.len()), Some(bytes)));
            }
            MacFileAction::ProjectList { path, cursor } => serde_json::to_value(remote_files::list_page(
                &machine, &path, Some(&cwd), cursor.as_deref(),
            ).await?),
            MacFileAction::ProjectBrowse { path } => serde_json::to_value(remote_files::browse_path(
                &machine, &path, &cwd, Some(&cwd),
            ).await?),
            MacFileAction::ProjectPreview { path, .. } => {
                let bytes = remote_files::preview(&machine, &path, Some(&cwd)).await?;
                return Ok((serde_json::json!(bytes.len()), Some(bytes)));
            }
            MacFileAction::List { path } => serde_json::to_value(remote_files::list(
                &machine, if path.is_empty() { &cwd } else { &path }, None,
            ).await?),
            MacFileAction::Recent => serde_json::to_value(remote_files::recent(&machine, &cwd, since).await?),
            MacFileAction::MissingPaths { paths } => serde_json::to_value(remote_files::missing_paths(&machine, paths).await?),
            MacFileAction::Browse { path, base } => serde_json::to_value(remote_files::browse_path(
                &machine, &path, if base.is_empty() { &cwd } else { &base }, None,
            ).await?),
            MacFileAction::Preview { path, .. } => {
                let bytes = remote_files::preview(&machine, &path, None).await?;
                return Ok::<_, SshError>((serde_json::json!(bytes.len()), Some(bytes)));
            }
        };
        let result = result.map_err(|_| "无法编码 Mac 文件列表。")?;
        Ok((result, None))
    };
    // The phone sends nothing after its request; its connection closing means it gave up, so the Mac stops reading.
    let read = async {
        tokio::select! {
            result = timeout(Duration::from_secs(120), read) => Some(result),
            _ = stream.next() => None,
        }
    };
    let Some(result) = read.await else { return Ok(()) };
    match result {
        Ok(Ok((metadata, bytes))) => {
            protocol::send(stream, &Reply::Ok(metadata)).await?;
            if let Some(bytes) = bytes {
                let bytes = bytes::Bytes::from(bytes);
                if chunked {
                    // Each frame has its own 30 seconds, so a slow link finishes and a dead one stops.
                    for offset in (0..bytes.len()).step_by(PREVIEW_FRAME) {
                        let end = (offset + PREVIEW_FRAME).min(bytes.len());
                        timeout(Duration::from_secs(30), stream.send(bytes.slice(offset..end))).await??;
                    }
                } else {
                    timeout(Duration::from_secs(120), stream.send(bytes)).await??;
                }
            }
            Ok(())
        }
        Ok(Err(error)) => protocol::send(stream, &Reply::Err(error)).await,
        Err(_) => protocol::send(stream, &Reply::Err("读取 Mac 文件超时。".into())).await,
    }
}

#[cfg(desktop)]
pub async fn action(action: MacTerminalAction, removals: &crate::session_removal::Removals) -> protocol::Reply {
    let machine = crate::ssh::Machine::local();
    let result = match action {
        MacTerminalAction::RotationContext { session_id } =>
            Ok(machine.rotation_context(&session_id).await?),
        MacTerminalAction::StageRotation { session_id, text } =>
            serde_json::to_value(machine.stage_ready_tied(&session_id, &text).await?),
        MacTerminalAction::ArchiveWorkspace { operation, payload } =>
            Ok(machine.archive_workspace(&operation, payload).await?),
        // Only the Mac relay creates grants or transports meeting packets.
        // Paired phones use TiedSettings with the published group binding.
        MacTerminalAction::TiedExchange { ref operation, .. }
            if operation.starts_with("council_") || operation.starts_with("coord_") || operation == "bridge_sync" =>
            return Err("请通过已同步的 Tied 组访问会议。".into()),
        MacTerminalAction::TiedExchange { group, operation, payload } =>
            Ok(machine.tied_exchange(&group, &operation, payload).await?),
        MacTerminalAction::List { background_activity } => {
            let mut listing = machine.sessions().await?;
            if !background_activity {
                for session in &mut listing.sessions {
                    if session.activity == crate::ssh::SessionActivity::Background {
                        session.activity = crate::ssh::SessionActivity::Unknown;
                        session.activity_source = crate::ssh::ActivitySource::Unavailable;
                    }
                }
            }
            serde_json::to_value(listing)
        }
        MacTerminalAction::MachineStatus => {
            serde_json::to_value(crate::remote_status::status(&machine).await?)
        }
        MacTerminalAction::MachineAgentUsage { refresh_claude, quota_agents, quota_only } => {
            serde_json::to_value(crate::agent_usage::read(&machine, refresh_claude, quota_agents.as_deref(), quota_only).await?)
        }
        MacTerminalAction::InstallAgent { agent } => serde_json::to_value(
            crate::ssh::provision::install_missing(&machine, Some(agent)).await?,
        ),
        MacTerminalAction::State { session_id } => {
            serde_json::to_value(machine.session_terminal_state(&session_id).await?)
        }
        MacTerminalAction::Create { agent, cwd, tied } if cwd.len() <= 4096 => {
            serde_json::to_value(machine.create_with_tie(agent, cwd, tied).await?)
        }
        MacTerminalAction::CreateTied { agent, cwd, tied } if cwd.len() <= 4096 => {
            serde_json::to_value(machine.create_with_tie(agent, cwd, Some(tied)).await?)
        }
        MacTerminalAction::End { session_id } => {
            serde_json::to_value(removals.end(&machine, "local", &session_id).await?)
        }
        MacTerminalAction::Resume { session_id, saved } => {
            if removals.contains("local", &session_id) {
                return Err("该会话已结束并移除。".into());
            }
            serde_json::to_value(machine.resume_exited_session(&session_id, saved).await?)
        }
        _ => return Err("无效的 Mac 会话操作。".into()),
    };
    result.map_err(|_| "无法编码 Mac 会话记录。".into())
}
