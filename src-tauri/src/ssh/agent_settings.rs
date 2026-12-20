use std::time::Duration;

use serde::{Deserialize, Serialize};

use super::{agent_activity, valid_session, Agent, CodexModel, Machine, SshError, Terminal, TMUX};

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Selection {
    Model {
        value: String,
        effort: Option<String>,
    },
    Effort {
        value: String,
    },
    Shortcut {
        value: Shortcut,
    },
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Shortcut {
    Model,
    Effort,
    Auto,
    Resume,
}

enum Action {
    Command { text: String, submit: bool },
    Key(&'static [u8]),
}

impl Shortcut {
    fn action(self, agent: Agent) -> Action {
        let command = match (self, agent) {
            (Self::Model, _) => "/model",
            (Self::Effort, Agent::Claude) => "/effort",
            (Self::Effort, Agent::Codex) => "/model --reasoning=",
            (Self::Auto, Agent::Claude) => return Action::Key(b"\x1b[Z"),
            (Self::Auto, Agent::Codex) => "/permissions",
            (Self::Resume, _) => "/resume",
            (_, Agent::Antigravity) => unreachable!("Antigravity uses its own terminal commands"),
        };
        Action::Command {
            text: command.to_owned(),
            submit: false,
        }
    }
}

fn codex_effort(effort: &str) -> bool {
    matches!(
        effort,
        "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max"
    )
}

fn setting_action(agent: Agent, selection: Selection) -> Result<Action, SshError> {
    let text: Result<String, SshError> = match selection {
        Selection::Model { value, effort } => {
            if !(1..=120).contains(&value.len())
                || !value.as_bytes()[0].is_ascii_alphanumeric()
                || !value
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || b"-_.:/[]".contains(&byte))
            {
                return Err("无效的模型 ID。".into());
            }
            match effort {
                None => Ok(format!("/model {value}")),
                Some(level) if matches!(agent, Agent::Codex) && codex_effort(&level) => {
                    Ok(format!("/model {value} --reasoning={level}"))
                }
                _ => Err("无效的推理强度。".into()),
            }
        }
        Selection::Effort { value } => match agent {
            Agent::Claude
                if matches!(
                    value.as_str(),
                    "auto" | "low" | "medium" | "high" | "xhigh" | "max"
                ) =>
            {
                Ok(format!("/effort {value}"))
            }
            Agent::Codex if codex_effort(&value) => Ok(format!("/model --reasoning={value}")),
            _ => Err("无效的推理强度。".into()),
        },
        Selection::Shortcut { value } => return Ok(value.action(agent)),
    };
    Ok(Action::Command {
        text: text?,
        submit: true,
    })
}

impl Machine {
    pub async fn codex_models(&self, id: &str) -> Result<Vec<CodexModel>, SshError> {
        self.require_agent_machine()?;
        if !valid_session(id) || !id.starts_with("codex-") {
            return Err("无效的 Codex 会话。".into());
        }
        let query = format!("{TMUX} display-message -p -t '{id}:' '#{{@happiest-codex-socket}}'");
        let ssh = if self.0.is_some() {
            Some(self.execution().await?)
        } else {
            None
        };
        let socket = match &ssh {
            Some(ssh) => Self::capture_on(ssh, query, super::SSH_TIMEOUT).await?,
            None => self.capture(query).await?,
        };
        let socket = socket.trim();
        if !agent_activity::is_codex_socket(socket) {
            return Err("此会话没有可读取的 Codex 模型列表。".into());
        }
        if let Some(super::Execution::Daemon(client)) = ssh.as_deref() {
            let stream = client.models(socket).await?;
            return tokio::time::timeout(Duration::from_secs(12), agent_activity::read_models(stream))
                .await.ok().flatten().filter(|m| !m.is_empty()).ok_or_else(|| "无法读取 Codex 模型".into());
        }
        agent_activity::codex_models(match ssh.as_deref() {
            Some(super::Execution::Ssh(handle)) => Some(handle.as_ref()),
            _ => None,
        }, socket)
            .await
            .filter(|models| !models.is_empty())
            .ok_or_else(|| "无法读取此 Codex 会话的模型列表。".into())
    }

    pub async fn apply_agent_setting(
        &self,
        terminal: &Terminal,
        id: &str,
        selection: Selection,
    ) -> Result<(), SshError> {
        self.require_agent_machine()?;
        let agent = match Agent::from_session(id) {
            Some(agent @ (Agent::Claude | Agent::Codex)) => agent,
            _ => return Err("此终端没有可调整的 Agent 会话。".into()),
        };
        let action = setting_action(agent, selection)?;
        let length = match &action {
            Action::Command { text, .. } => text.len(),
            Action::Key(_) => 0,
        };
        let target = format!("'{id}:'");
        let snapshot = format!(
            "{TMUX} display-message -p -t {target} '#{{cursor_x}},#{{cursor_y}},#{{pane_width}},#{{pane_in_mode}},#{{pane_dead}},#{{@happiest-agent-activity}}' \\; capture-pane -p -e -t {target}"
        );
        let ssh = if self.0.is_some() {
            Some(self.execution().await?)
        } else {
            None
        };
        let screen = || async {
            match &ssh {
                Some(ssh) => Self::capture_on(ssh, snapshot.clone(), Duration::from_secs(2)).await,
                None => {
                    self.capture_with_limit(snapshot.clone(), Duration::from_secs(2))
                        .await
                }
            }
        };
        if !composer_matches(&screen().await?, agent, "", length) {
            return Err("请先保留现有草稿，并让 CLI 回到空白聊天输入框。".into());
        }
        let (command, submit) = match action {
            Action::Command { text, submit } => (text, submit),
            Action::Key(bytes) => return terminal.input(bytes.to_vec()).await,
        };
        terminal
            .input(format!("\x1b[200~{command}\x1b[201~").into_bytes())
            .await?;
        if !submit {
            return Ok(());
        }
        // Check what the CLI actually received before issuing Enter.
        for _ in 0..8 {
            tokio::time::sleep(Duration::from_millis(65)).await;
            if composer_matches(&screen().await?, agent, &command, command.len()) {
                return terminal.input(vec![b'\r']).await;
            }
        }
        Err("无法确认 CLI 已收到完整设置，请查看终端中的内容。".into())
    }
}

pub(super) fn plain(line: &str) -> String {
    let mut result = String::new();
    let mut chars = line.chars();
    while let Some(ch) = chars.next() {
        if ch == '\x1b' && chars.next() == Some('[') {
            while chars.next().is_some_and(|ch| !('@'..='~').contains(&ch)) {}
        } else {
            result.push(ch);
        }
    }
    result
}

fn composer_matches(screen: &str, agent: Agent, expected: &str, command_len: usize) -> bool {
    let Some((metadata, screen)) = screen.split_once('\n') else {
        return false;
    };
    let metadata: Vec<_> = metadata.split(',').collect();
    let [x, y, width, "0", "0", activity] = metadata.as_slice() else {
        return false;
    };
    if matches!(*activity, "running" | "waiting") || width.parse::<usize>().unwrap_or(0) <= command_len + 2 {
        return false;
    }
    let Ok(x) = x.parse::<usize>() else {
        return false;
    };
    let Ok(y) = y.parse::<usize>() else {
        return false;
    };
    if x != 2 + expected.len() {
        return false;
    }
    input_matches(screen, y, agent, expected)
}

// Accept color resets around the prompt, but require every visible suggestion
// character to be dim. A cursor moved to the start of a draft is not empty.
fn empty_prompt(row: &str, agent: Agent) -> bool {
    let mut rest = row;
    let (mut bold, mut dim, mut column, mut suggestion) = (false, false, 0, false);
    while !rest.is_empty() {
        if let Some(sgr) = rest.strip_prefix("\x1b[") {
            let Some((params, tail)) = sgr.split_once('m') else { return false };
            rest = tail;
            let mut codes = params.split(';');
            while let Some(code) = codes.next() {
                match code {
                    "" | "0" | "22" => { bold = false; dim = false; }
                    "1" => bold = true,
                    "2" => dim = true,
                    "38" | "48" => {
                        let count = match codes.next() { Some("5") => 1, Some("2") => 3, _ => return false };
                        for _ in 0..count {
                            if codes.next().and_then(|n| n.parse::<u8>().ok()).is_none() { return false; }
                        }
                    }
                    _ if code.parse::<u8>().is_ok() => {}
                    _ => return false,
                }
            }
            continue;
        }
        let ch = rest.chars().next().unwrap();
        rest = &rest[ch.len_utf8()..];
        match column {
            0 if agent == Agent::Codex && bold && ch == '›' => {}
            0 if agent == Agent::Claude && ch == '❯' => {}
            1 if matches!(ch, ' ' | '\u{a0}') => {}
            2.. if dim => suggestion |= !ch.is_whitespace(),
            _ => return false,
        }
        column += 1;
    }
    column >= 2 && (suggestion || (column == 2 && agent == Agent::Claude))
}

pub(super) fn input_matches(screen: &str, y: usize, agent: Agent, expected: &str) -> bool {
    let rows: Vec<_> = screen.lines().collect();
    let Some(row) = rows.get(y) else { return false };
    if agent == Agent::Claude {
        let border = |row: &&str| {
            let text = plain(row);
            text.trim().chars().count() >= 5 && text.trim().chars().all(|ch| ch == '─')
        };
        if !y.checked_sub(1).and_then(|i| rows.get(i)).is_some_and(border)
            || !rows.get(y + 1).is_some_and(border) {
            return false;
        }
    }
    if expected.is_empty() {
        return empty_prompt(row, agent);
    }
    let input = plain(row);
    let content = match agent {
        Agent::Claude => input.strip_prefix('❯').and_then(|rest| rest.strip_prefix([' ', '\u{a0}'])),
        Agent::Codex => input.strip_prefix("› "),
        Agent::Antigravity => None,
    };
    content.is_some_and(|value| value.trim_end() == expected)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn terminal_shortcuts_stage_commands_and_leave_submission_to_the_user() {
        for (agent, shortcut, expected) in [
            (Agent::Claude, Shortcut::Model, "/model"),
            (Agent::Claude, Shortcut::Effort, "/effort"),
            (Agent::Codex, Shortcut::Effort, "/model --reasoning="),
            (Agent::Codex, Shortcut::Auto, "/permissions"),
            (Agent::Claude, Shortcut::Resume, "/resume"),
            (Agent::Codex, Shortcut::Resume, "/resume"),
        ] {
            let action = setting_action(agent, Selection::Shortcut { value: shortcut }).unwrap();
            assert!(matches!(action, Action::Command { text, submit: false } if text == expected));
        }
        assert!(matches!(
            Shortcut::Auto.action(Agent::Claude),
            Action::Key(b"\x1b[Z")
        ));
        let draft = "2,1,100,0,0,idle\n────────────────\n❯ 有草稿\n────────────────";
        let ready = "2,1,100,0,0,idle\n────────────────\n❯ \n────────────────";
        assert!(!composer_matches(draft, Agent::Claude, "", 0));
        assert!(composer_matches(ready, Agent::Claude, "", 0));
    }
}
