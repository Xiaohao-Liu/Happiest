use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use russh::client;
use tokio::{
    io::{AsyncRead, AsyncWrite},
    time::timeout,
};
use tokio_tungstenite::{
    client_async_with_config,
    tungstenite::{protocol::WebSocketConfig, Message},
    WebSocketStream,
};

use serde_json::{json, Map, Value};

use super::{shell_quote, Agent, HostVerifier, SessionActivity, WaitingReason};

pub(super) fn launch(agent: Agent, id: &str, history: Option<&str>, pick_history: bool) -> String {
    match agent {
        Agent::Claude => {
            let session_uuid = id
                .strip_prefix("claude-")
                .and_then(|value| uuid::Uuid::parse_str(value).ok())
                .map(|value| value.to_string())
                .unwrap_or_default();
            format!(
                "exec sh -c {} happiest-claude {} {} {} {} {} {}",
                shell_quote(include_str!("agent_activity/claude-launch.sh")),
                shell_quote(id),
                shell_quote(&session_uuid),
                shell_quote(history.unwrap_or("")),
                shell_quote(env!("CARGO_PKG_VERSION")),
                shell_quote(&claude_settings()),
                shell_quote(include_str!("agent_activity/claude-hook.py")),
            )
        }
        Agent::Codex => {
            format!(
                "exec sh -c {} happiest-codex {id} {} {} {}",
                shell_quote(include_str!("agent_activity/codex-launch.sh")),
                shell_quote(history.unwrap_or("")),
                if pick_history { "yes" } else { "no" },
                shell_quote(include_str!("agent_activity/codex-hook.py")),
            )
        }
        Agent::Antigravity => {
            let mut hooks = Map::new();
            for event in ["SessionStart", "PreInvocation", "Stop"] {
                let script = shell_quote(include_str!("agent_activity/agy-hook.py"));
                let command = format!(
                    "if [ -n \"$HAPPIEST_AGY_SESSION_ID\" ]; then python3 -c {script} {event}; else printf '{{}}\\n'; fi"
                );
                hooks.insert(event.into(), json!([{"type": "command", "command": command, "timeout": 2}]));
            }
            let installer = shell_quote(include_str!("agent_activity/agy-install-hook.py"));
            let settings = shell_quote(&Value::Object(hooks).to_string());
            let resume = history.map(|value| format!(" --conversation {}", shell_quote(value))).unwrap_or_default();
            format!(
                "if command -v python3 >/dev/null 2>&1; then python3 -c {installer} \"$HOME/.gemini/config/hooks.json\" {settings}; fi; \
                 export HAPPIEST_AGY_SESSION_ID={id}; exec agy{resume}"
            )
        }
    }
}

fn claude_settings() -> String {
    let mut hooks = Map::new();
    for (event, matcher) in [
        ("SessionStart", Some("startup|resume|clear")),
        ("UserPromptSubmit", None),
        ("PreToolUse", None),
        ("PostToolUse", None),
        ("PostToolUseFailure", None),
        ("PermissionRequest", None),
        ("Elicitation", None),
        ("ElicitationResult", None),
        ("SubagentStop", None),
        ("Stop", None),
        ("StopFailure", None),
        ("SessionEnd", None),
        (
            "Notification",
            Some("idle_prompt|permission_prompt|elicitation_dialog|elicitation_url_dialog|quota_auto_resume_fired|quota_auto_resume_stale|quota_auto_resume_disabled"),
        ),
    ] {
        let command = format!(
            "python3 \"$HAPPIEST_CLAUDE_HOOK_PATH\" \"$HAPPIEST_CLAUDE_SESSION_ID\" {event}"
        );
        let mut group = json!({"hooks": [{"type": "command", "command": command, "timeout": 2}]});
        if let Some(matcher) = matcher {
            group["matcher"] = Value::String(matcher.to_owned());
        }
        hooks.insert(event.to_owned(), json!([group]));
    }
    json!({"hooks": hooks}).to_string()
}

pub(crate) fn is_codex_socket(socket: &str) -> bool {
    socket
        .strip_prefix("/tmp/happiest-codex.")
        .and_then(|tail| tail.strip_suffix("/server.sock"))
        .is_some_and(|suffix| {
            suffix.len() == 8 && suffix.bytes().all(|b| b.is_ascii_alphanumeric())
        })
}

