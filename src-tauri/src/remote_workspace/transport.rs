use super::{confirm, Link};
use crate::SshError;
use base64::{engine::general_purpose::STANDARD, Engine};
use bytes::Bytes;
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use std::{collections::HashMap, sync::Arc, time::Duration};
use tauri::{ipc::Channel, AppHandle};
use tokio::{
    net::TcpStream,
    sync::{mpsc, oneshot, watch},
    time::{timeout, Instant},
};
use tokio_rustls::{
    client::TlsStream,
    rustls::{
        self,
        pki_types::{CertificateDer, ServerName},
    },
    TlsConnector,
};
use tokio_util::codec::{Framed, LengthDelimitedCodec};
use uuid::Uuid;

pub type Wire = Framed<TlsStream<TcpStream>, LengthDelimitedCodec>;
pub fn offline() -> SshError {
    SshError::SyncUnavailable {
        message: "远程工作区已断开。请检查主机和 Tailscale，未确认的输入不会重发。".into(),
    }
}

fn encode(value: &Value) -> Result<Bytes, SshError> {
    serde_json::to_vec(value)
        .map(Bytes::from)
        .map_err(|_| "工作区数据编码失败。".into())
}
pub async fn send(wire: &mut Wire, value: &Value) -> Result<(), SshError> {
    wire.send(encode(value)?).await.map_err(|_| offline())
}
pub async fn receive(wire: &mut Wire) -> Result<Value, SshError> {
    let bytes = wire
        .next()
        .await
        .ok_or_else(offline)?
        .map_err(|_| offline())?;
    serde_json::from_slice(&bytes).map_err(|_| offline())
}
fn result(value: &mut Value) -> Result<Value, SshError> {
    if value.get("error").is_some() {
        return Err(serde_json::from_value(value["error"].take()).unwrap_or_else(|_| offline()));
    }
    value.get_mut("value").map(Value::take).ok_or_else(offline)
}
pub async fn exchange(wire: &mut Wire, args: &Value) -> Result<Value, SshError> {
    send(wire, args).await?;
    result(&mut receive(wire).await?)
}
pub async fn reply(wire: &mut Wire, app: &AppHandle) -> Result<Value, SshError> {
    loop {
        let mut frame = receive(wire).await?;
        if let Some(prompt) = frame["prompt"].as_str() {
            let accept = confirm(app, &frame).await;
            send(wire, &json!({"prompt":prompt,"accept":accept})).await?;
        } else {
            return result(&mut frame);
        }
    }
}

async fn dial(link: &Link) -> Result<Wire, SshError> {
    let mut roots = rustls::RootCertStore::empty();
    let certificate = CertificateDer::from(
        STANDARD
            .decode(&link.cert)
            .map_err(|_| "工作区配对证书无效。")?,
    );
    roots
        .add(certificate.clone())
        .map_err(|_| "工作区配对证书无效。")?;
    let config = rustls::ClientConfig::builder_with_provider(Arc::new(
        rustls::crypto::ring::default_provider(),
    ))
    .with_protocol_versions(&[&rustls::version::TLS13])
    .map_err(|_| "无法建立工作区加密连接。")?
    .with_root_certificates(roots)
    .with_no_client_auth();
    let socket = TcpStream::connect(&link.address)
        .await
        .map_err(|_| offline())?;
    socket.set_nodelay(true).map_err(|_| offline())?;
    let stream = TlsConnector::from(Arc::new(config))
        .connect(ServerName::try_from("happiest.workspace").unwrap(), socket)
        .await
        .map_err(|_| "无法验证远程工作区的 TLS 证书。请核对主机身份。")?;
    if stream
        .get_ref()
        .1
        .peer_certificates()
        .and_then(|certs| certs.first())
        != Some(&certificate)
    {
        return Err("远程主机身份已变化。".into());
    }
    Ok(LengthDelimitedCodec::builder()
        .max_frame_length(48 * 1024 * 1024)
        .new_framed(stream))
}

pub async fn open(link: &Link, mut hello: Value) -> Result<(Wire, Value), SshError> {
    timeout(Duration::from_secs(8), async {
        let mut wire = dial(link).await?;
        hello["host"] = json!(link.id);
        hello["v"] = json!(1);
        if hello["type"] != "pair" {
            hello["device"] = json!(link.device);
            hello["token"] = json!(link.token.as_str());
        }
        let answer = exchange(&mut wire, &hello).await?;
        if hello["type"] != "pair" && (answer["v"] != 1 || answer["role"] != link.role) {
            return Err("远程工作区协议或设备权限已变化，请重新配对。".into());
        }
        Ok((wire, answer))
    })
    .await
    .map_err(|_| offline())?
}

