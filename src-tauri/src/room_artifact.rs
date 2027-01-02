#[derive(serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomArtifact {
    group: String,
    room_id: String,
    task: Option<String>,
    machine_id: String,
    anchor: String,
    path: String,
}

impl RoomArtifact {
    async fn verify(&self, machine: &crate::ssh::Machine) -> Result<String, SshError> {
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
        let verified = machine
            .tied_exchange(
                &self.group,
                "room_view",
                serde_json::json!({
                    "roomId": self.room_id, "task": self.task, "artifact": path,
                }),
            )
            .await?;
        if verified["registered"] != true {
            return Err("未能核对交付物，请刷新 Room 后重试。".into());
        }
        let parent = path
            .rsplit_once('/')
            .map(|(dir, _)| dir)
            .filter(|dir| !dir.is_empty())
            .unwrap_or("/");
        Ok(parent.to_owned())
    }

    async fn read(&self, machine: &crate::ssh::Machine) -> Result<Vec<u8>, SshError> {
        let parent = self.verify(machine).await?;
        crate::remote_files::preview(machine, &self.path, Some(&parent)).await
    }
}
