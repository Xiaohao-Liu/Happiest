const QUOTED_BY_TMUX: &str = "|&;<>()$`\\\"'*?[# =%";

/// Split a tmux format with printable pipes and `#{q:...}` on every field.
pub(super) fn split(line: &str, count: usize) -> Option<Vec<String>> {
    let mut fields = Vec::with_capacity(count);
    let mut field = String::new();
    let mut chars = line.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '|' {
            fields.push(std::mem::take(&mut field));
        } else if ch == '\\'
            && chars
                .peek()
                .is_some_and(|next| QUOTED_BY_TMUX.contains(*next))
        {
            field.push(chars.next().expect("peeked escape character"));
        } else {
            field.push(ch);
        }
    }
    fields.push(field);
    (fields.len() == count).then_some(fields)
}

pub(super) fn format(fields: &[&str]) -> String {
    fields
        .iter()
        .map(|field| {
            if field.starts_with("#{") {
                (*field).to_owned()
            } else {
                format!("#{{q:{field}}}")
            }
        })
        .collect::<Vec<_>>()
        .join("|")
}

pub(super) fn session_row(line: &str) -> Result<Option<Vec<String>>, super::SshError> {
    let id = line.split(['|', '\x1f', '\\']).next().unwrap_or("");
    if super::Agent::from_session(id).is_none() {
        return Ok(None);
    }
    let suffix = &line[id.len()..];
    let fields = if suffix.starts_with('|') {
        split(line, 17)
    } else {
        let delimiter = if suffix.starts_with(r"\037") {
            r"\037"
        } else {
            "\x1f"
        };
        let fields: Vec<_> = line.split(delimiter).map(str::to_owned).collect();
        (fields.len() == 17).then_some(fields)
    }
    .ok_or("无法读取 tmux 会话列表格式。")?;
    if fields[1].parse::<u32>().is_err() || !matches!(fields[2].as_str(), "0" | "1") {
        return Err("无法读取 tmux 会话状态。".into());
    }
    Ok(Some(fields))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SESSION: &str = "claude-12345678-1234-4234-8234-123456789abc";

    #[test]
    fn session_formats_keep_unicode_and_empty_fields() {
        let raw = [
            SESSION,
            "0",
            "0",
            "10040",
            "PC",
            "PC",
            "✳",
            "1733668000",
            "idle",
            "",
            "80",
            "",
            "",
            "",
            "/project",
            "",
            "",
        ];
        for separator in ["\x1f", r"\037", "|"] {
            assert_eq!(session_row(&raw.join(separator)).unwrap().unwrap(), raw);
        }
    }

    #[test]
    fn quoted_fields_preserve_separator_text_and_backslashes() {
        let row = r#"✳\ a\|b|/repo/dir\|data\\037|\"plan\|review\"|"#;
        assert_eq!(
            split(row, 4).unwrap(),
            ["✳ a|b", r"/repo/dir|data\037", "\"plan|review\"", ""]
        );
        assert!(split(row, 5).is_none());
    }

    #[test]
    fn a_corrupt_happiest_row_fails_instead_of_becoming_an_empty_listing() {
        assert!(session_row(&format!("{SESSION}|0|0")).is_err());
        assert!(session_row(&format!("{SESSION}")).is_err());
        assert!(session_row("happiest:agent-probe codex").unwrap().is_none());
    }
}
