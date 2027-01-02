use std::{
    collections::HashMap,
    io::Write,
    net::{IpAddr, Ipv4Addr},
    path::PathBuf,
    sync::{Arc, Mutex},
};

use serde::{Deserialize, Serialize};
use crate::State;
use tokio::{
    io::{self, AsyncWriteExt},
    net::{TcpListener, TcpSocket, TcpStream},
    task::{JoinHandle, JoinSet},
};
use uuid::Uuid;

use crate::{
    ssh::{Machine, SshError},
    AppState,
};

const MAX_FORWARDS: usize = 16;

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ForwardConfig {
    #[cfg(happiest_server)]
    #[serde(default)]
    automatic: bool,
    id: Uuid,
    machine_id: String,
    local_port: u16,
    remote_port: u16,
    remote_host: String,
    name: Option<String>,
}

#[derive(Serialize)]
pub struct Forward {
    #[cfg(happiest_server)]
    upstream: Option<u16>,
    #[serde(flatten)]
    config: ForwardConfig,
    active: bool,
    error: Option<String>,
}

struct Tunnel {
    #[cfg(happiest_server)]
    upstream: Option<u16>,
    machine: Arc<Mutex<ForwardEndpoint>>,
    error: Arc<Mutex<Option<String>>>,
    task: JoinHandle<()>,
}

impl Drop for Tunnel {
    fn drop(&mut self) {
        self.task.abort();
    }
}

#[derive(Default)]
struct TunnelState {
    path: Option<PathBuf>,
    saved: Vec<ForwardConfig>,
    running: HashMap<Uuid, Tunnel>,
    bind_errors: HashMap<Uuid, String>,
}

impl TunnelState {
    fn commit(&mut self, next: Vec<ForwardConfig>) -> Result<(), SshError> {
        let path = self.path.as_ref().ok_or("端口转发配置不可用。")?;
        let parent = path.parent().ok_or("无法定位本机数据目录。")?;
        let save = || -> Result<(), Box<dyn std::error::Error>> {
            std::fs::create_dir_all(parent)?;
            let mut file = tempfile::NamedTempFile::new_in(parent)?;
            serde_json::to_writer(file.as_file_mut(), &next)?;
            file.flush()?;
            file.persist(path)?;
            Ok(())
        };
        save().map_err(|error| format!("无法保存端口转发：{error}"))?;
        self.saved = next;
        Ok(())
    }

    fn describe(&self, config: &ForwardConfig) -> Forward {
        let running = self.running.get(&config.id);
        let error = match running {
            Some(tunnel) => tunnel.error.lock().unwrap().clone(),
            None => self
                .bind_errors
                .get(&config.id)
                .cloned()
                .or_else(|| Some(if config.machine_id.starts_with("vh:") {
                    "等待 Very Happy 连接。".into()
                } else {
                    "等待 SSH 连接。".into()
                })),
        };
        Forward {
            #[cfg(happiest_server)]
            upstream: running.and_then(|t| t.upstream),
            config: config.clone(),
            active: running.is_some_and(|tunnel| !tunnel.task.is_finished()),
            error,
        }
    }

    fn restore(&mut self, config: &ForwardConfig, machine: Machine) -> Result<Forward, SshError> {
        machine.require_agent_machine()?;
        if let Some(tunnel) = self.running.get(&config.id).filter(|t| !t.task.is_finished()) {
            // Re-authentication replaces the daemon IPC channel. Keep the
            // listener bound but use the current connection for new requests.
            *tunnel.machine.lock().unwrap() = ForwardEndpoint::new(machine);
            *tunnel.error.lock().unwrap() = None;
            return Ok(self.describe(config));
        }
        // On the host the listener is an internal hop only. The saved port
        // belongs to the client and need not be free on the Linux machine.
        match bind(if cfg!(happiest_server) { 0 } else { config.local_port }) {
            Ok(listener) => {
                self.bind_errors.remove(&config.id);
                self.running
                    .insert(config.id, listen(config, machine, listener, true));
                Ok(self.describe(config))
            }
            Err(message) => {
                self.running.remove(&config.id);
                self.bind_errors.insert(config.id, message.clone());
                Err(message.into())
            }
        }
    }
}

#[derive(Default)]
pub struct Tunnels(Mutex<TunnelState>);

