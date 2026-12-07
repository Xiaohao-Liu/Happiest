use std::{collections::HashMap, sync::Mutex, time::Duration};

use russh::client::KeyboardInteractiveAuthResponse;
use serde::Serialize;
use tauri::ipc::Channel;
use tokio::{sync::oneshot, time::timeout};
use uuid::Uuid;
use zeroize::Zeroizing;

use super::{ConnectionHandle, SshError, SSH_TIMEOUT};

#[derive(Clone, Serialize)]
pub struct Prompt {
    text: String,
    echo: bool,
}

#[derive(Clone, Serialize)]
pub struct Challenge {
    id: String,
    name: String,
    instructions: String,
    prompts: Vec<Prompt>,
}

type Answer = Option<Vec<String>>;
type Pending = (usize, oneshot::Sender<Answer>);

#[derive(Default)]
pub struct Challenges(Mutex<HashMap<String, Pending>>);

struct ChallengeGuard<'a>(&'a Challenges, String);
impl Drop for ChallengeGuard<'_> {
    fn drop(&mut self) {
        self.0 .0.lock().unwrap().remove(&self.1);
    }
}

impl Challenges {
    pub fn respond(&self, id: &str, mut answers: Answer) -> Result<(), SshError> {
        let Some((count, send)) = self.0.lock().unwrap().remove(id) else {
            return Err("SSH 验证已结束，请重新连接。".into());
        };
        if let Some(values) = &mut answers {
            if values.len() != count || values.iter().any(|value| value.len() > 4096) {
                return Err("SSH 验证输入无效，请重新连接。".into());
            }
        }
        send.send(answers)
            .map_err(|_| "SSH 验证已结束，请重新连接。".into())
    }

    async fn prompt(
        &self,
        channel: &Channel<Challenge>,
        name: String,
        instructions: String,
        prompts: Vec<russh::client::Prompt>,
    ) -> Result<Vec<String>, SshError> {
        if prompts.is_empty() {
            return Ok(Vec::new());
        }
        if prompts.len() > 16 {
            return Err("SSH 验证请求包含过多问题。".into());
        }
        let id = Uuid::new_v4().to_string();
        let (send, recv) = oneshot::channel();
        self.0
            .lock()
            .unwrap()
            .insert(id.clone(), (prompts.len(), send));
        let _guard = ChallengeGuard(self, id.clone());
        channel
            .send(Challenge {
                id,
                name: name.chars().take(300).collect(),
                instructions: instructions.chars().take(1200).collect(),
                prompts: prompts
                    .into_iter()
                    .map(|item| Prompt {
                        text: item.prompt.chars().take(500).collect(),
                        echo: item.echo,
                    })
                    .collect(),
            })
            .map_err(|_| "无法显示 SSH 验证请求。")?;
        timeout(Duration::from_secs(90), recv)
            .await
            .map_err(|_| "SSH 验证超时。")?
            .ok()
            .flatten()
            .ok_or_else(|| "SSH 验证已取消。".into())
    }

    pub async fn authenticate(
        &self,
        handle: &mut ConnectionHandle,
        username: &str,
        channel: &Channel<Challenge>,
    ) -> Result<bool, SshError> {
        let mut response = timeout(
            SSH_TIMEOUT,
            handle.authenticate_keyboard_interactive_start(username, None),
        )
        .await
        .map_err(|_| "SSH 验证超时。")?
        .map_err(|error| format!("SSH 验证失败：{error}"))?;
        for _ in 0..16 {
            match response {
                KeyboardInteractiveAuthResponse::Success => return Ok(true),
                KeyboardInteractiveAuthResponse::Failure { .. } => return Ok(false),
                KeyboardInteractiveAuthResponse::InfoRequest {
                    name,
                    instructions,
                    prompts,
                } => {
                    let mut answers =
                        Zeroizing::new(self.prompt(channel, name, instructions, prompts).await?);
                    response = timeout(
                        SSH_TIMEOUT,
                        handle.authenticate_keyboard_interactive_respond(std::mem::take(
                            &mut *answers,
                        )),
                    )
                    .await
                    .map_err(|_| "SSH 验证超时。")?
                    .map_err(|error| format!("SSH 验证失败：{error}"))?;
                }
            }
        }
        Err("SSH 验证轮次过多。".into())
    }
}
