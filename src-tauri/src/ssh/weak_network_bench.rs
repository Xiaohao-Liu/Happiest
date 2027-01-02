//! T-10 weak-network bench. Runs only by hand against an isolated SSH fixture behind scripts/weak-net-proxy.mjs; it
//! never reaches a real machine. Measures connection, directory listing, preview success and time, and terminal echo
//! with and without a preview running on the same connection. Writes JSON to HAPPIEST_WEAK_REPORT.
use super::*;
use std::time::Instant;

fn var(key: &str) -> String {
    std::env::var(key).unwrap_or_else(|_| panic!("{key} is required"))
}

fn fixture() -> Machine {
    Machine::new(
        "127.0.0.1".into(),
        var("HAPPIEST_WEAK_PORT").parse().unwrap(),
        var("HAPPIEST_WEAK_USER"),
        Login::Key { private_key: std::fs::read_to_string(var("HAPPIEST_WEAK_KEY")).unwrap(), passphrase: String::new() },
        Some(var("HAPPIEST_WEAK_FINGERPRINT")),
    )
    .unwrap()
}

fn ms(start: Instant) -> u64 {
    start.elapsed().as_millis() as u64
}

/// Time from writing one byte to a PTY running `cat` until the PTY echo returns.
async fn echo_samples(terminal: &mut Terminal, count: usize, gap: Duration) -> Vec<Option<u64>> {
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
        tokio::time::sleep(gap).await;
    }
    samples
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "requires the isolated SSH fixture behind scripts/weak-net-proxy.mjs"]
async fn weak_network_bench() {
    let root = var("HAPPIEST_WEAK_ROOT");
    let repeats: usize = std::env::var("HAPPIEST_WEAK_REPEATS").ok().and_then(|value| value.parse().ok()).unwrap_or(5);
    let files: Vec<String> = var("HAPPIEST_WEAK_FILES").split(',').map(str::to_owned).collect();
    let deadline = Duration::from_secs(std::env::var("HAPPIEST_WEAK_DEADLINE").ok().and_then(|value| value.parse().ok()).unwrap_or(90));
    let machine = fixture();
    let mut report = serde_json::json!({});

    let start = Instant::now();
    report["connect"] = match timeout(deadline, machine.verify_login()).await {
        Ok(Ok(())) => serde_json::json!(ms(start)),
        other => serde_json::json!(format!("failed: {:?}", other.map(|result| result.err().map(|error| serde_json::to_value(&error).unwrap().to_string())))),
    };

    let mut lists = Vec::new();
    for _ in 0..repeats {
        let start = Instant::now();
        let result = timeout(deadline, crate::remote_files::list(&machine, &format!("{root}/many"), Some(&root))).await;
        lists.push(match result {
            Ok(Ok(_)) => serde_json::json!({"ok": true, "ms": ms(start)}),
            Ok(Err(error)) => serde_json::json!({"ok": false, "ms": ms(start), "error": serde_json::to_value(&error).unwrap()}),
            Err(_) => serde_json::json!({"ok": false, "ms": ms(start), "error": "bench deadline"}),
        });
    }
    report["list"] = lists.into();

    let mut previews = serde_json::Map::new();
    for name in &files {
        let mut runs = Vec::new();
        for _ in 0..repeats {
            let start = Instant::now();
            let result = timeout(deadline, crate::remote_files::preview(&machine, &format!("{root}/{name}"), Some(&root))).await;
            runs.push(match result {
                Ok(Ok(bytes)) => serde_json::json!({"ok": true, "ms": ms(start), "bytes": bytes.len()}),
                Ok(Err(error)) => serde_json::json!({"ok": false, "ms": ms(start), "error": serde_json::to_value(&error).unwrap()}),
                Err(_) => serde_json::json!({"ok": false, "ms": ms(start), "error": "bench deadline"}),
            });
        }
        previews.insert(name.clone(), runs.into());
    }
    report["preview"] = previews.into();

    match timeout(deadline, machine.open_terminal(80, 24, Some("exec cat".into()))).await {
        Ok(Ok(mut terminal)) => {
            tokio::time::sleep(Duration::from_millis(500)).await;
            report["echoIdle"] = echo_samples(&mut terminal, 8, Duration::from_millis(300)).await.into();
            // The largest file again, on the same connection, while typing.
            let busy = {
                let machine = machine.clone();
                let path = format!("{root}/{}", files.last().unwrap());
                let root = root.clone();
                tokio::spawn(async move { timeout(deadline, crate::remote_files::preview(&machine, &path, Some(&root))).await })
            };
            tokio::time::sleep(Duration::from_millis(800)).await;
            report["echoBusy"] = echo_samples(&mut terminal, 8, Duration::from_millis(300)).await.into();
            let _ = busy.await;
            terminal.close().await;
        }
        other => report["echoIdle"] = serde_json::json!(format!("terminal failed: {}", other.is_ok())),
    }
    let output = var("HAPPIEST_WEAK_REPORT");
    std::fs::write(&output, serde_json::to_vec_pretty(&report).unwrap()).unwrap();
    println!("{}", serde_json::to_string(&report).unwrap());
}
