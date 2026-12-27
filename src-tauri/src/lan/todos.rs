#[cfg(desktop)]
use futures_util::StreamExt;
use serde_json::Value;
use tokio::sync::mpsc;
use tokio::time::timeout;
#[cfg(desktop)]
use tokio::time::{interval_at, Instant};
use crate::{todos::Action, SshError};
use super::{protocol::{self, Link, Reply, Request}, LanState};

pub(crate) async fn todos_action(state: &LanState, action: Action) -> Result<Value, SshError> {
    state.link()?.request(Request::MacTodos { action }).await.map(|(_, value)| value)
}

pub(crate) async fn watch_todos(link: Link, send: mpsc::Sender<Value>) -> Result<(), SshError> {
    let (mut stream, _) = link.request(Request::WatchMacTodos).await?;
    loop {
        let reply = tokio::select! {
            reply = timeout(super::terminal::SILENCE_LIMIT, protocol::receive::<_, Reply>(&mut stream)) => reply,
            _ = send.closed() => return Ok(()),
        };
        let snapshot = reply.map_err(|_| "Todos 的 Mac 连接超时。")?
            .map_err(|_| "Todos 的 Mac 连接已断开。")??;
        if !snapshot.is_null() && send.send(snapshot).await.is_err() { return Ok(()); }
    }
}

#[cfg(desktop)]
pub(crate) async fn serve(stream: &mut super::host::HostStream, allowed: impl Fn() -> bool) -> std::io::Result<()> {
    let (send, mut receive) = mpsc::channel(8);
    protocol::send(stream, &Reply::Ok(Value::Null)).await?;
    let heartbeat = super::terminal::HEARTBEAT;
    let mut ticks = interval_at(Instant::now() + heartbeat, heartbeat);
    let watch = crate::todos::watch_local(send);
    tokio::pin!(watch);
    loop {
        let reply = tokio::select! {
            _ = stream.next() => return Ok(()),
            result = &mut watch => {
                if let Err(error) = result { protocol::send(stream, &Reply::Err(error)).await?; }
                return Ok(());
            }
            snapshot = receive.recv() => match snapshot { Some(snapshot) => Reply::Ok(snapshot), None => return Ok(()) },
            _ = ticks.tick() => Reply::Ok(Value::Null),
        };
        if !allowed() { return Ok(()); }
        timeout(protocol::HANDSHAKE_TIMEOUT, protocol::send(stream, &reply)).await??;
    }
}

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};
use crate::todos::SharedTodos;

pub(super) const CACHE_FILE: &str = "lan-todos.json";

#[derive(Deserialize, Serialize)]
struct CachedTodos {
    pairing: String,
    board: SharedTodos,
}

pub(super) fn save_board(path: &std::path::Path, pairing: String, board: SharedTodos) -> Result<(), SshError> {
    super::save(path, &CachedTodos { pairing, board })
}

pub(super) fn pairing_id(link: &Link) -> String {
    let mut hash = Sha256::new();
    hash.update(link.token.as_bytes());
    hash.update(link.certificate.as_bytes());
    format!("{:x}", hash.finalize())
}

pub(crate) fn cached_todos(app: &AppHandle, state: &LanState) -> Option<SharedTodos> {
    let link = state.phone.lock().ok()?;
    let pairing = pairing_id(link.as_ref()?);
    let saved: CachedTodos = super::load(&super::storage(app, CACHE_FILE).ok()?)?;
    (saved.pairing == pairing).then_some(saved.board)
}

pub(super) fn clear_cache(app: &AppHandle) {
    if let Ok(path) = super::storage(app, CACHE_FILE) {
        let _ = super::delete(&path);
    }
}

pub(crate) async fn watch_shared_todos(
    app: AppHandle, link: Link, send: mpsc::Sender<Value>,
) -> Result<(), SshError> {
    let pairing = pairing_id(&link);
    let (mut stream, _) = link.request(Request::WatchSharedTodos).await?;
    loop {
        let reply = tokio::select! {
            reply = timeout(super::terminal::SILENCE_LIMIT, protocol::receive::<_, Reply>(&mut stream)) => reply,
            _ = send.closed() => return Ok(()),
        };
        let snapshot = reply.map_err(|_| "Todos 的 Mac 连接超时。")?
            .map_err(|_| "Todos 的 Mac 连接已断开。")??;
        if snapshot.is_null() { continue; }
        let board: SharedTodos = serde_json::from_value(snapshot.clone()).map_err(|_| "Mac 返回了无效的 Todos。")?;
        {
            let state = app.state::<LanState>();
            let current = state.phone.lock().unwrap();
            if !current.as_ref().is_some_and(|link| pairing_id(link) == pairing) { return Ok(()); }
            if let Ok(path) = super::storage(&app, CACHE_FILE) {
                let _ = save_board(&path, pairing.clone(), board);
            }
        }
        if send.send(snapshot).await.is_err() { return Ok(()); }
    }
}

