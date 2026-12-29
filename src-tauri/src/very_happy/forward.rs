// One persistent daemon terminal per saved forwarding listener. Frames carry independent
// TCP byte streams; FIN closes a write half, while CLOSE releases both ends of a channel.
use super::Daemon;
use crate::ssh::SshError;
use std::{collections::HashMap, io, net::IpAddr, sync::{Arc, Mutex}, time::Duration};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt},
    sync::{mpsc, Mutex as AsyncMutex, Semaphore},
    task::JoinHandle,
    time::{timeout, Instant},
};

const OPEN: u8 = 0;
const READY: u8 = 1;
const DATA: u8 = 2;
const FIN: u8 = 3;
const CLOSE: u8 = 4;
const CREDIT: u8 = 5;
const ERROR: u8 = 6;
const KEEPALIVE: u8 = 7;
const CHUNK: usize = 16384;
pub(super) const WINDOW: usize = 16;
const RETRY_DELAY: Duration = Duration::from_secs(5);

fn disconnected() -> io::Error {
    io::Error::new(io::ErrorKind::BrokenPipe, "Very Happy 转发通道已断开。")
}

struct Route {
    incoming: mpsc::Sender<(u8, Vec<u8>)>,
    credit: Arc<Semaphore>,
}

impl Drop for Route {
    fn drop(&mut self) { self.credit.close(); }
}

enum Outgoing {
    Open(u32, Route),
    Frame(u32, u8, Vec<u8>),
}

type Routes = Mutex<HashMap<u32, Route>>;

struct Relay {
    tx: mpsc::Sender<Outgoing>,
    task: JoinHandle<()>,
    next: u32,
}

impl Drop for Relay {
    fn drop(&mut self) { self.task.abort(); }
}

impl Relay {
    fn start(stream: impl AsyncRead + AsyncWrite + Unpin + Send + 'static) -> Self {
        let (tx, mut rx) = mpsc::channel(128);
        let task = tokio::spawn(async move {
            let (mut reader, mut writer) = tokio::io::split(stream);
            let routes = Routes::default();
            let receive = async {
                loop {
                    let size = reader.read_u32().await? as usize;
                    let op = reader.read_u8().await?;
                    let id = reader.read_u32().await?;
                    if size > CHUNK || !matches!(op, READY | DATA | FIN | CREDIT | ERROR)
                        || size != 0 && !matches!(op, DATA | ERROR) {
                        return Err::<(), _>(io::Error::new(io::ErrorKind::InvalidData, "Invalid forward frame"));
                    }
                    let mut data = vec![0; size];
                    reader.read_exact(&mut data).await?;
                    let mut table = routes.lock().unwrap();
                    if let Some(route) = table.get(&id) {
                        if op == CREDIT {
                            route.credit.add_permits(1);
                        } else if route.incoming.try_send((op, data)).is_err() || op == ERROR {
                            table.remove(&id);
                        }
                    }
                }
            };
            let send = async {
                loop {
                    let message = match timeout(Duration::from_secs(30), rx.recv()).await {
                        Ok(Some(message)) => message,
                        Ok(None) => break,
                        Err(_) => Outgoing::Frame(0, KEEPALIVE, Vec::new()),
                    };
                    let (id, op, data) = match message {
                        Outgoing::Open(id, route) => {
                            routes.lock().unwrap().insert(id, route);
                            (id, OPEN, Vec::new())
                        }
                        Outgoing::Frame(id, op, data) => (id, op, data),
                    };
                    if op == CLOSE { routes.lock().unwrap().remove(&id); }
                    let mut frame = Vec::with_capacity(9 + data.len());
                    frame.extend_from_slice(&(data.len() as u32).to_be_bytes());
                    frame.push(op);
                    frame.extend_from_slice(&id.to_be_bytes());
                    frame.extend_from_slice(&data);
                    writer.write_all(&frame).await?;
                }
                Ok::<(), io::Error>(())
            };
            tokio::select! { _ = receive => {}, _ = send => {} }
        });
        Self { tx, task, next: 0 }
    }

    fn next_channel(&mut self) -> (u32, mpsc::Sender<Outgoing>) {
        self.next = self.next.wrapping_add(1);
        (self.next, self.tx.clone())
    }
}

pub(crate) struct Channel {
    id: u32,
    tx: mpsc::Sender<Outgoing>,
    rx: mpsc::Receiver<(u8, Vec<u8>)>,
    close: Option<mpsc::OwnedPermit<Outgoing>>,
    credit: Arc<Semaphore>,
}

