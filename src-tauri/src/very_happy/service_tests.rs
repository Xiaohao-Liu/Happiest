// Exercise the native IPC boundary and the shipped Python helper on a real PTY.
use super::*;
use portable_pty::{native_pty_system, CommandBuilder, PtySize};
use std::io::{Read, Write};
use tokio::{io::{AsyncReadExt, AsyncWriteExt}, net::TcpListener, time::timeout};

// Exercise the complete shipped helper even on a host with no PTYs left.
// Each IPC open launches a separate process, exactly as a new daemon terminal would.
#[derive(Default)]
pub(crate) struct TerminalCounts {
    pub opens: std::sync::atomic::AtomicUsize,
    pub closes: std::sync::atomic::AtomicUsize,
    pub pid: std::sync::atomic::AtomicU32,
}

pub(crate) fn pipe_machine(counts: Arc<TerminalCounts>) -> Machine {
    use std::process::{Child, Command, Stdio};
    use std::sync::atomic::Ordering::SeqCst;
    let children: Mutex<HashMap<String, Child>> = Mutex::default();
    let channel = Channel::new(move |body| {
        let tauri::ipc::InvokeResponseBody::Json(text) = body else { panic!("expected JSON") };
        let event: Value = serde_json::from_str(&text).unwrap();
        let payload = &event["payload"];
        let id = payload["terminalId"].as_str().unwrap().to_owned();
        let mut children = children.lock().unwrap();
        match payload["op"].as_str().unwrap() {
            "open" => {
                let mut child = Command::new("sh").args(["-c", payload["command"].as_str().unwrap()])
                    .stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
                counts.opens.fetch_add(1, SeqCst);
                counts.pid.store(child.id(), SeqCst);
                let mut reader = child.stdout.take().unwrap();
                let sender = STREAMS.lock().unwrap()[&id].clone();
                children.insert(id.clone(), child);
                std::thread::spawn(move || {
                    let mut buf = [0; 4096];
                    while let Ok(n) = reader.read(&mut buf) {
                        if n == 0 || sender.blocking_send(buf[..n].to_vec()).is_err() { break; }
                    }
                    STREAMS.lock().unwrap().remove(&id);
                });
            }
            "input" => {
                if let Err(e) = children.get_mut(&id).unwrap().stdin.as_mut().unwrap()
                    .write_all(&STANDARD.decode(payload["data"].as_str().unwrap()).unwrap()) {
                    vh_reply(event["request"].as_str().unwrap().into(), Value::Null, Some(e.to_string()));
                    return Ok(());
                }
            }
            "close" => {
                if let Some(mut child) = children.remove(&id) {
                    let _ = child.kill();
                    let _ = child.wait();
                    counts.closes.fetch_add(1, SeqCst);
                }
                return Ok(());
            }
            _ => panic!("unexpected operation"),
        }
        vh_reply(event["request"].as_str().unwrap().into(), Value::Null, None);
        Ok(())
    });
    Machine::daemon(Arc::new(Daemon { id: "pipe-fixture".into(), channel }))
}

fn pty_daemon() -> Daemon {
    let process = Mutex::new(None);
    let channel = Channel::new(move |body| {
        let tauri::ipc::InvokeResponseBody::Json(text) = body else { panic!("expected JSON") };
        let event: Value = serde_json::from_str(&text).unwrap();
        let request = &event["payload"];
        match request["op"].as_str().unwrap() {
            "open" => {
                let id = request["terminalId"].as_str().unwrap().to_owned();
                let output = STREAMS.lock().unwrap()[&id].clone();
                let pair = native_pty_system().openpty(PtySize::default()).unwrap();
                let mut command = CommandBuilder::new("/bin/sh");
                command.args(["-c", request["command"].as_str().unwrap()]);
                let child = pair.slave.spawn_command(command).unwrap();
                let mut reader = pair.master.try_clone_reader().unwrap();
                *process.lock().unwrap() = Some((child, pair.master.take_writer().unwrap()));
                std::thread::spawn(move || {
                    let mut bytes = [0; 4096];
                    while let Ok(n) = reader.read(&mut bytes) {
                        if n == 0 || output.blocking_send(bytes[..n].to_vec()).is_err() { break; }
                    }
                    STREAMS.lock().unwrap().remove(&id);
                });
            }
            "input" => {
                let bytes = STANDARD.decode(request["data"].as_str().unwrap()).unwrap();
                process.lock().unwrap().as_mut().unwrap().1.write_all(&bytes).unwrap();
            }
            "close" => {
                if let Some((mut child, _)) = process.lock().unwrap().take() {
                    let _ = child.kill();
                    let _ = child.wait();
                }
                return Ok(());
            }
            _ => panic!("unexpected operation"),
        }
        vh_reply(event["request"].as_str().unwrap().into(), Value::Null, None);
        Ok(())
    });
    Daemon { id: "pty-fixture".into(), channel }
}