impl Tunnels {
    pub fn load(&self, path: PathBuf) -> Result<(), SshError> {
        let saved: Vec<ForwardConfig> = match std::fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map_err(|error| format!("无法读取端口转发：{error}"))?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Vec::new(),
            Err(error) => return Err(format!("无法读取端口转发：{error}").into()),
        };
        let mut ids = std::collections::HashSet::new();
        let mut ports = std::collections::HashSet::new();
        if saved.len() > MAX_FORWARDS
            || saved.iter().any(|config| {
                !ids.insert(config.id)
                    || config.local_port == 0
                    || !ports.insert(config.local_port)
                    || config.machine_id.is_empty()
                    || config.machine_id == crate::LOCAL_MACHINE
                    || validate_target(config.remote_port, &config.remote_host).is_err()
                    || forward_name(config.name.clone()).is_err()
            })
        {
            return Err("本机保存的端口转发配置无效。".into());
        }
        let mut state = self.0.lock().unwrap();
        state.path = Some(path);
        state.saved = saved;
        Ok(())
    }

    #[cfg(not(happiest_server))]
    pub fn clear(&self) {
        self.0.lock().unwrap().running.clear();
    }

    pub fn sync_very_happy(&self, machines: &HashMap<String, Machine>) {
        let mut state = self.0.lock().unwrap();
        let configs: Vec<_> = state.saved.iter().filter(|c| c.machine_id.starts_with("vh:")).cloned().collect();
        for config in configs {
            if let Some(machine) = machines.get(&config.machine_id) {
                let _ = state.restore(&config, machine.clone());
            } else {
                state.running.remove(&config.id);
                state.bind_errors.remove(&config.id);
            }
        }
    }

    pub fn restore_machine(&self, machine_id: &str, machine: &Machine) {
        if machine.is_group_member() { return; }
        let mut state = self.0.lock().unwrap();
        let saved: Vec<_> = state
            .saved
            .iter()
            .filter(|config| config.machine_id == machine_id)
            .cloned()
            .collect();
        for config in saved {
            let _ = state.restore(&config, machine.clone());
        }
    }

    fn list(&self, machine_id: &str) -> Vec<Forward> {
        let state = self.0.lock().unwrap();
        let mut forwards: Vec<_> = state
            .saved
            .iter()
            .filter(|config| config.machine_id == machine_id)
            .map(|config| state.describe(config))
            .collect();
        forwards.sort_by_key(|forward| forward.config.local_port);
        forwards
    }

    fn rename(&self, id: Uuid, name: Option<String>) -> Result<Forward, SshError> {
        let name = forward_name(name)?;
        let mut state = self.0.lock().unwrap();
        let mut next = state.saved.clone();
        let config = next
            .iter_mut()
            .find(|config| config.id == id)
            .ok_or("找不到端口转发。")?;
        config.name = name;
        let updated = config.clone();
        state.commit(next)?;
        Ok(state.describe(&updated))
    }

    async fn stop(&self, id: Uuid) -> Result<(), SshError> {
        let removed = {
            let mut state = self.0.lock().unwrap();
            let mut next = state.saved.clone();
            next.retain(|config| config.id != id);
            if next.len() == state.saved.len() {
                return Ok(());
            }
            state.commit(next)?;
            state.bind_errors.remove(&id);
            let removed = state.running.remove(&id);
            if let Some(tunnel) = &removed {
                tunnel.task.abort();
            }
            removed
        };
        if let Some(mut tunnel) = removed {
            let _ = (&mut tunnel.task).await;
        }
        Ok(())
    }
}

#[cfg_attr(not(happiest_server), tauri::command)]
pub fn list_port_forwards(tunnels: State<'_, Tunnels>, machine_id: String) -> Vec<Forward> {
    tunnels.list(&machine_id)
}

#[cfg_attr(not(happiest_server), tauri::command)]
pub async fn start_port_forward(
    state: State<'_, AppState>,
    tunnels: State<'_, Tunnels>,
    machine_id: String,
    remote_port: u16,
    local_port: u16,
    name: Option<String>,
    remote_host: Option<String>,
) -> Result<Forward, SshError> {
    let machine = state.machine(&machine_id)?;
    start(
        &tunnels,
        machine,
        machine_id,
        remote_port,
        local_port,
        remote_host.unwrap_or_else(|| "127.0.0.1".into()),
        forward_name(name)?,
    )
}