struct Call {
    id: Uuid,
    command: String,
    args: Value,
    events: Option<Channel<Value>>,
    reply: oneshot::Sender<Result<Value, SshError>>,
}
struct Subscription {
    channel: Channel<Value>,
    terminal: bool,
    continuous: bool,
}

#[derive(Clone)]
pub struct Control {
    sender: mpsc::Sender<Call>,
    cancel: watch::Sender<bool>,
}
impl Control {
    pub async fn disconnected(&self) {
        self.sender.closed().await;
    }
    pub fn closed(&self) -> bool {
        self.sender.is_closed() || *self.cancel.borrow()
    }
    pub fn stop(&self) {
        let _ = self.cancel.send(true);
    }
    pub async fn connect(app: AppHandle, link: &Link) -> Result<Self, SshError> {
        let (wire, _) = open(link, json!({"type":"control"})).await?;
        Ok(Self::start(wire, move |frame| {
            let app = app.clone();
            async move { confirm(&app, &frame).await }
        }))
    }
    fn start<F, D>(wire: Wire, prompt: F) -> Self
    where
        F: Fn(Value) -> D + Send + 'static,
        D: std::future::Future<Output = bool> + Send + 'static,
    {
        let (sender, rx) = mpsc::channel(256);
        let (cancel, stop) = watch::channel(false);
        tokio::spawn(run(prompt, wire, rx, stop));
        Self { sender, cancel }
    }
    pub async fn call(
        &self,
        id: Uuid,
        command: String,
        args: Value,
        events: Option<Channel<Value>>,
    ) -> Result<Value, SshError> {
        let (reply, rx) = oneshot::channel();
        let wait = match command.as_str() {
            "terminal_input" | "terminal_resize" | "workspace_snapshot" | "workspace_delivery" => {
                10
            }
            "terminal_stage_tied" | "terminal_auto_tied" => 25,
            "install_missing_agents" | "experiments_action" | "workspace_vh" => 610,
            _ => 185,
        };
        if self.closed() {
            return Err(offline());
        }
        self.sender
            .try_send(Call {
                id,
                command,
                args,
                events,
                reply,
            })
            .map_err(|_| offline())?;
        match timeout(Duration::from_secs(wait), rx).await {
            Ok(Ok(result)) => result,
            _ => {
                self.stop();
                Err(offline())
            }
        }
    }
}

