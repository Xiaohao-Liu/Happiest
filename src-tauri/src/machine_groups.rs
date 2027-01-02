use crate::{AppState, Machine, SshError};

pub(crate) fn gateway(state: &AppState, id: Option<&str>) -> Result<Option<Machine>, SshError> {
    id.map(|id| {
        let machine = state.machine(id)?;
        if machine.is_local() {
            return Err("Mac 本机不能用作机器组入口。".into());
        }
        Ok(machine)
    })
    .transpose()
}

#[cfg_attr(not(happiest_server), tauri::command)]
pub(crate) async fn probe_gateway_machine(
    state: crate::State<'_, AppState>,
    host: String,
    port: u16,
    gateway_id: String,
) -> Result<bool, SshError> {
    if port == 0 || host.is_empty() || host.len() > 253 || host.chars().any(char::is_control) {
        return Ok(false);
    }
    let Ok(Some(gateway)) = gateway(&state, Some(&gateway_id)) else {
        return Ok(false);
    };
    let peer = "127.0.0.1:0".parse().unwrap();
    Ok(matches!(
        tokio::time::timeout(
            std::time::Duration::from_secs(4),
            gateway.forward_channel(&host, port, peer)
        )
        .await,
        Ok(Ok(_))
    ))
}

fn profile_id(profile: &serde_json::Value) -> Option<String> {
    let port = profile["port"]
        .as_str()?
        .parse::<u16>()
        .ok()
        .filter(|port| *port > 0)?;
    Some(crate::credentials::account(
        profile["host"].as_str()?,
        port,
        profile["username"].as_str()?,
    ))
}

pub(crate) fn member_ids(profiles: &[serde_json::Value]) -> std::collections::HashSet<String> {
    profiles
        .iter()
        .filter(|profile| {
            profile["gatewayId"]
                .as_str()
                .is_some_and(|id| !id.is_empty())
        })
        .filter_map(profile_id)
        .collect()
}

pub(crate) fn augment_tied_read(
    profiles: &[serde_json::Value],
    source: &str,
    operation: &str,
    payload: &mut serde_json::Value,
) {
    if operation != "read" || !payload["after"].is_null() {
        return;
    }
    let Some(payload) = payload.as_object_mut() else {
        return;
    };
    let mut hosts = Vec::new();
    if source != crate::LOCAL_MACHINE {
        for member in profiles
            .iter()
            .filter(|p| p["gatewayId"] == source && p["local"] != true && p["syncMac"] != true)
        {
            let Some(host) = member["host"].as_str().map(str::trim) else {
                continue;
            };
            let Some(user) = member["username"].as_str().map(str::trim) else {
                continue;
            };
            let Some(port) = member["port"]
                .as_str()
                .and_then(|port| port.parse::<u16>().ok())
                .filter(|port| *port > 0)
            else {
                continue;
            };
            let host = host.trim_start_matches('[').trim_end_matches(']');
            if host.is_empty()
                || host.starts_with('-')
                || user.is_empty()
                || user.starts_with('-')
                || user.contains('@')
            {
                continue;
            }
            let address = if host.contains(':') {
                format!("[{host}]")
            } else {
                host.to_owned()
            };
            let destination = format!("{user}@{address}");
            if !crate::ssh::valid_tied_host_target(&destination) {
                continue;
            }
            let label = member["name"]
                .as_str()
                .filter(|name| !name.trim().is_empty())
                .unwrap_or(host);
            let label: String = label
                .chars()
                .map(|c| {
                    if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                        c
                    } else {
                        '-'
                    }
                })
                .skip_while(|c| !c.is_ascii_alphanumeric())
                .take(30)
                .collect();
            hosts.push(serde_json::json!({
                "name": if label.is_empty() { "machine" } else { label.as_str() },
                "destination": destination, "port": port, "jump": null, "note": "",
            }));
        }
    }
    hosts.sort_by_cached_key(|host| {
        (
            host["destination"]
                .as_str()
                .unwrap_or_default()
                .to_ascii_lowercase(),
            host["port"].as_u64(),
            host["name"].as_str().unwrap_or_default().to_owned(),
        )
    });
    payload.insert("groupHosts".into(), serde_json::json!(hosts));
}

#[cfg(test)]
mod tests;
