use super::{ConnectionHandle, PrivateKeyWithHashAlg, SshError};
use russh::keys::{agent::client::AgentClient, HashAlg, PrivateKey, PublicKey};
use std::{
    io::Read,
    os::unix::fs::OpenOptionsExt,
    path::{Path, PathBuf},
    sync::Arc,
};
use tokio::net::UnixStream;
use zeroize::Zeroizing;

#[derive(Clone)]
pub(super) struct KeyLogin {
    identity: Option<PathBuf>,
    home: Option<PathBuf>,
    pub(super) agent_socket: Option<PathBuf>,
}

impl KeyLogin {
    pub(super) fn new(identity: Option<String>) -> Result<Self, SshError> {
        let home = std::env::var_os("HOME")
            .filter(|home| Path::new(home).is_absolute())
            .map(PathBuf::from);
        let identity = identity
            .filter(|path| !path.is_empty())
            .map(|path| {
                if path.len() > 4096 || path.chars().any(char::is_control) {
                    return Err(SshError::from("SSH 身份文件路径无效。"));
                }
                let path = if let Some(relative) = path.strip_prefix("~/") {
                    home.as_ref().ok_or("找不到本机用户目录。")?.join(relative)
                } else {
                    PathBuf::from(path)
                };
                if !path.is_absolute() {
                    return Err("请输入 SSH 身份文件的绝对路径或 ~/ 路径。".into());
                }
                Ok(path)
            })
            .transpose()?;
        Ok(Self {
            identity,
            home,
            agent_socket: std::env::var_os("SSH_AUTH_SOCK").map(PathBuf::from),
        })
    }

    async fn agent(&self) -> Option<AgentClient<UnixStream>> {
        if let Some(socket) = &self.agent_socket {
            if let Ok(agent) = AgentClient::connect_uds(socket).await {
                return Some(agent);
            }
        }
        #[cfg(target_os = "macos")]
        {
            let output = tokio::process::Command::new("/bin/launchctl")
                .args(["getenv", "SSH_AUTH_SOCK"])
                .output()
                .await
                .ok()?;
            let path = std::str::from_utf8(&output.stdout).ok()?.trim();
            if output.status.success() && Path::new(path).is_absolute() {
                return AgentClient::connect_uds(path).await.ok();
            }
        }
        None
    }

    fn files(&self) -> Vec<PathBuf> {
        if let Some(identity) = &self.identity {
            return vec![identity.clone()];
        }
        let defaults = ["id_ed25519", "id_ecdsa", "id_rsa"];
        self.home
            .iter()
            .flat_map(|home| defaults.map(|name| home.join(".ssh").join(name)))
            .collect()
    }

    pub(super) fn identity_file(&self) -> Option<String> {
        self.identity
            .as_ref()
            .and_then(|path| path.to_str())
            .map(str::to_owned)
    }

    pub(super) async fn installation_key() -> Result<(Self, String), SshError> {
        let mut login = Self::new(None)?;
        let candidates = login.files();
        for file in &candidates {
            let Some(contents) = read_identity(file) else {
                continue;
            };
            let Ok(key) = PrivateKey::from_openssh(contents.as_bytes()) else {
                continue;
            };
            if !key.is_encrypted() && file.to_str().is_some() {
                let public = public_line(key.public_key())?;
                login.identity = Some(file.clone());
                return Ok((login, public));
            }
        }
        if let Some(mut agent) = login.agent().await {
            if let Ok(identities) = agent.request_identities().await {
                for identity in identities {
                    if let russh::keys::agent::AgentIdentity::PublicKey { key, .. } = identity {
                        return Ok((login, public_line(&key)?));
                    }
                }
            }
        }
        Err("本机没有可用的 SSH 公钥。可将本机密钥载入 SSH agent 后重试。".into())
    }

