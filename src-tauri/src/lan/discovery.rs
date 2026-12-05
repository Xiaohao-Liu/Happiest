#[cfg(target_os = "android")]
use std::net::SocketAddrV4;
use std::{
    io,
    net::{Ipv4Addr, SocketAddr},
};

use if_addrs::IfAddr;
use serde::{Deserialize, Serialize};
use tokio::net::UdpSocket;
use uuid::Uuid;

use super::protocol::{is_lan, PORT};

const MAGIC: &str = "happiest-discover:1";

#[derive(Serialize, Deserialize)]
struct Beacon {
    service: String,
    nonce: Uuid,
    name: String,
}

fn interfaces() -> io::Result<Vec<if_addrs::Ifv4Addr>> {
    Ok(if_addrs::get_if_addrs()?
        .into_iter()
        .filter_map(|interface| match interface.addr {
            IfAddr::V4(addr) if is_lan(addr.ip) && (1..32).contains(&addr.prefixlen) => Some(addr),
            _ => None,
        })
        .collect())
}

fn is_neighbor(address: Ipv4Addr, interfaces: &[if_addrs::Ifv4Addr]) -> bool {
    is_lan(address)
        && interfaces.iter().any(|network| {
            let mask = u32::from(network.netmask);
            mask != 0
                && mask != u32::MAX
                && (u32::from(address) & mask) == (u32::from(network.ip) & mask)
        })
}

#[cfg(any(target_os = "macos", test))]
fn reply(request: &[u8], name: &str) -> Option<Vec<u8>> {
    let nonce = std::str::from_utf8(request).ok()?.strip_prefix(MAGIC)?;
    let nonce = Uuid::parse_str(nonce).ok()?;
    if name.is_empty() {
        return None;
    }
    serde_json::to_vec(&Beacon {
        service: MAGIC.into(),
        nonce,
        name: name.into(),
    })
    .ok()
}

#[cfg(target_os = "macos")]
pub async fn advertise_mac() {
    let Ok(socket) = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, PORT)).await else {
        return;
    };
    let name = crate::ssh::Machine::local()
        .capture("/usr/sbin/scutil --get ComputerName 2>/dev/null || hostname -s".into())
        .await
        .unwrap_or_else(|_| "Mac".into());
    let name = name
        .trim()
        .chars()
        .filter(|c| !c.is_control())
        .take(80)
        .collect::<String>();
    let mut request = [0; 128];
    while let Ok((size, SocketAddr::V4(peer))) = socket.recv_from(&mut request).await {
        let Some(answer) = reply(&request[..size], &name) else {
            continue;
        };
        if interfaces().is_ok_and(|networks| is_neighbor(*peer.ip(), &networks)) {
            let _ = socket.send_to(&answer, peer).await;
        }
    }
}

#[cfg(target_os = "android")]
#[derive(Serialize, PartialEq, Eq)]
pub struct NearbyMac {
    pub name: String,
    pub host: Ipv4Addr,
}

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn discover_macs() -> Result<Vec<NearbyMac>, String> {
    use std::time::Duration;
    use tokio::time::{timeout_at, Instant};

    let networks = interfaces().map_err(|_| "无法读取局域网接口。")?;
    if networks.is_empty() {
        return Ok(Vec::new());
    }
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0))
        .await
        .map_err(|_| "无法打开局域网发现端口。")?;
    socket
        .set_broadcast(true)
        .map_err(|_| "无法发送局域网发现请求。")?;
    let nonce = Uuid::new_v4();
    let request = format!("{MAGIC}{nonce}");
    let addresses: std::collections::HashSet<_> = networks
        .iter()
        .filter_map(|network| network.broadcast)
        .chain([Ipv4Addr::BROADCAST])
        .collect();
    for address in addresses {
        let _ = socket
            .send_to(request.as_bytes(), SocketAddrV4::new(address, PORT))
            .await;
    }
    let deadline = Instant::now() + Duration::from_millis(700);
    let mut buffer = [0; 1024];
    let mut devices: Vec<NearbyMac> = Vec::new();
    while let Ok(Ok((size, SocketAddr::V4(peer)))) =
        timeout_at(deadline, socket.recv_from(&mut buffer)).await
    {
        if peer.port() != PORT
            || !is_neighbor(*peer.ip(), &networks)
            || devices.iter().any(|device| device.host == *peer.ip())
        {
            continue;
        }
        let Ok(beacon) = serde_json::from_slice::<Beacon>(&buffer[..size]) else {
            continue;
        };
        if beacon.service == MAGIC
            && beacon.nonce == nonce
            && !beacon.name.trim().is_empty()
            && beacon.name.chars().count() <= 80
            && !beacon.name.chars().any(char::is_control)
        {
            devices.push(NearbyMac {
                name: beacon.name,
                host: *peer.ip(),
            });
            if devices.len() == 16 {
                break;
            }
        }
    }
    devices.sort_by(|a, b| a.name.cmp(&b.name).then(a.host.cmp(&b.host)));
    Ok(devices)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn discovery_returns_only_the_host_label_and_the_request_nonce() {
        let responder = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let phone = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let nonce = Uuid::new_v4();
        phone
            .send_to(
                format!("{MAGIC}{nonce}").as_bytes(),
                responder.local_addr().unwrap(),
            )
            .await
            .unwrap();
        let mut buffer = [0; 1024];
        let (size, peer) = responder.recv_from(&mut buffer).await.unwrap();
        let answer = reply(&buffer[..size], "Studio").unwrap();
        responder.send_to(&answer, peer).await.unwrap();
        let (size, _) = phone.recv_from(&mut buffer).await.unwrap();
        let response: serde_json::Value = serde_json::from_slice(&buffer[..size]).unwrap();
        assert_eq!(
            response,
            serde_json::json!({ "service": MAGIC, "nonce": nonce, "name": "Studio" })
        );
        assert!(reply(b"unrecognized", "Studio").is_none());
    }

    #[test]
    fn discovery_requires_a_local_ipv4_subnet() {
        let networks = [if_addrs::Ifv4Addr {
            ip: "192.168.9.1".parse().unwrap(),
            netmask: "255.255.255.0".parse().unwrap(),
            broadcast: Some("192.168.9.255".parse().unwrap()),
            prefixlen: 24,
        }];
        assert!(is_neighbor("192.168.9.72".parse().unwrap(), &networks));
        assert!(!is_neighbor("192.168.10.72".parse().unwrap(), &networks));
    }
}
