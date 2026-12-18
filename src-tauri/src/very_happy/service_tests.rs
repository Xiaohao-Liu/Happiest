// Exercise the native IPC boundary and the shipped Python helper on a real PTY.
use super::*;
use portable_pty::{native_pty_system, CommandBuilder, PtySize};
use std::io::{Read, Write};
use tokio::{io::{AsyncReadExt, AsyncWriteExt}, net::TcpListener, time::timeout};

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
        let mut stream = pty_daemon().preview("127.0.0.1", port).await.unwrap();
        stream.write_all(b"GET / HTTP/1.0\r\n\r\n").await.unwrap();
        stream.shutdown().await.unwrap();
        let mut body = Vec::new();
        stream.read_to_end(&mut body).await.unwrap();
        assert_eq!(body.len(), payload.len());
        assert_eq!(body, payload);
        server.await.unwrap();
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
