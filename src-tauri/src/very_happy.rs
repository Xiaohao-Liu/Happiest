// Account-side client. Only the existing daemon registers as a machine.
use crate::{ssh::{Machine, SshError}, AppState};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{collections::HashMap, sync::{Arc, Mutex, LazyLock}, time::Duration};
use crate::{Channel, State};
use tokio::sync::{oneshot, mpsc};
use uuid::Uuid;

pub(crate) mod forward;

type Reply = Result<Value, String>;
type Pending = HashMap<String, oneshot::Sender<Reply>>;
static REQUESTS: LazyLock<Mutex<Pending>> = LazyLock::new(Default::default);
static STREAMS: LazyLock<Mutex<HashMap<String, mpsc::Sender<Vec<u8>>>>> = LazyLock::new(Default::default);

#[derive(Clone)]
pub struct Daemon {
    id: String,
    channel: Channel<Value>,
}

struct PendingRequest(String);
impl Drop for PendingRequest {
    fn drop(&mut self) { REQUESTS.lock().unwrap().remove(&self.0); }
}

impl Daemon {
    async fn request(&self, payload: Value, limit: Duration) -> Result<Value, SshError> {
        let id = PendingRequest(Uuid::new_v4().to_string());
        let (send, receive) = oneshot::channel();
        REQUESTS.lock().unwrap().insert(id.0.clone(), send);
        self.channel.send(json!({"request":id.0,"machine":self.id,"payload":payload}))
            .map_err(|_| "Very Happy 客户端已断开")?;
        Ok(tokio::time::timeout(limit, receive).await.map_err(|_| "Very Happy 请求超时")?
            .map_err(|_| "Very Happy 连接已关闭")??)
    }

    // Commands share the account's RPC rate with terminals. Background work
    // such as polling yields to opening and closing a terminal.
    pub async fn capture(&self, command: String, input: Option<&[u8]>, limit: Duration, max: usize) -> Result<String, SshError> {
        let result = self.request(json!({"op":"bash","command":command,"input":input.map(|data| STANDARD.encode(data)),
            "timeout":limit.as_millis(),"priority":"background"}), limit + Duration::from_secs(3)).await?;
        let text = result.as_str().ok_or("Very Happy 响应格式错误")?;
        if text.len() > max { return Err("Very Happy 输出过长".into()); }
        Ok(text.to_owned())
    }

    pub async fn terminal(&self, command: Option<String>, cols: u32, rows: u32) -> Result<Stream, SshError> {
        self.open_stream(command, cols, rows, false).await
    }

    async fn open_stream(&self, command: Option<String>, cols: u32, rows: u32, binary: bool) -> Result<Stream, SshError> {
        let id = Uuid::new_v4().simple().to_string();
        let (send, receive) = mpsc::channel(256);
        STREAMS.lock().unwrap().insert(id.clone(), send);
        let stream = Stream { daemon: self.clone(), id, receive };
        stream.call(json!({"op":"open","binary":binary,"command":command,"cols":cols,"rows":rows})).await?;
        Ok(stream)
    }
}

pub struct Stream {
    daemon: Daemon,
    id: String,
    pub receive: mpsc::Receiver<Vec<u8>>,
}
impl Stream {
    pub async fn call(&self, mut payload: Value) -> Result<(), SshError> {
        payload["terminalId"] = json!(self.id);
        payload["priority"] = json!("foreground");
        self.daemon.request(payload, Duration::from_secs(25)).await.map(drop)
    }
}
impl Drop for Stream {
    fn drop(&mut self) {
        STREAMS.lock().unwrap().remove(&self.id);
        let _ = self.daemon.channel.send(json!({"machine":self.daemon.id,"payload":{"op":"close","terminalId":self.id,"priority":"foreground"}}));
    }
}

#[cfg_attr(not(happiest_server), tauri::command)]
pub fn vh_reply(request: String, value: Value, error: Option<String>) {
    if let Some(send) = REQUESTS.lock().unwrap().remove(&request) {
        let _ = send.send(match error { Some(reason) => Err(reason), None => Ok(value) });
    }
}

#[cfg_attr(not(happiest_server), tauri::command)]
pub async fn vh_output(id: String, data: Option<String>) -> Result<(), String> {
    let Some(data) = data else { STREAMS.lock().unwrap().remove(&id); return Ok(()); };
    let sender = STREAMS.lock().unwrap().get(&id).cloned().ok_or("closed")?;
    sender.send(STANDARD.decode(data).map_err(|_| "invalid terminal frame")?).await.map_err(|_| "closed".into())
}