pub(super) struct CodexActivity {
    pub waiting_reason: Option<WaitingReason>,
    pub activity: SessionActivity,
    pub completion: Option<String>,
    pub thread_id: Option<String>,
    pub instruction: Option<String>,
}

pub(super) fn instruction_preview(text: &str) -> Option<String> {
    let flattened = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let preview: String = flattened
        .chars()
        .filter(|character| !character.is_control())
        .take(180)
        .collect();
    let preview = preview.trim();
    (!preview.is_empty()).then(|| preview.to_owned())
}

fn codex_user_instruction(items: &Value) -> Option<String> {
    let latest = items.as_array()?.iter().rev()
        .find(|item| item["type"] == "userMessage")?;
    let text = latest["content"].as_array()?.iter()
        .filter(|part| part["type"] == "text")
        .filter_map(|part| part["text"].as_str())
        .collect::<Vec<_>>()
        .join(" ");
    instruction_preview(&text)
}

pub(super) async fn codex_activity(
    ssh: Option<&client::Handle<HostVerifier>>,
    socket: &str,
    previous_completion: &str,
) -> Option<CodexActivity> {
    timeout(Duration::from_secs(3), async {
        let config = WebSocketConfig::default()
            .max_message_size(Some(262_144))
            .max_frame_size(Some(262_144));
        match ssh {
            Some(ssh) => {
                let channel = ssh.channel_open_direct_streamlocal(socket).await.ok()?;
                read_activity(channel.into_stream(), config, previous_completion).await
            }
            None => {
                let stream = tokio::net::UnixStream::connect(socket).await.ok()?;
                read_activity(stream, config, previous_completion).await
            }
        }
    })
    .await
    .ok()
    .flatten()
}

