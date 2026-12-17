use super::{local, shell_quote, Machine, SshError};
use serde_json::Value;
use std::time::Duration;

const HELPER: &str = include_str!("git-tools.py");

/// Fixed operations of the git tools helper. User values travel as JSON on stdin and the helper
/// passes them to git as separate arguments, never through a shell.
fn limits(operation: &str) -> Option<(usize, u64)> {
    Some(match operation {
        "inspect" | "check" | "status" | "review_summary" | "review_file" => (16 * 1024, 60),
        "create" | "remove" => (16 * 1024, 150),
        "stage" => (24 * 1024 * 1024, 60),
        _ => return None,
    })
}

impl Machine {
    pub(crate) async fn git_tools(&self, operation: &str, payload: Value) -> Result<Value, SshError> {
        self.require_agent_machine()?;
        let (max_input, seconds) = limits(operation).ok_or("无效的 git 操作。")?;
        let input = payload.to_string();
        if !payload.is_object() || input.len() > max_input {
            return Err("git 操作参数无效。".into());
        }
        let command = format!("exec python3 -c {} {operation}", shell_quote(HELPER));
        let limit = Duration::from_secs(seconds);
        let max_output = 8 * 1024 * 1024;
        let output = if self.is_local() {
            local::capture_bounded(command, limit, Some(input.as_bytes()), max_output).await?
        } else {
            let ssh = self.execution().await?;
            Self::capture_bounded(&ssh, command, limit, Some(input.as_bytes()), max_output).await?
        };
        let reply: Value = serde_json::from_str(&output).map_err(|_| "无法读取 git 结果。")?;
        match (reply.get("ok"), reply.get("error").and_then(Value::as_str)) {
            (Some(value), _) => Ok(value.clone()),
            (None, Some(message)) => Err(message.to_owned().into()),
            _ => Err("无法读取 git 结果。".into()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::limits;

    #[test]
    fn only_fixed_operations_are_accepted() {
        assert!(limits("create").is_some());
        assert!(limits("stage").is_some_and(|(size, _)| size > 1024 * 1024));
        for operation in ["", "exec", "create; rm -rf /", "../inspect", "Inspect"] {
            assert!(limits(operation).is_none(), "{operation}");
        }
    }
}
