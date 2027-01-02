// A legacy peer expecting a string must reject a decision, even when the same file also
// happens to be a task deliverable. It cannot check the card or a bound file's digest.
#[derive(serde::Deserialize, serde::Serialize)]
#[serde(untagged)]
enum RoomArtifactTask {
    Task(String),
    Decision { id: Option<String>, ask: String },
}

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomArtifact {
    group: String,
    room_id: String,
    task: Option<RoomArtifactTask>,
    machine_id: String,
    anchor: String,
    path: String,
}

impl RoomArtifact {
    async fn verify(&self, machine: &crate::ssh::Machine) -> Result<String, SshError> {
        if matches!(self.task, Some(RoomArtifactTask::Decision { .. })) {
            return Err("决策参考资料仅支持在 Happiest 内预览。".into());
        }
        self.registration(machine).await.map(|(parent, _)| parent)
    }

    async fn registration(
        &self,
        machine: &crate::ssh::Machine,
    ) -> Result<(String, Option<String>), SshError> {
        let path = &self.path;
        if machine.relay().is_some()
            && path.contains("/attachments/")
            && path.contains("/happiest/tied/")
        {
            return Err("Room 附件仅支持本机和 SSH 机器。".into());
        }
        if !path.starts_with('/')
            || path.starts_with("//")
            || path.chars().any(char::is_control)
            || path.split('/').any(|part| part == "..")
            || path.len() > 4096
            || uuid::Uuid::parse_str(&self.room_id).is_err()
        {
            return Err("无效的交付物地址。".into());
        }
        // A summary, a phone-supplied path or an earlier round's T-1 is never proof of registration.
        let mut query = serde_json::json!({"roomId": self.room_id, "artifact": path});
        let mut decision = None;
        match &self.task {
            Some(RoomArtifactTask::Decision { id, ask }) => {
                query["ask"] = ask.as_str().into();
                query["task"] = serde_json::json!(id);
                decision = Some(ask.as_str());
            }
            Some(RoomArtifactTask::Task(id)) => query["task"] = id.as_str().into(),
            None => query["task"] = serde_json::Value::Null,
        }
        let verified = machine
            .tied_exchange(&self.group, "room_view", query)
            .await?;
        if decision != verified["ask"].as_str() {
            return Err("未能核对决策卡，请刷新 Room 后重试。".into());
        }
        if verified["registered"] != true {
            return Err("未能核对交付物，请刷新 Room 后重试。".into());
        }
        let parent = path
            .rsplit_once('/')
            .map(|(dir, _)| dir)
            .filter(|dir| !dir.is_empty())
            .unwrap_or("/");
        Ok((
            parent.to_owned(),
            verified["sha256"].as_str().map(str::to_owned),
        ))
    }

    async fn read(&self, machine: &crate::ssh::Machine) -> Result<Vec<u8>, SshError> {
        use sha2::{Digest, Sha256};
        let (parent, expected) = self.registration(machine).await?;
        let data = crate::remote_files::preview(machine, &self.path, Some(&parent)).await?;
        if let Some(expected) = expected {
            if format!("{:x}", Sha256::digest(&data)) != expected {
                return Err("绑定的文件已变化，请让成员重新发起确认。".into());
            }
        }
        Ok(data)
    }
}
