use super::{
    agent_settings::plain, local, shell_quote, validate_tied_text, Agent, Machine, SshError, TMUX,
};
use std::time::Duration;
use uuid::Uuid;

const PANE: &str = "#{pane_id}|#{cursor_x}|#{cursor_y}|#{pane_dead}|#{pane_in_mode}|#{cursor_flag}|#{bracket_paste_flag}|#{pane_current_command}|#{==:#{@happiest-agent-activity},waiting}|#{==:#{@happiest-agent-activity},running}|#{session_created}";

fn can_paste(flag: &str, text: &str) -> bool {
    // Older tmux versions return an empty value for this format. A printable
    // single-line draft is safe with or without bracketed paste in the verified composer.
    flag == "1" || flag.is_empty() && !text.contains(['\n', '\t', '\u{2028}', '\u{2029}'])
}

fn ready_composer(screen: &str) -> bool {
    let lines: Vec<_> = screen.lines().map(plain).collect();
    let [status, top, input, bottom, footer] = lines.as_slice() else {
        return false;
    };
    let divider = |line: &str| line.chars().count() >= 12 && line.chars().all(|ch| ch == '─');
    status.trim().is_empty()
        && divider(top)
        && divider(bottom)
        && matches!(
            input.trim_end(),
            ">" | "> Auto mode: edits & safe commands auto-approved (shift+tab to cycle)"
                | "> Plan mode: research & plan only (shift+tab to cycle)"
                | "> Accept-edits mode: file edits auto-approved (shift+tab to cycle)"
                | "> Best-of-N mode: parallel arms, /model to pick models (shift+tab to cycle)"
        )
        && footer.starts_with("? for shortcuts")
}

impl Machine {
    pub(crate) async fn stage_antigravity_tied(
        &self,
        id: &str,
        text: &str,
    ) -> Result<bool, SshError> {
        self.require_agent_machine()?;
        if Agent::from_session(id) != Some(Agent::Antigravity) {
            return Err("无效的 Antigravity 会话。".into());
        }
        self.stage_ready_tied(id, text).await
    }

    pub(crate) async fn stage_ready_tied(&self, id: &str, text: &str) -> Result<bool, SshError> {
        self.stage_composer(id, text, None).await
    }

