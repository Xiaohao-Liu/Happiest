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
