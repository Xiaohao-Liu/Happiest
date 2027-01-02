use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeIdentity {
    pub node_id: String,
    pub dns_name: String,
}

impl NodeIdentity {
    pub fn valid(&self) -> bool {
        !self.node_id.is_empty() && self.node_id.len() <= 128
            && self.node_id.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
            && (self.dns_name.is_empty() || valid_dns(&self.dns_name))
    }
}

fn valid_dns(name: &str) -> bool {
    !name.is_empty() && name.len() <= 253 && name.split('.').all(|label| {
        !label.is_empty() && label.len() <= 63 && !label.starts_with('-') && !label.ends_with('-')
            && label.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
    })
}

#[cfg(any(happiest_server, target_os = "macos", test))]
mod status {
    use super::{NodeIdentity, valid_dns};
    use serde::{Deserialize, Serialize};
    use std::{collections::HashMap, net::IpAddr};

    #[derive(Default, Deserialize)]
    #[serde(default, rename_all = "PascalCase")]
    struct RawStatus {
        backend_state: String,
        #[serde(rename = "Self")]
        own: Option<RawPeer>,
        peer: Option<HashMap<String, RawPeer>>,
        user: Option<HashMap<u64, User>>,
        current_tailnet: Option<Tailnet>,
        #[serde(rename = "MagicDNSSuffix")]
        magic_dns_suffix: String,
    }

    #[derive(Default, Deserialize)]
    #[serde(default, rename_all = "PascalCase")]
    struct RawPeer {
        #[serde(rename = "ID")]
        id: String,
        host_name: String,
        #[serde(rename = "DNSName")]
        dns_name: String,
        #[serde(rename = "OS")]
        os: String,
        online: Option<bool>,
        #[serde(rename = "TailscaleIPs")]
        addresses: Option<Vec<IpAddr>>,
        last_seen: String,
        #[serde(rename = "UserID")]
        user_id: u64,
    }

    #[derive(Default, Deserialize)]
    #[serde(default, rename_all = "PascalCase")]
    struct User { login_name: String }

    #[derive(Default, Deserialize)]
    #[serde(default, rename_all = "PascalCase")]
    struct Tailnet { name: String }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    pub struct Peer {
        #[serde(flatten)]
        identity: NodeIdentity,
        host_name: String,
        os: String,
        online: Option<bool>,
        addresses: Vec<IpAddr>,
        last_seen: Option<String>,
    }

    #[derive(Default, Serialize)]
    #[serde(rename_all = "camelCase")]
    pub struct Status {
        pub state: &'static str,
        tailnet: String,
        account: String,
        peers: Vec<Peer>,
    }

