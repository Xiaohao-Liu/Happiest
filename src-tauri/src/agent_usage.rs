use serde::{Deserialize, Serialize};

use crate::ssh::{Agent, Machine, SshError};

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    codex: CodexUsage,
    claude: ClaudeUsage,
    antigravity: AntigravityUsage,
    antigravity_installed: bool,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct AntigravityUsage {
    state: String,
    windows: Vec<QuotaWindow>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    groups: Vec<AntigravityQuotaGroup>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct AntigravityQuotaGroup {
    name: String,
    windows: Vec<QuotaWindow>,
}

#[derive(Deserialize, Serialize)]
struct CodexUsage {
    state: String,
    windows: Vec<QuotaWindow>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    credits: Option<Credits>,
    #[serde(default, rename = "monthlyCreditLimit", skip_serializing_if = "Option::is_none")]
    monthly_credit_limit: Option<MonthlyCreditLimit>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Credits {
    has_credits: bool,
    unlimited: bool,
    balance: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct MonthlyCreditLimit {
    used: f64,
    limit: f64,
    remaining_percent: f64,
    resets_at: Option<u64>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct QuotaWindow {
    used_percent: f64,
    minutes: Option<u64>,
    resets_at: Option<u64>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ClaudeUsage {
    state: String,
    input_tokens: u64,
    output_tokens: u64,
    cache_tokens: u64,
    partial: bool,
    quota: Option<ClaudeQuota>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ClaudeQuota {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    credit_used_percent: Option<f64>,
    source: String,
    observed_at: u64,
    windows: Vec<QuotaWindow>,
}

pub async fn read(
    machine: &Machine,
    refresh_claude: bool,
    quota_agents: Option<&[Agent]>,
    quota_only: bool,
) -> Result<Usage, SshError> {
    let script = include_str!("agent_usage.py");
    let mut args = String::new();
    if refresh_claude {
        args.push_str(" --refresh-claude");
    }
    if quota_only {
        args.push_str(" --quota-only");
    }
    if let Some(agents) = quota_agents {
        args.push_str(" --select-quota");
        if agents.contains(&Agent::Claude) {
            args.push_str(" --claude-quota");
        }
        if agents.contains(&Agent::Codex) {
            args.push_str(" --codex-quota");
        }
        if agents.contains(&Agent::Antigravity) {
            args.push_str(" --antigravity-quota");
        }
    }
    let result = machine
        .capture(format!(
            "python3 -{args} <<'HAPPIEST_USAGE'\n{script}\nHAPPIEST_USAGE"
        ))
        .await?;
    serde_json::from_str(&result).map_err(|_| "无法读取 Agent 用量。".into())
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::os::unix::fs::PermissionsExt;
    use std::process::{Command, Stdio};
    use std::io::Write;

    use super::*;

    fn run_usage_script(fake_agy: Option<&str>, extra_args: &[&str]) -> Usage {
        let dir = tempfile::tempdir().unwrap();
        let bin = dir.path().join("bin");
        fs::create_dir_all(&bin).unwrap();
        if let Some(script) = fake_agy {
            let agy = bin.join("agy");
            fs::write(&agy, script).unwrap();
            fs::set_permissions(&agy, fs::Permissions::from_mode(0o755)).unwrap();
        }
        let python = ["python3", "/usr/bin/python3", "/opt/homebrew/bin/python3"]
            .into_iter()
            .find(|candidate| Command::new(candidate).arg("--version").output().is_ok())
            .expect("python3 required for test");
        let path_env = format!("{}:/usr/bin:/bin", bin.display());
        let mut child = Command::new(python)
            .arg("-")
            .args(extra_args)
            .env("PATH", path_env)
            .env("HOME", dir.path())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        child
            .stdin
            .take()
            .unwrap()
            .write_all(include_str!("agent_usage.py").as_bytes())
            .unwrap();
        let output = child.wait_with_output().unwrap();
        assert!(
            output.status.success(),
            "stderr: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        serde_json::from_slice(&output.stdout).unwrap()
    }

    #[test]
    fn parses_antigravity_usage_groups_and_epoch_reset() {
        let fake_agy = r#"#!/bin/sh
if [ "$1" = "--log-file" ]; then shift 2; fi
if [ "$1" = "usage" ] && [ "$2" = "--json" ]; then
  cat <<'JSON'
{"conversation_id":"","status":"SUCCESS","command":{"name":"usage","data":{"groups":[{"name":"Gemini Models","buckets":[{"id":"gemini-weekly","name":"Weekly Limit Remaining","window":"weekly","remaining_fraction":0.95,"reset_time":"2099-01-08T00:00:00Z"},{"id":"gemini-5h","name":"Five Hour Limit Remaining","window":"5h","remaining_fraction":0.8,"reset_time":"2099-01-01T05:00:00Z"}]},{"name":"Claude and GPT models","buckets":[{"id":"3p-weekly","name":"Weekly Limit Remaining","window":"weekly","remaining_fraction":1,"reset_time":"1970-01-01T00:00:00Z"},{"id":"3p-5h","name":"Five Hour Limit Remaining","window":"5h","remaining_fraction":1,"reset_time":"1970-01-01T00:00:00Z"}]}]}}}
JSON
  exit 0
fi
exit 1
"#;
        let usage = run_usage_script(
            Some(fake_agy),
            &["--quota-only", "--select-quota", "--antigravity-quota"],
        );
        assert!(usage.antigravity_installed);
        assert_eq!(usage.antigravity.state, "available");
        assert_eq!(usage.antigravity.groups.len(), 2);
        assert_eq!(usage.antigravity.groups[0].name, "Gemini Models");
        assert_eq!(usage.antigravity.groups[1].name, "Claude and GPT models");
        assert_eq!(usage.antigravity.groups[1].windows[0].resets_at, None);
        assert_eq!(usage.antigravity.windows.len(), 2);
        assert_eq!(usage.antigravity.windows[0].minutes, Some(300));
        assert!((usage.antigravity.windows[0].used_percent - 20.0).abs() < 1e-6);
        assert!(usage.antigravity.windows[0].resets_at.is_some());
        assert_eq!(usage.antigravity.windows[1].minutes, Some(10080));
        assert!((usage.antigravity.windows[1].used_percent - 5.0).abs() < 1e-6);
    }

    #[test]
    fn falls_back_to_print_usage_and_tsv_on_older_agy() {
        let fake_agy = r#"#!/bin/sh
if [ "$1" = "--log-file" ]; then shift 2; fi
if [ "$1" = "usage" ]; then
  exit 2
fi
if [ "$1" = "--print" ] && [ "$2" = "/usage" ]; then
  printf '%s\n' '{"status":"SUCCESS","response":"Gemini Models\tFive Hour Limit Remaining\t75%\t2099-01-01T05:00:00Z\nGemini Models\tWeekly Limit Remaining\t90%\t1970-01-01T00:00:00Z\n"}'
  exit 0
fi
exit 1
"#;
        let usage = run_usage_script(
            Some(fake_agy),
            &["--quota-only", "--select-quota", "--antigravity-quota"],
        );
        assert_eq!(usage.antigravity.state, "available");
        assert_eq!(usage.antigravity.windows.len(), 2);
        assert_eq!(usage.antigravity.windows[0].minutes, Some(300));
        assert!((usage.antigravity.windows[0].used_percent - 25.0).abs() < 1e-6);
        assert_eq!(usage.antigravity.windows[1].minutes, Some(10080));
        assert!((usage.antigravity.windows[1].used_percent - 10.0).abs() < 1e-6);
        assert_eq!(usage.antigravity.windows[1].resets_at, None);
    }

    #[test]
    fn reports_missing_when_agy_absent() {
        let usage = run_usage_script(
            None,
            &["--quota-only", "--select-quota", "--antigravity-quota"],
        );
        assert!(!usage.antigravity_installed);
        assert_eq!(usage.antigravity.state, "missing");
        assert!(usage.antigravity.windows.is_empty());
    }
}
