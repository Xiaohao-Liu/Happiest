#[cfg(desktop)]
mod experiments;
pub(crate) mod agent_activity;
mod archives;
mod coord_approval;
pub(crate) mod coord_archive;
mod git_tools;
pub mod agent_settings;
mod agy_input;
pub(crate) use agy_input::Paste;
pub mod history;
mod local;
mod key_login;
mod todos;
mod tmux_fields;
pub mod interactive_auth;
#[cfg(any(happiest_server, target_os = "macos"))]
pub mod config;
pub mod provision;
pub use agent_activity::CodexModel;

use std::collections::HashMap;
use std::sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex};
use std::time::Duration;

#[cfg(not(happiest_server))]

use crate::lan::{protocol::MacTerminalCommand, terminal::PairedTerminal};
use futures_util::{stream, StreamExt};
use russh::keys::{
    decode_secret_key, HashAlg, PrivateKey, PrivateKeyWithHashAlg, PublicKeyOrCertificate,
};
use russh::{client, ChannelMsg};
use serde::{Deserialize, Serialize};
use tokio::time::timeout;
use uuid::Uuid;
use zeroize::Zeroizing;

// Non-interactive SSH skips ~/.zshrc and friends, so CLIs installed through nvm, fnm, volta or bun
// stay invisible. Capture the login shell's PATH once every ten minutes, giving up after four seconds.
const REMOTE_PATH: &str = "export PATH=\"/opt/homebrew/bin:/usr/local/bin:/opt/local/bin:$HOME/.local/bin:$HOME/.bun/bin:$HOME/.volta/bin:$HOME/.npm-global/bin:$HOME/.cargo/bin:$PATH\"; \
_happiest_lp=\"$HOME/.cache/happiest/login-path\"; \
if [ ! -f \"$_happiest_lp\" ] || [ -n \"$(find \"$_happiest_lp\" -mmin +10 2>/dev/null)\" ]; then \
mkdir -p \"${_happiest_lp%/*}\" 2>/dev/null; _happiest_sh=\"${SHELL:-}\"; \
[ -n \"$_happiest_sh\" ] || _happiest_sh=$(dscl . -read \"/Users/$(id -un)\" UserShell 2>/dev/null | awk '{print $2}'); \
[ -n \"$_happiest_sh\" ] || _happiest_sh=$(awk -F: -v u=\"$(id -un)\" '$1==u{print $7}' /etc/passwd 2>/dev/null); \
[ -x \"$_happiest_sh\" ] || _happiest_sh=/bin/sh; \
\"$_happiest_sh\" -lic 'printf \"\\n__happiest_path=%s\\n\" \"$PATH\"' </dev/null >\"$_happiest_lp.$$\" 2>/dev/null & _happiest_pid=$!; \
_happiest_i=0; while kill -0 $_happiest_pid 2>/dev/null && [ $_happiest_i -lt 40 ]; do sleep 0.1; _happiest_i=$((_happiest_i+1)); done; \
kill $_happiest_pid 2>/dev/null; sed -n 's/^__happiest_path=//p' \"$_happiest_lp.$$\" 2>/dev/null | tail -n 1 >\"$_happiest_lp\"; \
rm -f \"$_happiest_lp.$$\"; unset _happiest_sh _happiest_pid _happiest_i; fi; \
[ -s \"$_happiest_lp\" ] && PATH=\"$PATH:$(cat \"$_happiest_lp\")\"; unset _happiest_lp; \
_happiest_locale=\"${LC_ALL:-${LC_CTYPE:-${LANG:-}}}\"; _happiest_locales=$(LC_ALL=C locale -a 2>/dev/null); \
case \"$_happiest_locale\" in *[Uu][Tt][Ff]-8|*[Uu][Tt][Ff]8) \
printf '%s\\n' \"$_happiest_locales\" | grep -Fixq \"$_happiest_locale\" || _happiest_locale= ;; *) _happiest_locale= ;; esac; \
if [ -z \"$_happiest_locale\" ]; then \
unset LC_ALL; \
for _happiest_loc in en_US.UTF-8 C.UTF-8 UTF-8 zh_CN.UTF-8 en_US.utf8 C.utf8; do \
if printf '%s\\n' \"$_happiest_locales\" | grep -Fixq \"$_happiest_loc\"; then _happiest_locale=\"$_happiest_loc\"; break; fi; \
done; \
[ -n \"$_happiest_locale\" ] || _happiest_locale=$(printf '%s\\n' \"$_happiest_locales\" | grep -iE '(^|[._])utf-?8(@.*)?$' | head -n 1); \
fi; export LANG=\"${_happiest_locale:-C}\" LC_CTYPE=\"${_happiest_locale:-C}\"; unset _happiest_loc _happiest_locale _happiest_locales; ";
const TMUX_CLIENT: &str = include_str!("ssh/tmux-client.sh");
const TMUX: &str = r#""${HAPPIEST_TMUX:-tmux}" -u -L happiest-prototype -f /dev/null"#;
fn prepare_command(command: &str) -> String {
    let select = if command.contains("happiest-prototype") || command.contains("HAPPIEST_TMUX") {
        TMUX_CLIENT
    } else {
        ""
    };
    format!("{REMOTE_PATH}{select}{command}")
}

const KEY_LOGIN_REJECTED: &str = "SSH 免密登录被拒绝。请检查本机 SSH agent、身份文件和机器的公钥授权。";
const SSH_TIMEOUT: Duration = Duration::from_secs(12);

const TMUX_PROBE: &str = r#"
if ! command -v tmux >/dev/null 2>&1; then
    if [ "$(uname -s)" = Darwin ]; then
        manager=brew
        if ! command -v brew >/dev/null 2>&1 && command -v port >/dev/null 2>&1; then
            manager=port
        fi
    else
        manager=unknown
        for candidate in apt-get dnf yum pacman zypper apk; do
            if command -v "$candidate" >/dev/null 2>&1; then
                manager=$candidate
                break
            fi
        done
    fi
    printf 'happiest:tmux-missing %s %s\n' "$manager" "$(id -u)"
    exit 0
fi
"#;

#[derive(Deserialize, Serialize)]
#[serde(
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    tag = "method"
)]
pub enum Login {
    Interactive,
    Keyless { identity_file: Option<String> },
    Password {
        password: String,
    },
    Key {
        private_key: String,
        passphrase: String,
    },
}

#[derive(Clone)]
enum Credential {
    Interactive,
    Keyless(key_login::KeyLogin),
    Password(Zeroizing<String>),
    Key(Arc<PrivateKey>),
}

#[derive(Clone)]
pub struct Machine(Option<RemoteMachine>);

#[derive(Clone)]
struct RemoteMachine {
    daemon: Option<Arc<crate::very_happy::MachineRelay>>,
    host: String,
    port: u16,
    username: String,
    credential: Credential,
    fingerprint: Option<String>,
    proxy_jump: Option<String>,
    gateway: Option<Box<Machine>>,
    group_member: Arc<AtomicBool>,
    connection: Arc<tokio::sync::Mutex<Option<Arc<ConnectionHandle>>>>,
    /// The SFTP session listings and previews share while `connection` lives (T-10).
    files: Arc<tokio::sync::Mutex<Option<(Arc<ConnectionHandle>, Arc<russh_sftp::client::SftpSession>)>>>,
    provisioning: Arc<tokio::sync::Mutex<()>>,
}

enum Execution {
    Ssh(Arc<ConnectionHandle>),
    Daemon(Arc<crate::very_happy::Daemon>),
}

pub(crate) type ConnectionHandle = client::Handle<HostVerifier>;