#[cfg_attr(not(happiest_server), tauri::command)]
pub async fn vh_bind(state: State<'_, AppState>, tunnels: State<'_, crate::forwarding::Tunnels>, ids: Vec<String>, events: Channel<Value>) -> Result<(), String> {
    if ids.iter().any(|id| id.is_empty() || id.len() > 160 || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))) {
        return Err("无效的 Very Happy 机器标识".into());
    }
    let mut machines = state.machines.lock().unwrap();
    machines.retain(|id, _| !id.starts_with("vh:"));
    for id in ids {
        machines.insert(format!("vh:{id}"), Machine::daemon(Arc::new(Daemon { id, channel: events.clone() })));
    }
    tunnels.sync_very_happy(&machines);
    Ok(())
}

#[cfg(any(happiest_server, target_os = "macos", mobile))]
mod access;
#[cfg(any(happiest_server, target_os = "macos", mobile))]
pub mod account;
#[cfg(all(not(happiest_server), any(target_os = "macos", mobile)))]
pub mod socket;

// Keep the relay lifetime tied to its consumer, including after a TCP half-close.
pub struct ServiceStream {
    pipe: tokio::io::DuplexStream,
    task: tokio::task::JoinHandle<()>,
}
impl Drop for ServiceStream {
    fn drop(&mut self) { self.task.abort(); }
}
use std::{io, pin::Pin, task::{Context, Poll}};
use tokio::io::{AsyncRead, AsyncWrite, ReadBuf};
impl AsyncRead for ServiceStream {
    fn poll_read(mut self: Pin<&mut Self>, cx: &mut Context<'_>, buf: &mut ReadBuf<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.pipe).poll_read(cx, buf)
    }
}
impl AsyncWrite for ServiceStream {
    fn poll_write(mut self: Pin<&mut Self>, cx: &mut Context<'_>, buf: &[u8]) -> Poll<io::Result<usize>> {
        Pin::new(&mut self.pipe).poll_write(cx, buf)
    }
    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.pipe).poll_flush(cx)
    }
    fn poll_shutdown(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.pipe).poll_shutdown(cx)
    }
}

// The daemon supports text terminals. Frame binary data on an owned, temporary
// terminal and wait for the service handshake before sending any input.
const SERVICE_START_TIMEOUT: Duration = Duration::from_secs(30);

pub struct MachineRelay {
    pub daemon: Arc<Daemon>,
    files: tokio::sync::Mutex<Option<FileSession>>,
}

struct FileSession {
    sftp: Arc<russh_sftp::client::SftpSession>,
    task: tokio::task::AbortHandle,
}

impl MachineRelay {
    pub fn new(daemon: Arc<Daemon>) -> Self {
        Self { daemon, files: Default::default() }
    }

    pub async fn sftp(&self) -> Result<Arc<russh_sftp::client::SftpSession>, SshError> {
        let mut files = self.files.lock().await;
        if let Some(active) = files.as_ref().filter(|session| !session.task.is_finished()) {
            return Ok(active.sftp.clone());
        }
        let stream = self.daemon.service("files").await?;
        let task = stream.task.abort_handle();
        let config = russh_sftp::client::Config {
            request_timeout_secs: SERVICE_START_TIMEOUT.as_secs(), ..Default::default()
        };
        let session = tokio::time::timeout(SERVICE_START_TIMEOUT,
            russh_sftp::client::SftpSession::new_with_config(stream, config)).await
            .map_err(|_| "Very Happy SFTP 协议握手超时")?
            .map_err(|e| format!("Very Happy SFTP: {e}"))?;
        let sftp = Arc::new(session);
        *files = Some(FileSession { sftp: sftp.clone(), task });
        Ok(sftp)
    }
}

impl Daemon {
    pub async fn models(&self, socket: &str) -> Result<ServiceStream, SshError> {
        if !crate::ssh::agent_activity::is_codex_socket(socket) { return Err("无效的 Codex 连接".into()); }
        self.service(&format!("models {socket}")).await
    }

