use std::{
    collections::BTreeSet,
    path::{Path, PathBuf},
    process::Stdio,
};

use serde::Serialize;
use tokio::{
    io::{self, DuplexStream},
    process::Command,
    time::timeout,
};

use super::{SshError, SSH_TIMEOUT};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SshAlias {
    alias: String,
    host: String,
    port: u16,
    username: String,
    proxy_jump: Option<String>,
}

fn host_alias(value: &str) -> bool {
    !value.is_empty()
        && !value.starts_with('-')
        && value.len() <= 253
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || ".-_@:+[]%".contains(c))
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from)
}

fn config_words(line: &str) -> Vec<String> {
    let mut words = Vec::new();
    let mut token = String::new();
    let mut quote = None;
    let mut escaped = false;
    for ch in line.chars() {
        if escaped {
            token.push(ch);
            escaped = false;
        } else if ch == '\\' {
            escaped = true;
        } else if quote == Some(ch) {
            quote = None;
        } else if quote.is_some() {
            token.push(ch);
        } else if matches!(ch, '"' | '\'') {
            quote = Some(ch);
        } else if ch == '#' {
            break;
        } else if ch.is_whitespace() || (ch == '=' && words.is_empty()) {
            if !token.is_empty() {
                words.push(std::mem::take(&mut token));
            }
        } else {
            token.push(ch);
        }
    }
    if !token.is_empty() {
        words.push(token);
    }
    words
}

fn collect_config(
    config: &Path,
    user_ssh: &Path,
    seen: &mut BTreeSet<PathBuf>,
    aliases: &mut BTreeSet<String>,
) {
    if seen.len() >= 64 || aliases.len() >= 128 {
        return;
    }
    let Ok(path) = config.canonicalize() else {
        return;
    };
    if !seen.insert(path.clone()) {
        return;
    }
    let Ok(meta) = path.metadata() else { return };
    if !meta.is_file() || meta.len() > 1024 * 1024 {
        return;
    }
    let Ok(source) = std::fs::read_to_string(path) else {
        return;
    };
    for line in source.lines() {
        let words = config_words(line);
        let Some((directive, args)) = words.split_first() else {
            continue;
        };
        if directive.eq_ignore_ascii_case("Host") {
            aliases.extend(
                args.iter()
                    .filter(|host| host_alias(host))
                    .take(128 - aliases.len())
                    .cloned(),
            );
        }
        if directive.eq_ignore_ascii_case("Include") {
            for pattern in args {
                let path = if let Some(tail) = pattern.strip_prefix("~/") {
                    home_dir().unwrap_or_default().join(tail)
                } else {
                    user_ssh.join(pattern)
                };
                if let Some(matches) = path.to_str().and_then(|pattern| glob::glob(pattern).ok()) {
                    for matched in matches.flatten().take(64) {
                        collect_config(&matched, user_ssh, seen, aliases);
                    }
                }
            }
        }
    }
}

pub async fn aliases() -> Vec<SshAlias> {
    let Some(home) = home_dir() else {
        return Vec::new();
    };
    let paths = tokio::task::spawn_blocking(move || {
        let folder = home.join(".ssh");
        let mut aliases = BTreeSet::new();
        collect_config(
            &folder.join("config"),
            &folder,
            &mut BTreeSet::new(),
            &mut aliases,
        );
        aliases
    })
    .await
    .unwrap_or_default();
    use futures_util::{stream, StreamExt};
    let mut result = stream::iter(paths)
        .map(|alias| async move {
            let output = timeout(
                SSH_TIMEOUT,
                Command::new("/usr/bin/ssh")
                    .kill_on_drop(true)
                    .args(["-G", "--", &alias])
                    .output(),
            )
            .await
            .ok()?
            .ok()?;
            if !output.status.success() {
                return None;
            }
            let report = std::str::from_utf8(&output.stdout).ok()?;
            let field = |name| {
                report.lines().find_map(|line| {
                    let (key, value) = line.split_once(' ')?;
                    (key == name).then_some(value)
                })
            };
            Some(SshAlias {
                host: field("hostname")?.to_owned(),
                port: field("port")?.parse().ok()?,
                username: field("user")?.to_owned(),
                proxy_jump: field("proxyjump")
                    .filter(|value| *value != "none" && valid_proxy_jump(value))
                    .map(str::to_owned),
                alias,
            })
        })
        .buffer_unordered(6)
        .filter_map(std::future::ready)
        .collect::<Vec<_>>()
        .await;
    result.sort_by(|a, b| a.alias.cmp(&b.alias));
    result
}

fn valid_proxy_jump(value: &str) -> bool {
    !value.is_empty()
        && value.len() < 512
        && !value.starts_with('-')
        && value.split(',').all(host_alias)
}

