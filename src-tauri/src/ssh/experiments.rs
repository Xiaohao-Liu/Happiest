use serde_json::{json, Value};
use std::time::Duration;
use super::{local, shell_quote, valid_session, Machine, SshError};

const HELPER: &str = include_str!("happiest-exp.py");
const MONITOR: &str = include_str!("tied-monitor.py");

fn valid_id(value: &Value) -> bool { value.as_str().is_some_and(|id| uuid::Uuid::parse_str(id).is_ok()) }

impl Machine {
    pub(crate) async fn experiments(&self, action: &str, mut data: Value) -> Result<Value, SshError> {
        self.require_agent_machine()?;
        if !data.is_object() || data.to_string().len() > 64 * 1024 {
            return Err("实验参数无效。".into());
        }
        let timeout = match action {
            "configure" if data["enabled"].is_boolean() => {
                data = json!({"enabled": data["enabled"], "source": HELPER});
                12
            }
            "session" if data["session"].as_str().is_some_and(valid_session) && data["enabled"].is_boolean() => {
                data = json!({"session": data["session"], "enabled": data["enabled"]});
                12
            }
            "mark" if valid_id(&data["id"]) && matches!(data["mark"].as_str(), Some("archived" | "deleted")) => 12,
            "list" if data.get("offset").is_none() || data["offset"].as_u64().is_some_and(|offset| offset < 256) => 12,
            "collect" if data["ids"].as_array().is_some_and(|ids| ids.len() <= 16 && ids.iter().all(valid_id)) => {
                data["source"] = HELPER.into();
                35
            }
            "analyse" if self.is_local() && valid_id(&data["id"]) && matches!(data["provider"].as_str(), Some("claude" | "codex")) => {
                data["monitor"] = MONITOR.into();
                370
            }
            _ => return Err("实验操作无效。".into()),
        };
        let command = format!("exec python3 -c {} _app {action}", shell_quote(HELPER));
        let input = data.to_string();
        let timeout = Duration::from_secs(timeout);
        let text = if self.is_local() {
            local::capture_bounded(command, timeout, Some(input.as_bytes()), 2 * 1024 * 1024).await?
        } else {
            Self::capture_bounded(&*self.execution().await?, command, timeout, Some(input.as_bytes()), 2 * 1024 * 1024).await?
        };
        serde_json::from_str(&text).map_err(|_| "无法读取实验数据。".into())
    }
}
