use super::{transport, Link};
use crate::SshError;
use serde_json::{json, Value};
use std::{collections::HashMap, sync::Mutex, time::Duration};
use tokio::{
    io::AsyncWriteExt,
    net::{TcpListener, TcpStream},
    task::{JoinHandle, JoinSet},
    time::timeout,
};
use uuid::Uuid;

#[derive(Default)]
pub struct Ports(Mutex<HashMap<Uuid, Listener>>);
struct Listener {
    preferred: u16,
    port: u16,
    machine: String,
    task: JoinHandle<()>,
}
impl Drop for Listener {
    fn drop(&mut self) {
        self.task.abort();
    }
}

async fn serve(link: &Link, machine: &str, id: Uuid, mut local: TcpStream) -> Result<(), SshError> {
    local.set_nodelay(true).map_err(|_| transport::offline())?;
    let (mut wire, _) =
        transport::open(link, json!({"type":"tunnel","id":id,"machineId":machine})).await?;
    let response = timeout(Duration::from_secs(30), transport::receive(&mut wire))
        .await
        .map_err(|_| transport::offline())??;
    if response["value"] != true {
        return Err("端口转发未启动。".into());
    }
    // The TLS read that acknowledged the tunnel can also contain the
    // destination's first bytes (e.g. an SSH greeting). Keep them in order.
    let mut parts = wire.into_parts();
    local
        .write_all(&parts.read_buf)
        .await
        .map_err(|_| transport::offline())?;
    let _ = tokio::io::copy_bidirectional(&mut local, &mut parts.io).await;
    Ok(())
}

impl Ports {
    pub fn clear(&self) {
        self.0.lock().unwrap().clear();
    }
    pub async fn apply(
        &self,
        link: &Link,
        command: &str,
        args: &Value,
        result: &mut Value,
    ) -> Result<(), SshError> {
        if command == "stop_port_forward" {
            if let Ok(id) = serde_json::from_value(args["id"].clone()) {
                self.0.lock().unwrap().remove(&id);
            }
            return Ok(());
        }
        let rows = match result.as_array_mut() {
            Some(list) => &mut list[..],
            None => std::slice::from_mut(result),
        };
        let mut active = self.0.lock().unwrap();
        if command == "workspace_forwards" || command == "list_port_forwards" {
            active.retain(|id, item| {
                (command == "list_port_forwards" && args["machineId"] != item.machine)
                    || rows
                        .iter()
                        .any(|row| row["id"] == id.to_string() && row["active"] == true)
            });
        }
        for row in rows {
            if row["active"] != true {
                continue;
            }
            let id: Uuid =
                serde_json::from_value(row["id"].clone()).map_err(|_| "无效的转发标识。")?;
            let machine = row["machineId"]
                .as_str()
                .ok_or("未找到转发机器。")?
                .to_string();
            let port = serde_json::from_value::<u16>(row["localPort"].clone())
                .ok()
                .filter(|p| *p != 0)
                .ok_or("无效的转发端口。")?;
            if let Some(entry) = active.get(&id).filter(|entry| {
                entry.preferred == port && entry.machine == machine && !entry.task.is_finished()
            }) {
                row["localPort"] = json!(entry.port);
                continue;
            }
            active.remove(&id);
            let preferred = port;
            let listener = std::net::TcpListener::bind(("127.0.0.1", preferred))
                .or_else(|err| {
                    if row["automatic"] != true {
                        return Err(err);
                    }
                    std::net::TcpListener::bind(("127.0.0.1", 0))
                })
                .and_then(|s| {
                    s.set_nonblocking(true)?;
                    TcpListener::from_std(s)
                });
            let listener = match listener {
                Ok(s) => s,
                Err(_) => {
                    row["active"] = json!(false);
                    row["error"] = json!(format!(
                        "此设备无法监听 127.0.0.1:{port}，请检查端口占用后重试。"
                    ));
                    continue;
                }
            };
            let port = listener
                .local_addr()
                .map_err(|_| "无法获取本机端口。")?
                .port();
            row["localPort"] = json!(port);
            let owner = link.clone();
            let key = machine.clone();
            let task = tokio::spawn(async move {
                let mut jobs = JoinSet::new();
                loop {
                    tokio::select! {
                        _ = jobs.join_next(), if !jobs.is_empty() => {}
                        socket = listener.accept(), if jobs.len() < 128 => {
                            let Ok((local, _)) = socket else { break };
                            let (owner, machine) = (owner.clone(), key.clone());
                            jobs.spawn(async move { let _ = serve(&owner, &machine, id, local).await; });
                        }
                    }
                }
            });
            active.insert(
                id,
                Listener {
                    preferred,
                    port,
                    machine,
                    task,
                },
            );
        }
        Ok(())
    }
}
