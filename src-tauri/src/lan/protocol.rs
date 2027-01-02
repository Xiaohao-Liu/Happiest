use std::{io, net::Ipv4Addr, sync::Arc, time::Duration};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use bytes::{Bytes, BytesMut};
use futures_util::{SinkExt, StreamExt};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use tokio::{
    io::{AsyncRead, AsyncWrite},
    net::TcpStream,
    time::timeout,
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

use crate::SshError;

pub const PORT: u16 = 47728;
pub const SERVER_NAME: &str = "happiest-lan.local";
pub const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(5);
pub const ROOM_UPLOAD_FRAME: usize = 6 * 1024 * 1024;
const SMALL_FRAME: usize = 384 * 1024;
pub const LARGE_FRAME: usize = 34 * 1024 * 1024;
const PREFIX: &str = "happiest-lan:1:";

#[derive(Clone, Deserialize, Serialize)]
pub struct PairCode {
    pub addresses: Vec<Ipv4Addr>,
    pub port: u16,
    pub certificate: String,
    pub key: Uuid,
    #[serde(default)]
    pub public_access: bool,
}

impl PairCode {
    #[cfg(desktop)]
    pub fn encode(&self) -> Result<String, SshError> {
        let data = serde_json::to_vec(self).map_err(|_| "无法生成配对码。")?;
        Ok(format!("{PREFIX}{}", URL_SAFE_NO_PAD.encode(data)))
    }

    pub fn decode(code: &str) -> Result<Self, SshError> {
        let bad_code = || SshError::from("无法识别 Happiest 配对码，请在 Mac 上重新生成。");
        let data = code
            .trim()
            .strip_prefix(PREFIX)
            .filter(|value| value.len() < 2048)
            .ok_or_else(bad_code)?;
        let data = URL_SAFE_NO_PAD.decode(data).map_err(|_| bad_code())?;
        let code: Self = serde_json::from_slice(&data).map_err(|_| bad_code())?;
        if (code.addresses.is_empty() && !code.public_access)
            || code.addresses.len() > 8
            || code.port != PORT
            || code.addresses.iter().any(|address| !is_lan(*address))
        {
            return Err(bad_code());
        }
        Ok(code)
    }
}

pub fn is_lan(address: Ipv4Addr) -> bool {
    address.is_private() || address.is_link_local()
}

#[derive(Clone, Deserialize, Serialize)]
pub struct Link {
    pub addresses: Vec<Ipv4Addr>,
    pub port: u16,
    pub certificate: String,
    pub token: Uuid,
    #[serde(default)]
    pub manual_address: Option<String>,
    #[serde(default)]
    pub display_name: Option<String>,
}

pub fn manual_target(input: &str) -> Result<(Ipv4Addr, u16), SshError> {
    let invalid = || SshError::from("请输入有效的 IPv4 地址，可附加同步端口。");
    let input = input.trim();
    let (address, port) = input
        .split_once(':')
        .map_or(Ok((input, PORT)), |(address, port)| {
            port.parse::<u16>()
                .ok()
                .filter(|port| *port != 0)
                .map(|port| (address, port))
                .ok_or_else(invalid)
        })?;
    let address = address.parse::<Ipv4Addr>().map_err(|_| invalid())?;
    if address.is_unspecified()
        || address.is_loopback()
        || address.is_broadcast()
        || address.is_multicast()
        || address.octets()[0] == 0
        || address.octets()[0] >= 240
    {
        return Err(invalid());
    }
    Ok((address, port))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mac_terminal_list_negotiates_background_status_with_legacy_peers() {
        let action: MacTerminalAction = serde_json::from_value(serde_json::json!({"kind":"list"})).unwrap();
        assert!(matches!(action, MacTerminalAction::List { background_activity: false }));

        #[derive(Deserialize)]
        #[serde(tag = "kind", rename_all = "camelCase")]
        enum LegacyAction { List }
        let current = serde_json::to_value(MacTerminalAction::List { background_activity: true }).unwrap();
        assert_eq!(current["backgroundActivity"], true);
        assert!(matches!(serde_json::from_value::<LegacyAction>(current).unwrap(), LegacyAction::List));
    }

    #[test]
    fn a_skills_read_from_an_older_phone_is_refused_without_affecting_other_requests() {
        // The Skills page was removed (Room T-3); an older phone may still ask for it. The request
        // becomes Unsupported, which the host answers with an error (see lan::host tests).
        let legacy = serde_json::json!({"token": null, "op": "read_skills"});
        assert!(matches!(serde_json::from_value::<Envelope>(legacy).unwrap().request, Request::Unsupported));
        let current = serde_json::json!({"token": null, "op": "read_experiments"});
        assert!(matches!(serde_json::from_value::<Envelope>(current).unwrap().request, Request::ReadExperiments));
    }

    #[test]
    fn manual_target_accepts_an_ipv4_address_with_an_optional_port() {
        let external = Ipv4Addr::new(203, 0, 113, 8);
        assert_eq!(manual_target("203.0.113.8").unwrap(), (external, PORT));
        assert_eq!(
            manual_target("203.0.113.8:55888").unwrap(),
            (external, 55888)
        );
        for invalid in [
            "0.0.0.0",
            "127.0.0.1",
            "224.1.1.1",
            "203.0.113.8:0",
            "203.0.113.8:65536",
            "studio.local",
        ] {
            assert!(manual_target(invalid).is_err());
        }
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AndroidDevice {
    pub model: String,
    pub manufacturer: String,
    pub package: String,
    pub version: String,
    pub version_code: u64,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AndroidUpdate {
    pub id: Uuid,
    pub package: String,
    pub version: String,
    pub version_code: u64,
    pub size: u64,
    pub sha256: String,
}

pub const MAX_APK_SIZE: u64 = 128 * 1024 * 1024;
pub const APK_CHUNK_SIZE: usize = 128 * 1024;

pub fn android_variant(package: &str) -> Option<&'static str> {
    match package {
        "dev.happiest.prototype" => Some("phone"),
        "dev.happiest.prototype.hd" => Some("hd"),
        _ => None,
    }
}

#[derive(Deserialize, Serialize)]
#[serde(
    tag = "op",
    content = "args",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum Request {
    Pair {
        key: Uuid,
    },
    Workspace,
    SyncWorkspace {
        workspace: super::workspace::Metadata,
    },
    MacTerminal {
        action: MacTerminalAction,
    },
    MacFiles {
        session_id: String,
        action: MacFileAction,
    },
    MacTodos { action: crate::todos::Action },
    WatchMacTodos,
    WatchSharedTodos,
    ReadExperiments,
    ReadTiedBridges,
    TiedBridgeAction { group: String, operation: String, payload: serde_json::Value },
    TiedSettings { group: String, operation: String, payload: serde_json::Value },
    SendSharedTodo {
        writer_key: String,
        today: String,
        instruction: Option<String>,
    },
    AndroidReport {
        device: AndroidDevice,
        ready: Option<Uuid>,
    },
    AndroidDownload {
        id: Uuid,
    },
    #[serde(other)]
    Unsupported,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum MacFileAction {
    Download { path: String },
    ProjectList { path: String, cursor: Option<String> },
    ProjectBrowse { path: String },
    ProjectPreview { path: String, #[serde(default)] chunked: bool },
    RoomPreview { request: super::RoomArtifact },
    RoomDownload { request: super::RoomArtifact },
    List { path: String },
    Recent,
    MissingPaths { paths: Vec<String> },
    Browse { path: String, base: String },
    /// `chunked` (0.4.67) asks for 256 KiB frames; older hosts ignore it and send one frame.
    Preview { path: String, #[serde(default)] chunked: bool },
}

#[derive(Deserialize, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum MacTerminalAction {
    RotationContext { session_id: String },
    StageRotation { session_id: String, text: String },
    ArchiveWorkspace { operation: String, payload: serde_json::Value },
    TiedExchange {
        group: String,
        operation: String,
        payload: serde_json::Value,
    },
    List {
        #[serde(default)]
        background_activity: bool,
    },
    MachineStatus,
    MachineAgentUsage {
        #[serde(default)]
        refresh_claude: bool,
        #[serde(default)]
        quota_agents: Option<Vec<crate::ssh::Agent>>,
        #[serde(default)]
        quota_only: bool,
    },
    InstallAgent {
        agent: crate::ssh::Agent,
    },
    State {
        session_id: String,
    },
    Create {
        agent: crate::ssh::Agent,
        cwd: String,
        #[serde(default)]
        tied: Option<crate::ssh::TiedLaunch>,
    },
    // Older hosts interpret Create's Tied payload as a new group, even with extra fields.
    CreateTied {
        agent: crate::ssh::Agent,
        cwd: String,
        tied: crate::ssh::TiedLaunch,
    },
    End {
        session_id: String,
    },
    Resume {
        session_id: String,
        #[serde(default)]
        saved: Option<crate::ssh::SavedAgentSession>,
    },
    Attach {
        session_id: String,
        cols: u32,
        rows: u32,
        read_only: bool,
    },
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum MacTerminalCommand {
    Input { data: String },
    StageTied { id: Uuid, text: String },
    Resize { cols: u32, rows: u32 },
    Scroll { lines: i32 },
    Ping,
}

#[derive(Deserialize, Serialize)]
pub struct Envelope {
    pub token: Option<Uuid>,
    #[serde(flatten)]
    pub request: Request,
}

pub type PhoneStream = TlsStream<TcpStream>;
pub type Reply = Result<Value, SshError>;

pub fn frame<T: AsyncRead + AsyncWrite>(
    stream: T,
    from_phone: bool,
) -> Framed<T, LengthDelimitedCodec> {
    LengthDelimitedCodec::builder()
        .max_frame_length(if from_phone { SMALL_FRAME } else { LARGE_FRAME })
        .new_framed(stream)
}

pub fn decode<T: DeserializeOwned>(frame: BytesMut) -> io::Result<T> {
    serde_json::from_slice(&frame).map_err(io::Error::other)
}

pub fn encode(value: &impl Serialize) -> io::Result<Bytes> {
    serde_json::to_vec(value)
        .map(Bytes::from)
        .map_err(io::Error::other)
}

pub async fn send<T: AsyncRead + AsyncWrite + Unpin>(
    stream: &mut Framed<T, LengthDelimitedCodec>,
    value: &impl Serialize,
) -> io::Result<()> {
    stream.send(encode(value)?).await
}

pub async fn receive<T: AsyncRead + AsyncWrite + Unpin, R: DeserializeOwned>(
    stream: &mut Framed<T, LengthDelimitedCodec>,
) -> io::Result<R> {
    decode(stream.next().await.ok_or(io::ErrorKind::UnexpectedEof)??)
}

pub async fn open(
    addresses: &[Ipv4Addr],
    port: u16,
    certificate: &str,
    mut envelope: Envelope,
) -> Result<(Framed<PhoneStream, LengthDelimitedCodec>, Value), SshError> {
    let response_timeout = match &envelope.request {
        Request::MacTerminal {
            action: MacTerminalAction::InstallAgent { .. },
        } => Duration::from_secs(260),
        _ => Duration::from_secs(30),
    };
    let mut roots = rustls::RootCertStore::empty();
    let cert = URL_SAFE_NO_PAD
        .decode(certificate)
        .map_err(|_| "配对证书无效。")?;
    roots
        .add(CertificateDer::from(cert))
        .map_err(|_| "配对证书无效。")?;
    let config = rustls::ClientConfig::builder_with_provider(Arc::new(
        rustls::crypto::ring::default_provider(),
    ))
    .with_safe_default_protocol_versions()
    .map_err(|_| "无法初始化手机加密连接。")?
    .with_root_certificates(roots)
    .with_no_client_auth();
    let connector = TlsConnector::from(Arc::new(config));
    // Try interfaces concurrently. DNS and the public certificate store are outside this connection.
    let mut dials = futures_util::stream::FuturesUnordered::new();
    for address in addresses.iter().copied() {
        let connector = connector.clone();
        dials.push(async move {
            let socket = TcpStream::connect((address, port)).await?;
            socket.set_nodelay(true)?;
            connector
                .connect(
                    ServerName::try_from(SERVER_NAME).expect("constant server name"),
                    socket,
                )
                .await
        });
    }
    let dial = async {
        while let Some(stream) = dials.next().await {
            if let Ok(stream) = stream {
                return Ok(stream);
            }
        }
        Err("无法连接 Mac，请检查目标地址、网络和 Mac 上的 Happiest 是否运行。")
    };
    let unavailable = |message: &str| SshError::SyncUnavailable {
        message: message.into(),
    };
    let stream = timeout(HANDSHAKE_TIMEOUT, dial)
        .await
        .map_err(|_| unavailable("连接 Mac 超时，请检查地址和网络。"))?
        .map_err(unavailable)?;
    let mut stream = frame(stream, false);
    // Negotiate the bounded upload only after authentication. Older hosts reject the header.
    let upload = match &mut envelope.request {
        Request::TiedSettings { operation, payload, .. }
            if operation == "room_user" && payload.get("attachments").is_some() => {
                *operation = "room_upload".into();
                Some(payload.take())
            }
        _ => None,
    };
    send(&mut stream, &envelope)
        .await
        .map_err(|_| unavailable("无法向 Mac 发送请求。"))?;
    if let Some(payload) = upload {
        let ready: Reply = timeout(response_timeout, receive(&mut stream)).await
            .map_err(|_| unavailable("等待 Mac 接收附件超时。"))?
            .map_err(|_| unavailable("Mac 已断开。"))?;
        if ready?["ready"] != true { return Err("请更新 Mac 后发送附件。".into()); }
        stream.codec_mut().set_max_frame_length(ROOM_UPLOAD_FRAME);
        timeout(response_timeout, send(&mut stream, &payload)).await
            .map_err(|_| unavailable("发送附件超时。"))?
            .map_err(|_| unavailable("附件未发送。"))?;
    }
    let response: Reply = timeout(response_timeout, receive(&mut stream))
        .await
        .map_err(|_| unavailable("等待 Mac 响应超时。"))?
        .map_err(|_| unavailable("Mac 同步连接已断开。"))?;
    Ok((stream, response?))
}