/// How many SFTP reads stay in flight (T-10). russh-sftp's default, sixteen 256 KiB reads with ten seconds per
/// reply, times out on links under about 3 Mbit/s and parks megabytes of file data in front of terminal echo on
/// the same connection. Beyond a LAN (40 ms or more to open a channel) reads are 128 KiB: three in flight for
/// listings and previews (about 1.3 MB/s at 300 ms), eight for downloads. Every reply may take two minutes.
pub(crate) fn sftp_config(interactive: bool, round_trip: Duration) -> russh_sftp::client::Config {
    let defaults = russh_sftp::client::Config::default();
    let lan = round_trip < Duration::from_millis(40);
    russh_sftp::client::Config {
        max_packet_len: if lan { defaults.max_packet_len } else { 128 * 1024 + 13 },
        max_concurrent_reads: match (lan, interactive) { (true, _) => defaults.max_concurrent_reads, (false, true) => 3, (false, false) => 8 },
        request_timeout_secs: 120,
        ..defaults
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum SshError {
    Message { message: String },
    SyncUnavailable { message: String },
    HostKey { fingerprint: String, changed: bool },
}

impl From<String> for SshError {
    fn from(message: String) -> Self {
        Self::Message { message }
    }
}

impl From<&str> for SshError {
    fn from(message: &str) -> Self {
        message.to_owned().into()
    }
}

pub(crate) struct HostVerifier {
    expected: Option<String>,
    observed: Arc<Mutex<Option<String>>>,
    #[cfg(any(happiest_server, target_os = "macos"))]
    known_keys: Option<(config::KnownKeys, Arc<Mutex<Option<&'static str>>>)>,
}

impl client::Handler for HostVerifier {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        identity: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let fingerprint = identity
            .public_key()
            .fingerprint(HashAlg::Sha256)
            .to_string();
        #[cfg(any(happiest_server, target_os = "macos"))]
        let known = if let Some((keys, failure)) = &self.known_keys {
            match keys.accepts(&identity.public_key().to_openssh().unwrap_or_default()) {
                Ok(known) => known,
                Err(message) => { *failure.lock().unwrap() = Some(message); return Ok(false); }
            }
        } else { false };
        #[cfg(not(any(happiest_server, target_os = "macos")))]
        let known = false;
        let trusted = self.expected.as_ref().map_or(known, |expected| expected == &fingerprint);
        *self.observed.lock().unwrap() = Some(fingerprint);
        Ok(trusted)
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Agent {
    Claude,
    Codex,
    Antigravity,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TiedLaunch {
    pub group: String,
    pub peer_id: String,
    pub monitor: Option<serde_json::Value>,
    #[serde(default)]
    pub role: String,
    #[serde(default)]
    pub join_existing: bool,
    /// A member who requested this session; in directed mode it gets a route to the new member.
    #[serde(default)]
    pub route_from: Option<String>,
    #[serde(default)]
    pub spawn: Option<SpawnClaim>,
}

#[derive(Deserialize, Serialize)]
pub struct SpawnClaim {
    id: Uuid,
    receipt: Uuid,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedAgentSession {
    pub agent_session_id: Option<String>,
    pub cwd: String,
}

#[derive(Clone, Deserialize, Serialize, PartialEq, Eq)]
pub(crate) struct TiedRoute {
    pub from: String,
    pub to: String,
}

pub(crate) fn tied_paste(text: &str) -> Result<Vec<u8>, SshError> {
    validate_tied_text(text)?;
    Ok(format!("\x1b[200~{text}\x1b[201~").into_bytes())
}

fn validate_tied_text(text: &str) -> Result<(), SshError> {
    if text.trim().is_empty() || text.chars().count() > 2400
        || text.chars().any(|char| char.is_control() && !matches!(char, '\n' | '\t'))
    {
        return Err("无效的交接指令。".into());
    }
    Ok(())
}

pub(crate) fn valid_tied_routes<'a>(
    routes: &[TiedRoute],
    members: impl Iterator<Item = &'a str>,
) -> bool {
    let mut incoming: std::collections::HashMap<_, usize> = members.map(|key| (key, 0)).collect();
    let mut pairs = std::collections::HashSet::new();
    for route in routes {
        if route.from == route.to || !incoming.contains_key(route.from.as_str())
            || !pairs.insert((&route.from, &route.to)) {
            return false;
        }
        let Some(count) = incoming.get_mut(route.to.as_str()) else { return false };
        *count += 1;
    }
    while let Some(key) = incoming.iter().find_map(|(key, count)| (*count == 0).then_some(*key)) {
        incoming.remove(key);
        for route in routes.iter().filter(|route| route.from == key) {
            if let Some(count) = incoming.get_mut(route.to.as_str()) {
                *count -= 1;
            }
        }
    }
    incoming.is_empty()
}

impl Agent {
    fn executable(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Codex => "codex",
            Self::Antigravity => "agy",
        }
    }

    pub(crate) fn from_session(id: &str) -> Option<Self> {
        let (agent, suffix) = id.split_once('-')?;
        if !Uuid::parse_str(suffix).is_ok_and(|uuid| uuid.to_string() == suffix) {
            return None;
        }
        match agent {
            "claude" => Some(Self::Claude),
            "codex" => Some(Self::Codex),
            "agy" => Some(Self::Antigravity),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SessionActivity {
    Idle,
    Running,
    /// The foreground turn ended while background work continues.
    Background,
    /// The agent paused on a permission prompt or a question for the user.
    Waiting,
    Unknown,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum WaitingReason {
    Approval,
    Answer,
    Login,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ActivitySource {
    Cli,
    Unavailable,
}

#[derive(Serialize)]
pub struct Session {
    pub id: String,
    #[serde(rename = "agentSessionId", skip_serializing_if = "Option::is_none")]
    pub agent_session_id: Option<String>,
    pub title: Option<String>,
    #[serde(rename = "createdAt")]
    pub created_at: Option<u64>,
    pub agent: Agent,
    pub cwd: String,
    pub attached: bool,
    pub exited: bool,
    #[serde(rename = "windowCols")]
    pub window_cols: Option<u32>,
    pub activity: SessionActivity,
    #[serde(rename = "waitingReason", skip_serializing_if = "Option::is_none")]
    pub waiting_reason: Option<WaitingReason>,
    #[serde(rename = "activitySource")]
    pub activity_source: ActivitySource,
    #[serde(rename = "completionToken", skip_serializing_if = "Option::is_none")]
    pub completion_token: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub instruction: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionTerminalState {
    pub(crate) attached: bool,
    window_cols: Option<u32>,
    #[cfg(happiest_server)]
    clients: u32,
    #[cfg(happiest_server)]
    created_at: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionListing {
    pub guarded_tied_paste: bool,
    pub agents: provision::AgentAvailability,
    pub sessions: Vec<Session>,
    pub tmux_install: Option<TmuxInstall>,
}

#[derive(Serialize)]
pub struct TmuxInstall {
    command: Option<String>,
}

fn tmux_install(output: &str) -> Option<TmuxInstall> {
    let probe = output
        .lines()
        .find_map(|line| line.strip_prefix("happiest:tmux-missing "))?;
    let (manager, uid) = probe.split_once(' ')?;
    let sudo = if uid == "0" { "" } else { "sudo " };
    let command = match manager {
        "brew" => Some("brew install tmux".into()),
        "port" => Some(format!("{sudo}port install tmux")),
        "apt-get" => Some(format!(
            "{sudo}apt-get update && {sudo}apt-get install tmux"
        )),
        "dnf" | "yum" | "zypper" => Some(format!("{sudo}{manager} install tmux")),
        "pacman" => Some(format!("{sudo}pacman -S tmux")),
        "apk" => Some(format!("{sudo}apk add tmux")),
        _ => None,
    };
    Some(TmuxInstall { command })
}

/// A label agents use for a host; letters, digits, dot, underscore and dash.
pub(crate) fn valid_tied_host_name(name: &str) -> bool {
    (1..=40).contains(&name.len()) && name.as_bytes()[0].is_ascii_alphanumeric()
        && name.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-'))
}

/// An ssh destination or jump spec. It never starts with `-`, so ssh cannot read it as an option.
pub(crate) fn valid_tied_host_target(value: &str) -> bool {
    (1..=255).contains(&value.len())
        && (value.as_bytes()[0].is_ascii_alphanumeric() || matches!(value.as_bytes()[0], b'_' | b'['))
        && value.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-' | b'%' | b'+' | b'@' | b':' | b'[' | b']' | b','))
}

fn valid_tied_host_jump(value: &str) -> bool {
    value.len() <= 255 && value.split(',').count() <= 8 && value.split(',').all(valid_tied_host_target)
}

pub fn valid_session(id: &str) -> bool {
    Agent::from_session(id).is_some()
}

fn shell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

fn project_directory_argument(path: &str) -> Result<String, SshError> {
    if !path.chars().any(char::is_control) {
        if path.is_empty() || path == "~" {
            return Ok("\"$HOME\"".to_owned());
        }
        if path.starts_with('/') {
            return Ok(shell_quote(path));
        }
        if let Some(suffix) = path.strip_prefix('~').filter(|suffix| suffix.starts_with('/')) {
            return Ok(format!("\"$HOME\"{}", shell_quote(suffix)));
        }
    }
    Err("请输入绝对路径或以 ~/ 开头的路径，留空则使用主目录。".into())
}

fn ephemeral_agent_command(agent: Agent, cwd: &str) -> Result<String, SshError> {
    let trimmed = cwd.trim();
    let (dir_setup, auto_temp_dir) = if trimmed.is_empty() {
        (
            "_happiest_wd=$(mktemp -d /tmp/happiest-anon-XXXXXX) || exit 1; \
             _happiest_wd=$(cd \"$_happiest_wd\" && pwd -P); \
             cd \"$_happiest_wd\""
                .to_owned(),
            true,
        )
    } else {
        let directory = project_directory_argument(trimmed)?;
        (format!("cd {directory}"), false)
    };
    let launch = match agent {
        Agent::Claude => {
            let purge_flag = if auto_temp_dir {
                "_happiest_purge_claude=1; "
            } else {
                ""
            };
            format!(
                "{purge_flag}_happiest_help=$(claude --help 2>/dev/null || :); set --; \
                 if printf '%s' \"$_happiest_help\" | grep -q -- '--restricted'; then \
                   set -- \"$@\" --restricted; \
                 elif printf '%s' \"$_happiest_help\" | grep -q -- '--setting-sources'; then \
                   set -- \"$@\" --setting-sources ''; \
                 fi; \
                 printf '%s' \"$_happiest_help\" | grep -q -- '--disable-slash-commands' && set -- \"$@\" --disable-slash-commands; \
                 printf '%s' \"$_happiest_help\" | grep -q -- '--strict-mcp-config' && set -- \"$@\" --strict-mcp-config; \
                 claude \"$@\""
            )
        }
        Agent::Codex => {
            "_happiest_orig_ch=\"${CODEX_HOME:-$HOME/.codex}\"; \
             _happiest_ch=$(mktemp -d /tmp/happiest-anon-codex-XXXXXX) || exit 1; chmod 700 \"$_happiest_ch\"; \
             if [ -f \"$_happiest_orig_ch/auth.json\" ]; then ln -s \"$_happiest_orig_ch/auth.json\" \"$_happiest_ch/auth.json\"; fi; \
             set -- -s read-only; \
             if codex --help 2>/dev/null | grep -q -- '--no-daemon'; then \
               set -- \"$@\" --no-daemon -c features.plugins=false; \
               if codex features list 2>/dev/null | grep -q 'skip_host_skill_discovery'; then set -- \"$@\" -c features.skip_host_skill_discovery=true; fi; \
             fi; \
             CODEX_HOME=\"$_happiest_ch\" codex \"$@\""
                .to_owned()
        }
        Agent::Antigravity => {
            "unset HAPPIEST_AGY_SESSION_ID; \
             if agy --help 2>/dev/null | grep -q -- '--sandbox'; then agy --sandbox; else agy; fi"
                .to_owned()
        }
    };
    Ok(format!(
        "{REMOTE_PATH}_happiest_wd=''; _happiest_ch=''; _happiest_orig_ch=''; _happiest_purge_claude=''; _happiest_cleaned=''; \
         _happiest_cleanup() {{ \
           [ -n \"$_happiest_cleaned\" ] && return; _happiest_cleaned=1; \
           trap '' HUP INT TERM; \
           wait 2>/dev/null || :; \
           if [ -n \"$_happiest_ch\" ] && [ -n \"$_happiest_orig_ch\" ] && [ ! -L \"$_happiest_ch/auth.json\" ] && [ -f \"$_happiest_ch/auth.json\" ] && [ -s \"$_happiest_ch/auth.json\" ]; then \
             _happiest_lock=\"$_happiest_orig_ch/.happiest-auth.lock\"; _happiest_i=0; \
             while ! mkdir \"$_happiest_lock\" 2>/dev/null && [ \"$_happiest_i\" -lt 30 ]; do sleep 0.1; _happiest_i=$((_happiest_i + 1)); done; \
             if [ -d \"$_happiest_lock\" ]; then \
               _happiest_tmp=$(umask 077; mktemp \"$_happiest_orig_ch/.auth.json.XXXXXX\") && \
                 cp \"$_happiest_ch/auth.json\" \"$_happiest_tmp\" && chmod 600 \"$_happiest_tmp\" && \
                 mv -f \"$_happiest_tmp\" \"$_happiest_orig_ch/auth.json\" || rm -f \"$_happiest_tmp\"; \
               rmdir \"$_happiest_lock\" 2>/dev/null || :; \
             fi; \
           fi; \
           if [ -n \"$_happiest_purge_claude\" ] && [ -n \"$_happiest_wd\" ]; then \
             claude purge -y \"$_happiest_wd\" >/dev/null 2>&1 || :; \
           fi; \
           [ -n \"$_happiest_wd\" ] && rm -rf \"$_happiest_wd\"; \
           [ -n \"$_happiest_ch\" ] && rm -rf \"$_happiest_ch\"; \
         }}; \
         trap _happiest_cleanup EXIT HUP INT TERM; \
         {dir_setup} && {{ {launch}; }}"
    ))
}

#[cfg(test)]
mod ephemeral_tests {
    use super::*;

    #[test]
    fn builds_ephemeral_agent_commands_without_tmux() {
        let claude = ephemeral_agent_command(Agent::Claude, "").unwrap();
        assert!(claude.contains("mktemp -d /tmp/happiest-anon-XXXXXX"));
        assert!(claude.contains("--restricted"));
        assert!(claude.contains("--disable-slash-commands"));
        assert!(claude.contains("--strict-mcp-config"));
        assert!(!claude.contains("--no-session-persistence"));
        assert!(claude.contains("_happiest_purge_claude=1"));
        assert!(claude.contains("claude purge -y"));
        assert!(!claude.contains("tmux"));
        assert!(!claude.contains("cd \"$HOME\""));

        let claude_custom = ephemeral_agent_command(Agent::Claude, "~/proj").unwrap();
        assert!(claude_custom.contains("cd \"$HOME\"'/proj'"));
        assert!(!claude_custom.contains("mktemp -d /tmp/happiest-anon-XXXXXX"));
        assert!(!claude_custom.contains("_happiest_purge_claude=1"));
        assert!(!claude_custom.contains("--no-session-persistence"));

        let codex = ephemeral_agent_command(Agent::Codex, "").unwrap();
        assert!(codex.contains("mktemp -d /tmp/happiest-anon-XXXXXX"));
        assert!(codex.contains("mktemp -d /tmp/happiest-anon-codex-XXXXXX"));
        assert!(codex.contains("ln -s \"$_happiest_orig_ch/auth.json\" \"$_happiest_ch/auth.json\""));
        assert!(codex.contains("--no-daemon"));
        assert!(codex.contains("CODEX_HOME=\"$_happiest_ch\" codex \"$@\""));
        assert!(codex.contains("-s read-only"));
        assert!(codex.contains("features.plugins=false"));
        assert!(codex.contains("features.skip_host_skill_discovery=true"));
        assert!(!codex.contains("tmux"));

        let agy = ephemeral_agent_command(Agent::Antigravity, "/tmp/demo").unwrap();
        assert!(agy.contains("unset HAPPIEST_AGY_SESSION_ID"));
        assert!(agy.contains("--sandbox"));
        assert!(agy.contains("cd '/tmp/demo'"));

        assert!(ephemeral_agent_command(Agent::Claude, "relative/path").is_err());
    }
}

impl Machine {
    pub fn new(
        host: String,
        port: u16,
        username: String,
        login: Login,
        fingerprint: Option<String>,
    ) -> Result<Self, SshError> {
        let host = host.trim().trim_start_matches('[').trim_end_matches(']');
        let username = username.trim();
        if host.is_empty() || username.is_empty() || port == 0 {
            return Err("请填写主机、SSH 端口和用户名。".into());
        }

        let credential = match login {
            Login::Interactive => Credential::Interactive,
            Login::Keyless { identity_file } => Credential::Keyless(key_login::KeyLogin::new(identity_file)?),
            Login::Password { password } => Credential::Password(Zeroizing::new(password)),
            Login::Key {
                private_key,
                passphrase,
            } => {
                let private_key = Zeroizing::new(private_key);
                let passphrase = Zeroizing::new(passphrase);
                let mut key = Zeroizing::new(private_key.trim().to_owned());
                key.push('\n');
                let password = (!passphrase.is_empty()).then_some(passphrase.as_str());
                let key = decode_secret_key(&key, password)
                    .map_err(|_| "无法读取 SSH 私钥，请检查私钥格式和口令。")?;
                Credential::Key(Arc::new(key))
            }
        };

        Ok(Self(Some(RemoteMachine {
            daemon: None,
            host: host.to_owned(),
            port,
            username: username.to_owned(),
            credential,
            fingerprint,
            proxy_jump: None,
            gateway: None,
            group_member: Default::default(),
            connection: Default::default(),
            files: Default::default(),
            provisioning: Default::default(),
        })))
    }

    pub(crate) fn daemon(daemon: Arc<crate::very_happy::Daemon>) -> Self {
        let mut machine = Self::new("veryhappy.invalid".into(), 22, "daemon".into(), Login::Interactive, None).expect("static endpoint");
        machine.0.as_mut().unwrap().daemon = Some(Arc::new(crate::very_happy::MachineRelay::new(daemon)));
        machine
    }

    pub(crate) fn relay(&self) -> Option<&Arc<crate::very_happy::Daemon>> {
        self.0.as_ref()?.daemon.as_ref().map(|relay| &relay.daemon)
    }

    async fn execution(&self) -> Result<Arc<Execution>, SshError> {
        Ok(Arc::new(match self.relay() {
            Some(client) => Execution::Daemon(client.clone()),
            None => Execution::Ssh(self.open().await?),
        }))
    }

    pub fn local() -> Self {
        Self(None)
    }

    #[cfg(all(target_os = "macos", not(happiest_server)))]
    pub(crate) async fn reap_detached_codex_servers() {
        let _ = local::capture(
            include_str!("ssh/agent_activity/codex-reap.sh").into(),
            Duration::from_secs(10),
        ).await;
    }

    pub(crate) fn is_local(&self) -> bool {
        self.0.is_none()
    }

    #[cfg(test)]
    pub(crate) fn with_test_agent_socket(mut self, socket: std::path::PathBuf) -> Self {
        if let Some(RemoteMachine { credential: Credential::Keyless(login), .. }) = self.0.as_mut() {
            login.agent_socket = Some(socket);
        }
        self
    }

    pub(crate) fn set_group_member(&self, member: bool) {
        if let Some(remote) = &self.0 {
            remote.group_member.store(member, Ordering::Release);
        }
    }

    pub(crate) fn is_group_member(&self) -> bool {
        self.0.as_ref().is_some_and(|remote| remote.gateway.is_some() || remote.group_member.load(Ordering::Acquire))
    }

    pub(crate) fn require_agent_machine(&self) -> Result<(), SshError> {
        if self.is_group_member() {
            return Err("组内机器仅支持临时终端和作为 Tied 远程主机。".into());
        }
        Ok(())
    }

    pub(crate) async fn forward_channel(
        &self,
        remote_host: &str,
        remote_port: u16,
        peer: std::net::SocketAddr,
    ) -> Result<(Arc<ConnectionHandle>, russh::ChannelStream<client::Msg>), SshError> {
        let handle = self.open().await?;
        let channel = timeout(
            SSH_TIMEOUT,
            handle.channel_open_direct_tcpip(
                remote_host,
                remote_port.into(),
                peer.ip().to_string(),
                peer.port().into(),
            ),
        )
        .await
        .map_err(|_| "SSH 端口转发连接超时。")?
        .map_err(|error| format!("远端端口连接失败，请检查服务端口及 SSH 转发权限：{error}"))?;
        Ok((handle, channel.into_stream()))
    }

    pub fn with_proxy_jump(mut self, jump: Option<String>) -> Self {
        if let Some(remote) = self.0.as_mut() { remote.proxy_jump = jump; }
        self
    }

    pub fn with_gateway(mut self, gateway: Option<Machine>) -> Result<Self, SshError> {
        if let Some(remote) = self.0.as_mut() {
            let mut ancestor = gateway.as_ref();
            let mut depth = 0;
            while let Some(machine) = ancestor {
                let node = machine.0.as_ref().ok_or("本机不能用作代理机器。")?;
                if node.host.eq_ignore_ascii_case(&remote.host) && node.port == remote.port && node.username == remote.username {
                    return Err("机器组代理不能形成循环。".into());
                }
                depth += 1;
                if depth > 8 { return Err("机器组代理不能超过 8 层。".into()); }
                ancestor = node.gateway.as_deref();
            }
            if gateway.is_some() { remote.proxy_jump = None; }
            remote.gateway = gateway.map(Box::new);
        }
        Ok(self)
    }

    pub async fn interactive_connect(&self, challenges: &interactive_auth::Challenges, channel: &crate::Channel<interactive_auth::Challenge>) -> Result<(), SshError> {
        self.open_with_challenge(Some((challenges, channel))).await.map(|_| ())
    }

    async fn open(&self) -> Result<Arc<ConnectionHandle>, SshError> {
        self.open_with_challenge(None).await
    }

    async fn open_with_challenge(
        &self,
        interactive: Option<(&interactive_auth::Challenges, &crate::Channel<interactive_auth::Challenge>)>,
    ) -> Result<Arc<ConnectionHandle>, SshError> {
        let remote = self.0.as_ref().ok_or("本机无需 SSH。")?;
        if remote.daemon.is_some() { return Err("此功能需要原生 SSH 通道。".into()); }
        let mut connection = remote.connection.lock().await;
        if let Some(handle) = connection.as_ref().filter(|handle| !handle.is_closed()) {
            return Ok(handle.clone());
        }
        let mut handle = Self::dial(remote).await?;
        let authenticated = timeout(SSH_TIMEOUT, async {
            match &remote.credential {
                Credential::Interactive => return Ok(false),
                Credential::Keyless(login) => return login.authenticate(&mut handle, &remote.username).await,
                Credential::Password(password) => {
                    handle
                        .authenticate_password(remote.username.as_str(), password.as_str())
                        .await
                }
                Credential::Key(key) => {
                    let algorithm = handle.best_supported_rsa_hash().await?.flatten();
                    handle
                        .authenticate_publickey(
                            remote.username.as_str(),
                            PrivateKeyWithHashAlg::new(key.clone(), algorithm),
                        )
                        .await
                }
            }.map(|result| result.success())
        })
        .await
        .map_err(|_| "SSH 认证超时。")?
        .map_err(|error| format!("SSH 认证出错：{error}"))?;
        let authenticated = if let Some((challenges, channel)) = interactive.filter(|_| !authenticated && !matches!(remote.credential, Credential::Keyless(_))) {
            challenges.authenticate(&mut handle, &remote.username, channel).await?
        } else { authenticated };
        if !authenticated {
            return Err(if matches!(remote.credential, Credential::Keyless(_)) {
                KEY_LOGIN_REJECTED
            } else {
                "SSH 登录被拒绝，请检查用户名、密码或私钥授权。"
            }.into());
        }
        let handle = Arc::new(handle);
        *connection = Some(handle.clone());
        Ok(handle)
    }

    pub(crate) async fn verify_login(&self) -> Result<(), SshError> {
        self.open().await.map(drop)
    }

    pub(crate) async fn enable_key_login(&self) -> Result<(Self, Login), SshError> {
        let (local_login, public_key) = key_login::KeyLogin::installation_key().await?;
        self.enable_key_login_with(local_login, &public_key).await
    }

    #[cfg(test)]
    pub(crate) async fn install_fixture_key(&self, path: String, public: &str) -> Result<(Self, Login), SshError> {
        self.enable_key_login_with(key_login::KeyLogin::new(Some(path))?, public).await
    }

    async fn enable_key_login_with(&self, local_login: key_login::KeyLogin, public_key: &str) -> Result<(Self, Login), SshError> {
        let mut upgraded = self.clone();
        let remote = upgraded.0.as_mut().ok_or("本机无需 SSH。")?;
        let login = Login::Keyless { identity_file: local_login.identity_file() };
        remote.credential = Credential::Keyless(local_login);
        remote.connection = Default::default();
        match upgraded.verify_login().await {
            Ok(()) => return Ok((upgraded, login)),
            Err(SshError::Message { message }) if message == KEY_LOGIN_REJECTED => {}
            Err(error) => return Err(error),
        }
        // Authentication and host verification use the existing route and login.
        let handle = self.open().await?;
        let command = format!("exec /bin/sh -c {}", shell_quote(include_str!("ssh/authorized-key.sh")));
        let key = format!("{public_key}\n");
        Self::capture_on_with_input(&Execution::Ssh(handle), command, SSH_TIMEOUT, Some(key.as_bytes())).await?;
        upgraded.verify_login().await?;
        Ok((upgraded, login))
    }

    pub async fn verify_host(&self) -> Result<(), SshError> {
        let remote = self.0.as_ref().ok_or("本机无需 SSH。")?;
        Self::dial(remote).await.map(|_| ())
    }

    async fn dial(remote: &RemoteMachine) -> Result<ConnectionHandle, SshError> {
        let observed = Arc::new(Mutex::new(None));
        #[cfg(any(happiest_server, target_os = "macos"))]
        let failure = Arc::new(Mutex::new(None));
        let verifier = HostVerifier {
            expected: remote.fingerprint.clone(),
            observed: observed.clone(),
            #[cfg(any(happiest_server, target_os = "macos"))]
            known_keys: Some((config::KnownKeys::lookup(&remote.host, remote.port).await?, failure.clone())),
        };
        let config = client::Config {
            nodelay: true,
            keepalive_interval: Some(Duration::from_secs(10)),
            keepalive_max: 3,
            ..Default::default()
        };
        #[cfg(any(happiest_server, target_os = "macos"))]
        let proxy = match remote.proxy_jump.as_deref() {
            Some(jump) => Some(config::proxy_stream(jump, &remote.host, remote.port).await?),
            None => None,
        };
        #[cfg(not(any(happiest_server, target_os = "macos")))]
        if remote.proxy_jump.is_some() { return Err("此设备无法使用本机 SSH 跳板配置。".into()); }

        let handle = timeout(SSH_TIMEOUT, async {
            if let Some(gateway) = &remote.gateway {
                let peer = "127.0.0.1:0".parse().unwrap();
                let (_, stream) = Box::pin(gateway.forward_channel(&remote.host, remote.port, peer)).await
                    .map_err(|_| russh::Error::Disconnect)?;
                return client::connect_stream(Arc::new(config), stream, verifier).await;
            }
            #[cfg(any(happiest_server, target_os = "macos"))]
            if let Some(stream) = proxy {
                return client::connect_stream(Arc::new(config), stream, verifier).await;
            }
            client::connect(Arc::new(config), (remote.host.as_str(), remote.port), verifier).await
        }).await.map_err(|_| "SSH 连接超时，请检查局域网权限、地址和端口。")?;

        let handle = match handle {
            Ok(handle) => handle,
            Err(error) => {
                #[cfg(any(happiest_server, target_os = "macos"))]
                if let Some(message) = failure.lock().unwrap().take() {
                    return Err(message.into());
                }
                if let Some(fingerprint) = observed.lock().unwrap().take() {
                    if remote.fingerprint.as_ref() != Some(&fingerprint) {
                        return Err(SshError::HostKey {
                            fingerprint,
                            changed: remote.fingerprint.is_some(),
                        });
                    }
                }
                return Err(format!("SSH 连接失败：{error}").into());
            }
        };

        Ok(handle)
    }

    async fn execute(&self, command: String) -> Result<(), SshError> {
        self.capture(command).await.map(|_| ())
    }

    pub(crate) async fn capture(&self, command: String) -> Result<String, SshError> {
        self.capture_with_limit(command, SSH_TIMEOUT).await
    }

    async fn capture_with_limit(
        &self,
        command: String,
        limit: Duration,
    ) -> Result<String, SshError> {
        if self.0.is_none() {
            return local::capture(command, limit).await;
        }
        let handle = self.execution().await?;
        Self::capture_on(&handle, command, limit).await
    }

    async fn capture_on(
        handle: &Execution,
        command: String,
        limit: Duration,
    ) -> Result<String, SshError> {
        Self::capture_on_with_input(handle, command, limit, None).await
    }

    async fn capture_on_with_input(
        handle: &Execution,
        command: String,
        limit: Duration,
        input: Option<&[u8]>,
    ) -> Result<String, SshError> {
        Self::capture_bounded(handle, command, limit, input, 262_144).await
    }

    async fn capture_bounded(
        handle: &Execution,
        command: String,
        limit: Duration,
        input: Option<&[u8]>,
        max_output: usize,
    ) -> Result<String, SshError> {
        let handle = match handle {
            Execution::Daemon(client) => return client.capture(prepare_command(&command), input, limit, max_output).await,
            Execution::Ssh(handle) => handle,
        };
        let output = timeout(limit, async {
            let mut channel = handle.channel_open_session().await?;
            channel
                .exec(true, prepare_command(&command))
                .await?;
            if let Some(input) = input {
                channel.data(input).await?;
                channel.eof().await?;
            }
            let mut stdout = Vec::new();
            let mut stderr = Vec::new();
            let mut status = None;
            while let Some(message) = channel.wait().await {
                match message {
                    ChannelMsg::Data { data } if stdout.len() < max_output => {
                        stdout.extend_from_slice(&data);
                    }
                    ChannelMsg::ExtendedData { data, .. } if stderr.len() < 8192 => {
                        stderr.extend_from_slice(&data);
                    }
                    ChannelMsg::ExitStatus { exit_status } => status = Some(exit_status),
                    ChannelMsg::Failure | ChannelMsg::Close => break,
                    _ => {}
                }
            }
            Ok::<_, russh::Error>((stdout, stderr, status))
        })
        .await
        .map_err(|_| "远端命令超时。")?
        .map_err(|error| format!("SSH 通道出错：{error}"))?;

        let (stdout, stderr, status) = output;
        if status != Some(0) {
            let details = String::from_utf8_lossy(&stderr);
            let message = details.trim();
            return Err(if message.is_empty() {
                format!("远端命令失败（退出状态 {status:?}）。").into()
            } else {
                message.to_owned().into()
            });
        }
        if stdout.len() >= max_output {
            return Err("远端会话列表过大。".into());
        }
        Ok(String::from_utf8_lossy(&stdout).into_owned())
    }

    pub async fn sessions(&self) -> Result<SessionListing, SshError> {
        if self.is_group_member() {
            self.execution().await?;
            return Ok(SessionListing {
                guarded_tied_paste: false, agents: Default::default(), sessions: Vec::new(), tmux_install: None,
            });
        }
        let ssh = if self.0.is_some() {
            Some(self.execution().await?)
        } else {
            None
        };
        let agent_probe = provision::AGENT_PROBE;
        let agy_probe = "if [ -r \"$HOME/.gemini/antigravity-cli/cache/last_conversations.json\" ]; then \
            printf 'happiest:agy-cache '; tr -d '\\r\\n' < \"$HOME/.gemini/antigravity-cli/cache/last_conversations.json\" | head -c 65536; printf '\\n'; fi; ";
        let claude_probe = shell_quote(include_str!("ssh/agent_activity/claude-status.py"));
        let fields = tmux_fields::format(&[
            "session_name",
            "session_attached",
            "pane_dead",
            "pane_pid",
            "host",
            "host_short",
            "pane_title",
            "session_created",
            "@happiest-agent-activity",
            "@happiest-codex-socket",
            "window_width",
            "@happiest-agent-completion",
            "@happiest-agent-session-id",
            "@happiest-codex-hook-session-id",
            "#{?pane_current_path,#{q:pane_current_path},#{q:pane_start_path}}",
            "#{?pane_dead,,#{q:@happiest-agent-instruction}}",
            "@happiest-agent-wait-reason",
        ]);
        let command = format!(
                "{agent_probe}{agy_probe}{TMUX_PROBE}report=$({TMUX} list-sessions -F '{fields}' 2>&1) \
                 || case \"$report\" in *'no server running'*|*'No such file or directory'*) exit 0;; \
                 *) printf '%s\\n' \"$report\" >&2; exit 1;; esac; printf '%s\\n' \"$report\"; \
                 case \"$report\" in *claude-*) if command -v python3 >/dev/null; then printf '%s\\n' \"$report\" | python3 -c {claude_probe} 2>/dev/null || :; fi;; esac"
            );
        let output = match &ssh {
            Some(handle) => Self::capture_on(handle, command, SSH_TIMEOUT).await?,
            None => local::capture(command, SSH_TIMEOUT).await?,
        };

        let agy_cache: HashMap<String, String> = output
            .lines()
            .find_map(|line| serde_json::from_str(line.strip_prefix("happiest:agy-cache ")?).ok())
            .unwrap_or_default();
        let claude_states: HashMap<_, _> = output
            .lines()
            .filter_map(|line| {
                let (pid, status) = line.strip_prefix("happiest:claude-status ")?.split_once(' ')?;
                Some((pid, agent_activity::parse_activity(status)?))
            })
            .collect();
        let mut sockets = Vec::new();
        let mut codex_status = HashMap::new();
        let mut codex_hook_ids = std::collections::HashSet::new();
        let rows: Vec<_> = output.lines().map(tmux_fields::session_row)
            .collect::<Result<Vec<_>, _>>()?.into_iter().flatten().collect();
        let mut sessions: Vec<_> = rows.iter()
            .filter_map(|row| {
                let mut fields = row.iter().map(String::as_str);
                let id = fields.next()?;
                let agent = Agent::from_session(id)?;
                let attached = fields.next()?.parse::<u32>().ok()? > 0;
                let exited = fields.next()? == "1";
                let pane_pid = fields.next()?;
                let host = fields.next()?;
                let short_host = fields.next()?;
                let title = fields
                    .next()?
                    .chars()
                    .filter(|c| !c.is_control())
                    .take(120)
                    .collect::<String>();
                let title = title.trim();
                let created_at = fields.next()?.parse().ok();
                let reported = fields.next()?;
                let socket = fields.next()?;
                let window_cols = fields
                    .next()?
                    .parse::<u32>()
                    .ok()
                    .filter(|cols| (2..=500).contains(cols));
                let marker = fields.next()?;
                let completion_token = match marker {
                    "pending" => Some(String::new()),
                    value if value.len() == 32 && value.bytes().all(|c| c.is_ascii_hexdigit()) => {
                        Some(value.to_owned())
                    }
                    _ => None,
                };
                let agent_session_id = Uuid::parse_str(fields.next()?).ok().map(|id| id.to_string());
                let hook_id = Uuid::parse_str(fields.next()?).ok();
                let agent_session_id = if let Some(hook_id) = hook_id.filter(|_| agent == Agent::Codex) {
                    codex_hook_ids.insert(id.to_owned());
                    Some(hook_id.to_string())
                } else {
                    agent_session_id
                };
                let cwd = fields.next()?;
                let instruction = fields.next()?;
                let wait_reason = fields.next()?;
                let instruction = serde_json::from_str::<String>(instruction)
                    .ok()
                    .and_then(|value| agent_activity::instruction_preview(&value));
                let cli_activity = match agent {
                    _ if exited => None,
                    Agent::Claude => agent_activity::claude_activity(claude_states.get(pane_pid).copied(), reported),
                    Agent::Antigravity => agent_activity::parse_activity(reported),
                    Agent::Codex if self.relay().is_some() => agent_activity::parse_activity(reported),
                    Agent::Codex if !exited && agent_activity::is_codex_socket(socket) => {
                        sockets.push((id.to_owned(), socket.to_owned(), marker.to_owned()));
                        codex_status.insert(id.to_owned(), (reported, marker, instruction.clone()));
                        None
                    }
                    _ => None,
                };
                let (activity, activity_source) = match cli_activity {
                    Some(state) => (state, ActivitySource::Cli),
                    None => (SessionActivity::Unknown, ActivitySource::Unavailable),
                };
                Some(Session {
                    id: id.to_owned(),
                    agent_session_id,
                    created_at,
                    title: (!title.is_empty() && title != host && title != short_host)
                        .then(|| title.to_owned()),
                    agent,
                    attached,
                    exited,
                    window_cols,
                    activity,
                    waiting_reason: (activity == SessionActivity::Waiting).then(|| agent_activity::waiting_reason(wait_reason)).flatten(),
                    activity_source,
                    completion_token,
                    instruction,
                    cwd: cwd.to_owned(),
                })
            })
            .collect();
        let ssh = ssh.as_deref();
        let mut probes = stream::iter(sockets)
            .map(move |(id, socket, completion): (String, String, String)| async move {
                agent_activity::codex_activity(match ssh {
                    Some(Execution::Ssh(handle)) => Some(handle.as_ref()),
                    Some(Execution::Daemon(_)) => return None,
                    None => None,
                }, &socket, &completion)
                    .await
                    .map(|activity| (id, activity))
            })
            .buffer_unordered(12);
        let mut reported = HashMap::new();
        let _ = timeout(Duration::from_secs(5), async {
            while let Some(result) = probes.next().await {
                if let Some((id, activity)) = result {
                    reported.insert(id, activity);
                }
            }
        })
        .await;
        let mut agy_cwd_counts = HashMap::<String, usize>::new();
        for session in &sessions {
            if session.agent == Agent::Antigravity {
                let normalized = session.cwd.trim_end_matches('/');
                let key = if normalized.is_empty() { "/" } else { normalized };
                *agy_cwd_counts.entry(key.to_owned()).or_default() += 1;
            }
        }
        let mut updates = Vec::new();
        for session in &mut sessions {
            let prior_id = session.agent_session_id.clone();
            if let Some(activity) = reported.remove(session.id.as_str()) {
                session.activity = activity.activity;
                session.waiting_reason = activity.waiting_reason;
                session.activity_source = if session.activity == SessionActivity::Unknown {
                    ActivitySource::Unavailable
                } else {
                    ActivitySource::Cli
                };
                session.completion_token = activity.completion;
                if activity.instruction.is_some() {
                    session.instruction = activity.instruction;
                }
                if activity.thread_id.is_some() && !codex_hook_ids.contains(&session.id) {
                    session.agent_session_id = activity.thread_id;
                }
            }
            if let Some((previous, marker, instruction)) = codex_status.get(&session.id) {
                let state = match session.activity {
                    SessionActivity::Running => "running",
                    SessionActivity::Background => "background",
                    SessionActivity::Waiting => "waiting",
                    SessionActivity::Idle => "idle",
                    SessionActivity::Unknown => "unknown",
                };
                if *previous != state {
                    updates.push(format!("set-option -t '{}' @happiest-agent-activity {state}", session.id));
                }
                if let Some(completion) = &session.completion_token {
                    if completion != marker {
                        updates.push(format!(
                            "set-option -t '{}' @happiest-agent-completion {}", session.id, shell_quote(completion)
                        ));
                    }
                }
                if let Some(latest) = &session.instruction {
                    if Some(latest) != instruction.as_ref() {
                        let value = serde_json::to_string(latest).expect("string serializes");
                        updates.push(format!(
                            "set-option -t '{}' @happiest-agent-instruction {}", session.id, shell_quote(&value)
                        ));
                    }
                }
            }
            if session.agent == Agent::Antigravity && session.agent_session_id.is_none() {
                let normalized = session.cwd.trim_end_matches('/');
                let key = if normalized.is_empty() { "/" } else { normalized };
                if agy_cwd_counts.get(key).copied().unwrap_or(0) <= 1 {
                    session.agent_session_id = agy_cache
                        .get(key)
                        .or_else(|| agy_cache.get(&session.cwd))
                        .and_then(|value| Uuid::parse_str(value).ok())
                        .map(|id| id.to_string());
                }
            }
            if session.agent_session_id != prior_id {
                if let Some(id) = &session.agent_session_id {
                    let update = format!(
                        "set-option -t '{}' @happiest-agent-session-id {}",
                        session.id, shell_quote(id)
                    );
                    updates.push(if session.agent == Agent::Codex {
                        format!(
                            "if-shell -F -t '{}:' '#{{==:#{{@happiest-codex-hook-session-id}},}}' {}",
                            session.id, shell_quote(&update)
                        )
                    } else {
                        update
                    });
                }
            }
        }
        // Login flows run before a native thread exists, so no Hook can report them.
        let onboarding: Vec<_> = sessions.iter_mut().filter(|session|
            !session.exited && session.agent_session_id.is_none() && valid_session(&session.id)
            && matches!(session.agent, Agent::Codex | Agent::Antigravity)
            && matches!(session.activity, SessionActivity::Idle | SessionActivity::Unknown)
        ).take(8).collect();
        if !onboarding.is_empty() {
            let mut command = String::new();
            for session in &onboarding {
                let target = shell_quote(&format!("{}:", session.id));
                let matches_login = match session.agent {
                    Agent::Codex => "printf '%s' \"$pane\" | grep -Fq 'Welcome to Codex' && printf '%s' \"$pane\" | grep -Fq 'Sign in with ChatGPT'",
                    _ => "printf '%s' \"$pane\" | grep -Fq 'You are currently not signed in.' && printf '%s' \"$pane\" | grep -Fq 'Select login method:'",
                };
                command.push_str(&format!(
                    "pane=$({TMUX} capture-pane -p -t {target} 2>/dev/null) && {{ {matches_login}; }} && printf '%s\\n' {target}; "
                ));
            }
            command.push(':');
            let login = match ssh {
                Some(handle) => Self::capture_on(handle, command, Duration::from_secs(2)).await,
                None => local::capture(command, Duration::from_secs(2)).await,
            }.unwrap_or_default();
            for session in onboarding {
                if login.lines().any(|target| target.strip_suffix(':') == Some(session.id.as_str())) {
                    session.activity = SessionActivity::Waiting;
                    session.waiting_reason = Some(WaitingReason::Login);
                    session.activity_source = ActivitySource::Cli;
                }
            }
        }
        // Mirror changed Codex probe results for the read-only Tied status helper.
        // Also keep the native thread ID so a dead pane can resume its conversation.
        if !updates.is_empty() {
            let command = format!("{TMUX} {}", updates.join(" \\; "));
            let _ = match ssh {
                Some(handle) => Self::capture_on(handle, command, SSH_TIMEOUT).await,
                None => local::capture(command, SSH_TIMEOUT).await,
            };
        }
        Ok(SessionListing {
            guarded_tied_paste: true,
            agents: provision::AgentAvailability::from_probe(&output),
            sessions,
            tmux_install: tmux_install(&output),
        })
    }

    pub async fn tied_exchange(
        &self,
        group: &str,
        operation: &str,
        payload: serde_json::Value,
    ) -> Result<serde_json::Value, SshError> {
        self.require_agent_machine()?;
        if self.relay().is_some() && operation == "room_user" && payload.get("attachments").is_some() {
            return Err("Room 附件仅支持本机和 SSH 机器。".into());
        }
        const SOURCE: &str = include_str!("ssh/tied-exchange.py");
        const CONTEXT: &str = include_str!("ssh/tied-context.py");
        const BOARD: &str = include_str!("ssh/tied-monitor.py");
        const ROOM: &str = include_str!("ssh/tied-room.py");
        const COUNCIL: &str = include_str!("ssh/tied-council.py");
        const VERSION: u64 = 26;
        const BOARD_REVISION: u64 = 20;
        const ROOM_REVISION: u64 = 8;
        const COUNCIL_REVISION: u64 = 3;
        let hooks = || serde_json::json!({
            "claude": include_str!("ssh/agent_activity/claude-hook.py"),
            "codex": include_str!("ssh/agent_activity/codex-hook.py"),
        });
        let group = Uuid::parse_str(group).map_err(|_| "无效的 Tied 组。")?;
        if operation == "coord_dissolve" {
            return coord_archive::dissolve(self, SOURCE, group, &payload).await;
        }
        if operation == "coord_archive_view" {
            return coord_archive::view(group, &payload);
        }
        let cursor = |key: &str| payload[key].as_str().and_then(|id| Uuid::parse_str(id).ok());
        let args = match operation {
            "setup" | "ensure" => {
                let members = payload["members"].as_object().ok_or("缺少 Tied 成员。")?;
                if !(2..=24).contains(&members.len())
                    || members.iter().any(|(key, role)| {
                        !valid_session(key) || role.as_str().is_none_or(|role| {
                            role.len() > 320 || role.chars().any(char::is_control)
                        })
                    })
                {
                    return Err("无效的 Tied 成员。".into());
                }
                let routes = if payload["routes"].is_null() { None } else {
                    let parsed: Vec<TiedRoute> = serde_json::from_value(payload["routes"].clone())
                        .map_err(|_| "无效的 Tied 协作路线。")?;
                    if parsed.len() > 276 || !valid_tied_routes(&parsed, members.keys().map(String::as_str)) {
                        return Err("Tied 连接必须是无环的单向路线。".into());
                    }
                    Some(parsed)
                };
                let monitor = if payload["monitor"].is_null() {
                    None
                } else {
                    let config = &payload["monitor"];
                    let provider = config["provider"].as_str();
                    let model = match provider {
                        Some("claude") => "claude-haiku-5-5",
                        Some("codex") => "gpt-6-luna",
                        _ => return Err("无效的 Tied Monitor 模型。".into()),
                    };
                    let enabled = config["enabled"].as_bool().ok_or("无效的 Tied Monitor 开关。")?;
                    let goal = config["goal"].as_str().filter(|goal| goal.chars().count() <= 1200)
                        .ok_or("Tied 主线目标过长。")?;
                    Some(serde_json::json!({"enabled": enabled, "provider": provider, "model": model, "goal": goal}))
                };
                let seed = payload["seed"].as_str().filter(|member| members.contains_key(*member));
                serde_json::json!({"members": members, "source": SOURCE, "context": CONTEXT,
                    "board": BOARD, "room": ROOM, "councilSource": COUNCIL, "hooks": hooks(), "routes": routes, "monitor": monitor, "seed": seed, "briefings": true})
            }
            "council_ui" | "council_import" | "council_ack" => {
                let op = payload["op"].as_str().unwrap_or("");
                if !payload.is_object() || payload.to_string().len() > 120 * 1024
                    || (operation == "council_ui" && (!matches!(op, "list" | "start" | "show" | "invite" | "cancel"
                        | "edit" | "accept" | "return" | "reject" | "retry" | "retry_action") || (!matches!(op, "list" | "start") && cursor("id").is_none())))
                    || (operation == "council_import" && cursor("to") != Some(group))
                    || (operation == "council_ack" && payload["packet"]["from"].as_str() != Some(&group.to_string()))
                {
                    return Err("无效的会议请求。".into());
                }
                payload
            }
            "coord_capture" | "coord_execute" | "coord_result" | "coord_retry" => {
                if cursor("id").is_none() || payload.to_string().len() > 150 * 1024 {
                    return Err("无效的协调组请求。".into());
                }
                payload
            }
            "bridge_sync" => {
                if !payload["targets"].is_object() || payload["targets"].to_string().len() > 32 * 1024
                    || payload.get("council").is_some_and(|rows| !rows.as_array().is_some_and(|a| a.len() <= 256))
                    || payload.to_string().len() > 640 * 1024 {
                    return Err("无效的 Tied 桥接配置。".into());
                }
                payload
            }
            "bridge_ack" | "bridge_release" | "bridge_finish" | "bridge_reject" | "bridge_receive" | "bridge_progress" => {
                if cursor("id").is_none() || payload.to_string().len() > 16 * 1024 {
                    return Err("无效的跨组任务。".into());
                }
                payload
            }
            "join" => {
                let session = |key| payload[key].as_str().filter(|id| valid_session(id)).ok_or("无效的 Tied 成员。");
                let peer = session("peer")?;
                let member = session("member")?;
                let role = payload["role"].as_str().filter(|role| role.len() <= 320 && !role.chars().any(char::is_control))
                    .ok_or("无效的 Tied 角色。")?;
                let mut args = serde_json::json!({"peer": peer, "member": member, "role": role, "source": SOURCE,
                    "context": CONTEXT, "board": BOARD, "room": ROOM, "councilSource": COUNCIL, "hooks": hooks()});
                if !payload["routeFrom"].is_null() {
                    args["routeFrom"] = session("routeFrom")?.into();
                }
                if !payload["spawn"].is_null() {
                    let claim: SpawnClaim = serde_json::from_value(payload["spawn"].clone()).map_err(|_| "无效的成员请求。")?;
                    args["spawn"] = serde_json::json!(claim);
                }
                args
            }
            "request_claim" | "request_worktree" | "request_stage" | "request_release" | "request_reject" | "request_finish" => {
                let id = cursor("id").ok_or("无效的成员请求。")?;
                let mut args = serde_json::json!({"id": id});
                if !payload["member"].is_null() {
                    let member = payload["member"].as_str().filter(|id| valid_session(id)).ok_or("无效的 Tied 成员。")?;
                    if operation == "request_claim" && self.session_terminal_state(member).await?.is_some() {
                        return Err("原成员的会话仍在运行，请检查后再操作。".into());
                    }
                    args["member"] = member.into();
                }
                if !payload["receipt"].is_null() || matches!(operation, "request_claim" | "request_stage" | "request_release") {
                    args["receipt"] = serde_json::json!(cursor("receipt").ok_or("无效的回执。")?);
                }
                if matches!(operation, "request_claim" | "request_stage") {
                    let text = payload["text"].as_str().ok_or("缺少初始任务。")?;
                    validate_tied_text(text)?;
                    args["text"] = text.into();
                }
                if operation == "request_claim" {
                    args["sender"] = payload["sender"].as_str().filter(|id| valid_session(id)).ok_or("无效的 Tied 成员。")?.into();
                    for field in ["agent", "role", "worktree", "name"] {
                        if !(field == "name" && payload[field].is_null()) && !payload[field].as_str().is_some_and(|v|
                            v.chars().count() <= 80 && !v.chars().any(char::is_control)) {
                            return Err("无效的成员请求。".into());
                        }
                        args[field] = payload[field].clone();
                    }
                }
                if operation == "request_worktree" {
                    let prepared = &payload["prepared"];
                    if !prepared.is_object() || prepared.to_string().len() > 16 * 1024 {
                        return Err("无效的 worktree 信息。".into());
                    }
                    args["prepared"] = prepared.clone();
                }
                args
            }
            "spawn_policy" => {
                if let Some(member) = payload["member"].as_str().filter(|id| valid_session(id)) {
                    let enabled = payload["enabled"].as_bool().ok_or("无效的 Tied 权限。")?;
                    serde_json::json!({"member": member, "enabled": enabled})
                } else {
                    let spawners = payload["spawners"].as_array().filter(|items| items.len() <= 24
                        && items.iter().all(|item| item.as_str().is_some_and(valid_session)))
                        .ok_or("无效的 Tied 成员。")?;
                    serde_json::json!({"spawners": spawners})
                }
            }
            "remove_session" => {
                let session = payload["session"].as_str().filter(|id| valid_session(id)).ok_or("无效的 Tied 成员。")?;
                serde_json::json!({"session": session})
            }
            "read" => {
                if payload["after"].is_null() {
                    let observed: HashMap<_, _> = payload["observed"].as_object().into_iter().flatten()
                        .filter_map(|(id, value)| {
                            let state = value[0].as_str()?;
                            if !valid_session(id) || !matches!(state, "running" | "waiting" | "idle" | "background" | "offline") {
                                return None;
                            }
                            let token = value[1].as_str().filter(|token| token.len() == 32
                                && token.bytes().all(|byte| byte.is_ascii_hexdigit()));
                            Some((id, (state, token)))
                        }).take(24).collect();
                    let mut args = serde_json::json!({"briefings": payload["briefings"].as_bool().unwrap_or(false), "observed": observed});
                    if !self.is_local() {
                        if let Some(hosts) = payload["groupHosts"].as_array().filter(|hosts| hosts.len() <= 256) {
                            args["groupHosts"] = serde_json::json!(hosts);
                        }
                    }
                    args
                } else {
                    serde_json::json!({"after": cursor("after").ok_or("无效的 Tied 分页游标。")?})
                }
            }
            "coordinate" if payload.is_object() && payload.to_string().len() <= 24576 => payload.clone(),
            "disable" | "memory_refresh" => serde_json::json!({}),
            "memory_undo" | "memory_save" => {
                let revision = payload["revision"].as_u64().ok_or("无效的 Tied 职责版本。")?;
                let mut args = serde_json::json!({"revision": revision});
                if operation == "memory_save" {
                    let memory = &payload["memory"];
                    let members = memory["members"].as_array().filter(|members| members.len() <= 24)
                        .ok_or("无效的 Tied 职责成员。")?;
                    let project = memory["project"].as_str().filter(|value| value.chars().count() <= 1200)
                        .ok_or("Tied 职责过长。")?;
                    let members = members.iter().map(|member| {
                        let id = member["id"].as_str().filter(|id| valid_session(id))?;
                        let responsibility = member["responsibility"].as_str().filter(|value| value.chars().count() <= 240)?;
                        let activity = member["activity"].as_str().filter(|value| value.chars().count() <= 400)?;
                        Some(serde_json::json!({"id": id, "responsibility": responsibility, "activity": activity}))
                    }).collect::<Option<Vec<_>>>().ok_or("无效的 Tied 职责成员。")?;
                    args["memory"] = serde_json::json!({"project": project, "members": members});
                }
                args
            }
            "ack" | "reject" => {
                let id = cursor("id").ok_or("无效的 Tied 请求。")?;
                let sender = payload["sender"].as_str().filter(|value| valid_session(value));
                let target = payload["target"].as_str().filter(|value| valid_session(value));
                let text = payload["text"].as_str().filter(|text| {
                    text.chars().count() <= 2400 && !text.chars().any(|char| {
                        char.is_control() && !matches!(char, '\n' | '\t')
                    })
                });
                let (Some(sender), Some(target), Some(text)) = (sender, target, text) else {
                    return Err("无效的 Tied 消息。".into());
                };
                if operation == "ack" && cursor("receipt").is_none() {
                    return Err("无效的审批凭据。".into());
                }
                let mut request = serde_json::json!({"id": id, "sender": sender, "target": target, "text": text, "receipt": cursor("receipt")});
                if operation == "ack" && !payload["editedText"].is_null() {
                    let edited = payload["editedText"].as_str().filter(|value| {
                        !value.trim().is_empty() && value.chars().count() <= 2400
                            && !value.chars().any(|char| char.is_control() && !matches!(char, '\n' | '\t'))
                    }).ok_or("编辑后的指令为空、过长或包含不支持的字符。")?;
                    request["editedText"] = edited.into();
                }
                request
            }
            "hosts_save" => {
                let hosts = payload["hosts"].as_array().filter(|hosts| hosts.len() <= 16)
                    .ok_or("无效的 Tied 主机列表。")?;
                let hosts = hosts.iter().map(|host| {
                    let name = host["name"].as_str().filter(|name| valid_tied_host_name(name))?;
                    let destination = host["destination"].as_str().filter(|value| valid_tied_host_target(value))?;
                    let port = match &host["port"] {
                        serde_json::Value::Null => None,
                        value => Some(value.as_u64().filter(|port| (1..=65535).contains(port))?),
                    };
                    let jump = match &host["jump"] {
                        serde_json::Value::Null => None,
                        value => Some(value.as_str().filter(|value| valid_tied_host_jump(value))?),
                    };
                    let note = match &host["note"] {
                        serde_json::Value::Null => "",
                        value => value.as_str().filter(|note| note.chars().count() <= 200 && !note.chars().any(char::is_control))?,
                    };
                    Some(serde_json::json!({"name": name, "destination": destination, "port": port, "jump": jump, "note": note}))
                }).collect::<Option<Vec<_>>>().ok_or("无效的 Tied 主机。")?;
                let names: std::collections::HashSet<_> = hosts.iter().filter_map(|host| host["name"].as_str()).collect();
                if names.len() != hosts.len() {
                    return Err("Tied 主机名称不能重复。".into());
                }
                serde_json::json!({"hosts": hosts})
            }
            "hosts_registered" => {
                let candidates = payload["candidates"].as_array().filter(|items| items.len() <= 256).ok_or("机器列表无效。")?;
                let mut checked = Vec::new();
                for candidate in candidates {
                    let name = candidate["name"].as_str().filter(|v| valid_tied_host_name(v)).ok_or("机器名称无效。")?;
                    let destination = candidate["destination"].as_str().filter(|v| valid_tied_host_target(v)).ok_or("机器地址无效。")?;
                    let host = candidate["host"].as_str().filter(|v| !v.is_empty() && v.len() <= 253 && !v.starts_with('-') && !v.chars().any(|c| c.is_control() || c.is_whitespace())).ok_or("机器地址无效。")?;
                    let port = candidate["port"].as_u64().filter(|p| (1..=65535).contains(p)).ok_or("机器端口无效。")?;
                    let group = candidate["group"].as_str().unwrap_or("");
                    if group.chars().count() > 256 || group.chars().any(char::is_control) { return Err("机器组名称无效。".into()); }
                    let group_id = candidate["groupId"].as_str().unwrap_or("");
                    if group_id.len() > 512 || group_id.chars().any(char::is_control) { return Err("机器组标识无效。".into()); }
                    let jump = match &candidate["jump"] {
                        serde_json::Value::Null => None,
                        value => Some(value.as_str().filter(|value| valid_tied_host_jump(value)).ok_or("无效的机器组代理。")?),
                    };
                    checked.push(serde_json::json!({"name":name,"destination":destination,"host":host,"port":port,"group":group,"groupId":group_id,"jump":jump}));
                }
                serde_json::json!({"candidates":checked})
            }
            "hosts_probe" | "hosts_discover" => serde_json::json!({}),
            "hosts_password" => {
                let name = payload["name"].as_str().filter(|name| valid_tied_host_name(name)).ok_or("无效的 Tied 主机。")?;
                let password = payload["password"].as_str()
                    .filter(|value| (1..=1024).contains(&value.chars().count()) && !value.contains(['\r', '\n', '\0']))
                    .ok_or("密码为空、过长或包含换行。")?;
                serde_json::json!({"name": name, "password": password})
            }
            "hosts_trust" => {
                let name = payload["name"].as_str().filter(|name| valid_tied_host_name(name)).ok_or("无效的 Tied 主机。")?;
                let fingerprints = payload["fingerprints"].as_array().filter(|items| (1..=8).contains(&items.len()))
                    .and_then(|items| items.iter().map(|item| item.as_str().filter(|value| {
                        value.len() == 50 && value.starts_with("SHA256:")
                            && value[7..].bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'+' || byte == b'/')
                    })).collect::<Option<Vec<_>>>())
                    .ok_or("无效的主机指纹。")?;
                serde_json::json!({"name": name, "fingerprints": fingerprints})
            }
            "release" | "finish" => serde_json::json!({
                "id": cursor("id").ok_or("无效的 Tied 请求。")?,
                "receipt": cursor("receipt").ok_or("无效的审批凭据。")?,
            }),
            operation if crate::tied_room::is_operation(operation) => crate::tied_room::checked_payload(operation, payload)?,
            _ => return Err("无效的协作操作。".into()),
        };
        // Host operations test ssh connections or log in once with a password. Stay under the 30 s phone relay limit.
        let timeout = if operation.starts_with("hosts_") || args.get("groupHosts").is_some() { Duration::from_secs(28) } else { SSH_TIMEOUT };
        let mut result = self.run_tied_helper(SOURCE, group, operation, &args, timeout).await?;
        coord_approval::applied(group, operation, &args, &mut result)?;
        if operation == "read" && result["initialized"] == true
            && (result["version"].as_u64().is_some_and(|version| version < VERSION)
                || result["boardRevision"].as_u64().is_some_and(|version| version < BOARD_REVISION)
                || result["roomRevision"].as_u64().is_some_and(|version| version < ROOM_REVISION)
                || result["councilRevision"].as_u64().is_some_and(|version| version < COUNCIL_REVISION))
        {
            let mut upgrade = args;
            upgrade["source"] = SOURCE.into();
            upgrade["context"] = CONTEXT.into();
            upgrade["board"] = BOARD.into();
            upgrade["room"] = ROOM.into();
            upgrade["councilSource"] = COUNCIL.into();
            upgrade["hooks"] = hooks();
            result = self.run_tied_helper(SOURCE, group, "upgrade", &upgrade, SSH_TIMEOUT).await?;
        }
        if let Some(probes) = result.get_mut("hookProbes").and_then(|probes| probes.take().as_object().cloned()) {
            let candidates: Vec<_> = probes.into_iter().filter_map(|(member, probe)| {
                let socket = probe[0].as_str().filter(|socket| agent_activity::is_codex_socket(socket))?;
                let cwd = probe[1].as_str().filter(|cwd| cwd.starts_with('/') && cwd.len() <= 4096)?;
                (Agent::from_session(&member) == Some(Agent::Codex))
                    .then(|| (member, socket.to_owned(), cwd.to_owned()))
            }).collect();
            if !candidates.is_empty() && self.relay().is_none() {
                let ssh = if self.0.is_some() { self.open().await.ok() } else { None };
                if self.0.is_none() || ssh.is_some() {
                    let ssh = ssh.as_deref();
                    let mut checks = stream::iter(candidates).map(|(member, socket, cwd): (String, String, String)| async move {
                        (member, agent_activity::codex_monitor_hook_untrusted(ssh, &socket, &cwd).await)
                    }).buffer_unordered(12);
                    while let Some((member, pending)) = checks.next().await {
                        if pending {
                            result["briefings"][&member] = "codexTrust".into();
                        }
                    }
                }
            }
        }
        Ok(result)
    }

    // Keep file bytes off the UI, phone snapshots and approval history. Only
    // the source's approved receipt can authorize export and update delivery.
    pub(crate) async fn relay_tied(
        &self, group: &str, mut payload: serde_json::Value,
        machines: &Mutex<HashMap<String, Machine>>, source: &str,
    ) -> Result<serde_json::Value, SshError> {
        use serde_json::json;
        const HELPER: &str = include_str!("ssh/tied-exchange.py");
        if payload.to_string().len() > 24 * 1024 || payload["receipt"].as_str().and_then(|s| Uuid::parse_str(s).ok()).is_none() {
            return Err("无效的中转请求。".into());
        }
        let group = Uuid::parse_str(group).map_err(|_| "无效的发送组。")?;
        let dest = Uuid::parse_str(payload["targetGroup"].as_str().unwrap_or_default()).map_err(|_| "无效的接收组。")?;
        let [machine, liaison] = payload["targetKey"].as_str().and_then(crate::session_removal::parse_key)
            .ok_or("无效的中转目标。")?;
        if machine == source || dest == group { return Err("仅跨机器任务需要中转。".into()); }
        let target = crate::machine_for(machines, &machine)?;
        target.require_agent_machine()?;
        let cwd = self.session_directory(payload["sender"].as_str().ok_or("无效的发送人。")?).await?;
        payload["cwd"] = cwd.into();
        let files = self.run_tied_helper(HELPER, group, "bridge_export", &payload, SSH_TIMEOUT).await?;
        let transfer = json!({"id": payload["id"], "liaison": liaison, "paths": payload["paths"], "files": files});
        let copies = target.run_tied_helper(HELPER, dest, "bridge_import", &transfer, SSH_TIMEOUT).await?;
        payload["copies"] = copies;
        self.run_tied_helper(HELPER, group, "bridge_attach", &payload, SSH_TIMEOUT).await
    }

    async fn run_tied_helper(
        &self, source: &str, group: Uuid, operation: &str, payload: &serde_json::Value, timeout: Duration,
    ) -> Result<serde_json::Value, SshError> {
        let command = format!(
            "umask 077; exec python3 -c {} app {operation} {group}",
            shell_quote(source),
        );
        let input = payload.to_string();
        let limit = if operation == "coord_snapshot" { 40 * 1024 * 1024 } else if operation == "bridge_export" { 6 * 1024 * 1024 } else { 262_144 };
        let output = if self.0.is_some() {
            let ssh = self.execution().await?;
            Self::capture_bounded(&ssh, command, timeout, Some(input.as_bytes()), limit).await?
        } else {
            local::capture_bounded(command, timeout, Some(input.as_bytes()), limit).await?
        };
        serde_json::from_str(&output).map_err(|_| "无法读取 Tied 收件箱。".into())
    }

    #[cfg(test)]
    pub async fn create(&self, agent: Agent, cwd: String) -> Result<String, SshError> {
        self.create_with_tie(agent, cwd, None).await
    }

    pub async fn create_with_tie(
        &self,
        agent: Agent,
        cwd: String,
        tied: Option<TiedLaunch>,
    ) -> Result<String, SshError> {
        self.require_agent_machine()?;
        let id = format!("{}-{}", agent.executable(), Uuid::new_v4());
        if let Some(tie) = &tied {
            if tie.join_existing {
                self.tied_exchange(&tie.group, "join", serde_json::json!({
                    "peer": tie.peer_id, "member": id, "role": tie.role, "routeFrom": tie.route_from, "spawn": tie.spawn
                })).await?;
            } else {
                self.session_terminal_state(&tie.peer_id)
                    .await?
                    .ok_or("关联会话已退出或不存在。")?;
                self.tied_exchange(&tie.group, "setup", serde_json::json!({
                    "members": { &tie.peer_id: "", &id: &tie.role }, "monitor": tie.monitor, "seed": &tie.peer_id
                })).await?;
            }
        }
        if let Err(error) = self.start_agent(agent, &cwd, &id, None, false).await {
            if let Some(tie) = &tied {
                if tie.spawn.is_some() {
                    // A lost launch reply may still have left a live CLI. Never unlink it speculatively.
                    match self.session_terminal_state(&id).await {
                        Ok(Some(_)) => return Ok(id),
                        Err(_) => return Err(error),
                        Ok(None) => {}
                    }
                }
                let _ = self.tied_exchange(&tie.group, "remove_session", serde_json::json!({"session": id})).await;
            }
            return Err(error);
        }
        Ok(id)
    }

    #[cfg(test)]
    pub async fn resume_local(&self, agent: Agent, history_id: &str, cwd: &str) -> Result<String, SshError> {
        self.resume_local_with_removals(agent, history_id, cwd, &Default::default()).await
    }

    pub async fn resume_local_with_removals(
        &self,
        agent: Agent,
        history_id: &str,
        cwd: &str,
        removals: &crate::session_removal::Removals,
    ) -> Result<String, SshError> {
        if self.0.is_some() {
            return Err("历史会话只支持在本机恢复。".into());
        }
        let history_id = Uuid::parse_str(history_id)
            .map_err(|_| "历史会话标识无效。")?
            .to_string();
        let mut id = format!("{}-{history_id}", agent.executable());
        if removals.contains("local", &id) {
            let listing = self.sessions().await?;
            id = listing.sessions.into_iter()
                .find(|session| session.agent == agent && session.agent_session_id.as_deref() == Some(&history_id)
                    && !removals.contains("local", &session.id))
                .map(|session| session.id)
                .unwrap_or_else(|| format!("{}-{}", agent.executable(), Uuid::new_v4()));
        }
        let cwd = if std::path::Path::new(cwd).is_absolute() && std::path::Path::new(cwd).is_dir() {
            cwd
        } else {
            ""
        };
        self.start_agent(agent, cwd, &id, Some(&history_id), false).await?;
        Ok(id)
    }

    pub async fn resume_exited_session(
        &self,
        id: &str,
        saved: Option<SavedAgentSession>,
    ) -> Result<(), SshError> {
        self.require_agent_machine()?;
        let agent = Agent::from_session(id).ok_or("无效的会话标识。")?;
        let listing = self.sessions().await?;
        let session = listing.sessions.iter().find(|session| session.id == id);
        if session.is_some_and(|session| !session.exited) {
            return Ok(());
        }
        let saved_history = saved.as_ref()
            .and_then(|record| record.agent_session_id.as_deref())
            .map(|value| Uuid::parse_str(value).map(|id| id.to_string()))
            .transpose()
            .map_err(|_| "保存的原生会话 ID 无效。")?;
        let (history, cwd) = match session {
            Some(session) => (
                session.agent_session_id.as_deref().or(saved_history.as_deref()),
                session.cwd.as_str(),
            ),
            None => {
                let saved = saved.as_ref().ok_or("该会话已不存在。")?;
                (saved_history.as_deref(), saved.cwd.as_str())
            }
        };
        // Happiest launches new Claude conversations with the UUID in the tmux name.
        let history = history.or_else(|| (agent == Agent::Claude).then(|| &id["claude-".len()..]));
        let pick_history = history.is_none() && agent == Agent::Codex;
        if history.is_none() && !pick_history {
            return Err("未识别到原生会话 ID，无法继续原对话。".into());
        }
        self.start_agent(agent, cwd, id, history, pick_history).await
    }

    async fn start_agent(
        &self,
        agent: Agent,
        cwd: &str,
        id: &str,
        history: Option<&str>,
        pick_history: bool,
    ) -> Result<(), SshError> {
        self.require_agent_machine()?;
        let cwd = if history.is_some() || pick_history { cwd } else { cwd.trim() };
        let cwd = project_directory_argument(cwd)?;
        let executable = agent.executable();
        let tied_launch = Uuid::new_v4();
        let mouse_setup = codex_mouse_setup(id);
        let relay_env = if self.relay().is_some() { "export HAPPIEST_VH=1; " } else { "" };
        let launch = shell_quote(&format!(
            "{REMOTE_PATH}{TMUX_CLIENT}{mouse_setup}{relay_env}export HAPPIEST_TIED_LAUNCH={tied_launch}; {}",
            agent_activity::launch(agent, id, history, pick_history)
        ));
        let initial_agent_id = history
            .map(str::to_owned)
            .or_else(|| {
                (agent == Agent::Claude)
                    .then(|| id.strip_prefix("claude-"))
                    .flatten()
                    .and_then(|value| Uuid::parse_str(value).ok())
                    .map(|value| value.to_string())
            });
        let set_agent_id = initial_agent_id
            .as_deref()
            .map(|value| format!(" \\; set-option -t '{id}' @happiest-agent-session-id {}", shell_quote(value)))
            .unwrap_or_default();
        let check_existing = if history.is_some() || pick_history {
            format!(
                "dead=$({TMUX} display-message -p -t '{id}:' '#{{pane_dead}}' 2>/dev/null) || dead=''; \
                 case \"$dead\" in 0) exit 0;; \
                 1) exec {TMUX} set-environment -g LANG \"$LANG\" \\; set-environment -g LC_CTYPE \"$LC_CTYPE\"{set_agent_id} \\; \
                    set-option -t '{id}' @happiest-tied-launch {tied_launch} \\; respawn-pane -t '{id}:' -c \"$PWD\" {launch};; esac; "
            )
        } else {
            String::new()
        };

        self.execute(format!(
            "test ! -e \"$HOME/.local/share/happiest/archives/active-{id}\" || {{ printf '%s\n' 'Restore this archived session to a space before starting it.' >&2; exit 1; }}; \
             command -v {executable} >/dev/null 2>&1 || {{ printf '%s\\n' '机器的 PATH 中找不到 {executable}。' >&2; exit 1; }}; \
             cd -- {cwd} || exit; \
             {check_existing}{TMUX} start-server \\; set-option -g remain-on-exit on \\; \
             set-environment -g LANG \"$LANG\" \\; set-environment -g LC_CTYPE \"$LC_CTYPE\" \\; \
             new-session -d -s {id} -c \"$PWD\" {launch} \\; set-option -t '{id}' @happiest-tied-launch {tied_launch}{set_agent_id}"
        )).await
    }

    pub async fn session_directory(&self, id: &str) -> Result<String, SshError> {
        self.require_agent_machine()?;
        if !valid_session(id) {
            return Err("无效的会话标识。".into());
        }
        let output = self
            .capture(format!(
                "{TMUX} display-message -p -t '{id}:' '#{{pane_current_path}}'"
            ))
            .await?;
        let path = output.strip_suffix('\n').unwrap_or(&output);
        if !path.starts_with('/') || path.chars().any(char::is_control) {
            return Err("无法确定会话当前的工作目录。".into());
        }
        Ok(path.to_owned())
    }

    pub(crate) async fn remove_legacy_tied_membership(&self, id: &str) -> Result<(), SshError> {
        if !valid_session(id) {
            return Err("无效的会话标识。".into());
        }
        self.execute(format!(
            "test ! -d \"$HOME/.local/share/happiest/tied\" || exec python3 -c {} app remove_session {} {}",
            shell_quote(include_str!("ssh/tied-exchange.py")), Uuid::nil(),
            shell_quote(&serde_json::json!({"session": id}).to_string())
        )).await
    }

    pub async fn end_session(&self, id: &str) -> Result<(), SshError> {
        self.require_agent_machine()?;
        if !valid_session(id) {
            return Err("无效的会话标识。".into());
        }
        self.execute(format!(
            "output=$(LC_ALL=C {TMUX} kill-session -t '={id}' 2>&1) || case \"$output\" in \
             'no server running on '*|'error connecting to '*'(No such file or directory)'|\"can't find session: \"*|'no sessions') :;; \
             *) printf '%s\\n' \"$output\" >&2; exit 1;; esac"
        )).await
    }

    #[cfg(all(desktop, not(happiest_server)))]
    pub(crate) async fn session_file_context(&self, id: &str) -> Result<(String, u64), SshError> {
        self.require_agent_machine()?;
        if !valid_session(id) {
            return Err("无效的会话标识。".into());
        }
        let format = tmux_fields::format(&["session_created", "#{?pane_current_path,#{q:pane_current_path},#{q:pane_start_path}}"]);
        let output = self.capture(format!("{TMUX} display-message -p -t '={id}:' '{format}'")).await?;
        let [since, root]: [String; 2] = tmux_fields::split(output.trim_end_matches('\n'), 2)
            .and_then(|fields| fields.try_into().ok()).ok_or("找不到会话目录。")?;
        if !root.starts_with('/') || root.len() > 4096 {
            return Err("找不到会话目录。".into());
        }
        Ok((root, since.parse().map_err(|_| "无法读取会话开始时间。")?))
    }

    /// A new SFTP session for transfers the user started (downloads, uploads, saves).
    pub async fn sftp(&self) -> Result<FileConnection, SshError> {
        self.sftp_session(false).await
    }

    /// The SFTP session listings and previews share (T-10). It lives as long as its SSH connection, so a request
    /// skips the three round trips of a new channel, and it keeps few reads in flight on a slow link.
    pub async fn files(&self) -> Result<FileConnection, SshError> {
        let Some(remote) = self.0.as_ref().filter(|remote| remote.daemon.is_none()) else {
            return self.sftp_session(true).await;
        };
        let mut cached = remote.files.lock().await;
        if let Some((handle, sftp)) = cached.as_ref() {
            let current = remote.connection.lock().await.clone();
            if current.is_some_and(|current| Arc::ptr_eq(&current, handle) && !current.is_closed()) {
                return Ok(FileConnection { _connection: Some(handle.clone()), _process: None, sftp: sftp.clone() });
            }
        }
        let connection = self.sftp_session(true).await?;
        *cached = connection._connection.clone().map(|handle| (handle, connection.sftp.clone()));
        Ok(connection)
    }

    /// Drops the shared session after the link failed, so the next request opens a new channel.
    pub async fn forget_files(&self) {
        if let Some(remote) = self.0.as_ref() {
            *remote.files.lock().await = None;
        }
    }

    async fn sftp_session(&self, interactive: bool) -> Result<FileConnection, SshError> {
        self.require_agent_machine()?;
        if self.0.is_none() {
            return local::sftp().await;
        }
        if let Some(client) = self.0.as_ref().and_then(|remote| remote.daemon.as_ref()) {
            return Ok(FileConnection { _connection: None, _process: None, sftp: client.sftp().await? });
        }
        let handle = self.open().await?;
        let sftp = timeout(SSH_TIMEOUT, async {
            let started = std::time::Instant::now();
            let mut channel = handle
                .channel_open_session()
                .await
                .map_err(|error| format!("无法打开 SFTP 通道：{error}"))?;
            let round_trip = started.elapsed();
            channel
                .request_subsystem(true, "sftp")
                .await
                .map_err(|error| format!("无法请求 SFTP：{error}"))?;
            wait_for_request_reply(&mut channel, "启动 SFTP").await?;
            russh_sftp::client::SftpSession::new_with_config(channel.into_stream(), sftp_config(interactive, round_trip))
                .await
                .map_err(|error| SshError::from(format!("无法初始化 SFTP：{error}")))
        })
        .await
        .map_err(|_| "连接远端文件系统超时。")??;
        Ok(FileConnection {
            _connection: Some(handle),
            _process: None,
            sftp: Arc::new(sftp),
        })
    }

    pub async fn attach(
        &self,
        id: &str,
        cols: u32,
        rows: u32,
        read_only: bool,
    ) -> Result<Terminal, SshError> {
        self.require_agent_machine()?;
        if !valid_session(id) {
            return Err("无效的会话标识。".into());
        }
        // A hosted workspace retires its old writer by attachment ID. tmux -d
        // would also detach every viewer, including one that just connected.
        let option = if read_only { "-r" } else if cfg!(happiest_server) { "" } else { "-d" };
        let attach = format!("attach-session {option} -t '={id}'");
        if self.relay().is_some() {
            // A Web terminal starts a fresh shell with its own PATH.
            let binary = self.capture(r#"command -v "${HAPPIEST_TMUX:-tmux}""#.into()).await?;
            let binary = binary.trim_end();
            if !binary.starts_with('/') || binary.chars().any(char::is_control) {
                return Err("无法确定远端 tmux 客户端路径。".into());
            }
            let command = format!("exec env -u TMUX -u TMUX_PANE {} -u -L happiest-prototype -f /dev/null {attach}", shell_quote(binary));
            return self.open_terminal(cols, rows, Some(command)).await;
        }
        let mouse_setup = codex_mouse_setup(id);
        let command = format!(
            "{REMOTE_PATH}{TMUX_CLIENT}{mouse_setup}stty iutf8 2>/dev/null || :; \
             {TMUX} set-environment -g LANG \"$LANG\" \\; set-environment -g LC_CTYPE \"$LC_CTYPE\" >/dev/null 2>&1 || :; \
             {TMUX} set-option -s set-clipboard on >/dev/null 2>&1 || :; \
             {TMUX} set-option -s get-clipboard off >/dev/null 2>&1 || :; \
             case \"$(\"${{HAPPIEST_TMUX:-tmux}}\" -V)\" in \
             'tmux 1.'*|'tmux 2.'*|'tmux 3.'[0-3]|'tmux 3.'[0-3][a-z]*) exec {TMUX} {attach} ;; \
             *) exec {TMUX} -T clipboard,hyperlinks {attach} ;; esac"
        );
        self.open_terminal(cols, rows, Some(command)).await
    }

    pub async fn session_terminal_state(
        &self,
        id: &str,
    ) -> Result<Option<SessionTerminalState>, SshError> {
        self.require_agent_machine()?;
        if !valid_session(id) {
            return Err("无效的会话标识。".into());
        }
        let report = self.capture(format!(
            "command -v tmux >/dev/null || exit 1; {TMUX} has-session -t '={id}' 2>/dev/null || exit 0; \
             {TMUX} display-message -p -t '{id}:' '#{{pane_dead}} #{{session_attached}} #{{window_width}} #{{session_created}}'"
        )).await?;
        let mut fields = report.split_whitespace();
        if fields.next() != Some("0") {
            return Ok(None);
        }
        let clients = fields.next().and_then(|field| field.parse::<u32>().ok())
            .ok_or("无法读取会话当前连接状态。")?;
        Ok(Some(SessionTerminalState {
            attached: clients > 0,
            window_cols: fields.next().and_then(|field| field.parse().ok()),
            #[cfg(happiest_server)]
            clients,
            #[cfg(happiest_server)]
            created_at: fields.next().and_then(|field| field.parse().ok()),
        }))
    }

    pub async fn temporary_terminal(
        &self,
        cols: u32,
        rows: u32,
        agent: Option<Agent>,
        cwd: Option<String>,
    ) -> Result<Terminal, SshError> {
        let command = match agent {
            Some(agent) => {
                self.require_agent_machine()?;
                Some(ephemeral_agent_command(agent, cwd.as_deref().unwrap_or(""))?)
            }
            None => None,
        };
        self.open_terminal(cols, rows, command).await
    }

    async fn open_terminal(
        &self,
        cols: u32,
        rows: u32,
        command: Option<String>,
    ) -> Result<Terminal, SshError> {
        if self.0.is_none() {
            let (cols, rows) = terminal_size(cols, rows);
            return local::LocalTerminal::open(cols, rows, command)
                .await
                .map(|terminal| Terminal(TerminalTransport::Local(terminal)));
        }
        if let Some(client) = self.relay() {
            let (cols, rows) = terminal_size(cols, rows);
            let stream = client.terminal(command, cols, rows).await?;
            return Ok(Terminal(TerminalTransport::Daemon(client.clone(), stream)));
        }
        let handle = self.open().await?;
        let shell_locale = if command.is_none() {
            Self::capture_on(&Execution::Ssh(handle.clone()), "printf '%s' \"$LC_CTYPE\"".into(), SSH_TIMEOUT).await.ok()
                .filter(|locale| !locale.is_empty() && locale.len() < 64 && locale.bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || b"_.@-".contains(&byte)))
        } else { None };
        let channel = timeout(SSH_TIMEOUT, async {
            let mut channel = handle
                .channel_open_session()
                .await
                .map_err(|error| format!("无法打开 SSH 会话通道：{error}"))?;
            let (cols, rows) = terminal_size(cols, rows);
            channel
                .request_pty(true, "xterm-256color", cols, rows, 0, 0, &[])
                .await
                .map_err(|error| format!("无法发送 SSH PTY 请求：{error}"))?;
            wait_for_request_reply(&mut channel, "分配 SSH 伪终端（PTY）").await?;

            if let Some(command) = command {
                channel
                    .exec(true, command)
                    .await
                    .map_err(|error| format!("无法发送 SSH 终端命令：{error}"))?;
                wait_for_request_reply(&mut channel, "执行 tmux 接回命令").await?;
            } else {
                if let Some(locale) = shell_locale {
                    let _ = channel.set_env(false, "LANG", &locale).await;
                    let _ = channel.set_env(false, "LC_CTYPE", &locale).await;
                }
                channel
                    .request_shell(true)
                    .await
                    .map_err(|error| format!("无法启动 SSH 登录 shell：{error}"))?;
                wait_for_request_reply(&mut channel, "启动 SSH 登录 shell").await?;
            }
            Ok::<_, SshError>(channel)
        })
        .await
        .map_err(|_| "等待机器确认终端请求超时。")??;

        Ok(Terminal(TerminalTransport::Remote {
            _connection: handle,
            channel,
        }))
    }
}

async fn wait_for_request_reply(
    channel: &mut russh::Channel<client::Msg>,
    request: &str,
) -> Result<(), SshError> {
    loop {
        if let Some(reply) = request_reply(channel.wait().await, request) {
            return reply;
        }
    }
}

fn request_reply(message: Option<ChannelMsg>, request: &str) -> Option<Result<(), SshError>> {
    let error = match message {
        Some(ChannelMsg::Success) => return Some(Ok(())),
        // OpenSSH can adjust the flow-control window before acknowledging exec.
        Some(ChannelMsg::WindowAdjusted { .. }) => return None,
        Some(ChannelMsg::Failure) => format!("机器拒绝{request}。"),
        None
        | Some(
            ChannelMsg::Close
            | ChannelMsg::Eof
            | ChannelMsg::ExitStatus { .. }
            | ChannelMsg::ExitSignal { .. },
        ) => {
            format!("机器在确认{request}前关闭了 SSH 通道。")
        }
        Some(_) => format!("等待机器确认{request}时收到意外的 SSH 通道消息。"),
    };
    Some(Err(error.into()))
}

fn terminal_size(cols: u32, rows: u32) -> (u32, u32) {
    (cols.clamp(2, 500), rows.clamp(2, 300))
}

pub struct Terminal(TerminalTransport);

enum TerminalTransport {
    Daemon(Arc<crate::very_happy::Daemon>, crate::very_happy::Stream),
    Remote {
        _connection: Arc<ConnectionHandle>,
        channel: russh::Channel<client::Msg>,
    },
    Local(local::LocalTerminal),
    #[cfg(not(happiest_server))]
    Paired(PairedTerminal),
}

pub struct FileConnection {
    _connection: Option<Arc<ConnectionHandle>>,
    _process: Option<tokio::process::Child>,
    pub sftp: Arc<russh_sftp::client::SftpSession>,
}

impl Terminal {
    #[cfg(not(happiest_server))]
    pub(crate) fn paired(terminal: PairedTerminal) -> Self {
        Self(TerminalTransport::Paired(terminal))
    }

    pub async fn close(&self) {
        match &self.0 {
            TerminalTransport::Remote { channel, .. } => {
                let _ = timeout(Duration::from_secs(2), channel.close()).await;
            }
            TerminalTransport::Daemon(..) => {},
            TerminalTransport::Local(terminal) => terminal.close(),
            #[cfg(not(happiest_server))]
            TerminalTransport::Paired(terminal) => terminal.close().await,
        }
    }

    pub async fn receive(&mut self) -> Option<ChannelMsg> {
        match &mut self.0 {
            TerminalTransport::Remote { channel, .. } => channel.wait().await,
            TerminalTransport::Daemon(_, stream) => stream.receive.recv().await.map(|data| ChannelMsg::Data { data: data.into() }),
            TerminalTransport::Local(terminal) => terminal
                .receive()
                .await
                .map(|data| ChannelMsg::Data { data: data.into() }),
            #[cfg(not(happiest_server))]
            TerminalTransport::Paired(terminal) => terminal.receive().await,
        }
    }

    pub async fn input(&self, bytes: Vec<u8>) -> Result<(), SshError> {
        match &self.0 {
            TerminalTransport::Remote { channel, .. } => {
                timeout(Duration::from_secs(4), channel.data_bytes(bytes))
                    .await
                    .map_err(|_| "SSH 终端输入超时。")?
                    .map_err(|error| error.to_string().into())
            }
            TerminalTransport::Daemon(_, stream) => {
                use base64::{engine::general_purpose::STANDARD, Engine};
                stream.call(serde_json::json!({"op":"input","data":STANDARD.encode(bytes)})).await
            }
            TerminalTransport::Local(terminal) => terminal.input(bytes).await,
            #[cfg(not(happiest_server))]
            TerminalTransport::Paired(terminal) => {
                use base64::{engine::general_purpose::STANDARD, Engine};
                terminal
                    .send(MacTerminalCommand::Input {
                        data: STANDARD.encode(bytes),
                    })
                    .await
            }
        }
    }

    pub(crate) async fn stage_tied(&mut self, text: String) -> Result<bool, SshError> {
        match &mut self.0 {
            #[cfg(not(happiest_server))]
            TerminalTransport::Paired(terminal) => terminal.stage_tied(text).await,
            _ => self.input(tied_paste(&text)?).await.map(|()| true),
        }
    }

    pub fn scroll_history(
        &self,
        id: &str,
        lines: i32,
    ) -> impl std::future::Future<Output = Result<(), SshError>> + Send + 'static {
        let (connection, paired) = match &self.0 {
            TerminalTransport::Remote { _connection, .. } => (Some(Arc::new(Execution::Ssh(_connection.clone()))), None),
            TerminalTransport::Daemon(client, _) => (Some(Arc::new(Execution::Daemon(client.clone()))), None),
            TerminalTransport::Local(_) => (None, None),
            #[cfg(not(happiest_server))]
            TerminalTransport::Paired(terminal) => (
                None,
                Some(terminal.send(MacTerminalCommand::Scroll { lines })),
            ),
        };
        #[cfg(happiest_server)]
        let paired: Option<std::future::Ready<Result<(), SshError>>> = paired;
        let id = id.to_owned();
        async move {
            if let Some(operation) = paired {
                operation.await
            } else {
                scroll_tmux_history(connection, &id, lines).await
            }
        }
    }

    pub async fn resize(&self, cols: u32, rows: u32) -> Result<(), SshError> {
        let (cols, rows) = terminal_size(cols, rows);
        match &self.0 {
            TerminalTransport::Remote { channel, .. } => channel
                .window_change(cols, rows, 0, 0)
                .await
                .map_err(|error| error.to_string().into()),
            TerminalTransport::Daemon(_, stream) => stream.call(serde_json::json!({"op":"resize","cols":cols,"rows":rows})).await,
            TerminalTransport::Local(terminal) => terminal.resize(cols, rows),
            #[cfg(not(happiest_server))]
            TerminalTransport::Paired(terminal) => {
                terminal
                    .send(MacTerminalCommand::Resize { cols, rows })
                    .await
            }
        }
    }
}

fn codex_mouse_setup(id: &str) -> String {
    if Agent::from_session(id) == Some(Agent::Codex) {
        // Codex follows the containing session's mouse policy. tmux 3.4
        // defaults to off; scope this to the managed session, never the server.
        format!("{TMUX} set-option -t '{id}' mouse on; ")
    } else { String::new() }
}

async fn scroll_tmux_history(
    connection: Option<Arc<Execution>>,
    id: &str,
    lines: i32,
) -> Result<(), SshError> {
    if !valid_session(id) {
        return Err("此终端没有会话历史。".into());
    }
    let target = format!("'{id}:'");
    let repeat = lines.unsigned_abs().clamp(1, 120);
    let step = if lines == 0 {
        "cancel"
    } else if lines < 0 {
        "scroll-up"
    } else {
        "scroll-down-and-cancel"
    };
    let enter = if lines < 0 {
        format!(
            "if-shell -F -t {target} '#{{==:#{{pane_in_mode}},0}}' {} \\; ",
            shell_quote(&format!("copy-mode -e -t {target}"))
        )
    } else {
        String::new()
    };
    let command = format!(
        "{TMUX} {enter}if-shell -F -t {target} '#{{==:#{{pane_mode}},copy-mode}}' {}",
        shell_quote(&format!("send-keys -t {target} -X -N {repeat} {step}"))
    );
    let command = if lines == 0 {
        command
    } else {
        // A wheel during a TUI handoff can leave tmux in copy mode. Once the
        // alternate-screen app captures the mouse again, scroll the app rather
        // than keeping it trapped in tmux's (often empty) history.
        let button = if lines < 0 { 64 } else { 65 };
        let ticks = repeat.div_ceil(3);
        let mouse_setup = codex_mouse_setup(id);
        let codex = if mouse_setup.is_empty() { 0 } else { 1 };
        format!(
            r#"{mouse_setup}state=$({TMUX} display-message -p -t {target} '#{{pane_in_mode}} #{{alternate_on}} #{{mouse_sgr_flag}} #{{pane_width}} #{{pane_height}}') || exit
set -- $state
if [ "$#" -eq 5 ] && [ "$2:$3" = "1:1" ]; then
    wheel=$(printf '\033[<{button};%s;%sM' "$(( ($4 + 1) / 2 ))" "$(( ($5 + 1) / 2 ))")
    input='' i=0
    while [ "$i" -lt {ticks} ]; do input="$input$wheel"; i=$((i + 1)); done
    exec {TMUX} if-shell -F -t {target} '#{{==:#{{pane_mode}},copy-mode}}' "send-keys -t {target} -X cancel" \; \
        if-shell -F -t {target} '#{{&&:#{{==:#{{pane_in_mode}},0}},#{{&&:#{{alternate_on}},#{{mouse_sgr_flag}}}}}}' "send-keys -t {target} -l '$input'"
fi
if [ "{codex}:$2" = "1:1" ]; then
    # The live mouse-policy refresh can lag. Do not enter empty tmux history
    # or inject mouse bytes into an app which has not enabled capture yet.
    exec {TMUX} if-shell -F -t {target} '#{{==:#{{pane_mode}},copy-mode}}' "send-keys -t {target} -X cancel"
fi
{command}"#
        )
    };
    let command = format!("/bin/sh -c {}", shell_quote(&command));
    let timeout = Duration::from_secs(3);
    match connection {
        Some(handle) => Machine::capture_on(&handle, command, timeout).await?,
        None => local::capture(command, timeout).await?,
    };
    Ok(())
}

#[cfg(test)]
mod tests;
#[cfg(test)]
mod weak_network_bench;