#[tokio::test]
async fn forwarded_request_can_half_close_before_a_large_reply() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let payload: Vec<_> = (0..512 * 1024).map(|i| (i % 251) as u8).collect();
    let reply = payload.clone();
    let server = tokio::spawn(async move {
        let (mut peer, _) = listener.accept().await.unwrap();
        let mut request = Vec::new();
        peer.read_to_end(&mut request).await.unwrap();
        assert_eq!(request, b"GET / HTTP/1.0\r\n\r\n");
        peer.write_all(&reply).await.unwrap();
    });
    timeout(Duration::from_secs(15), async {
        let forward = forward::PortForward::default();
        let channel = forward.connect(&pty_daemon(), "127.0.0.1", port).await.unwrap();
        let (mut stream, mut peer) = tokio::io::duplex(65536);
        let transfer = tokio::spawn(async move { channel.transfer(&mut peer).await.unwrap(); });
        stream.write_all(b"GET / HTTP/1.0\r\n\r\n").await.unwrap();
        stream.shutdown().await.unwrap();
        let mut body = Vec::new();
        stream.read_to_end(&mut body).await.unwrap();
        assert_eq!(body.len(), payload.len());
        assert_eq!(body, payload);
        server.await.unwrap();
        transfer.await.unwrap();
    }).await.unwrap();
}

#[cfg(target_os = "macos")]
#[tokio::test]
async fn file_preview_preserves_multiframe_binary_content() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("preview.bin");
    let payload: Vec<_> = (0..1024 * 1024).map(|i| (i % 253) as u8).collect();
    std::fs::write(&path, &payload).unwrap();
    let machine = Machine::daemon(Arc::new(pty_daemon()));
    let preview = crate::remote_files::preview(&machine, path.to_str().unwrap(), None);
    let bytes = timeout(Duration::from_secs(20), preview).await.unwrap().unwrap();
    assert_eq!(bytes.len(), payload.len());
    assert_eq!(bytes, payload);
}

#[cfg(target_os = "macos")]
#[tokio::test]
async fn concurrent_browsers_share_sftp_and_reopen_after_relay_exit() {
    let relay = MachineRelay::new(Arc::new(pty_daemon()));
    let (first, second) = tokio::join!(relay.sftp(), relay.sftp());
    let first = first.unwrap();
    assert!(Arc::ptr_eq(&first, &second.unwrap()));
    let task = relay.files.lock().await.as_ref().unwrap().task.clone();
    task.abort();
    timeout(Duration::from_secs(2), async {
        while !task.is_finished() { tokio::task::yield_now().await; }
    }).await.unwrap();
    let replacement = relay.sftp().await.unwrap();
    assert!(!Arc::ptr_eq(&first, &replacement));
    assert!(replacement.canonicalize(".").await.is_ok());
}

// The account rate is shared: the client must be told which calls a person is
// waiting for, rather than guessing from the command text.
#[tokio::test]
async fn terminal_calls_are_foreground_and_commands_are_background() {
    let seen: Arc<Mutex<Vec<(String, Value)>>> = Arc::default();
    let record = seen.clone();
    let channel = Channel::new(move |body| {
        let tauri::ipc::InvokeResponseBody::Json(text) = body else { panic!("expected JSON") };
        let event: Value = serde_json::from_str(&text).unwrap();
        let payload = &event["payload"];
        record.lock().unwrap().push((payload["op"].as_str().unwrap().into(), payload["priority"].clone()));
        if let Some(request) = event["request"].as_str() {
            let value = if payload["op"] == "bash" { json!("ok") } else { Value::Null };
            vh_reply(request.into(), value, None);
        }
        Ok(())
    });
    let daemon = Daemon { id: "priority-fixture".into(), channel };
    daemon.capture("true".into(), None, Duration::from_secs(1), 16).await.unwrap();
    drop(daemon.terminal(Some("top".into()), 80, 24).await.unwrap());
    let seen = seen.lock().unwrap().clone();
    assert_eq!(seen, [("bash".into(), json!("background")), ("open".into(), json!("foreground")),
        ("close".into(), json!("foreground"))]);
}