    impl Status { pub(super) fn with_state(state: &'static str) -> Self { Self { state, ..Default::default() } } }

    pub(super) fn parse(data: &[u8]) -> serde_json::Result<Status> {
        let raw: RawStatus = serde_json::from_slice(data)?;
        let state = match raw.backend_state.as_str() {
            "Running" => "running",
            "NeedsLogin" => "needsLogin",
            "Stopped" => "stopped",
            "Starting" => "starting",
            _ => "unavailable",
        };
        if state != "running" {
            return Ok(Status::with_state(state));
        }
        let own = raw.own.as_ref();
        let mut peers: Vec<_> = raw.peer.unwrap_or_default().into_values().filter_map(|peer| {
            if own.is_some_and(|own| peer.id == own.id) { return None; }
            let dns = peer.dns_name.trim_end_matches('.');
            let identity = NodeIdentity { node_id: peer.id, dns_name: if valid_dns(dns) { dns.to_ascii_lowercase() } else { String::new() } };
            let addresses = peer.addresses.unwrap_or_default();
            if !identity.valid() || (identity.dns_name.is_empty() && addresses.is_empty()) { return None; }
            let last_seen = (!peer.last_seen.is_empty() && !peer.last_seen.starts_with("0001-")).then_some(peer.last_seen);
            Some(Peer { identity, host_name: peer.host_name.chars().take(128).collect(), os: peer.os,
                online: peer.online, addresses, last_seen })
        }).collect();
        peers.sort_by(|a, b| b.online.cmp(&a.online).then(a.host_name.to_lowercase().cmp(&b.host_name.to_lowercase()))
            .then(a.identity.node_id.cmp(&b.identity.node_id)));
        Ok(Status { state, peers, tailnet: raw.current_tailnet.map(|tailnet| tailnet.name).filter(|name| !name.is_empty())
            .unwrap_or(raw.magic_dns_suffix),
            account: own.and_then(|own| raw.user.and_then(|users| users.get(&own.user_id).map(|user| user.login_name.clone()))).unwrap_or_default() })
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use serde_json::{json, to_value};
        #[test]
        fn parses_running_peers_without_private_fields_or_self() {
            let payload = json!({"BackendState":"Running","AuthURL":"never return this","Self":{"ID":"local","UserID":3},
                "CurrentTailnet":{"Name":"example"},"User":{"3":{"LoginName":"user@example.test"}},
                "Peer":{"self":{"ID":"local","DNSName":"self.example."},"device":{"ID":"node","HostName":"work",
                    "DNSName":"Work.Example.","OS":"linux","Online":false,"TailscaleIPs":["100.64.0.2","fd7a:115c:a1e0::2"],
                    "LastSeen":"2026-12-15T03:00:00Z","PublicKey":"private metadata"},"empty":{} }});
            let result = to_value(parse(payload.to_string().as_bytes()).unwrap()).unwrap();
            assert_eq!(result, json!({"state":"running","tailnet":"example","account":"user@example.test","peers":[{
                "nodeId":"node","hostName":"work","dnsName":"work.example","os":"linux","online":false,
                "addresses":["100.64.0.2","fd7a:115c:a1e0::2"],"lastSeen":"2026-12-15T03:00:00Z"
            }]}));
        }

        #[test]
        fn distinguishes_logged_out_states_and_handles_missing_fields() {
            for (state, expected) in [("NeedsLogin","needsLogin"),("Stopped","stopped"),("","unavailable")] {
                let raw = json!({"BackendState":state,"Peer":null});
                let result = parse(raw.to_string().as_bytes()).unwrap();
                assert_eq!(result.state, expected);
                assert!(result.peers.is_empty());
            }
            assert!(parse(br#"{"BackendState":"Running","Peer":null}"#).unwrap().peers.is_empty());
            let raw = br#"{"BackendState":"Running","Peer":{"node":{"ID":"id","TailscaleIPs":["fd7a:115c:a1e0::3"]}}}"#;
            let result = parse(raw).unwrap();
            assert_eq!(result.peers[0].identity.dns_name, "");
            assert_eq!(result.peers[0].online, None);
            assert_eq!(result.peers[0].addresses[0].to_string(), "fd7a:115c:a1e0::3");
        }
    }
}

#[cfg(any(happiest_server, target_os = "macos"))]
fn cli() -> Option<tokio::process::Command> {
    use std::{path::Path, process::Stdio};
    let path = ["/usr/bin/tailscale", "/usr/local/bin/tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale",
        "/opt/homebrew/bin/tailscale"].into_iter().find(|path| Path::new(path).is_file())?;
    let mut command = tokio::process::Command::new(path);
    command.env("TAILSCALE_BE_CLI", "1").stdin(Stdio::null()).stderr(Stdio::null()).kill_on_drop(true);
    Some(command)
}

#[cfg(any(happiest_server, target_os = "macos"))]
#[cfg_attr(not(happiest_server), tauri::command)]
pub(crate) async fn tailscale_status() -> status::Status {
    use std::time::Duration;
    let Some(mut command) = cli() else { return status::Status::with_state("missing"); };
    let output = tokio::time::timeout(Duration::from_secs(5), command.args(["status", "--json"]).output()).await;
    if let Ok(Ok(output)) = output {
        if let Ok(status) = status::parse(&output.stdout) { return status; }
    }
    status::Status::with_state("unavailable")
}

#[cfg(all(not(happiest_server), target_os = "macos"))]
#[tauri::command]
pub(crate) async fn tailscale_login() -> Result<bool, ()> {
    use std::{process::Stdio, time::Duration};
    static LOGIN: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let Ok(_guard) = LOGIN.try_lock() else { return Ok(true); };
    let mut command = cli().ok_or(())?;
    match tokio::time::timeout(Duration::from_secs(120), command.arg("login").stdout(Stdio::null()).status()).await {
        Ok(Ok(status)) => Ok(status.success()),
        _ => Ok(false),
    }
}