fn forward_name(name: Option<String>) -> Result<Option<String>, SshError> {
    let name = name.unwrap_or_default();
    let name = name.trim();
    if name.chars().count() > 60 || name.chars().any(char::is_control) {
        return Err("转发名称须在 60 个字符以内。".into());
    }
    Ok((!name.is_empty()).then(|| name.to_owned()))
}

fn validate_target(remote_port: u16, remote_host: &str) -> Result<(), SshError> {
    if remote_port == 0 {
        return Err("请输入有效的远端端口。".into());
    }
    if remote_host != "localhost"
        && !remote_host
            .parse::<IpAddr>()
            .is_ok_and(|ip| ip.is_loopback())
    {
        return Err("端口转发的目标必须是机器的回环地址。".into());
    }
    Ok(())
}

fn bind(local_port: u16) -> Result<TcpListener, String> {
    let bind_loopback = || -> io::Result<TcpListener> {
        let socket = TcpSocket::new_v4()?;
        #[cfg(unix)]
        socket.set_reuseaddr(true)?;
        socket.bind((Ipv4Addr::LOCALHOST, local_port).into())?;
        socket.listen(1024)
    };
    bind_loopback().map_err(|error| format!("无法监听本机端口：{error}"))
}

#[cfg_attr(not(happiest_server), tauri::command)]
pub fn rename_port_forward(
    tunnels: State<'_, Tunnels>,
    id: Uuid,
    name: Option<String>,
) -> Result<Forward, SshError> {
    tunnels.rename(id, name)
}

#[cfg_attr(not(happiest_server), tauri::command)]
pub async fn retry_port_forward(
    state: State<'_, AppState>,
    tunnels: State<'_, Tunnels>,
    id: Uuid,
) -> Result<Forward, SshError> {
    // vh_bind also locks machines before tunnels when refreshing saved listeners.
    let machines = state.machines.lock().unwrap();
    let mut forwards = tunnels.0.lock().unwrap();
    let config = forwards
        .saved
        .iter()
        .find(|config| config.id == id)
        .cloned()
        .ok_or("找不到端口转发。")?;
    let machine = machines.get(&config.machine_id).cloned().ok_or_else(|| {
        if config.machine_id.starts_with("vh:") { "请先连接 Very Happy。" } else { "请先连接 SSH。" }
    })?;
    forwards.restore(&config, machine)
}

fn start(
    tunnels: &Tunnels,
    machine: Machine,
    machine_id: String,
    remote_port: u16,
    local_port: u16,
    remote_host: String,
    name: Option<String>,
) -> Result<Forward, SshError> {
    machine.require_agent_machine()?;
    if machine.is_local() {
        return Err("请选择 SSH 机器。".into());
    }
    validate_target(remote_port, &remote_host)?;
    let mut state = tunnels.0.lock().unwrap();
    if state.saved.len() >= MAX_FORWARDS {
        return Err("已达到端口转发上限，请先移除一个转发。".into());
    }
    #[cfg(happiest_server)]
    let automatic = local_port == 0;
    let listener = bind(if cfg!(happiest_server) { 0 } else { local_port })?;
    let local_port = if local_port == 0 {
        listener.local_addr().map_err(|error| error.to_string())?.port()
    } else { local_port };
    if state
        .saved
        .iter()
        .any(|config| config.local_port == local_port)
    {
        return Err("此本机端口已被已保存的转发使用。".into());
    }
    let config = ForwardConfig {
        #[cfg(happiest_server)]
        automatic,
        id: Uuid::new_v4(),
        machine_id,
        local_port,
        remote_port,
        remote_host,
        name,
    };
    let mut next = state.saved.clone();
    next.push(config.clone());
    state.commit(next)?;
    state
        .running
        .insert(config.id, listen(&config, machine, listener, false));
    Ok(state.describe(&config))
}

fn connection_error(error: SshError) -> String {
    match error {
        SshError::Message { message } | SshError::SyncUnavailable { message } => message,
        SshError::HostKey { .. } => "SSH 主机密钥已变化，请重新连接这台机器。".into(),
    }
}

#[derive(Clone)]
struct ForwardEndpoint {
    machine: Machine,
    relay: Arc<crate::very_happy::forward::PortForward>,
}

impl ForwardEndpoint {
    fn new(machine: Machine) -> Self {
        Self { machine, relay: Default::default() }
    }

