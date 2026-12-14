use std::time::Duration;

use serde::Serialize;
use tokio::sync::Mutex;

use super::{Agent, Machine, SshError};

const INSTALL_TIMEOUT: Duration = Duration::from_secs(240);
static LOCAL_PROVISIONING: Mutex<()> = Mutex::const_new(());

pub(super) const AGENT_PROBE: &str = r#"
for agent in claude codex agy; do
    if command -v "$agent" >/dev/null 2>&1; then printf 'happiest:agent %s\n' "$agent"; fi
done
if command -v python3 >/dev/null 2>&1; then printf 'happiest:python3\n'; fi
"#;

#[derive(Clone, Copy, Default, Serialize)]
pub struct AgentAvailability {
    pub claude: bool,
    pub codex: bool,
    pub antigravity: bool,
    /// Status hooks, Claude state probes and usage queries all run under python3.
    pub python: bool,
}

impl AgentAvailability {
    pub(super) fn from_probe(output: &str) -> Self {
        Self {
            claude: output.lines().any(|line| line == "happiest:agent claude"),
            codex: output.lines().any(|line| line == "happiest:agent codex"),
            antigravity: output.lines().any(|line| line == "happiest:agent agy"),
            python: output.lines().any(|line| line == "happiest:python3"),
        }
    }
}

#[derive(Serialize)]
pub struct ProvisionResult {
    pub agents: AgentAvailability,
    pub issues: Vec<String>,
}

fn install_command(agent: Agent) -> String {
    let (url, installer) = match agent {
        Agent::Claude => ("https://claude.ai/install.sh", "bash \"$installer\""),
        Agent::Codex => (
            "https://chatgpt.com/codex/install.sh",
            "CODEX_NON_INTERACTIVE=1 sh \"$installer\"",
        ),
        Agent::Antigravity => (
            "https://antigravity.google/cli/install.sh",
            "bash \"$installer\"",
        ),
    };
    let executable = agent.executable();
    format!(
        r#"
if command -v {executable} >/dev/null 2>&1; then exit 0; fi
command -v curl >/dev/null 2>&1 || {{ printf '%s\n' '缺少 curl。' >&2; exit 1; }}
work=$(mktemp -d) || exit 1
installer="$work/install.sh"
trap 'rm -f "$installer"; rmdir "$work"' EXIT
curl -fsSL --proto '=https' --proto-redir '=https' --connect-timeout 12 --max-time 60 {url} -o "$installer" || exit 1
{installer} || exit 1
command -v {executable} >/dev/null 2>&1 || {{ printf '%s\n' '安装完成后在 PATH 中找不到 {executable}。' >&2; exit 1; }}
"#
    )
}

pub async fn install_missing(
    machine: &Machine,
    only: Option<Agent>,
) -> Result<ProvisionResult, SshError> {
    machine.require_agent_machine()?;
    let lock = machine
        .0
        .as_ref()
        .map_or(&LOCAL_PROVISIONING, |remote| remote.provisioning.as_ref());
    let _installing = lock
        .try_lock()
        .map_err(|_| "此机器正在安装 CLI，请稍后重试。")?;
    let mut issues = Vec::new();
    let candidates = [
        (Agent::Codex, "Codex"),
        (Agent::Claude, "Claude Code"),
        (Agent::Antigravity, "Antigravity"),
    ];
    for (agent, name) in candidates
        .into_iter()
        .filter(|(agent, _)| only.is_none_or(|selected| *agent == selected))
    {
        if let Err(error) = machine
            .capture_with_limit(install_command(agent), INSTALL_TIMEOUT)
            .await
        {
            let SshError::Message { message } = error else {
                return Err(error);
            };
            issues.push(format!("{name} 安装失败：{message}"));
        }
    }
    let agents = AgentAvailability::from_probe(&machine.capture(AGENT_PROBE.to_owned()).await?);
    Ok(ProvisionResult { agents, issues })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn install_skips_agents_already_on_path() {
        let temporary = tempfile::tempdir().unwrap();
        for agent in [Agent::Claude, Agent::Codex, Agent::Antigravity] {
            let source = format!(
                "{}() {{ :; }}\n{}",
                agent.executable(),
                install_command(agent)
            );
            let status = std::process::Command::new("/bin/sh")
                .args(["-c", &source])
                .current_dir(temporary.path())
                .env("PATH", "")
                .status()
                .unwrap();
            assert!(status.success());
        }
    }
    #[cfg(unix)]
    #[test]
    fn installs_missing_agents_with_the_official_commands() {
        use std::os::unix::fs::PermissionsExt;
        let directory = tempfile::tempdir().unwrap();
        let curl = directory.path().join("curl");
        std::fs::write(
            &curl,
            r#"#!/bin/sh
set -eu
agent=
output=
while [ "$#" -gt 0 ]; do
    case "$1" in
        https://chatgpt.com/codex/install.sh) agent=codex ;;
        https://claude.ai/install.sh) agent=claude ;;
        https://antigravity.google/cli/install.sh) agent=agy ;;
        -o) shift; output="$1" ;;
    esac
    shift
done
test -n "$agent"
cat >"$output" <<INSTALL
#!/bin/sh
test "$agent" != codex || test "\$CODEX_NON_INTERACTIVE" = 1 || exit 1
printf '#!/bin/sh\nexit 0\n' >"\$FIXTURE_BIN/$agent"
chmod +x "\$FIXTURE_BIN/$agent"
INSTALL
"#,
        )
        .unwrap();
        std::fs::set_permissions(&curl, std::fs::Permissions::from_mode(0o700)).unwrap();
        let run = |source: &str| {
            std::process::Command::new("/bin/sh")
                .args(["-c", source])
                .env(
                    "PATH",
                    format!("{}:/usr/bin:/bin", directory.path().display()),
                )
                .env("FIXTURE_BIN", directory.path())
                .output()
                .unwrap()
        };
        for agent in [Agent::Codex, Agent::Claude, Agent::Antigravity] {
            let result = run(&install_command(agent));
            assert!(
                result.status.success(),
                "{}",
                String::from_utf8_lossy(&result.stderr)
            );
        }
        let probe = run(AGENT_PROBE);
        let agents = AgentAvailability::from_probe(&String::from_utf8_lossy(&probe.stdout));
        assert!(agents.claude && agents.codex && agents.antigravity);
    }
}
