// Account-side client. Only the existing daemon registers as a machine.
use crate::{ssh::{Machine, SshError}, AppState};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{collections::HashMap, sync::{Arc, Mutex, LazyLock}, time::Duration};
use tauri::{ipc::Channel, State};
use tokio::sync::{oneshot, mpsc};
use uuid::Uuid;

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

    pub async fn capture(&self, command: String, input: Option<&[u8]>, limit: Duration, max: usize) -> Result<String, SshError> {
        let result = self.request(json!({"op":"bash","command":command,"input":input.map(|data| STANDARD.encode(data)),
            "timeout":limit.as_millis()}), limit + Duration::from_secs(3)).await?;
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
        self.daemon.request(payload, Duration::from_secs(25)).await.map(drop)
    }
}
impl Drop for Stream {
    fn drop(&mut self) {
        STREAMS.lock().unwrap().remove(&self.id);
        let _ = self.daemon.channel.send(json!({"machine":self.daemon.id,"payload":{"op":"close","terminalId":self.id}}));
    }
}

#[tauri::command]
pub fn vh_reply(request: String, value: Value, error: Option<String>) {
    if let Some(send) = REQUESTS.lock().unwrap().remove(&request) {
        let _ = send.send(match error { Some(reason) => Err(reason), None => Ok(value) });
    }
}

#[tauri::command]
pub async fn vh_output(id: String, data: Option<String>) -> Result<(), String> {
    let Some(data) = data else { STREAMS.lock().unwrap().remove(&id); return Ok(()); };
    let sender = STREAMS.lock().unwrap().get(&id).cloned().ok_or("closed")?;
    sender.send(STANDARD.decode(data).map_err(|_| "invalid terminal frame")?).await.map_err(|_| "closed".into())
}

#[tauri::command]
pub fn vh_bind(state: State<'_, AppState>, ids: Vec<String>, events: Channel<Value>) -> Result<(), String> {
    if ids.iter().any(|id| id.is_empty() || id.len() > 160 || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))) {
        return Err("无效的 Very Happy 机器标识".into());
    }
    let mut machines = state.machines.lock().unwrap();
    machines.retain(|id, _| !id.starts_with("vh:"));
    for id in ids {
        machines.insert(format!("vh:{id}"), Machine::daemon(Arc::new(Daemon { id, channel: events.clone() })));
    }
    Ok(())
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub async fn vh_account(app: tauri::AppHandle, action: String, username: Option<String>, password: Option<String>, pairing: Option<Value>) -> Result<Value,String> {
    use crate::{credentials, ssh::Login};
    const ACCOUNT: &str = "very-happy.web.v1";
    const ROOT: &str = "https://veryhappy.dev";
    if action == "logout" {
        credentials::forget(&app, ACCOUNT).await?;
        return Ok(Value::Null);
    }
    let client = reqwest::Client::builder().timeout(Duration::from_secs(18))
        .redirect(reqwest::redirect::Policy::none()).build().map_err(|e| e.to_string())?;
    if action == "pair" {
        let args = pairing.ok_or("缺少配对参数")?;
        let step = args["pairingAction"].as_str().filter(|step| matches!(*step, "create" | "poll"))
            .ok_or("无效的配对操作")?;
        // The workbench needs the account key to open existing machines. The
        // V2 machine enrollment bundle contains only the public content key.
        let response = client.post(format!("{ROOT}/v1/auth/request"))
            .header("X-Happy-Client", concat!("happiest/", env!("CARGO_PKG_VERSION")))
            .json(&json!({
                "publicKey": args["publicKey"], "claimSecret": args["claimSecret"],
                "pairingAction": step, "supportsClaimSecret": true, "supportsV2": false
            }))
            .send().await.map_err(|_| "无法连接 Very Happy，请重试")?;
        match response.status().as_u16() {
            404 | 410 => return Err("授权已过期，请重新登录".into()),
            429 => return Err("登录请求过于频繁，请稍后重试".into()),
            200 => return response.json().await.map_err(|_| "Very Happy 配对响应无效".into()),
            _ => return Err(format!("Very Happy 配对失败 ({})", response.status())),
        }
    }
    let auth: Value = if action == "login" {
        let response = client.post(format!("{ROOT}/v1/account/login"))
            .header("X-Happy-Client",concat!("happiest/", env!("CARGO_PKG_VERSION")))
            .json(&json!({"username":username.ok_or("请输入用户名")?.trim().to_lowercase(),"password":password.ok_or("请输入密码")?}))
            .send().await.map_err(|_| "Very Happy 服务不可达")?;
        if !response.status().is_success() { return Err(format!("Very Happy 登录失败 ({})", response.status())); }
        response.json().await.map_err(|_| "Very Happy 登录响应无效")?
    } else if action == "paired" {
        pairing.ok_or("缺少授权结果")?
    } else if action == "restore" || action == "sessions" {
        let Login::Password { password } = credentials::load(&app, ACCOUNT).await? else { return Err("请重新登录".into()); };
        serde_json::from_str(&password).map_err(|_| "请重新登录")?
    } else { return Err("未知操作".into()); };
    let token = auth["token"].as_str().ok_or("登录令牌缺失")?;
    let secret = auth["secret"].as_str().ok_or("账号密钥缺失")?;
    if action == "sessions" {
        let response: Value = client.get(format!("{ROOT}/v1/sessions?scope=unarchived"))
            .bearer_auth(token)
            .header("X-Happy-Client", concat!("happiest/", env!("CARGO_PKG_VERSION")))
            .send().await.and_then(|r| r.error_for_status())
            .map_err(|_| "Very Happy 会话列表读取失败")?
            .json().await.map_err(|_| "会话列表格式错误")?;
        let rows = response["sessions"].as_array().ok_or("会话列表格式错误")?;
        let sessions: Vec<_> = rows.iter().filter(|row| row["archivedAt"].is_null() && row["share"].is_null())
            .map(|row| json!({"id":row["id"], "metadata":row["metadata"],
                "dataEncryptionKey":row["dataEncryptionKey"], "active":row["active"]})).collect();
        return Ok(json!({"secret":secret,"sessions":sessions}));
    }
    let machines: Value = client.get(format!("{ROOT}/v1/machines")).bearer_auth(token)
        .header("X-Happy-Client",concat!("happiest/", env!("CARGO_PKG_VERSION"))).send().await.and_then(|r| r.error_for_status())
        .map_err(|_| "Very Happy 机器列表读取失败，请检查登录状态")?.json().await.map_err(|_| "机器列表格式错误")?;
    if !machines.is_array() { return Err("机器列表格式错误".into()); }
    if token.is_empty() || ![&STANDARD, &base64::engine::general_purpose::URL_SAFE_NO_PAD, &base64::engine::general_purpose::URL_SAFE]
        .iter().any(|engine| engine.decode(secret).is_ok_and(|key| key.len() == 32)) {
        return Err("Very Happy 登录响应无效".into());
    }
    if action != "restore" {
        let saved = Login::Password { password: json!({"token":token,"secret":secret}).to_string() };
        credentials::save(&app, ACCOUNT, &serde_json::to_vec(&saved).map_err(|_| "凭证编码失败")?).await?;
    }
    Ok(json!({"token":token,"secret":secret,"machines":machines}))
}

