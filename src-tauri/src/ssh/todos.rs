use serde_json::Value;
use tokio::sync::mpsc;
use super::{local, shell_quote, Machine, SshError, SSH_TIMEOUT};
use crate::todos::Action;

const SOURCE: &str = include_str!("happiest-todos.py");
const SNAPSHOT_LIMIT: usize = 200 * 1024;

fn app_command(arguments: &str) -> String {
    format!("umask 077; exec python3 -c {} {arguments}", shell_quote(SOURCE))
}

fn parse_snapshot(text: &[u8]) -> Result<Value, SshError> {
    if text.len() > SNAPSHOT_LIMIT { return Err("Todos 数据超出上限。".into()); }
    let value = serde_json::from_slice::<Value>(text).map_err(|_| "无法读取 Todos 数据。")?;
    if !value.is_object() || !value["done"].is_array() || value.get("content").is_none() {
        return Err("无法读取 Todos 数据。".into());
    }
    Ok(value)
}

impl Machine {
    async fn todos_command(&self, arguments: &str, input: Option<&[u8]>) -> Result<String, SshError> {
        self.require_agent_machine()?;
        let command = app_command(arguments);
        if self.is_local() {
            local::capture_with_input(command, SSH_TIMEOUT, input).await
        } else {
            let ssh = self.execution().await?;
            Self::capture_on_with_input(&ssh, command, SSH_TIMEOUT, input).await
        }
    }

    #[cfg(desktop)]
    pub(crate) async fn read_todos(&self) -> Result<Value, SshError> {
        parse_snapshot(self.todos_command("_app_show", None).await?.as_bytes())
    }

    pub(crate) async fn todos_action(&self, action: Action) -> Result<Value, SshError> {
        match action {
            Action::Draft { writer_key, request } => {
                let [_, session] = crate::session_removal::parse_key(&writer_key).ok_or("无效的 Todos 写入会话。")?;
                let input = request.to_string();
                if !super::valid_session(&session) || input.len() > 196 * 1024 {
                    return Err("无效的 Todos 草稿。".into());
                }
                if request["op"] == "save" {
                    let listing = self.sessions().await?;
                    if !listing.sessions.iter().any(|s| s.id == session && !s.exited
                        && matches!(s.activity_source, super::ActivitySource::Cli)
                        && matches!(s.activity, super::SessionActivity::Idle | super::SessionActivity::Background)) {
                        return Err("写入会话尚未就绪。".into());
                    }
                }
                let output = self.todos_command(&format!("_draft {}", shell_quote(&session)), Some(input.as_bytes())).await?;
                serde_json::from_str(&output).map_err(|_| "请重新读取 Todos 核对保存结果。".into())
            }
            Action::Install => {
                self.todos_command("_install", Some(SOURCE.as_bytes())).await?;
                Ok(Value::Null)
            }
            Action::Check { id, checked } => {
                // Python validates the ID and performs the mutation inside the same lock as writers.
                if id.len() > 48 || id.is_empty() || !id.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"_-".contains(&byte)) {
                    return Err("无效的 Todos 条目标识。".into());
                }
                let action = if checked { "done" } else { "undone" };
                let output = self.todos_command(&format!("{action} --json {}", shell_quote(&id)), None).await?;
                let reply: Value = serde_json::from_str(&output).map_err(|_| "无法更新 Todos。")?;
                let snapshot = serde_json::to_vec(&reply["result"]).map_err(|_| "无法读取 Todos 数据。")?;
                parse_snapshot(&snapshot)
            }
            Action::RequestUpdate { session_id, today, instruction } => {
                if !super::valid_session(&session_id) { return Err("无效的写入会话。".into()); }
                if today.as_ref().is_some_and(|date| date.len() != 10 || !date.bytes().all(|byte| byte.is_ascii_digit() || byte == b'-')) {
                    return Err("无效的 Todos 日期。".into());
                }
                let instruction = instruction.as_deref().filter(|text| !text.trim().is_empty());
                if instruction.is_some_and(|text| text.chars().count() > 280 ||
                    text.chars().any(|ch| ch.is_control() || matches!(ch, '\u{2028}' | '\u{2029}'))) {
                    return Err("Todos 指令须为一行，最多 280 个字符。".into());
                }
                let listing = self.sessions().await?;
                let ready = listing.sessions.iter().any(|session| session.id == session_id && !session.exited
                    && matches!(session.activity_source, super::ActivitySource::Cli)
                    && matches!(session.activity, super::SessionActivity::Idle | super::SessionActivity::Background));
                if !ready { return Err("写入会话尚不能接收新的指令。".into()); }
                self.todos_command("_install", Some(SOURCE.as_bytes())).await?;
                let request = if instruction.is_some() { "_request_text" } else { "_request" };
                let mut command = format!("{request} {}", shell_quote(&session_id));
                if let Some(today) = today { command.push_str(&format!(" {}", shell_quote(&today))); }
                self.todos_command(&command, instruction.map(str::as_bytes)).await?;
                Ok(Value::Null)
            }
        }
    }

    pub(crate) async fn watch_todos(&self, send: mpsc::Sender<Value>) -> Result<(), SshError> {
        self.require_agent_machine()?;
        if self.is_local() {
            #[cfg(desktop)]
            return crate::todos::watch_local(send).await;
            #[cfg(not(desktop))]
            return Err("本机 Todos 写入会话需要桌面版。".into());
        }
        if self.relay().is_some() {
            let mut last = None;
            loop {
                let next = parse_snapshot(self.todos_command("_app_show", None).await?.as_bytes())?;
                if last.as_ref() != Some(&next) {
                    if send.send(next.clone()).await.is_err() { return Ok(()); }
                    last = Some(next);
                }
                tokio::select! {
                    _ = send.closed() => return Ok(()),
                    _ = tokio::time::sleep(std::time::Duration::from_secs(5)) => {}
                }
            }
        }
        let ssh = self.open().await?;
        let mut channel = tokio::time::timeout(SSH_TIMEOUT, ssh.channel_open_session()).await
            .map_err(|_| "连接 Todos 超时。")?.map_err(|_| "无法连接 Todos。")?;
        channel.exec(true, super::prepare_command(&app_command("_watch"))).await
            .map_err(|_| "无法订阅 Todos。")?;
        let mut buffer = Vec::new();
        let mut error = Vec::new();
        loop {
            let event = tokio::select! {
                message = channel.wait() => message,
                _ = send.closed() => { let _ = channel.eof().await; return Ok(()); },
            };
            match event {
                Some(russh::ChannelMsg::Data { data }) => {
                    for part in data.split_inclusive(|byte| *byte == b'\n') {
                        buffer.extend_from_slice(part);
                        if buffer.len() > SNAPSHOT_LIMIT { return Err("Todos 数据超出上限。".into()); }
                        if part.last() == Some(&b'\n') {
                            let snapshot = parse_snapshot(&buffer)?;
                            buffer.clear();
                            if send.send(snapshot).await.is_err() { return Ok(()); }
                        }
                    }
                }
                Some(russh::ChannelMsg::ExtendedData { data, .. }) if error.len() < 1024 =>
                    error.extend_from_slice(&data[..data.len().min(1024 - error.len())]),
                None | Some(russh::ChannelMsg::Close | russh::ChannelMsg::Failure) => {
                    let detail = String::from_utf8_lossy(&error).trim().to_owned();
                    return Err(if detail.is_empty() { "Todos 连接已断开。".into() } else { detail.into() });
                }
                _ => {}
            }
        }
    }
}