async fn read_activity<T: AsyncRead + AsyncWrite + Unpin>(
    stream: T,
    config: WebSocketConfig,
    previous_completion: &str,
) -> Option<CodexActivity> {
    let (socket, _) = client_async_with_config("ws://localhost/", stream, Some(config))
        .await
        .ok()?;
    let mut connection = CodexConnection { socket, id: 0 };
    connection.initialize().await?;
    connection.activity(previous_completion).await
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexModel {
    pub model: String,
    display_name: String,
    pub(super) supported_reasoning_efforts: Vec<CodexEffort>,
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct CodexEffort {
    pub(super) reasoning_effort: String,
}

pub(super) async fn codex_models(
    ssh: Option<&client::Handle<HostVerifier>>,
    socket: &str,
) -> Option<Vec<CodexModel>> {
    timeout(Duration::from_secs(5), async {
        match ssh {
            Some(ssh) => {
                let channel = ssh.channel_open_direct_streamlocal(socket).await.ok()?;
                read_models(channel.into_stream()).await
            }
            None => read_models(tokio::net::UnixStream::connect(socket).await.ok()?).await,
        }
    })
    .await
    .ok()
    .flatten()
}

pub(super) async fn codex_monitor_hook_untrusted(
    ssh: Option<&client::Handle<HostVerifier>>,
    socket: &str,
    cwd: &str,
) -> bool {
    async fn check<T: AsyncRead + AsyncWrite + Unpin>(stream: T, cwd: &str) -> Option<bool> {
        let config = WebSocketConfig::default().max_message_size(Some(262_144));
        let (socket, _) = client_async_with_config("ws://localhost/", stream, Some(config)).await.ok()?;
        let mut connection = CodexConnection { socket, id: 0 };
        connection.initialize().await?;
        let result = connection.request("hooks/list", json!({"cwds": [cwd]})).await?;
        Some(result["data"].as_array()?.iter().filter_map(|entry| entry["hooks"].as_array()).flatten().any(|hook|
            hook["eventName"] == "stop" && hook["enabled"] == true
                && hook["command"].as_str().is_some_and(|command| command.contains("HAPPIEST_CODEX_HOOK_PATH"))
                && matches!(hook["trustStatus"].as_str(), Some("untrusted" | "modified"))))
    }
    timeout(Duration::from_secs(2), async {
        match ssh {
            Some(ssh) => check(ssh.channel_open_direct_streamlocal(socket).await.ok()?.into_stream(), cwd).await,
            None => check(tokio::net::UnixStream::connect(socket).await.ok()?, cwd).await,
        }
    }).await.ok().flatten().unwrap_or(false)
}

pub(super) async fn read_models<T: AsyncRead + AsyncWrite + Unpin>(stream: T) -> Option<Vec<CodexModel>> {
    let config = WebSocketConfig::default().max_message_size(Some(262_144));
    let (socket, _) = client_async_with_config("ws://localhost/", stream, Some(config))
        .await
        .ok()?;
    let mut connection = CodexConnection { socket, id: 0 };
    connection.initialize().await?;
    let mut cursor = None::<String>;
    let mut models = Vec::new();
    loop {
        let mut page = connection
            .request(
                "model/list",
                json!({"cursor": cursor, "includeHidden": false, "limit": 50}),
            )
            .await?;
        models.extend(serde_json::from_value::<Vec<CodexModel>>(page["data"].take()).ok()?);
        let Some(next) = page["nextCursor"].as_str() else {
            return Some(models);
        };
        if cursor.as_deref() == Some(next) {
            return None;
        }
        cursor = Some(next.to_owned());
    }
}

struct CodexConnection<Transport> {
    socket: WebSocketStream<Transport>,
    id: u64,
}

impl<Transport: AsyncRead + AsyncWrite + Unpin> CodexConnection<Transport> {
    async fn send(&mut self, value: Value) -> Option<()> {
        self.socket
            .send(Message::text(value.to_string()))
            .await
            .ok()
    }

    async fn request(&mut self, method: &str, params: Value) -> Option<Value> {
        self.id += 1;
        let id = self.id;
        self.send(json!({"method": method, "id": id, "params": params}))
            .await?;
        while let Some(Ok(message)) = self.socket.next().await {
            if let Message::Text(text) = message {
                let mut reply: Value = serde_json::from_str(&text).ok()?;
                if reply["id"] == id {
                    return reply.as_object_mut()?.remove("result");
                }
            }
        }
        None
    }

    async fn initialize(&mut self) -> Option<()> {
        self.request(
            "initialize",
            json!({
                "clientInfo": {"name": "happiest", "version": "0.1.0"},
                "capabilities": {"experimentalApi": true}
            }),
        )
        .await?;
        self.send(json!({"method": "initialized"})).await
    }

    async fn activity(&mut self, previous_completion: &str) -> Option<CodexActivity> {
        let loaded = self
            .request("thread/loaded/list", json!({"limit": 50}))
            .await?;
        let mut latest = None::<(u64, String, &str)>;
        let mut completion_supported = false;
        let threads = loaded["data"].as_array()?;
        let mut best_thread = None::<(u64, String)>;
        let mut known_idle = threads.is_empty();
        let mut waiting = None::<(String, Option<String>)>;
        let mut reason = None;
        let mut foreground = None::<(String, Option<String>)>;
        let mut background = false;
        for thread in threads {
            let Some(id) = thread.as_str() else { continue };
            let valid_id = uuid::Uuid::parse_str(id).ok().map(|id| id.to_string());
            let Some(result) = self
                .request(
                    "thread/read",
                    json!({"threadId": id, "includeTurns": false}),
                )
                .await else { continue };
            let thread_time = result["thread"]["updatedAt"]
                .as_u64()
                .or_else(|| result["thread"]["createdAt"].as_u64())
                .unwrap_or(0);
            if let Some(candidate) = &valid_id {
                if best_thread
                    .as_ref()
                    .is_none_or(|(previous, _)| thread_time >= *previous)
                {
                    best_thread = Some((thread_time, candidate.clone()));
                }
            }
            let status = &result["thread"]["status"];
            let Some(state) = thread_state(status) else { continue };
            match state {
                ThreadState::Waiting => {
                    waiting = Some((id.to_owned(), valid_id));
                    reason = codex_waiting_reason(status);
                    break;
                }
                ThreadState::Running => {
                    foreground.get_or_insert((id.to_owned(), valid_id));
                    continue;
                }
                ThreadState::Idle if foreground.is_some() => continue,
                ThreadState::Idle => (),
            }
            known_idle = true;
            if !background { background = self.has_background_terminal(id).await; }
            let Some(turns) = self.request("thread/turns/list", json!({
                "threadId": id, "limit": 1, "sortDirection": "desc", "itemsView": "notLoaded"
            })).await else { continue };
            completion_supported = true;
            if let Some(turn) = turns["data"].get(0) {
                if turn["status"] == "completed" {
                    if let Some(turn_id) = turn["id"]
                        .as_str()
                        .filter(|id| !id.is_empty() && id.len() <= 128)
                    {
                        let time = turn["completedAt"].as_u64().unwrap_or(0);
                        if latest
                            .as_ref()
                            .is_none_or(|(previous, _, _)| time >= *previous)
                        {
                            latest = Some((time, turn_id.to_owned(), id));
                        }
                    }
                }
            }
        }
        let active = waiting.map(|thread| (thread, SessionActivity::Waiting))
            .or_else(|| foreground.map(|thread| (thread, SessionActivity::Running)));
        if let Some(((id, valid_id), activity)) = active {
            return Some(CodexActivity {
                activity,
                waiting_reason: reason,
                completion: None,
                thread_id: valid_id.or_else(|| best_thread.map(|(_, id)| id)),
                instruction: timeout(Duration::from_millis(650), self.current_instruction(&id))
                    .await.ok().flatten(),
            });
        }
        let instruction = if let Some((_, turn, thread)) = &latest {
            if turn != previous_completion {
                timeout(Duration::from_millis(650), self.current_instruction(thread)).await.ok().flatten()
            } else {
                None
            }
        } else {
            None
        };
        Some(CodexActivity {
            activity: if background { SessionActivity::Background }
                else if known_idle { SessionActivity::Idle } else { SessionActivity::Unknown },
            waiting_reason: None,
            completion: completion_supported.then(|| latest.map(|(_, id, _)| id).unwrap_or_default()),
            thread_id: best_thread.map(|(_, id)| id),
            instruction,
        })
    }

    async fn has_background_terminal(&mut self, id: &str) -> bool {
        self.request("thread/backgroundTerminals/list", json!({"threadId": id, "limit": 1}))
            .await
            .as_ref()
            .and_then(|result| result["data"].as_array())
            .is_some_and(|data| !data.is_empty())
    }

    async fn current_instruction(&mut self, id: &str) -> Option<String> {
        let turns = self.request("thread/turns/list", json!({
            "threadId": id, "limit": 1, "sortDirection": "desc", "itemsView": "summary"
        })).await?;
        let turn = turns["data"].get(0)?;
        if let Some(instruction) = codex_user_instruction(&turn["items"]) {
            return Some(instruction);
        }
        let items = self.request("thread/items/list", json!({
            "threadId": id, "turnId": turn["id"].as_str()?, "limit": 6,
            "deferOutput": {"commandExecution": true, "mcpToolCall": true}
        })).await?;
        codex_user_instruction(&items["data"])
    }
}

#[derive(Debug, PartialEq, Eq)]
enum ThreadState {
    Running,
    Waiting,
    Idle,
}

fn thread_state(status: &Value) -> Option<ThreadState> {
    match status["type"].as_str()? {
        "active" => Some(if codex_waiting_reason(status).is_some() { ThreadState::Waiting } else { ThreadState::Running }),
        "idle" => Some(ThreadState::Idle),
        _ => None,
    }
}

fn codex_waiting_reason(status: &Value) -> Option<WaitingReason> {
    let flags = status["activeFlags"].as_array()?;
    if flags.iter().any(|flag| flag == "waitingOnApproval") {
        Some(WaitingReason::Approval)
    } else if flags.iter().any(|flag| flag == "waitingOnUserInput") {
        Some(WaitingReason::Answer)
    } else {
        None
    }
}

pub(super) fn waiting_reason(value: &str) -> Option<WaitingReason> {
    match value {
        "approval" => Some(WaitingReason::Approval),
        "answer" => Some(WaitingReason::Answer),
        "login" => Some(WaitingReason::Login),
        _ => None,
    }
}

pub(super) fn parse_activity(value: &str) -> Option<SessionActivity> {
    match value {
        "running" | "working" | "busy" => Some(SessionActivity::Running),
        "background" => Some(SessionActivity::Background),
        "waiting" => Some(SessionActivity::Waiting),
        "idle" => Some(SessionActivity::Idle),
        _ => None,
    }
}

pub(super) fn claude_activity(live: Option<SessionActivity>, reported: &str) -> Option<SessionActivity> {
    let hook = parse_activity(reported);
    if hook == Some(SessionActivity::Background) && live != Some(SessionActivity::Waiting) {
        hook
    } else {
        live.or(hook)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio_tungstenite::tungstenite::protocol::Role;

    #[test]
    fn claude_launch_fits_tmux_command_limit() {
        let uuid = "db901614-2cb9-4c15-b20a-eca2aacfca88";
        for history in [None, Some(uuid)] {
            let command = launch(Agent::Claude, &format!("claude-{uuid}"), history, false);
            assert!(command.len() < 12 * 1024, "{} bytes", command.len());
        }
    }

    #[test]
    fn codex_launch_fits_tmux_command_limit() {
        let uuid = "db901614-2cb9-4c15-b20a-eca2aacfca88";
        let session = format!("codex-{uuid}");
        for (history, pick_history) in [(None, false), (Some(uuid), false), (None, true)] {
            let command = launch(Agent::Codex, &session, history, pick_history);
            assert!(command.len() < 12 * 1024, "{} bytes", command.len());
        }
    }

    #[test]
    fn instruction_preview_only_uses_the_latest_user_message() {
        let first = json!({"type": "userMessage", "content": [{"type": "text", "text": "Previous instruction"}]});
        let latest = json!({"type": "userMessage", "content": [{"type": "text", "text": "最新\n指令"}]});
        let output = json!({"type": "agentMessage", "text": "Progress update"});
        assert_eq!(
            codex_user_instruction(&json!([first, latest, output])).as_deref(),
            Some("最新 指令"),
        );
        let image = json!({"type": "userMessage", "content": [{"type": "image", "url": "image"}]});
        assert_eq!(codex_user_instruction(&json!([first, image, output])), None);
    }

    #[test]
    #[ignore = "requires tmux and Python 3"]
    fn claude_starts_and_resumes_in_tmux() {
        use std::{fs, os::unix::fs::PermissionsExt, process::Command};

        struct TmuxServer<'a>(&'a std::path::Path);
        impl Drop for TmuxServer<'_> {
            fn drop(&mut self) {
                let _ = Command::new("tmux").arg("-S").arg(self.0).arg("kill-server").output();
            }
        }

        let temp = tempfile::Builder::new()
            .prefix("hpcc.")
            .tempdir_in("/tmp")
            .unwrap();
        let socket = temp.path().join("socket");
        let cache = temp.path().join("cache with spaces");
        let data = temp.path().join("data with spaces");
        let capture = temp.path().join("arguments");
        let claude = temp.path().join("claude");
        fs::write(
            &claude,
            r#"#!/bin/sh
if [ "$1" = --help ]; then
    printf '%s\n' '--settings --session-id --resume'
    exit 0
fi
printf '%s\n' "$HAPPIEST_CLAUDE_SESSION_ID" "$HAPPIEST_CLAUDE_HOOK_PATH" "$@" > "$CAPTURE"
"#,
        )
        .unwrap();
        fs::set_permissions(&claude, fs::Permissions::from_mode(0o700)).unwrap();

        let mut paths = vec![temp.path().to_owned()];
        paths.extend(std::env::split_paths(&std::env::var_os("PATH").unwrap()));
        let tmux = |args: &[&str]| {
            let output = Command::new("tmux")
                .arg("-S")
                .arg(&socket)
                .args(["-f", "/dev/null"])
                .args(args)
                .env("PATH", std::env::join_paths(&paths).unwrap())
                .env("XDG_CACHE_HOME", &cache)
                .env("XDG_DATA_HOME", &data)
                .env("CAPTURE", &capture)
                .output()
                .unwrap();
            assert!(
                output.status.success(),
                "{}",
                String::from_utf8_lossy(&output.stderr)
            );
            String::from_utf8(output.stdout).unwrap()
        };
        let _server = TmuxServer(&socket);
        tmux(&["new-session", "-d", "-s", "keeper", "sleep 15"]);
        tmux(&["set-option", "-g", "remain-on-exit", "on"]);
        let uuid = "db901614-2cb9-4c15-b20a-eca2aacfca88";
        let history = "a24a1a82-5c4f-458d-8be0-857867a572be";
        let session = format!("claude-{uuid}");
        let target = format!("={session}:");
        let directory = cache.join("happiest/claude").join(env!("CARGO_PKG_VERSION"));
        let hook = data.join("happiest/hooks/claude-hook.py");
        let settings = directory.join("settings.json");

        for (resume, flag, value) in [
            (None, "--session-id", uuid),
            (Some(history), "--resume", history),
        ] {
            let command = launch(Agent::Claude, &session, resume, false);
            if resume.is_none() {
                tmux(&["new-session", "-d", "-s", &session, &command]);
            } else {
                tmux(&["respawn-pane", "-t", &target, &command]);
            }
            let deadline = std::time::Instant::now() + Duration::from_secs(5);
            while tmux(&["display-message", "-p", "-t", &target, "#{pane_dead}"]).trim() != "1" {
                assert!(std::time::Instant::now() < deadline, "Claude did not launch");
                std::thread::sleep(Duration::from_millis(20));
            }
            assert_eq!(
                fs::read_to_string(&capture)
                    .unwrap()
                    .lines()
                    .collect::<Vec<_>>(),
                [
                    session.as_str(),
                    hook.to_str().unwrap(),
                    "--settings",
                    settings.to_str().unwrap(),
                    flag,
                    value,
                ],
            );
            fs::remove_file(&capture).unwrap();
        }
        assert_eq!(
            fs::read_to_string(hook).unwrap(),
            include_str!("agent_activity/claude-hook.py")
        );
        assert_eq!(fs::read_to_string(settings).unwrap(), claude_settings());
    }

    #[test]
    fn codex_run_state_distinguishes_approval_from_work_and_unknown() {
        assert_eq!(thread_state(&json!({"type": "active", "activeFlags": []})), Some(ThreadState::Running));
        for flag in ["waitingOnApproval", "waitingOnUserInput"] {
            assert_eq!(thread_state(&json!({"type": "active", "activeFlags": [flag]})), Some(ThreadState::Waiting));
        }
        assert_eq!(thread_state(&json!({"type": "idle"})), Some(ThreadState::Idle));
        assert_eq!(thread_state(&json!({"type": "systemError"})), None);
        assert_eq!(thread_state(&json!({"type": "notLoaded"})), None);
    }

    #[tokio::test]
    async fn codex_completion_only_loads_instruction_when_turn_changes() {
        for (outcome, previous_completion) in [
            ("completed", "turn"), ("completed", ""), ("failed", ""), ("interrupted", ""),
        ] {
            let (client, server) = tokio::io::duplex(8192);
            let client = WebSocketStream::from_raw_socket(client, Role::Client, None).await;
            let mut server = WebSocketStream::from_raw_socket(server, Role::Server, None).await;
            let handle = tokio::spawn(async move {
                while let Some(Ok(Message::Text(text))) = server.next().await {
                    let request: Value = serde_json::from_str(&text).unwrap();
                    let response = match request["method"].as_str().unwrap() {
                        "thread/loaded/list" => json!({"data": ["thread"]}),
                        "thread/read" => json!({"thread": {"status": {"type": "idle"}}}),
                        "thread/backgroundTerminals/list" => json!({"data": []}),
                        "thread/turns/list" => {
                            assert_eq!(request["params"]["limit"], 1);
                            if request["params"]["itemsView"] == "summary" {
                                assert_eq!((outcome, previous_completion), ("completed", ""));
                                json!({"data": [{"id": "turn", "items": [{"type": "userMessage",
                                    "content": [{"type": "text", "text": "review changes"}]}]}]})
                            } else {
                                assert_eq!(request["params"]["itemsView"], "notLoaded");
                                json!({"data": [{"id": "turn", "status": outcome, "completedAt": 123}]})
                            }
                        }
                        method => panic!("unexpected request: {method}"),
                    };
                    server
                        .send(Message::text(
                            json!({"id": request["id"], "result": response}).to_string(),
                        ))
                        .await
                        .unwrap();
                }
            });
            let mut connection = CodexConnection {
                socket: client,
                id: 0,
            };
            let result = connection.activity(previous_completion).await.unwrap();
            assert_eq!(result.activity, SessionActivity::Idle);
            assert_eq!(
                result.completion.as_deref(),
                Some(if outcome == "completed" { "turn" } else { "" })
            );
            assert_eq!(result.instruction.as_deref(),
                (outcome == "completed" && previous_completion.is_empty()).then_some("review changes"));
            drop(connection);
            handle.await.unwrap();
        }
    }

    #[tokio::test]
    async fn codex_distinguishes_background_waiting_and_foreground() {
        for (threads, expected) in [
            (vec!["background"], SessionActivity::Background),
            (vec!["background", "running"], SessionActivity::Running),
            (vec!["background", "running", "waiting"], SessionActivity::Waiting),
        ] {
            let (client, server) = tokio::io::duplex(8192);
            let client = WebSocketStream::from_raw_socket(client, Role::Client, None).await;
            let mut server = WebSocketStream::from_raw_socket(server, Role::Server, None).await;
            let handle = tokio::spawn(async move {
                while let Some(Ok(Message::Text(text))) = server.next().await {
                    let request: Value = serde_json::from_str(&text).unwrap();
                    let response = match request["method"].as_str().unwrap() {
                        "initialize" => json!({}),
                        "initialized" => continue,
                        "thread/loaded/list" => json!({"data": threads}),
                        "thread/read" => match request["params"]["threadId"].as_str().unwrap() {
                            "background" => json!({"thread": {"status": {"type": "idle"}}}),
                            "running" => json!({"thread": {"status": {"type": "active", "activeFlags": []}}}),
                            "waiting" => json!({"thread": {"status": {"type": "active", "activeFlags": ["waitingOnApproval"]}}}),
                            _ => unreachable!(),
                        },
                        "thread/backgroundTerminals/list" => json!({"data": [{"processId": "task"}]}),
                        "thread/turns/list" => {
                            if request["params"]["itemsView"] == "notLoaded" {
                                json!({"data": [{"id": "turn", "status": "completed"}]})
                            } else {
                                assert_eq!(request["params"]["itemsView"], "summary");
                                json!({"data": [{"id": "turn", "items": []}]})
                            }
                        }
                        "thread/items/list" => {
                            assert_eq!(request["params"]["turnId"], "turn");
                            json!({"data": [
                                {"type": "userMessage", "content": [{"type": "text", "text": "修复\n测试"}]},
                                {"type": "agentMessage", "text": "working"},
                            ]})
                        }
                        method => panic!("unexpected status request: {method}"),
                    };
                    server
                        .send(Message::text(
                            json!({"id": request["id"], "result": response}).to_string(),
                        ))
                        .await
                        .unwrap();
                }
            });
            let mut connection = CodexConnection {
                socket: client,
                id: 0,
            };
            connection.initialize().await.unwrap();
            let state = connection.activity("").await.unwrap();
            assert_eq!(state.activity, expected);
            if expected == SessionActivity::Background {
                assert_eq!(state.completion.as_deref(), Some("turn"));
            }
            assert_eq!(state.instruction.as_deref(), Some("修复 测试"));
            drop(connection);
            handle.await.unwrap();
        }
    }

    #[test]
    fn claude_background_hook_survives_the_idle_probe() {
        assert_eq!(claude_activity(Some(SessionActivity::Idle), "background"), Some(SessionActivity::Background));
        assert_eq!(claude_activity(Some(SessionActivity::Waiting), "background"), Some(SessionActivity::Waiting));
        assert_eq!(claude_activity(Some(SessionActivity::Idle), "idle"), Some(SessionActivity::Idle));
    }
}
