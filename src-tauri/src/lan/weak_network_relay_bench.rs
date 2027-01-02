//! T-10 relay bench: a phone link → scripts/weak-net-proxy.mjs → this in-process Mac host → local files and a tmux
//! session in an isolated TMUX_TMPDIR. Runs only by hand; no real phone, Mac pairing or user session is involved.
use super::*;
use crate::{lan::{protocol::{Link, MacFileAction}, terminal::PairedTerminal}, ssh::Terminal};
use russh::ChannelMsg;
use std::time::Instant;
use uuid::Uuid;

fn var(key: &str) -> String {
    std::env::var(key).unwrap_or_else(|_| panic!("{key} is required"))
}

fn ms(start: Instant) -> u64 {
    start.elapsed().as_millis() as u64
}

async fn echo_samples(terminal: &mut Terminal, count: usize) -> Vec<Option<u64>> {
    let mut samples = Vec::new();
    for index in 0..count {
        let marker = b'a' + (index % 26) as u8;
        let start = Instant::now();
        let sent = terminal.input(vec![marker]).await.is_ok();
        let echoed = sent && timeout(Duration::from_secs(30), async {
            while let Some(message) = terminal.receive().await {
                if let ChannelMsg::Data { data } = message {
                    if data.contains(&marker) { return true; }
                }
            }
            false
        }).await.unwrap_or(false);
        samples.push(echoed.then(|| ms(start)));
        tokio::time::sleep(Duration::from_millis(300)).await;
    }
    samples
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "requires an isolated TMUX_TMPDIR with a fixture session and scripts/weak-net-proxy.mjs"]
async fn weak_network_relay_bench() {
    assert!(var("TMUX_TMPDIR").contains("/scratchpad/"), "the tmux server must be the isolated fixture");
    let session = var("HAPPIEST_RELAY_SESSION");
    let root = var("HAPPIEST_WEAK_ROOT");
    let files: Vec<String> = var("HAPPIEST_WEAK_FILES").split(',').map(str::to_owned).collect();
    let repeats: usize = std::env::var("HAPPIEST_WEAK_REPEATS").ok().and_then(|value| value.parse().ok()).unwrap_or(5);
    let host_port: u16 = var("HAPPIEST_RELAY_HOST_PORT").parse().unwrap();
    let proxy_port: u16 = var("HAPPIEST_RELAY_PROXY_PORT").parse().unwrap();
    let deadline = Duration::from_secs(90);

    let mut identity = Identity::generate().unwrap();
    let phone = Uuid::new_v4();
    identity.devices.insert(phone);
    identity.terminal_devices.insert(phone);
    let cert = identity.certificate.clone();
    let acceptor = identity.acceptor().unwrap();
    let folder = tempfile::tempdir().unwrap();
    let shared = Arc::new(HostShared {
        app: None, path: folder.path().join("host.json"), workspace_path: folder.path().join("workspace.json"),
        authorization: Mutex::new(Authorization { identity, offer: None, stopped: false }),
        published: Arc::new(Mutex::new(Published::default())), machines: Default::default(), removals: Default::default(),
        devices: Devices::default(), terminal_slots: Semaphore::new(12), guard: Guard::default(),
    });
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, host_port)).await.unwrap();
    let (stop, stopped) = watch::channel(false);
    let host = tokio::spawn(serve(listener, acceptor, shared.clone(), stopped));
    let link = Link { addresses: vec![Ipv4Addr::LOCALHOST], port: proxy_port, certificate: cert, token: phone,
        manual_address: None, display_name: None };
    let state = super::super::LanState::default();
    *state.phone.lock().unwrap() = Some(link.clone());
    let mut report = serde_json::json!({});

    let mut lists = Vec::new();
    for _ in 0..repeats {
        let start = Instant::now();
        let request = Request::MacFiles { session_id: session.clone(), action: MacFileAction::List { path: format!("{root}/many") } };
        lists.push(match timeout(deadline, link.call(request)).await {
            Ok(Ok(_)) => serde_json::json!({"ok": true, "ms": ms(start)}),
            Ok(Err(error)) => serde_json::json!({"ok": false, "ms": ms(start), "error": error}),
            Err(_) => serde_json::json!({"ok": false, "ms": ms(start), "error": "bench deadline"}),
        });
    }
    report["list"] = lists.into();

    let mut previews = serde_json::Map::new();
    for name in &files {
        let mut runs = Vec::new();
        for _ in 0..repeats {
            let start = Instant::now();
            let result = timeout(deadline, bench_preview(&state, &session, format!("{root}/{name}"))).await;
            runs.push(match result {
                Ok(Ok(())) => serde_json::json!({"ok": true, "ms": ms(start)}),
                Ok(Err(error)) => serde_json::json!({"ok": false, "ms": ms(start), "error": error}),
                Err(_) => serde_json::json!({"ok": false, "ms": ms(start), "error": "bench deadline"}),
            });
        }
        previews.insert(name.clone(), runs.into());
    }
    report["preview"] = previews.into();

    let attach = link.request(Request::MacTerminal { action: MacTerminalAction::Attach {
        session_id: session.clone(), cols: 80, rows: 24, read_only: false } });
    match timeout(deadline, attach).await {
        Ok(Ok((stream, _))) => {
            let mut terminal = Terminal::paired(PairedTerminal::new(stream));
            tokio::time::sleep(Duration::from_millis(1500)).await;
            report["echoIdle"] = echo_samples(&mut terminal, 8).await.into();
            let busy = {
                let path = format!("{root}/{}", files.last().unwrap());
                let session = session.clone();
                let state = super::super::LanState::default();
                *state.phone.lock().unwrap() = Some(link.clone());
                tokio::spawn(async move { timeout(deadline, bench_preview(&state, &session, path)).await })
            };
            tokio::time::sleep(Duration::from_millis(800)).await;
            report["echoBusy"] = echo_samples(&mut terminal, 8).await.into();
            let _ = busy.await;
            terminal.close().await;
        }
        Ok(Err(error)) => report["echoIdle"] = serde_json::json!({"attach": error}),
        Err(_) => report["echoIdle"] = serde_json::json!("attach deadline"),
    }
    stop.send(true).unwrap();
    let _ = timeout(Duration::from_secs(5), host).await;
    std::fs::write(var("HAPPIEST_WEAK_REPORT"), serde_json::to_vec_pretty(&report).unwrap()).unwrap();
    println!("{}", serde_json::to_string(&report).unwrap());
}

/// The phone's preview read, as the workbench calls it.
async fn bench_preview(state: &super::super::LanState, session: &str, path: String) -> Result<(), SshError> {
    use crate::remote_files::{PreviewControl, Reporter};
    super::super::mac_preview(state, session, &path, false, &PreviewControl::default(), &Reporter::none()).await.map(drop)
}