#[cfg(all(test, desktop))]
mod tests {
    use super::*;

    #[tokio::test]
    #[ignore = "requires isolated HOME, TMUX_TMPDIR, loopback SSH and the Todos writer fixture"]
    async fn todos_writer_requests_publish_local_and_ssh_updates() {
        use crate::ssh::Login;
        use tokio::time::{timeout, Duration};

        assert!(std::env::var_os("TMUX_TMPDIR").is_some());
        fn env(key: &str) -> String { std::env::var(key).expect("configured Todos test fixture") }
        async fn next(incoming: &mut mpsc::Receiver<Value>) -> Value {
            timeout(Duration::from_secs(6), incoming.recv()).await.unwrap().unwrap()
        }
        let remote = Machine::new("127.0.0.1".into(), env("TODOS_TEST_SSH_PORT").parse().unwrap(), env("TODOS_TEST_USER"),
            Login::Key { private_key: std::fs::read_to_string(env("TODOS_TEST_KEY")).unwrap(), passphrase: String::new() },
            Some(env("TODOS_TEST_HOST_KEY"))).unwrap();
        for machine in [Machine::local(), remote] {
            let id = format!("agy-{}", uuid::Uuid::new_v4());
            let tmux = super::super::TMUX;
            machine.capture(format!(r#"{tmux} new-session -d -x 80 -y 24 -s '{id}' 'exec "$HOME/.local/bin/agy"' \; set-option -t '{id}' @happiest-agent-activity idle"#))
                .await.unwrap();
            machine.todos_action(Action::Install).await.unwrap();
            let (send, mut incoming) = mpsc::channel(4);
            let watcher = {
                let machine = machine.clone();
                tokio::spawn(async move { machine.watch_todos(send).await })
            };
            let initial = next(&mut incoming).await;
            assert!(initial["content"].is_null());
            // The fixture's CLI can report idle before tmux paints its opening prompt.
            timeout(Duration::from_secs(3), async {
                loop {
                    let cursor = machine.capture(format!("{tmux} display-message -p -t '{id}:' '#{{cursor_x}} #{{pane_current_command}}'"))
                        .await.unwrap();
                    if cursor.trim() == "2 agy" { break; }
                    tokio::time::sleep(Duration::from_millis(30)).await;
                }
            }).await.unwrap();
            machine.todos_action(Action::RequestUpdate {
                session_id: id.clone(), today: Some("2026-12-07".into()),
                instruction: Some("把文档审阅挪到下午 $(literal)".into()),
            }).await.unwrap();
            let requested = next(&mut incoming).await;
            assert_eq!(requested["content"]["items"][0]["id"], "release");
            machine.todos_action(Action::Check { id: "release".into(), checked: true }).await.unwrap();
            assert_eq!(next(&mut incoming).await["done"], serde_json::json!(["release"]));
            drop(incoming);
            timeout(Duration::from_secs(3), watcher).await.unwrap().unwrap().unwrap();
            machine.end_session(&id).await.unwrap();
        }
    }
}
