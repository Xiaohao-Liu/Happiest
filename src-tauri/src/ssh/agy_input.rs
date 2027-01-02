use super::{
    agent_settings::plain, local, shell_quote, validate_tied_text, Agent, Machine, SshError, TMUX,
};
use std::time::Duration;
use uuid::Uuid;

const PANE: &str = "#{pane_id}|#{cursor_x}|#{cursor_y}|#{pane_dead}|#{pane_in_mode}|#{cursor_flag}|#{bracket_paste_flag}|#{pane_current_command}|#{==:#{@happiest-agent-activity},waiting}|#{==:#{@happiest-agent-activity},running}";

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

/// Only the verified passive model announcement; never a generic "Esc to dismiss" prompt.
fn dismissible_model_notice(screen: &str) -> bool {
    let lines: Vec<_> = screen.lines().map(plain).collect();
    if lines.len() < 7 { return false; }
    let edge = lines.len() - 4;
    if !ready_composer(&format!("\n{}", lines[edge..].join("\n"))) { return false; }
    let mut start = edge;
    while start > 0 && lines[start - 1].trim_start().starts_with('┃') { start -= 1; }
    let notice: Vec<_> = lines[start..edge].iter().map(|line| line.trim().trim_start_matches('┃').trim()).collect();
    notice.len() >= 3 && notice[0] == "Introducing Gemini Helium" && notice.last() == Some(&"esc to dismiss")
        && notice[1..notice.len() - 1].join(" ").split_whitespace().collect::<Vec<_>>().join(" ")
            == "The next evolution of Gemini models for efficient, fast tasks."
}