    async fn forward(&self, host: &str, port: u16, peer: std::net::SocketAddr, socket: Option<TcpStream>, status: &Mutex<Option<String>>) -> Result<(), SshError> {
        self.machine.require_agent_machine()?;
        if let Some(daemon) = self.machine.relay() {
            let channel = self.relay.connect(daemon, host, port).await?;
            *status.lock().unwrap() = None;
            if let Some(mut socket) = socket {
                let _ = channel.transfer(&mut socket).await;
            }
        } else {
            let (_guard, mut channel) = self.machine.forward_channel(host, port, peer).await?;
            *status.lock().unwrap() = None;
            if let Some(mut socket) = socket {
                let _ = io::copy_bidirectional(&mut socket, &mut channel).await;
            } else {
                let _ = channel.shutdown().await;
            }
        }
        Ok(())
    }
}

fn listen(
    config: &ForwardConfig,
    machine: Machine,
    listener: TcpListener,
    check_target: bool,
) -> Tunnel {
    #[cfg(happiest_server)]
    let upstream = listener.local_addr().ok().map(|address| address.port());
    let error = Arc::new(Mutex::new(None));
    let status = error.clone();
    let (remote_host, remote_port) = (config.remote_host.clone(), config.remote_port);
    let current = Arc::new(Mutex::new(ForwardEndpoint::new(machine)));
    let machine = current.clone();
    let task = tokio::spawn(async move {
        let mut connections = JoinSet::new();
        if check_target {
            if let Ok(address) = listener.local_addr() {
                let (machine, status, remote_host) =
                    (machine.lock().unwrap().clone(), status.clone(), remote_host.clone());
                connections.spawn(async move {
                    if let Err(error) = machine.forward(&remote_host, remote_port, address, None, &status).await {
                        *status.lock().unwrap() = Some(connection_error(error));
                    }
                });
            }
        }
        loop {
            tokio::select! {
                Some(_) = connections.join_next(), if !connections.is_empty() => {},
                result = listener.accept(), if connections.len() < 32 => {
                    let (stream, peer) = match result {
                        Ok(client) => client,
                        Err(error) => {
                            *status.lock().unwrap() = Some(format!("本机监听失败：{error}"));
                            break;
                        }
                    };
                    let (machine, status, remote_host) = (machine.lock().unwrap().clone(), status.clone(), remote_host.clone());
                    connections.spawn(async move {
                        if let Err(error) = machine.forward(&remote_host, remote_port, peer, Some(stream), &status).await {
                            *status.lock().unwrap() = Some(connection_error(error));
                        }
                    });
                }
            }
        }
    });
    Tunnel {
        #[cfg(happiest_server)]
        upstream,
        machine: current, error, task
    }
}