    pub(super) async fn authenticate(
        &self,
        handle: &mut ConnectionHandle,
        user: &str,
    ) -> Result<bool, russh::Error> {
        let files = self.files();
        let algorithm = handle.best_supported_rsa_hash().await?.flatten();
        if self.identity.is_some() && Self::try_files(handle, user, algorithm, &files).await? {
            return Ok(true);
        }
        let filter = if let Some(path) = &self.identity {
            let mut public_path = path.as_os_str().to_owned();
            public_path.push(".pub");
            read_identity(path)
                .and_then(|text| {
                    PublicKey::from_openssh(&text).ok().or_else(|| {
                        PrivateKey::from_openssh(text.as_bytes())
                            .ok()
                            .map(|key| key.public_key().clone())
                    })
                })
                .or_else(|| {
                    read_identity(Path::new(&public_path))
                        .and_then(|text| PublicKey::from_openssh(&text).ok())
                })
        } else {
            None
        };
        if self.identity.is_none() || filter.is_some() {
            if let Some(mut agent) = self.agent().await {
                if let Some(binding) = handle.agent_session_binding() {
                    let _ = agent.bind_session(binding, false).await;
                }
                for identity in agent
                    .request_identities()
                    .await
                    .unwrap_or_default()
                    .into_iter()
                    .take(32)
                {
                    let key = identity.public_key();
                    if filter
                        .as_ref()
                        .is_some_and(|expected| expected.key_data() != key.key_data())
                    {
                        continue;
                    }
                    let algorithm = match key.algorithm() {
                        russh::keys::Algorithm::Rsa { .. } => algorithm,
                        _ => None,
                    };
                    let response = match identity {
                        russh::keys::agent::AgentIdentity::PublicKey { key, .. } => {
                            handle
                                .authenticate_publickey_with(user, key, algorithm, &mut agent)
                                .await
                        }
                        russh::keys::agent::AgentIdentity::Certificate { certificate, .. } => {
                            handle
                                .authenticate_certificate_with(
                                    user,
                                    certificate,
                                    algorithm,
                                    &mut agent,
                                )
                                .await
                        }
                    };
                    if response.is_ok_and(|reply| reply.success()) {
                        return Ok(true);
                    }
                }
            }
        }
        if self.identity.is_some() {
            return Ok(false);
        }
        Self::try_files(handle, user, algorithm, &files).await
    }

    async fn try_files(
        handle: &mut ConnectionHandle,
        user: &str,
        algorithm: Option<HashAlg>,
        files: &[PathBuf],
    ) -> Result<bool, russh::Error> {
        for path in files {
            let Some(text) = read_identity(path) else {
                continue;
            };
            let Ok(key) = PrivateKey::from_openssh(text.as_bytes()) else {
                continue;
            };
            if !key.is_encrypted()
                && handle
                    .authenticate_publickey(
                        user,
                        PrivateKeyWithHashAlg::new(Arc::new(key), algorithm),
                    )
                    .await?
                    .success()
            {
                return Ok(true);
            }
        }
        Ok(false)
    }
}

fn public_line(key: &PublicKey) -> Result<String, SshError> {
    let line = key.to_openssh().map_err(|_| "无法读取本机 SSH 公钥。")?;
    let mut fields = line.split_whitespace();
    let kind = fields.next().ok_or("无法读取本机 SSH 公钥。")?;
    let data = fields.next().ok_or("无法读取本机 SSH 公钥。")?;
    Ok(format!("{kind} {data}"))
}

fn read_identity(path: &Path) -> Option<Zeroizing<String>> {
    const LIMIT: u64 = 1024 * 1024;
    let file = std::fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NONBLOCK)
        .open(path)
        .ok()?;
    if !file.metadata().ok()?.is_file() {
        return None;
    }
    let mut text = Zeroizing::new(String::new());
    let count = file.take(LIMIT + 1).read_to_string(&mut text).ok()?;
    (count as u64 <= LIMIT).then_some(text)
}