// Downstream service data uses a sliding window: eight 48 KiB marks may await
// an ACK, and each ACK releases exactly one more window.
#[test]
fn service_helper_keeps_eight_windows_in_flight() {
    use std::{io::BufRead, os::unix::net::UnixListener, process::{Command, Stdio}, sync::mpsc as std_mpsc};
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("service.sock");
    let listener = UnixListener::bind(&path).unwrap();
    let payload: Vec<u8> = (0..1024 * 1024).map(|i| (i % 249) as u8).collect();
    let served = payload.clone();
    std::thread::spawn(move || {
        let (mut peer, _) = listener.accept().unwrap();
        let _ = peer.write_all(&served);
    });
    let helper = std::env::var("HAPPIEST_VH_HELPER")
        .unwrap_or_else(|_| concat!(env!("CARGO_MANIFEST_DIR"), "/src/vh-service.py").into());
    let mut child = Command::new("python3").args([&helper, "models", path.to_str().unwrap()])
        .stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
    let mut stdin = child.stdin.take().unwrap();
    let (lines, incoming) = std_mpsc::channel();
    let stdout = std::io::BufReader::new(child.stdout.take().unwrap());
    std::thread::spawn(move || for line in stdout.lines() { if lines.send(line.unwrap()).is_err() { break; } });
    let mut received = Vec::new();
    let mut windows = 0;
    let mut drain = |windows: &mut usize, received: &mut Vec<u8>| -> bool {
        while let Ok(line) = incoming.recv_timeout(Duration::from_millis(700)) {
            if line == "HAPPIEST-WINDOW" { *windows += 1; }
            if line == "HAPPIEST-EOF" { return true; }
            if let Some(data) = line.strip_prefix("HAPPIEST-DATA:") { received.extend(STANDARD.decode(data).unwrap()); }
        }
        false
    };
    assert!(!drain(&mut windows, &mut received));
    assert_eq!(windows, 8, "the helper must not stop before eight unacknowledged windows");
    assert_eq!(received.len(), 8 * 49152);
    stdin.write_all(b"HAPPIEST-ACK\n").unwrap();
    stdin.flush().unwrap();
    assert!(!drain(&mut windows, &mut received));
    assert_eq!(windows, 9, "one ACK returns one window");
    stdin.write_all(&b"HAPPIEST-ACK\n".repeat(32)).unwrap();
    stdin.flush().unwrap();
    assert!(drain(&mut windows, &mut received));
    assert_eq!(received, payload);
    drop(stdin);
    let _ = child.wait();
}

// A daemon with a fixed round trip. Output and input each take half of it, and
// output reaches the client one complete line at a time, as with streamMode
// "lines". HAPPIEST_VH_HELPER runs another copy of the helper, such as the
// previous release, in place of the shipped one.
fn delayed_daemon(rtt: Duration) -> Daemon {
    use std::process::{Child, Command, Stdio};
    use std::{sync::mpsc as std_mpsc, time::Instant};
    type Delayed = std_mpsc::Sender<(Instant, Vec<u8>)>;
    let half = rtt / 2;
    let helper = std::env::var("HAPPIEST_VH_HELPER").ok();
    let children: Mutex<HashMap<String, (Child, Delayed)>> = Mutex::default();
    let wait_until = |due: Instant| if let Some(left) = due.checked_duration_since(Instant::now()) { std::thread::sleep(left) };
    let channel = Channel::new(move |body| {
        let tauri::ipc::InvokeResponseBody::Json(text) = body else { panic!("expected JSON") };
        let event: Value = serde_json::from_str(&text).unwrap();
        let payload = &event["payload"];
        let id = payload["terminalId"].as_str().unwrap().to_owned();
        let mut children = children.lock().unwrap();
        match payload["op"].as_str().unwrap() {
            "open" => {
                let shipped = payload["command"].as_str().unwrap().to_owned();
                let command = match &helper {
                    Some(path) => {
                        // Keep the service arguments; prepend the forwarder as the app does.
                        let args = shipped.rsplit_once("' ").unwrap().1;
                        let script = std::env::temp_dir().join(format!("happiest-vh-helper-{id}.py"));
                        let forwarder = if args.starts_with("forward ") { include_str!("../vh-forward.py") } else { "" };
                        std::fs::write(&script, forwarder.to_owned() + &std::fs::read_to_string(path).unwrap()).unwrap();
                        format!("exec python3 '{}' {args}", script.display())
                    }
                    None => shipped,
                };
                let mut child = Command::new("sh").args(["-c", &command])
                    .stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
                let mut reader = child.stdout.take().unwrap();
                let mut writer = child.stdin.take().unwrap();
                let sender = STREAMS.lock().unwrap()[&id].clone();
                let (output, delivery) = std_mpsc::channel::<(Instant, Vec<u8>)>();
                let (input, typed) = std_mpsc::channel::<(Instant, Vec<u8>)>();
                std::thread::spawn(move || {
                    let (mut buf, mut pending) = ([0; 65536], Vec::new());
                    while let Ok(n) = reader.read(&mut buf) {
                        if n == 0 { break; }
                        pending.extend_from_slice(&buf[..n]);
                        if let Some(end) = pending.iter().rposition(|b| *b == b'\n') {
                            let lines: Vec<u8> = pending.drain(..=end).collect();
                            if output.send((Instant::now() + half, lines)).is_err() { break; }
                        }
                    }
                });
                let stream = id.clone();
                std::thread::spawn(move || {
                    for (due, data) in delivery {
                        wait_until(due);
                        if sender.blocking_send(data).is_err() { break; }
                    }
                    STREAMS.lock().unwrap().remove(&stream);
                });
                std::thread::spawn(move || for (due, data) in typed {
                    wait_until(due);
                    if writer.write_all(&data).and_then(|_| writer.flush()).is_err() { break; }
                });
                children.insert(id, (child, input));
            }
            "input" => {
                let data = STANDARD.decode(payload["data"].as_str().unwrap()).unwrap();
                if let Some((_, input)) = children.get(&id) { let _ = input.send((Instant::now() + half, data)); }
            }
            "close" => {
                if let Some((mut child, _)) = children.remove(&id) {
                    let _ = child.kill();
                    let _ = child.wait();
                }
                return Ok(());
            }
            _ => panic!("unexpected operation"),
        }
        vh_reply(event["request"].as_str().unwrap().into(), Value::Null, None);
        Ok(())
    });
    Daemon { id: "delayed-fixture".into(), channel }
}