// The daemon supports text terminals. Frame binary data on an owned, temporary
// terminal and wait for the service handshake before sending any input.
impl Daemon {
    pub async fn sftp(&self) -> Result<russh_sftp::client::SftpSession, SshError> {
        let stream = self.service("files").await?;
        tokio::time::timeout(Duration::from_secs(12), russh_sftp::client::SftpSession::new(stream))
            .await.map_err(|_| "Very Happy 文件服务超时")?
            .map_err(|e| format!("Very Happy SFTP: {e}").into())
    }

    pub async fn preview(&self, host: &str, port: u16) -> Result<tokio::io::DuplexStream, SshError> {
        let host = if host == "localhost" { "127.0.0.1" } else { host };
        let address = host.parse::<std::net::IpAddr>().map_err(|_| "无效的预览地址")?;
        if !address.is_loopback() || port == 0 { return Err("预览仅支持回环地址".into()); }
        self.service(&format!("preview {address} {port}")).await
    }

    pub async fn models(&self, socket: &str) -> Result<tokio::io::DuplexStream, SshError> {
        if !crate::ssh::agent_activity::is_codex_socket(socket) { return Err("无效的 Codex 连接".into()); }
        self.service(&format!("models {socket}")).await
    }

    async fn service(&self, args: &str) -> Result<tokio::io::DuplexStream, SshError> {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let script = STANDARD.encode(include_bytes!("vh-service.py"));
        let command = format!("exec python3 -c 'import base64;exec(base64.b64decode(\"{script}\"))' {args}");
        let mut stream = self.open_stream(Some(command), 180, 30, true).await?;
        let (local, mut pipe) = tokio::io::duplex(65536);
        let (started, handshake) = oneshot::channel();
        tokio::spawn(async move {
            let mut started = Some(started);
            let mut incoming = Vec::new();
            let mut ready = false;
            let mut request = [0; 12288];
            loop {
                tokio::select! {
                    result = pipe.read(&mut request), if ready => {
                        let Ok(n) = result else { break };
                        if n == 0 { break; }
                        let line = STANDARD.encode(&request[..n]) + "\n";
                        if stream.call(json!({"op":"input","data":STANDARD.encode(line)})).await.is_err() { break; }
                    }
                    chunk = stream.receive.recv() => {
                        let Some(chunk) = chunk else { break };
                        incoming.extend(chunk);
                        while let Some(end) = incoming.iter().position(|b| *b == b'\n') {
                            let line: Vec<_> = incoming.drain(..=end).collect();
                            if !ready {
                                ready = line.windows(14).any(|part| part == b"HAPPIEST-READY");
                                if ready && started.take().unwrap().send(()).is_err() { return; }
                                continue;
                            }
                            let Ok(data) = STANDARD.decode(&line[..end]) else { return };
                            if pipe.write_all(&data).await.is_err() { return; }
                        }
                        if incoming.len() > 65536 { break; }
                    }
                    _ = tokio::time::sleep(Duration::from_secs(30)) => break,
                }
            }
        });
        tokio::time::timeout(Duration::from_secs(10), handshake).await
            .map_err(|_| "Very Happy 服务启动超时")?.map_err(|_| "Very Happy 服务已退出")?;
        Ok(local)
    }
}