impl Drop for Channel {
    fn drop(&mut self) {
        if let Some(permit) = self.close.take() { permit.send(Outgoing::Frame(self.id, CLOSE, Vec::new())); }
    }
}

impl Channel {
    async fn open(id: u32, tx: mpsc::Sender<Outgoing>) -> Result<Self, SshError> {
        let credit = Arc::new(Semaphore::new(WINDOW));
        let (incoming, rx) = mpsc::channel(WINDOW + 2);
        // Reserve CLOSE before OPEN, so dropping a live channel can always release the peer.
        let close = tx.clone().reserve_owned().await.map_err(|_| disconnected().to_string())?;
        tx.send(Outgoing::Open(id, Route { incoming, credit: credit.clone() }))
            .await.map_err(|_| disconnected().to_string())?;
        let mut channel = Self { id, tx, rx, credit, close: Some(close) };
        match channel.rx.recv().await {
            Some((READY, _)) => Ok(channel),
            Some((ERROR, reason)) => Err(format!("无法连接远端端口：{}", String::from_utf8_lossy(&reason)).into()),
            _ => Err(disconnected().to_string().into()),
        }
    }

    pub(crate) async fn transfer(mut self, socket: &mut (impl AsyncRead + AsyncWrite + Unpin)) -> io::Result<()> {
        let (mut local_in, mut local_out) = tokio::io::split(socket);
        let tx = &self.tx;
        let id = self.id;
        let send = |op, data| async move { tx.send(Outgoing::Frame(id, op, data)).await.map_err(|_| disconnected()) };
        let upload = async {
            let mut buffer = vec![0; CHUNK];
            loop {
                let n = local_in.read(&mut buffer).await?;
                if n == 0 { return send(FIN, Vec::new()).await; }
                self.credit.acquire().await.map_err(|_| disconnected())?.forget();
                send(DATA, buffer[..n].to_vec()).await?;
            }
        };
        let download = async {
            while let Some((op, bytes)) = self.rx.recv().await {
                match op {
                    DATA => {
                        local_out.write_all(&bytes).await?;
                        send(CREDIT, Vec::new()).await?;
                    }
                    FIN => return local_out.shutdown().await,
                    _ => return Err(disconnected()),
                }
            }
            Err(disconnected())
        };
        tokio::select! {
            result = async { tokio::try_join!(upload, download) } => result.map(|_| ()),
            _ = self.tx.closed() => Err(disconnected()),
        }
    }
}

#[derive(Default)]
struct State {
    relay: Option<Relay>,
    retry: Option<(Instant, SshError)>,
    failures: u32,
}

impl State {
    fn back_off(&mut self, reason: SshError) {
        let delay = (RETRY_DELAY * (1 << self.failures.min(4))).min(Duration::from_secs(60));
        self.failures = self.failures.saturating_add(1);
        self.retry = Some((Instant::now() + delay, reason));
    }
}

#[derive(Default)]
pub(crate) struct PortForward(AsyncMutex<State>);

impl PortForward {
    pub(crate) async fn connect(&self, daemon: &Daemon, host: &str, port: u16) -> Result<Channel, SshError> {
        let mut state = self.0.lock().await;
        if state.relay.as_ref().is_some_and(|relay| relay.task.is_finished()) {
            state.relay = None;
            state.back_off(disconnected().to_string().into());
        }
        if let Some((until, reason)) = &state.retry {
            if *until > Instant::now() { return Err(reason.clone()); }
        }
        if state.relay.is_none() {
            let host = if host == "localhost" { "127.0.0.1" } else { host };
            let address: IpAddr = host.parse().map_err(|_| "无效的预览地址")?;
            if !address.is_loopback() || port == 0 { return Err("预览仅支持回环地址".into()); }
            match daemon.service(&format!("forward {address} {port}")).await {
                Ok(stream) => {
                    state.relay = Some(Relay::start(stream));
                    state.retry = None;
                    state.failures = 0;
                }
                Err(reason) => {
                    state.back_off(reason.clone());
                    return Err(reason);
                }
            }
        }
        let (id, tx) = state.relay.as_mut().unwrap().next_channel();
        drop(state);
        timeout(Duration::from_secs(20), Channel::open(id, tx)).await
            .map_err(|_| "连接远端端口超时。")?
    }
}