// Benchmark, not a check: cargo test bench_service_download -- --ignored --nocapture
// HAPPIEST_VH_BENCH_RTTS lists round trips in ms (default 30,150).
#[cfg(target_os = "macos")]
#[tokio::test(flavor = "multi_thread")]
#[ignore]
async fn bench_service_download() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("bench.bin");
    let payload: Vec<u8> = (0..4 * 1024 * 1024).map(|i| (i % 251) as u8).collect();
    std::fs::write(&path, &payload).unwrap();
    let rtts = std::env::var("HAPPIEST_VH_BENCH_RTTS").unwrap_or_else(|_| "30,150".into());
    for rtt in rtts.split(',').map(|ms| ms.trim().parse::<u64>().unwrap()) {
        let machine = Machine::daemon(Arc::new(delayed_daemon(Duration::from_millis(rtt))));
        crate::remote_files::list(&machine, folder.path().to_str().unwrap(), None).await.unwrap();
        let start = std::time::Instant::now();
        let bytes = crate::remote_files::preview(&machine, path.to_str().unwrap(), None).await.unwrap();
        let seconds = start.elapsed().as_secs_f64();
        assert_eq!(bytes, payload);
        println!("vh-bench sftp rtt={rtt}ms bytes={} seconds={seconds:.2} throughput={:.0}KiB/s",
            bytes.len(), bytes.len() as f64 / 1024.0 / seconds);

        // One forwarded TCP connection carries the same 4 MiB reply.
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let reply = payload.clone();
        let server = tokio::spawn(async move {
            let (mut peer, _) = listener.accept().await.unwrap();
            let mut request = [0; 4];
            peer.read_exact(&mut request).await.unwrap();
            peer.write_all(&reply).await.unwrap();
        });
        let forward = forward::PortForward::default();
        let channel = forward.connect(&delayed_daemon(Duration::from_millis(rtt)), "127.0.0.1", port).await.unwrap();
        let (mut stream, mut peer) = tokio::io::duplex(65536);
        let transfer = tokio::spawn(async move { channel.transfer(&mut peer).await.unwrap(); });
        let start = std::time::Instant::now();
        stream.write_all(b"GET\n").await.unwrap();
        let mut body = vec![0; payload.len()];
        stream.read_exact(&mut body).await.unwrap();
        let seconds = start.elapsed().as_secs_f64();
        assert_eq!(body, payload);
        println!("vh-bench forward rtt={rtt}ms bytes={} seconds={seconds:.2} throughput={:.0}KiB/s",
            body.len(), body.len() as f64 / 1024.0 / seconds);
        server.await.unwrap();
        drop(stream);
        transfer.abort();
    }
}

// Each side's initial credit is the other side's queue size. A mismatch stalls
// or overruns forwarded connections only under load.
#[test]
fn forward_credit_matches_the_helper() {
    let helper = include_str!("../vh-forward.py");
    assert!(helper.contains(&format!("\nFORWARD_WINDOW = {}\n", forward::WINDOW)));
}
