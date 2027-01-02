//! User-reviewed local Python checks. Only the main workbench can invoke this
//! command. Neither the phone relay nor a Monitor message can execute a check.
use serde_json::{json, Value};
use std::process::Stdio;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    process::Command,
    time::{timeout, Duration},
};

#[cfg(not(happiest_server))]
#[tauri::command]
pub async fn autopilot_check(
    window: tauri::WebviewWindow,
    source: String,
    context: Value,
) -> Result<Value, String> {
    if !crate::windows::is_workbench_window(window.label()) {
        return Err("Workbench only".into());
    }
    execute(&source, context, Duration::from_secs(15)).await
}

pub(crate) async fn execute(source: &str, context: Value, limit: Duration) -> Result<Value, String> {
    let input = serde_json::to_vec(&context).map_err(|e| e.to_string())?;
    if source.trim().is_empty() || source.len() > 32768 || input.len() > 65536 {
        return Err("Empty script or check too large".into());
    }
    let cwd = tempfile::tempdir().map_err(|e| e.to_string())?;
    // A clean environment reduces accidental leakage. This is NOT a sandbox.
    let mut child = Command::new("/usr/bin/python3")
        .args(["-I", "-c", source])
        .current_dir(cwd.path())
        .env_clear()
        .env("PATH", "/usr/bin:/bin:/usr/sbin:/sbin")
        .env("LANG", "en_US.UTF-8")
        .process_group(0)
        .kill_on_drop(true)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    let pid = child.id().unwrap() as i32;
    let mut out = Vec::new();
    let mut err = Vec::new();
    let mut stdin = child.stdin.take().unwrap();
    let mut stdout = child.stdout.take().unwrap().take(16385);
    let mut stderr = child.stderr.take().unwrap().take(4097);
    let result = timeout(limit, async {
        let write = async move {
            let _ = stdin.write_all(&input).await;
        };
        tokio::join!(
            write,
            stdout.read_to_end(&mut out),
            stderr.read_to_end(&mut err),
            child.wait()
        )
    })
    .await;
    // Terminate subprocesses too, including those retaining the output pipes.
    unsafe {
        libc::kill(-pid, libc::SIGKILL);
    }
    if result.is_err() {
        let _ = child.wait().await;
        return Err("Check timed out".into());
    }
    let (_, stdout, stderr, status) = result.unwrap();
    if stdout.is_err() || stderr.is_err() || out.len() > 16384 || err.len() > 4096 {
        return Err("Check output exceeds limits".into());
    }
    if !status.map_err(|e| e.to_string())?.success() {
        return Err(format!(
            "Python: {}",
            String::from_utf8_lossy(&err)
                .chars()
                .take(400)
                .collect::<String>()
        ));
    }
    let data: Value = serde_json::from_slice(&out).map_err(|_| "Expected one JSON result")?;
    let status = data["status"]
        .as_str()
        .filter(|s| matches!(*s, "ok" | "warn" | "fail"))
        .ok_or("Invalid status")?;
    let summary = data["summary"]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or("Missing summary")?;
    Ok(
        json!({"status":status,"summary":summary.chars().take(500).collect::<String>(),
        "suggestion":data["suggestion"].as_str().unwrap_or_default().chars().take(1000).collect::<String>()}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn result_contract_and_limits() {
        let run = |code| execute(code, json!({"n":3}), Duration::from_secs(4));
        assert_eq!(
            run(r#"import sys,json
print(json.dumps(dict(status="warn",summary=str(json.load(sys.stdin)["n"]))))"#)
            .await
            .unwrap()["summary"],
            "3"
        );
        assert!(run("print('bad')").await.is_err());
        assert!(run("print('x'*17000)").await.is_err());
        assert!(run("print('{}')").await.is_err());
        assert_eq!(
            execute(
                "import time; time.sleep(8)",
                json!({}),
                Duration::from_millis(200)
            )
            .await
            .unwrap_err(),
            "Check timed out"
        );
    }
}