impl Machine {
    #[cfg(not(happiest_server))]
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
        Ok(self.paste_ready(id, text, false).await? != Paste::NotReady)
    }

    /// Tied Room wake: the same guarded paste into an empty idle composer, then Enter after the CLI has
    /// taken the bracketed paste. The user may be watching the terminal, so a key from any attached client in
    /// the current second refuses the paste, and a key during the paste leaves it unsent for the user.
    /// `Staged` means the text is in place but Enter was not sent.
    pub(crate) async fn submit_ready_tied(&self, id: &str, text: &str) -> Result<Paste, SshError> {
        self.paste_ready(id, text, true).await
    }

    async fn paste_ready(&self, id: &str, text: &str, submit: bool) -> Result<Paste, SshError> {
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
            return Ok(Paste::NotReady);
        };
        let fields: Vec<_> = metadata.split('|').collect();
        let [pane, "2", row, "0", "0", cursor, bracket, command, "0", running] = fields.as_slice() else {
            return Ok(Paste::NotReady);
        };
        // Antigravity reports running even at rest. Its own footer distinguishes a busy pane.
        if agent != Agent::Antigravity && *running != "0" {
            return Ok(Paste::NotReady);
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
            return Ok(Paste::NotReady);
        }
        if !pane
            .strip_prefix('%')
            .is_some_and(|value| value.parse::<u32>().is_ok())
        {
            return Ok(Paste::NotReady);
        }
        let Ok(row) = row.parse::<u16>() else {
            return Ok(Paste::NotReady);
        };
        if !(2..=u16::MAX - 2).contains(&row) {
            return Ok(Paste::NotReady);
        }
        let screen = format!(
            "{TMUX} capture-pane -p -e -t {pane} -S {} -E {}",
            row - radius,
            row + radius
        );
        let Some((fingerprint, body)) = snapshot.split_once('\n') else {
            return Ok(Paste::NotReady);
        };
        // Exclude changing status lines outside the input borders from the checksum.
        let ready = match agent {
            Agent::Antigravity => ready_composer(body),
            _ => super::agent_settings::input_matches(body, 1, agent, ""),
        };
        if !ready {
            if submit && agent == Agent::Antigravity {
                // A bounded capture includes the notice identity as well as the empty composer.
                let notice_screen = format!("{TMUX} capture-pane -p -e -t {pane} -S {} -E {}", row.saturating_sub(10), row + 2);
                let query = format!("snapshot=$({notice_screen} 2>/dev/null) || exit 0; printf '%s\\n' \"$snapshot\" | cksum; printf '%s\\n' \"$snapshot\"");
                let report = match &ssh {
                    Some(handle) => Self::capture_on(handle, query, limit).await?,
                    None => local::capture(query, limit).await?,
                };
                if let Some((fingerprint, notice)) = report.split_once('\n') {
                    if dismissible_model_notice(notice) {
                        let expected = shell_quote(fingerprint);
                        // Record this exact notice in the pane before the key, so an ignored Esc cannot repeat.
                        let same = format!("#{{==:{PANE},{metadata}}}");
                        let unseen = "#{!=:#{@happiest-room-model-notice},".to_owned() + fingerprint + "}";
                        let guard = shell_quote(&format!("#{{&&:{same},{unseen}}}"));
                        let action = shell_quote(&format!("set-option -p -t {pane} @happiest-room-model-notice {expected} ; send-keys -t {pane} Escape"));
                        // The user must still be quiet, with the same pane, modes and exact notice.
                        let dismiss = format!(
                            "state=$({TMUX} display-message -p -t {pane} '#{{session_activity}} #{{session_attached}}' 2>/dev/null) \
                             && before=${{state% *}} && {{ [ \"${{state#* }}\" = 0 ] || [ \"$before\" -lt \"$(($(date +%s) - 1))\" ]; }} \
                             || exit 0; snapshot=$({notice_screen} 2>/dev/null) \
                             && [ \"$(printf '%s\\n' \"$snapshot\" | cksum)\" = {expected} ] || exit 0; \
                             {TMUX} if-shell -F -t {target} {guard} {action} ''"
                        );
                        match &ssh {
                            Some(handle) => { Self::capture_on(handle, dismiss, limit).await?; }
                            None => { local::capture(dismiss, limit).await?; }
                        }
                    }
                }
            }
            // Dismissal is never delivery. A later tick must revalidate the composer before any paste.
            return Ok(Paste::NotReady);
        }

        let buffer = format!("happiest-tied-{}", Uuid::new_v4().simple());
        let expected = shell_quote(fingerprint);
        // The screen stays on the machine. Compare its checksum just before
        // staging, and recheck the selected pane and terminal modes in tmux.
        // tmux records the time of the last key from any client of the session (or an attach), in whole seconds.
        // With a client attached, a wake needs that second to be at least two back, so the user has been quiet for
        // a full second; either way Enter follows only if no key arrived and no client attached since.
        let quiet = if submit {
            format!("state=$({TMUX} display-message -p -t {pane} '#{{session_activity}} #{{session_attached}}' 2>/dev/null) \
                && before=${{state% *}} && {{ [ \"${{state#* }}\" = 0 ] || [ \"$before\" -lt \"$(($(date +%s) - 1))\" ]; }} \
                || {{ printf 'not-ready\\n'; exit 0; }}; ")
        } else {
            String::new()
        };
        let command = format!(
            "{quiet}snapshot=$({screen} 2>/dev/null) && [ \"$(printf '%s\\n' \"$snapshot\" | cksum)\" = {expected} ] \
             || {{ printf 'not-ready\\n'; exit 0; }}; \
             {TMUX} load-buffer -b {buffer} - \\; if-shell -F -t {target} '#{{==:{PANE},{metadata}}}' \
             'paste-buffer -dpr -b {buffer} -t {pane} ; display-message -p staged' \
             'delete-buffer -b {buffer} ; display-message -p not-ready'"
        );
        // Enter follows only a confirmed paste, outside copy mode, after the CLI has drawn the draft.
        let command = if submit {
            format!("{command} | {{ read -r result; printf '%s\\n' \"$result\"; [ \"$result\" = staged ] || exit 0; sleep 0.35; \
                [ \"$({TMUX} display-message -p -t {pane} '#{{session_activity}}' 2>/dev/null)\" = \"$before\" ] \
                || {{ printf 'unsent\\n'; exit 0; }}; \
                {TMUX} if-shell -F -t {pane} '#{{==:#{{pane_in_mode}},0}}' \
                'send-keys -t {pane} Enter ; display-message -p submitted' 'display-message -p unsent'; }}")
        } else {
            command
        };
        let output = match &ssh {
            Some(handle) => {
                Self::capture_on_with_input(handle, command, limit, Some(text.as_bytes())).await?
            }
            None => local::capture_with_input(command, limit, Some(text.as_bytes())).await?,
        };
        match (submit, output.trim()) {
            (false, "staged") => Ok(Paste::Staged),
            (true, "staged\nsubmitted") => Ok(Paste::Submitted),
            (true, "staged\nunsent") => Ok(Paste::Staged),
            (_, "not-ready") => Ok(Paste::NotReady),
            _ => Err("未收到 tmux 的粘贴结果。".into()),
        }
    }
}

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub(crate) enum Paste {
    NotReady,
    Staged,
    Submitted,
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
    fn model_notice_is_exact_and_requires_an_empty_composer() {
        let edge = "─".repeat(30);
        let notice = format!("\n┃ Introducing Gemini Helium\n┃ The next evolution of Gemini models for efficient, fast tasks.\n┃ esc to dismiss\n{edge}\n> Auto mode: edits & safe commands auto-approved (shift+tab to cycle)\n{edge}\n? for shortcuts");
        assert!(dismissible_model_notice(&notice));
        for changed in [notice.replace("Gemini Helium", "Permission required"), notice.replace("esc to dismiss", "enter to approve"), notice.replace("for shortcuts", "to interrupt"), notice.replace("> Auto mode", "> my draft Auto mode"), notice.replace("efficient, fast tasks.", "efficient, fast tasks. Trust this folder?")] {
            assert!(!dismissible_model_notice(&changed));
        }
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
