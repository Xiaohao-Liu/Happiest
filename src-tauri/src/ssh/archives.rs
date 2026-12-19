use super::{local, shell_quote, valid_session, Machine, SshError};
use serde_json::{json, Value};
use std::time::Duration;
use uuid::Uuid;

const WORKER: &str = include_str!("archives.py");
const MONITOR: &str = include_str!("tied-monitor.py");

impl Machine {
    pub(crate) async fn archive_workspace(&self, operation: &str, mut payload: Value) -> Result<Value, SshError> {
        self.require_agent_machine()?;
        let job = payload["job"].as_str().and_then(|id| Uuid::parse_str(id).ok()).ok_or("无效的归档编号。")?;
        let group = if payload["group"].is_null() { None } else {
            Some(payload["group"].as_str().and_then(|id| Uuid::parse_str(id).ok()).ok_or("无效的 Tied 组。")?)
        };
        payload = match operation {
            "archive" => {
                let members = payload["members"].as_array().filter(|items| (1..=24).contains(&items.len()))
                    .ok_or("无效的归档会话。")?;
                let mut ids = std::collections::HashSet::new();
                let members = members.iter().map(|item| {
                    let id = item["id"].as_str().filter(|id| valid_session(id) && ids.insert(*id))?;
                    let native = item["nativeId"].as_str().and_then(|id| Uuid::parse_str(id).ok());
                    let title = item["title"].as_str().unwrap_or(id).chars().take(256).collect::<String>();
                    Some(json!({"id": id, "nativeId": native, "title": title}))
                }).collect::<Option<Vec<_>>>().ok_or("无效的归档会话。")?;
                let provider = payload["provider"].as_str().filter(|value| matches!(*value, "claude" | "codex"))
                    .ok_or("无效的归档摘要模型。")?;
                json!({"job": job, "group": group, "provider": provider, "members": members, "worker": WORKER, "model": MONITOR})
            }
            "summary" | "restore" => json!({"job": job, "group": group}),
            _ => return Err("无效的归档操作。".into()),
        };
        self.run_session_worker(operation, payload).await
    }

    pub(crate) async fn rotation_context(&self, id: &str) -> Result<Value, SshError> {
        self.require_agent_machine()?;
        if !valid_session(id) {
            return Err("无效的轮转会话。".into());
        }
        self.run_session_worker("rotation", json!({"id": id, "model": MONITOR})).await
    }

    async fn run_session_worker(&self, operation: &str, payload: Value) -> Result<Value, SshError> {
        let input = payload.to_string();
        let command = format!("exec python3 -c {} {operation}", shell_quote(WORKER));
        let limit = Duration::from_secs(24);
        let output = if self.is_local() {
            local::capture_with_input(command, limit, Some(input.as_bytes())).await?
        } else {
            Self::capture_on_with_input(&*self.execution().await?, command, limit, Some(input.as_bytes())).await?
        };
        serde_json::from_str(&output).map_err(|_| "无法读取会话结果。".into())
    }
}