pub async fn proxy_stream(
    proxy_jump: &str,
    host: &str,
    port: u16,
) -> Result<DuplexStream, SshError> {
    if !valid_proxy_jump(proxy_jump) || !host_alias(host) {
        return Err("SSH 跳板配置无效。".into());
    }
    let (chain, last) = proxy_jump
        .rsplit_once(',')
        .map_or((None, proxy_jump), |(chain, last)| (Some(chain), last));
    // Pass the last jump as an OpenSSH destination; ssh accepts port separately.
    let (target, jump_port) =
        if last.ends_with(']') || (!last.contains('[') && last.matches(':').count() > 1) {
            (last, None)
        } else {
            last.rsplit_once(':')
                .map_or((last, None), |(target, port)| {
                    (target, port.parse::<u16>().ok())
                })
        };
    let mut command = Command::new("/usr/bin/ssh");
    command.args([
        "-T",
        "-o",
        "BatchMode=yes",
        "-o",
        "StrictHostKeyChecking=yes",
        "-o",
        "ConnectTimeout=8",
    ]);
    if let Some(chain) = chain {
        command.args(["-J", chain]);
    }
    if let Some(port) = jump_port {
        command.args(["-p", &port.to_string()]);
    }
    let destination = format!("[{host}]:{port}");
    let mut child = command
        .args(["-W", &destination, "--", target])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|error| format!("无法启动 SSH 跳板：{error}"))?;
    let mut writer = child.stdin.take().ok_or("SSH 跳板的输入不可用。")?;
    let mut reader = child.stdout.take().ok_or("SSH 跳板的输出不可用。")?;
    let (client, bridge) = io::duplex(64 * 1024);
    tokio::spawn(async move {
        let (mut from_client, mut to_client) = io::split(bridge);
        tokio::select! {
            _ = io::copy(&mut from_client, &mut writer) => {},
            _ = io::copy(&mut reader, &mut to_client) => {},
        }
        let _ = child.kill().await;
    });
    Ok(client)
}

#[derive(Default)]
pub struct KnownKeys {
    entries: Vec<(bool, String, String)>,
}

impl KnownKeys {
    pub async fn lookup(host: &str, port: u16) -> Result<Self, SshError> {
        let Some(home) = home_dir() else {
            return Ok(Self::default());
        };
        let address = if port == 22 {
            host.to_owned()
        } else {
            format!("[{host}]:{port}")
        };
        let mut keys = Self::default();
        for name in ["known_hosts", "known_hosts2"] {
            let path = home.join(".ssh").join(name);
            if !path.is_file() {
                continue;
            }
            let found = timeout(
                SSH_TIMEOUT,
                Command::new("/usr/bin/ssh-keygen")
                    .kill_on_drop(true)
                    .args(["-F", &address, "-f"])
                    .arg(path)
                    .output(),
            )
            .await
            .map_err(|_| "读取 SSH known_hosts 超时。")?
            .map_err(|_| "无法读取 SSH known_hosts。")?;
            if !found.status.success()
                && (found.status.code() != Some(1) || !found.stderr.is_empty())
            {
                return Err("无法解析 SSH known_hosts，请先核实本机文件。".into());
            }
            keys.add(&String::from_utf8_lossy(&found.stdout));
        }
        Ok(keys)
    }

    fn add(&mut self, source: &str) {
        for line in source.lines().filter(|line| !line.starts_with('#')) {
            let mut fields = line.split_whitespace();
            let Some(first) = fields.next() else { continue };
            let revoked = first == "@revoked";
            if first.starts_with('@') && (!revoked || fields.next().is_none()) {
                continue;
            }
            if let (Some(kind), Some(bytes)) = (fields.next(), fields.next()) {
                self.entries
                    .push((revoked, kind.to_owned(), bytes.to_owned()));
            }
        }
    }

    pub fn accepts(&self, key: &str) -> Result<bool, &'static str> {
        let mut fields = key.split_whitespace();
        let Some(kind) = fields.next() else {
            return Ok(false);
        };
        let Some(bytes) = fields.next() else {
            return Ok(false);
        };
        let is_key = |entry: &&(bool, String, String)| entry.1 == kind && entry.2 == bytes;
        if self
            .entries
            .iter()
            .filter(|entry| entry.0)
            .any(|entry| is_key(&entry))
        {
            return Err("SSH 主机密钥已被 known_hosts 吊销。请联系机器管理员核对指纹。");
        }
        let pins = self.entries.iter().filter(|entry| !entry.0);
        if pins.clone().count() == 0 {
            return Ok(false);
        }
        if pins.into_iter().any(|entry| is_key(&entry)) {
            return Ok(true);
        }
        Err("SSH 主机密钥与本机 known_hosts 的记录不一致。请核实机器指纹和密钥类型后再更新记录。")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn config_include_resolves_relative_paths_and_skips_wildcards() {
        let folder = tempfile::tempdir().unwrap();
        std::fs::create_dir(folder.path().join("hosts")).unwrap();
        std::fs::write(
            folder.path().join("config"),
            "Include hosts/*.conf\nHost=prod *.test !retired\n",
        )
        .unwrap();
        std::fs::write(
            folder.path().join("hosts/other.conf"),
            "Host stage\nInclude config\n",
        )
        .unwrap();
        let mut aliases = BTreeSet::new();
        collect_config(
            &folder.path().join("config"),
            folder.path(),
            &mut BTreeSet::new(),
            &mut aliases,
        );
        assert_eq!(aliases.into_iter().collect::<Vec<_>>(), ["prod", "stage"]);
    }

    #[test]
    fn known_hosts_refuses_changed_types_and_prefer_revocation_over_a_match() {
        let mut known = KnownKeys::default();
        known.add("dev ssh-ed25519 stored\n");
        assert_eq!(known.accepts("ssh-ed25519 stored"), Ok(true));
        assert!(known.accepts("ssh-rsa other").is_err());
        known.add("@revoked dev ssh-ed25519 stored\n");
        assert!(known
            .accepts("ssh-ed25519 stored")
            .unwrap_err()
            .contains("吊销"));
    }
}