async fn run<F, D>(
    show: F,
    wire: Wire,
    mut calls: mpsc::Receiver<Call>,
    mut stopped: watch::Receiver<bool>,
) where
    F: Fn(Value) -> D + Send + 'static,
    D: std::future::Future<Output = bool> + Send + 'static,
{
    let (mut writer, mut reader) = wire.split();
    let (send_frame, mut outgoing) = mpsc::channel::<Bytes>(256);
    let writer_task = tokio::spawn(async move {
        while let Some(bytes) = outgoing.recv().await {
            if !matches!(
                timeout(Duration::from_secs(12), writer.send(bytes)).await,
                Ok(Ok(()))
            ) {
                break;
            }
        }
    });
    let mut pending = HashMap::new();
    let mut streams: HashMap<Uuid, Subscription> = HashMap::new();
    let mut subscriptions: HashMap<String, Uuid> = HashMap::new();
    let mut ping = tokio::time::interval(Duration::from_secs(6));
    let mut seen = Instant::now();
    loop {
        if *stopped.borrow() {
            break;
        }
        tokio::select! {
            _ = stopped.changed() => break,
            _ = send_frame.closed() => break,
            _ = ping.tick() => {
                if seen.elapsed() > Duration::from_secs(19) || send_frame.try_send(Bytes::from_static(br#"{"ping":true}"#)).is_err() { break; }
            }
            incoming = reader.next() => {
                let Some(Ok(bytes)) = incoming else { break };
                let Ok(mut frame) = serde_json::from_slice::<Value>(&bytes) else { break };
                seen = Instant::now();
                if frame["pong"] == true { continue; }
                if let Some(prompt) = frame["prompt"].as_str().and_then(|v| Uuid::parse_str(v).ok()) {
                    let decision = show(frame);
                    let tx = send_frame.clone();
                    tokio::spawn(async move {
                        let accept = decision.await;
                        if let Ok(response) = encode(&json!({"prompt":prompt,"accept":accept})) { let _ = tx.send(response).await; }
                    });
                    continue;
                }
                if let Some(id) = frame["event"].as_str().and_then(|v| Uuid::parse_str(v).ok()) {
                    if let Some(sub) = streams.get(&id) {
                        let data = frame["data"].take();
                        let closed = data["kind"] == "closed";
                        if sub.channel.send(data).is_err() || closed {
                            streams.remove(&id);
                            subscriptions.retain(|_, existing| *existing != id);
                        }
                    }
                    continue;
                }
                let Some(id) = frame["id"].as_str().and_then(|v| Uuid::parse_str(v).ok()) else { break };
                let response = result(&mut frame);
                if response.is_err() || !streams.get(&id).is_some_and(|s| s.continuous) {
                    streams.remove(&id);
                    subscriptions.retain(|_, existing| *existing != id);
                }
                if let Some(tx) = pending.remove(&id) {
                    let tx: oneshot::Sender<Result<Value, SshError>> = tx;
                    let _ = tx.send(response);
                }
            }
            call = calls.recv() => {
                let Some(Call { id, command, args, events, reply }) = call else { break };
                if pending.contains_key(&id) || streams.contains_key(&id) || pending.len() >= 256 { break; }
                let key = match command.as_str() {
                    "attach" | "open_temporary_terminal" | "detach" => args["attachmentId"].as_str(),
                    "todos_watch" | "todos_unwatch" => args["id"].as_str(),
                    "workspace_vh_preview" if matches!(args["request"]["op"].as_str(), Some("open" | "close")) =>
                        args["request"]["terminalId"].as_str(),
                    _ => None,
                };
                if let Some(key) = key {
                    if let Some(previous) = subscriptions.remove(key) { streams.remove(&previous); }
                    if events.is_some() { subscriptions.insert(key.to_owned(), id); }
                }
                if let Some(channel) = events {
                    let terminal = matches!(command.as_str(), "attach" | "open_temporary_terminal" | "workspace_vh_preview");
                    streams.insert(id, Subscription { channel, terminal, continuous: key.is_some() });
                }
                let Ok(frame) = encode(&json!({"id":id,"command":command,"args":args})) else { break };
                if send_frame.try_send(frame).is_err() { break; }
                pending.insert(id, reply);
            }
        }
    }
    calls.close();
    writer_task.abort();
    for (_, sub) in streams {
        if sub.terminal {
            let _ = sub.channel.send(json!({"kind":"closed"}));
        } else if sub.continuous {
            let _ = sub.channel.send(json!({"kind":"error","error":offline()}));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::remote_workspace::{invitation, ports::Ports};

    /// Uses an explicit, disposable Linux fixture, never the client's paired device.
    #[tokio::test]
    #[ignore = "requires HAPPIEST_TEST_INVITATION and HAPPIEST_TEST_SESSION in an isolated server"]
    async fn native_lifecycle_on_linux() {
        let path = std::env::var_os("HAPPIEST_TEST_INVITATION").unwrap();
        let sid = std::env::var("HAPPIEST_TEST_SESSION").unwrap();
        let (mut link, key) = invitation(&std::fs::read_to_string(path).unwrap()).unwrap();
        assert_eq!(link.name, "linux-test");
        assert!(link.address.starts_with("127.0.0.1:"));
        let (_, auth) = open(
            &link,
            json!({"type":"pair","key":key,"name":"Rust transport test"}),
        )
        .await
        .unwrap();
        link.device = serde_json::from_value(auth["id"].clone()).unwrap();
        link.token = auth["token"].as_str().unwrap().to_string().into();
        let mut replaced = link.clone();
        let mut der = STANDARD.decode(&link.cert).unwrap();
        *der.last_mut().unwrap() ^= 1;
        replaced.cert = STANDARD.encode(der);
        assert!(open(&replaced, json!({"type":"control"})).await.is_err());
        let (wire, _) = open(&link, json!({"type":"control"})).await.unwrap();
        let control = Control::start(wire, |_| async { false });
        let call =
            |cmd: &str, args: Value| control.call(Uuid::new_v4(), cmd.to_owned(), args, None);
        let health = call("workspace_snapshot", json!({})).await.unwrap();
        assert!(health["values"].is_object());
        let local = call("local_machine", json!({})).await.unwrap();
        let current = local["listing"]["sessions"]
            .as_array()
            .unwrap()
            .iter()
            .find(|s| s["id"] == sid)
            .unwrap();
        let args = json!({"machineId":"local","sessionId":sid,"createdAt":current["createdAt"],"slot":0,
            "cols":112,"rows":38,"readOnly":false,"attachmentId":"native"});
        let (tx, mut events) = mpsc::unbounded_channel();
        let channel = Channel::new(move |body| {
            let _ = tx.send(body.deserialize::<Value>().unwrap());
            Ok(())
        });
        control
            .call(Uuid::new_v4(), "attach".into(), args, Some(channel))
            .await
            .unwrap();
        call(
            "terminal_input",
            json!({"attachmentId":"native","data":"native-test\r"}),
        )
        .await
        .unwrap();
        timeout(Duration::from_secs(5), async {
            let mut data = Vec::new();
            while let Some(event) = events.recv().await {
                if let Some(block) = event["data"].as_str() {
                    data.extend(STANDARD.decode(block).unwrap());
                    if data.windows(11).any(|s| s == b"native-test") {
                        return;
                    }
                }
            }
            panic!("no terminal output");
        })
        .await
        .unwrap();
        call("detach", json!({"attachmentId":"native"}))
            .await
            .unwrap();
        let target = json!({"machineId":"local","path":"test.txt","root":"."});
        let text = call("remote_read_text", target.clone()).await.unwrap();
        let (mut file_wire, _) = open(&link, json!({"type":"transfer"})).await.unwrap();
        let length = exchange(&mut file_wire, &json!({"command":"download","args":target}))
            .await
            .unwrap();
        let mut reader =
            super::super::files::verified_file(file_wire, length.as_u64().unwrap(), || true);
        let mut content = String::new();
        tokio::io::AsyncReadExt::read_to_string(&mut reader, &mut content)
            .await
            .unwrap();
        assert_eq!(content, text["text"].as_str().unwrap());
        let port = std::net::TcpListener::bind(("127.0.0.1", 0))
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let args = json!({"machineId":"local","remotePort":46883,"localPort":port,"name":"native"});
        let mut row = call("start_port_forward", args.clone()).await.unwrap();
        let ports = Ports::default();
        ports
            .apply(&link, "start_port_forward", &args, &mut row)
            .await
            .unwrap();
        assert_eq!(row["active"], true);
        let mut stream = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        stream
            .write_all(b"GET / HTTP/1.0\r\nHost: localhost\r\n\r\n")
            .await
            .unwrap();
        let mut response = String::new();
        timeout(Duration::from_secs(4), stream.read_to_string(&mut response))
            .await
            .unwrap()
            .unwrap();
        assert!(response.ends_with("Happiest-Tunnel-OK"));
        call("stop_port_forward", json!({"id":row["id"]}))
            .await
            .unwrap();
        ports.clear();
        let occupied = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let preferred = occupied.local_addr().unwrap().port();
        let fixed = json!({"machineId":"local","remotePort":46883,"localPort":preferred});
        let mut blocked = call("start_port_forward", fixed.clone()).await.unwrap();
        ports
            .apply(&link, "start_port_forward", &fixed, &mut blocked)
            .await
            .unwrap();
        assert_eq!(blocked["active"], false);
        assert_eq!(blocked["localPort"], preferred);
        call("stop_port_forward", json!({"id":blocked["id"]}))
            .await
            .unwrap();
        let args = json!({"machineId":"local","remotePort":preferred,"localPort":0});
        let mut automatic = call("start_port_forward", args.clone()).await.unwrap();
        ports
            .apply(&link, "start_port_forward", &args, &mut automatic)
            .await
            .unwrap();
        assert_eq!(automatic["active"], true);
        assert_ne!(automatic["localPort"], preferred);
        let mut rows = call("workspace_forwards", json!({})).await.unwrap();
        ports
            .apply(&link, "workspace_forwards", &json!({}), &mut rows)
            .await
            .unwrap();
        assert_eq!(
            rows.as_array()
                .unwrap()
                .iter()
                .find(|r| r["id"] == automatic["id"])
                .unwrap()["localPort"],
            automatic["localPort"]
        );
        call("stop_port_forward", json!({"id":automatic["id"]}))
            .await
            .unwrap();
        ports.clear();
        control.stop();
        assert!(call(
            "terminal_input",
            json!({"attachmentId":"native","data":"stale"})
        )
        .await
        .is_err());
    }
}