    pub(crate) async fn stage_composer(&self, id: &str, text: &str, intent: Option<super::ComposerIntent>) -> Result<bool, SshError> {
        self.require_agent_machine()?;
        let agent = Agent::from_session(id).ok_or("无效的 Tied 会话。")?;
        validate_tied_text(text)?;
        let target = shell_quote(&format!("={id}:"));
        let ssh = if self.is_local() {
            None
        } else {
            Some(self.execution().await?)
        };
        let limit = Duration::from_secs(4);
        // Read pane metadata and its composer in one remote invocation.
        // The paste below still rechecks both after validating the captured input.
        let radius = if agent == Agent::Antigravity { 2 } else { 1 };
        let query = format!(r#"
            meta=$({TMUX} display-message -p -t {target} '{PANE}' 2>/dev/null) || exit 0
            pane=${{meta%%|*}}
            rest=${{meta#*|*|}}
            row=${{rest%%|*}}
            case "$row" in ''|*[!0-9]*) exit 0 ;; esac
            [ "$row" -ge 2 ] && [ "$row" -le 65533 ] || exit 0
            snapshot=$({TMUX} capture-pane -p -e -t "$pane" -S "$((row-{radius}))" -E "$((row+{radius}))" 2>/dev/null) || exit 0
            printf '%s\n' "$meta"
            printf '%s\n' "$snapshot" | cksum
            printf '%s\n' "$snapshot"
        "#);
        let report = match &ssh {
            Some(handle) => Self::capture_on(handle, query, limit).await?,
            None => local::capture(query, limit).await?,
        };
        let Some((metadata, snapshot)) = report.split_once('\n') else {
            return Ok(false);
        };
        let fields: Vec<_> = metadata.split('|').collect();
        let [pane, "2", row, "0", "0", cursor, bracket, command, "0", running, created] = fields.as_slice() else {
            return Ok(false);
        };
        if intent.and_then(|i| i.created_at).is_some_and(|expected| created.parse::<u64>().ok() != Some(expected)) {
            return Ok(false);
        }
        // Antigravity reports running even at rest. Its own footer distinguishes a busy pane.
        if agent != Agent::Antigravity && *running != "0" {
            return Ok(false);
        }
        let known_command = match agent {
            Agent::Antigravity => *command == "agy",
            Agent::Claude => matches!(*command, "claude" | "node") || {
                let parts: Vec<_> = command.split('.').collect();
                parts.len() == 3 && parts.iter().all(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()))
            },
            // The Codex socket launcher remains the foreground shell on some hosts.
            Agent::Codex => matches!(*command, "codex" | "node" | "sh" | "bash" | "zsh"),
        };
        if !known_command || !matches!(*cursor, "0" | "1")
            || (agent == Agent::Antigravity && *cursor != "1")
            || !matches!(*bracket, "0" | "1" | "") || !can_paste(bracket, text) {
            return Ok(false);
        }
        if !pane
            .strip_prefix('%')
            .is_some_and(|value| value.parse::<u32>().is_ok())
        {
            return Ok(false);
        }
        let Ok(row) = row.parse::<u16>() else {
            return Ok(false);
        };
        if !(2..=u16::MAX - 2).contains(&row) {
            return Ok(false);
        }
        let screen = format!(
            "{TMUX} capture-pane -p -e -t {pane} -S {} -E {}",
            row - radius,
            row + radius
        );
        let Some((fingerprint, body)) = snapshot.split_once('\n') else {
            return Ok(false);
        };
        // Exclude changing status lines outside the input borders from the checksum.
        let ready = match agent {
            Agent::Antigravity => ready_composer(body),
            _ => super::agent_settings::input_matches(body, 1, agent, ""),
        };
        if !ready {
            return Ok(false);
        }

        let buffer = format!("happiest-tied-{}", Uuid::new_v4().simple());
        // Only an explicit user submit may include Enter, in the same guarded
        // tmux command and on the same pane. Never send a later detached key.
        let enter = if intent.is_some_and(|i| i.submit) { format!(" ; send-keys -t {pane} Enter") } else { String::new() };
        let expected = shell_quote(fingerprint);
        // The screen stays on the machine. Compare its checksum just before
        // staging, and recheck the selected pane and terminal modes in tmux.
        let command = format!(
            "snapshot=$({screen} 2>/dev/null) && [ \"$(printf '%s\\n' \"$snapshot\" | cksum)\" = {expected} ] \
             || {{ printf 'not-ready\\n'; exit 0; }}; \
             {TMUX} load-buffer -b {buffer} - \\; if-shell -F -t {target} '#{{==:{PANE},{metadata}}}' \
             'paste-buffer -dpr -b {buffer} -t {pane}{enter} ; display-message -p staged' \
             'delete-buffer -b {buffer} ; display-message -p not-ready'"
        );
        let output = match &ssh {
            Some(handle) => {
                Self::capture_on_with_input(handle, command, limit, Some(text.as_bytes())).await?
            }
            None => local::capture_with_input(command, limit, Some(text.as_bytes())).await?,
        };
        match output.trim() {
            "staged" => Ok(true),
            "not-ready" => Ok(false),
            _ => Err("未收到 tmux 的粘贴结果。".into()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codex_requires_the_empty_composer_even_when_bracketed_paste_is_on() {
        let ready = "\n\n\x1b[1m›\x1b[0m \x1b[2mAsk Codex to do anything\x1b[0m\n\nfooter";
        let accepts = |screen: &str| super::super::agent_settings::input_matches(screen, 2, Agent::Codex, "");
        assert!(accepts(&ready.replace("›", "\x1b[39m›")));
        assert!(!accepts(&ready.replace("Ask", "Ask\x1b[0m")));
        assert!(!accepts(&ready.replace("\x1b[2m", "\x1b[38;2;2;2;2m")));
        assert!(accepts(ready));
        assert!(accepts(ready.trim_end_matches("\n\nfooter")));
        assert!(!accepts("\n\n› existing draft\n\nfooter"));
        assert!(!accepts("\n\n  2. Skip\n\n  enter continue · esc skip"));
    }

    #[test]
    fn distinguishes_an_empty_antigravity_composer_from_a_busy_or_focused_overlay() {
        let edge = "─".repeat(30);
        let screen = format!("\n{edge}\n\x1b[94m>\x1b[39m\n{edge}\n? for shortcuts    auto");
        assert!(ready_composer(&screen));
        assert!(ready_composer(&screen.replace(
            "\x1b[39m\n",
            "\x1b[39m Auto mode: edits & safe commands auto-approved (shift+tab to cycle)\n"
        )));
        assert!(!ready_composer(
            &screen.replace("for shortcuts", "to interrupt")
        ));
        assert!(!ready_composer(&screen.replace(">\x1b", "> My draft\x1b")));
        assert!(!ready_composer(&format!("Running command{screen}")));
        assert!(!ready_composer(
            &screen.replace(">", "> Yes, I trust this folder")
        ));
    }

    #[test]
    fn unreported_bracket_mode_only_allows_a_single_line_draft() {
        assert!(can_paste("", "Read the design request at /tmp/request.md"));
        assert!(!can_paste("", "first line\nsecond line"));
        assert!(!can_paste("", "a\tb"));
        assert!(!can_paste("", "first line\u{2028}second line"));
        assert!(!can_paste("0", "one line"));
        assert!(can_paste("1", "first line\nsecond line"));
    }
}