#[cfg(desktop)]
pub(crate) fn check_draft_writer(state: &LanState, expected: &str, machine: &str) -> Result<(), SshError> {
    let shared = state.published.lock().unwrap();
    let current = shared.todos.borrow();
    if current.as_ref().is_some_and(|b| b.enabled && b.accepts_instructions && b.writer_key.as_deref() == Some(expected))
        && crate::session_removal::parse_key(expected).is_some_and(|[id,_]| id == machine) {
        Ok(())
    } else {
        Err("Todos 写入会话已更换，请刷新计划。".into())
    }
}

#[cfg(desktop)]
pub(crate) fn publish_todos(state: &LanState, mut board: SharedTodos) {
    if !board.enabled { board = SharedTodos::default(); }
    if board.writer_key.as_ref().is_some_and(|key| key.len() > 1_024) ||
        board.snapshot.as_ref().is_some_and(|value| value.to_string().len() > 192 * 1024)
    {
        return;
    }
    board.accepts_instructions = board.enabled && board.writer_key.as_deref()
        .and_then(crate::session_removal::parse_key).is_some();
    state.published.lock().unwrap().todos.send_if_modified(|previous| {
        if previous.as_ref().is_some_and(|current| current == &board ||
            (board.enabled && board.snapshot.is_none() && current.snapshot.is_some() && current.writer_key == board.writer_key))
        {
            // A window may publish its settings before its first snapshot arrives.
            return false;
        }
        *previous = Some(board);
        true
    });
}

#[cfg(desktop)]
pub(crate) async fn serve_shared(
    stream: &mut super::host::HostStream,
    mut source: tokio::sync::watch::Receiver<Option<SharedTodos>>,
    allowed: impl Fn() -> bool,
) -> std::io::Result<()> {
    protocol::send(stream, &Reply::Ok(Value::Null)).await?;
    let heartbeat = super::terminal::HEARTBEAT;
    let mut ticks = interval_at(Instant::now() + heartbeat, heartbeat);
    loop {
        if !allowed() { return Ok(()); }
        let board = source.borrow_and_update().clone();
        if let Some(board) = board {
            let reply = Reply::Ok(serde_json::to_value(board).map_err(std::io::Error::other)?);
            timeout(protocol::HANDSHAKE_TIMEOUT, protocol::send(stream, &reply)).await??;
        }
        loop {
            tokio::select! {
                _ = stream.next() => return Ok(()),
                changed = source.changed() => {
                    if changed.is_err() { return Ok(()); }
                    break;
                }
                _ = ticks.tick() => {
                    if !allowed() { return Ok(()); }
                    timeout(protocol::HANDSHAKE_TIMEOUT, protocol::send(stream, &Reply::Ok(Value::Null))).await??;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::Ipv4Addr;

    #[test]
    fn cache_identity_follows_the_pairing_through_an_address_change() {
        let mut link = Link { addresses: vec![Ipv4Addr::LOCALHOST], port: 47728, certificate: "paired".into(),
            token: uuid::Uuid::new_v4(), manual_address: None, display_name: None };
        let initial = pairing_id(&link);
        link.addresses = vec![Ipv4Addr::new(192, 0, 2, 5)];
        link.port = 47900;
        assert_eq!(pairing_id(&link), initial);
        link.certificate = "other".into();
        assert_ne!(pairing_id(&link), initial);
        link.certificate = "paired".into();
        link.token = uuid::Uuid::new_v4();
        assert_ne!(pairing_id(&link), initial);
    }
}

#[cfg(all(test, desktop))]
#[test]
fn council_plan_requires_the_current_writer_and_machine() {
    let state = LanState::default();
    let writer = serde_json::json!(["local", format!("codex-{}",uuid::Uuid::new_v4())]).to_string();
    let other = serde_json::json!(["local", format!("codex-{}",uuid::Uuid::new_v4())]).to_string();
    assert!(check_draft_writer(&state, &writer, "local").is_err());
    publish_todos(&state, SharedTodos { enabled: true, writer_key: Some(writer.clone()), ..Default::default() });
    assert!(check_draft_writer(&state, &writer, "local").is_ok());
    assert!(check_draft_writer(&state, &writer, "remote").is_err());
    assert!(check_draft_writer(&state, &other, "local").is_err());
    publish_todos(&state, SharedTodos::default());
    assert!(check_draft_writer(&state, &writer, "local").is_err());
}