    async fn service(&self, args: &str) -> Result<ServiceStream, SshError> {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        // Very Happy limits startupCommand to 2,000 characters.
        use std::io::Write;
        let mut compressed = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::best());
        if args.starts_with("forward ") {
            compressed.write_all(include_bytes!("vh-forward.py")).map_err(|e| e.to_string())?;
        }
        compressed.write_all(include_bytes!("vh-service.py")).map_err(|e| e.to_string())?;
        let script = STANDARD.encode(compressed.finish().map_err(|e| e.to_string())?);
        let command = format!("exec python3 -c 'import base64,zlib;exec(zlib.decompress(base64.b64decode(\"{script}\")))' {args}");
        let mut stream = self.open_stream(Some(command), 180, 30, true).await?;
        let service = if args == "files" { "文件服务" } else if args.starts_with("forward ") { "端口转发" } else { "模型服务" };
        let (local, pipe) = tokio::io::duplex(65536);
        let (started, handshake) = oneshot::channel();
        let (mut read, mut write) = tokio::io::split(pipe);
        let daemon = self.clone();
        let id = stream.id.clone();
        let controls = (daemon.clone(), id.clone());
        let task = tokio::spawn(async move {
            let upstream = async move {
                let mut request = [0; 12288];
                loop {
                    let n = read.read(&mut request).await.ok()?;
                    let line = if n == 0 { "HAPPIEST-FIN\n".into() }
                        else { STANDARD.encode(&request[..n]) + "\n" };
                    daemon.request(json!({"op":"input","terminalId":id,"data":STANDARD.encode(line)}),
                        Duration::from_secs(25)).await.ok()?;
                    if n == 0 { return Some(()); }
                }
            };
            let downstream = async move {
                let mut started = Some(started);
                let mut incoming = Vec::new();
                while let Some(chunk) = stream.receive.recv().await {
                    incoming.extend(chunk);
                    while let Some(end) = incoming.iter().position(|b| *b == b'\n') {
                        let line: Vec<_> = incoming.drain(..=end).collect();
                        let text = String::from_utf8_lossy(&line);
                        if let Some(handshake) = started.take() {
                            let reply = if text.contains("HAPPIEST-NO-SFTP") {
                                Err("远端未找到 sftp-server，请安装 OpenSSH SFTP 服务组件。".to_string())
                            } else if let Some((_, reason)) = text.split_once("HAPPIEST-ERROR:") {
                                Err(format!("{service}启动失败：{}", reason.trim()))
                            } else if text.contains("HAPPIEST-READY") {
                                Ok(())
                            } else {
                                started = Some(handshake);
                                continue;
                            };
                            let failed = reply.is_err();
                            if handshake.send(reply).is_err() || failed { return; }
                            continue;
                        }
                        if text.trim_end().ends_with("HAPPIEST-WINDOW") {
                            let (daemon, id) = &controls;
                            if daemon.request(json!({"op":"input","terminalId":id,"data":STANDARD.encode("HAPPIEST-ACK\n")}),
                                Duration::from_secs(25)).await.is_err() { return; }
                            continue;
                        }
                        if text.contains("HAPPIEST-EOF") { return; }
                        let Some((_, payload)) = text.split_once("HAPPIEST-DATA:") else { continue };
                        let Ok(data) = STANDARD.decode(payload.trim_end()) else { return };
                        if write.write_all(&data).await.is_err() { return; }
                    }
                    if incoming.len() > 65536 { return; }
                }
            };
            tokio::pin!(downstream);
            tokio::select! {
                _ = &mut downstream => {},
                result = upstream => if result.is_some() { downstream.await; },
            }
        });
        let service_stream = ServiceStream { pipe: local, task };
        tokio::time::timeout(SERVICE_START_TIMEOUT, handshake).await
            .map_err(|_| format!("Very Happy {service}在 30 秒内未收到远端服务就绪响应。"))?
            .map_err(|_| format!("Very Happy {service}启动前已退出，请检查远端 Python 3。"))??;
        Ok(service_stream)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::AsyncReadExt;

    fn fixture(chunks: &'static [&'static [u8]]) -> Daemon {
        let channel = Channel::new(move |body| {
            let tauri::ipc::InvokeResponseBody::Json(text) = body else { panic!("expected JSON") };
            let request: Value = serde_json::from_str(&text).unwrap();
            let payload = &request["payload"];
            if payload["op"] == "open" {
                assert!(payload["command"].as_str().unwrap().len() <= 2000);
                let id = payload["terminalId"].as_str().unwrap();
                let sender = STREAMS.lock().unwrap().get(id).unwrap().clone();
                for chunk in chunks {
                    sender.try_send(chunk.to_vec()).unwrap();
                }
                vh_reply(request["request"].as_str().unwrap().to_owned(), Value::Null, None);
            }
            Ok(())
        });
        Daemon { id: "fixture".into(), channel }
    }

    #[tokio::test]
    async fn framed_service_ignores_redraws_and_delivers_the_last_bytes_before_eof() {
        let client = fixture(&[
            b"prompt\r\nHAPPIEST-RE", b"ADY  \r\n\r\n\x1b]6121;180;30\x07\n",
            b"HAPPIEST-DATA:Y", b"WJj\r\nHAPPIEST-DATA:AP8=\nHAPPIEST-EOF\n",
        ]);
        let mut stream = client.service("files").await.unwrap();
        let mut bytes = Vec::new();
        stream.read_to_end(&mut bytes).await.unwrap();
        assert_eq!(bytes, b"abc\0\xff");
    }

    #[tokio::test]
    async fn missing_sftp_is_reported_before_starting_the_file_protocol() {
        let client = fixture(&[b"HAPPIEST-NO-SFTP\r\n"]);
        let Err(SshError::Message { message }) = MachineRelay::new(Arc::new(client)).sftp().await else { panic!("expected startup error") };
        assert!(message.contains("sftp-server"));
    }
}

#[cfg(all(test, unix))]
pub(crate) mod service_tests;