#[cfg_attr(not(happiest_server), tauri::command)]
pub async fn stop_port_forward(tunnels: State<'_, Tunnels>, id: Uuid) -> Result<(), SshError> {
    tunnels.stop(id).await
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::ssh::Login;
    use std::time::Duration;
    use tokio::{
        io::{AsyncReadExt, AsyncWriteExt},
        net::TcpStream,
        time::timeout,
    };

    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn very_happy_forward_recovers_after_refusal_and_relay_loss() {
        use crate::very_happy::service_tests::{pipe_machine, TerminalCounts};
        use std::sync::atomic::Ordering::SeqCst;
        let counts = Arc::new(TerminalCounts::default());
        let machine = pipe_machine(counts.clone());
        let daemon = machine.relay().unwrap();
        let pool = crate::very_happy::forward::PortForward::default();
        let port = bind(0).unwrap().local_addr().unwrap().port();
        for _ in 0..3 {
            assert!(pool.connect(daemon, "localhost", port).await.is_err());
        }
        let _server = bind(port).unwrap();
        let connected = pool.connect(daemon, "localhost", port).await.unwrap();
        assert_eq!(counts.opens.load(SeqCst), 1);
        // Kill only the child launched for this test to simulate losing the remote helper.
        assert!(std::process::Command::new("kill").arg(counts.pid.load(SeqCst).to_string()).status().unwrap().success());
        timeout(Duration::from_secs(3), async {
            while counts.closes.load(SeqCst) == 0 { tokio::task::yield_now().await; }
        }).await.unwrap();
        drop(connected);
        for _ in 0..16 {
            assert!(pool.connect(daemon, "localhost", port).await.is_err());
        }
        assert_eq!(counts.opens.load(SeqCst), 1);
        tokio::time::sleep(Duration::from_millis(5100)).await;
        let _next = pool.connect(daemon, "localhost", port).await.unwrap();
        assert_eq!(counts.opens.load(SeqCst), 2);
    }

    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn very_happy_forward_shares_one_terminal_across_500_connections() {
        use crate::very_happy::service_tests::{pipe_machine, TerminalCounts};
        use std::sync::atomic::Ordering::SeqCst;
        let counts = Arc::new(TerminalCounts::default());
        let tunnels = Tunnels::default();
        let directory = tempfile::tempdir().unwrap();
        tunnels.load(directory.path().join("ports.json")).unwrap();
        let server = bind(0).unwrap();
        let port = server.local_addr().unwrap().port();
        let forward = start(&tunnels, pipe_machine(counts.clone()), "vh:fixture".into(), port, 0, "localhost".into(), None).unwrap();
        let address = (Ipv4Addr::LOCALHOST, forward.config.local_port);
        let echo = tokio::spawn(async move {
            let mut clients = JoinSet::new();
            loop {
                tokio::select! {
                    result = server.accept() => {
                        let (mut socket, _) = result.unwrap();
                        clients.spawn(async move {
                            // Keep reading until the request half-closes, then return the bytes.
                            let mut bytes = Vec::new();
                            socket.read_to_end(&mut bytes).await.unwrap();
                            let _ = socket.write_all(&bytes).await;
                        });
                    }
                    Some(result) = clients.join_next() => result.unwrap(),
                }
            }
        });
        timeout(Duration::from_secs(45), async {
            let mut jobs = JoinSet::new();
            for i in 0..500u32 {
                jobs.spawn(async move {
                    let mut client = TcpStream::connect(address).await.unwrap();
                    let mut bytes = i.to_be_bytes().to_vec();
                    if i % 100 == 0 { bytes.extend((0..524_288).map(|n| (n % 251) as u8)); }
                    client.write_all(&bytes).await.unwrap();
                    client.shutdown().await.unwrap();
                    let mut reply = Vec::new();
                    client.read_to_end(&mut reply).await.unwrap();
                    assert_eq!(reply.len(), bytes.len());
                    assert!(reply == bytes);
                });
                if jobs.len() >= 24 { jobs.join_next().await.unwrap().unwrap(); }
            }
            while let Some(job) = jobs.join_next().await { job.unwrap(); }
            assert_eq!(counts.opens.load(SeqCst), 1);
            let mut held = TcpStream::connect(address).await.unwrap();
            tunnels.stop(forward.config.id).await.unwrap();
            let _ = held.read_u8().await;
            while counts.closes.load(SeqCst) == 0 { tokio::task::yield_now().await; }
            assert!(TcpStream::connect(address).await.is_err());
        }).await.unwrap();
        echo.abort();
    }

    #[tokio::test]
    async fn retains_saved_forward_on_bind_conflict_and_removes_it_explicitly() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("port-forwards.json");
        let occupied = bind(0).unwrap();
        let config = ForwardConfig {
            #[cfg(happiest_server)]
            automatic: false,
            id: Uuid::new_v4(),
            machine_id: "fixture".into(),
            local_port: occupied.local_addr().unwrap().port(),
            remote_port: 3000,
            remote_host: "localhost".into(),
            name: Some("Dev site".into()),
        };
        let original = Tunnels::default();
        original.load(path.clone()).unwrap();
        original
            .0
            .lock()
            .unwrap()
            .commit(vec![config.clone()])
            .unwrap();

        let reloaded = Tunnels::default();
        reloaded.load(path.clone()).unwrap();
        let pending = reloaded.list("fixture").pop().unwrap();
        assert!(!pending.active);
        assert_eq!(pending.config.id, config.id);
        assert_eq!(pending.config.local_port, config.local_port);
        assert_eq!(pending.config.remote_port, 3000);
        assert_eq!(pending.config.remote_host, "localhost");

        let unused_while_port_is_busy = Machine::new(
            "127.0.0.1".into(),
            22,
            "fixture".into(),
            Login::Password {
                password: String::new(),
            },
            None,
        )
        .unwrap();
        reloaded.restore_machine("fixture", &unused_while_port_is_busy);
        let failed = reloaded.list("fixture").pop().unwrap();
        assert!(!failed.active);
        assert!(failed.error.unwrap().contains("无法监听本机端口"));
        reloaded.rename(config.id, Some("New name".into())).unwrap();
        original.load(path.clone()).unwrap();
        let renamed = original.list("fixture").pop().unwrap();
        assert_eq!(renamed.config.name.as_deref(), Some("New name"));
        assert_eq!(renamed.config.id, config.id);

        reloaded.stop(config.id).await.unwrap();
        original.load(path).unwrap();
        assert!(original.list("fixture").is_empty());
    }

    #[tokio::test]
    #[ignore = "requires an isolated loopback OpenSSH server with TCP forwarding enabled"]
    async fn forwards_a_remote_http_service_and_releases_the_local_port() {
        let key_path = std::env::var("HAPPIEST_TEST_SSH_KEY").unwrap();
        let connect = || {
            Machine::new(
                "127.0.0.1".into(),
                std::env::var("HAPPIEST_TEST_PORT")
                    .unwrap()
                    .parse()
                    .unwrap(),
                std::env::var("HAPPIEST_TEST_USER").unwrap(),
                Login::Key {
                    private_key: std::fs::read_to_string(&key_path).unwrap(),
                    passphrase: String::new(),
                },
                Some(std::env::var("HAPPIEST_TEST_HOST_KEY").unwrap()),
            )
            .unwrap()
        };
        let service = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let remote = service.local_addr().unwrap().port();
        let server = tokio::spawn(async move {
            let mut requests = 0;
            let mut probes = 0;
            while requests < 2 || probes < 1 {
                let (mut request, _) = service.accept().await.unwrap();
                let expected = b"GET /health HTTP/1.0\r\n\r\n";
                let mut bytes = vec![0; expected.len()];
                match request.read_exact(&mut bytes).await {
                    Ok(_) => {
                        assert_eq!(bytes, expected);
                        request
                            .write_all(b"HTTP/1.0 200 OK\r\nContent-Length: 5\r\n\r\nready")
                            .await
                            .unwrap();
                        requests += 1;
                    }
                    Err(error) if error.kind() == io::ErrorKind::UnexpectedEof => probes += 1,
                    Err(error) => panic!("{error}"),
                }
                request.shutdown().await.unwrap();
            }
        });

        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("port-forwards.json");
        let tunnels = Tunnels::default();
        tunnels.load(path.clone()).unwrap();
        let forward = start(
            &tunnels,
            connect(),
            "fixture".into(),
            remote,
            0,
            "127.0.0.1".into(),
            forward_name(Some(" 测试站点 ".into())).unwrap(),
        )
        .unwrap();
        assert_eq!(forward.config.name.as_deref(), Some("测试站点"));
        let address = (Ipv4Addr::LOCALHOST, forward.config.local_port);
        let request = async || {
            timeout(Duration::from_secs(5), async {
                let mut connection = TcpStream::connect(address).await.unwrap();
                connection
                    .write_all(b"GET /health HTTP/1.0\r\n\r\n")
                    .await
                    .unwrap();
                let mut response = String::new();
                connection.read_to_string(&mut response).await.unwrap();
                assert!(response.ends_with("ready"));
            })
            .await
            .unwrap();
        };
        request().await;
        drop(tunnels);
        timeout(Duration::from_secs(5), async {
            while TcpStream::connect(address).await.is_ok() {
                tokio::task::yield_now().await;
            }
        })
        .await
        .unwrap();

        let restarted = Tunnels::default();
        restarted.load(path.clone()).unwrap();
        assert!(!restarted.list("fixture")[0].active);
        let machine = connect();
        let occupied = bind(forward.config.local_port).unwrap();
        restarted.restore_machine("fixture", &machine);
        assert!(!restarted.list("fixture")[0].active);
        drop(occupied);
        restarted.restore_machine("fixture", &machine);
        let status = restarted.list("fixture").pop().unwrap();
        assert!(status.active);
        assert_eq!(status.config.id, forward.config.id);
        assert_eq!(status.config.local_port, forward.config.local_port);
        request().await;
        timeout(Duration::from_secs(5), server)
            .await
            .unwrap()
            .unwrap();

        restarted.stop(forward.config.id).await.unwrap();
        assert!(TcpStream::connect(address).await.is_err());
        let final_start = Tunnels::default();
        final_start.load(path).unwrap();
        assert!(final_start.list("fixture").is_empty());
    }
}
