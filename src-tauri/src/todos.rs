use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::future::Future;
use std::sync::Mutex;
#[cfg(not(happiest_server))]
use tauri::{AppHandle, Window};
use crate::Channel;
use tokio::sync::{mpsc, oneshot};

#[cfg(not(happiest_server))]
use crate::{lan::LanState, AppState, State};
use crate::SshError;

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub(crate) enum Action {
    Install,
    Draft { writer_key: String, request: Value },
    Check { id: String, checked: bool },
    RequestUpdate { session_id: String, today: Option<String>, instruction: Option<String> },
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum WatchEvent {
    Snapshot { snapshot: Value },
    Error { error: SshError },
}

#[cfg(not(happiest_server))]
#[derive(Clone, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SharedTodos {
    pub enabled: bool,
    pub writer_key: Option<String>,
    pub snapshot: Option<Value>,
    #[serde(default)]
    pub accepts_instructions: bool,
}

#[derive(Default)]
pub(crate) struct Watch(Mutex<HashMap<String, Subscription>>);

struct Subscription {
    id: uuid::Uuid,
    _stop: oneshot::Sender<()>,
}

impl Watch {
    #[cfg(not(happiest_server))]
    pub(crate) fn clear(&self) { self.0.lock().unwrap().clear(); }

    pub(crate) fn stop(&self, window: &str, id: Option<uuid::Uuid>) {
        let mut active = self.0.lock().unwrap();
        if active.get(window).is_some_and(|watch| id.is_none_or(|id| watch.id == id)) {
            active.remove(window);
        }
    }

    pub(crate) fn close_window(&self, window: &str) {
        self.stop(window, None);
    }
}

#[cfg(not(happiest_server))]
#[tauri::command]
pub(crate) async fn todos_action(
    state: State<'_, AppState>, lan: State<'_, LanState>, machine_id: String, paired: bool, action: Action,
) -> Result<Value, SshError> {
    if paired {
        return crate::lan::todos_action(&lan, action).await;
    }
    if let Action::Draft { writer_key, .. } = &action {
        #[cfg(desktop)]
        crate::lan::check_draft_writer(&lan, writer_key, &machine_id)?;
        #[cfg(not(desktop))]
        {
            let _ = writer_key;
            return Err("请先连接已配对的 Mac。".into());
        }
    }
    state.machine(&machine_id)?.todos_action(action).await
}

#[cfg(not(happiest_server))]
#[tauri::command]
pub(crate) fn todos_watch(
    window: Window, state: State<'_, AppState>, lan: State<'_, LanState>, watch: State<'_, Watch>,
    machine_id: String, paired: bool, id: String, events: Channel<WatchEvent>,
) -> Result<(), SshError> {
    let id = uuid::Uuid::parse_str(&id).map_err(|_| "无效的 Todos 订阅。")?;
    let link = paired.then(|| lan.link()).transpose()?;
    let machine = (!paired).then(|| state.machine(&machine_id)).transpose()?;
    start_watch(&watch, window.label(), id, events, move |send| async move {
        if let Some(link) = link {
            crate::lan::watch_todos(link, send).await
        } else {
            machine.expect("direct Todos source").watch_todos(send).await
        }
    });
    Ok(())
}

#[cfg(not(happiest_server))]
#[tauri::command]
pub(crate) fn todos_publish(lan: State<'_, LanState>, board: SharedTodos) {
    #[cfg(desktop)]
    crate::lan::publish_todos(&lan, board);
    #[cfg(not(desktop))]
    let _ = (lan, board);
}

#[cfg(not(happiest_server))]
#[tauri::command]
pub(crate) fn todos_phone_cache(app: AppHandle, lan: State<'_, LanState>) -> Option<SharedTodos> {
    crate::lan::cached_todos(&app, &lan)
}

#[cfg(not(happiest_server))]
#[tauri::command]
pub(crate) fn todos_phone_watch(
    app: AppHandle, window: Window, lan: State<'_, LanState>, watch: State<'_, Watch>, id: String, events: Channel<WatchEvent>,
) -> Result<(), SshError> {
    let id = uuid::Uuid::parse_str(&id).map_err(|_| "无效的 Todos 订阅。")?;
    let link = lan.link()?;
    start_watch(&watch, window.label(), id, events, move |send| crate::lan::watch_shared_todos(app, link, send));
    Ok(())
}

pub(crate) fn start_watch<F: Future<Output = Result<(), SshError>> + Send + 'static>(
    watch: &Watch, window: &str, id: uuid::Uuid, events: Channel<WatchEvent>, subscribe: impl FnOnce(mpsc::Sender<Value>) -> F,
) {
    let (stop, mut stopped) = oneshot::channel();
    watch.0.lock().unwrap().insert(window.to_owned(), Subscription { id, _stop: stop });
    let (send, mut receive) = mpsc::channel(8);
    let stream = subscribe(send);
    crate::runtime::spawn(async move {
        tokio::pin!(stream);
        loop {
            tokio::select! {
                _ = &mut stopped => break,
                message = receive.recv() => {
                    let Some(snapshot) = message else { break; };
                    if events.send(WatchEvent::Snapshot { snapshot }).is_err() { break; }
                }
                result = &mut stream => {
                    while let Ok(snapshot) = receive.try_recv() {
                        if events.send(WatchEvent::Snapshot { snapshot }).is_err() { return; }
                    }
                    if let Err(error) = result { let _ = events.send(WatchEvent::Error { error }); }
                    return;
                }
            }
        }
        drop(receive);
        let _ = tokio::time::timeout(std::time::Duration::from_secs(3), stream).await;
    });
}

#[cfg(not(happiest_server))]
#[tauri::command]
pub(crate) fn todos_unwatch(window: Window, watch: State<'_, Watch>, id: String) {
    let Ok(id) = uuid::Uuid::parse_str(&id) else { return; };
    watch.stop(window.label(), Some(id));
}

#[cfg(desktop)]
pub(crate) async fn watch_local(send: mpsc::Sender<Value>) -> Result<(), SshError> {
    use notify::{RecommendedWatcher, RecursiveMode, Watcher};
    use std::path::PathBuf;

    let root = PathBuf::from(std::env::var_os("HOME").ok_or("找不到 Todos 目录。")?)
        .join(".local/share/happiest/todos");
    tokio::fs::DirBuilder::new().recursive(true).mode(0o700).create(&root).await.map_err(|_| "无法创建 Todos 目录。")?;
    let (change, mut signals) = mpsc::channel(1);
    let mut watcher = RecommendedWatcher::new(move |event: notify::Result<notify::Event>| {
        let relevant = match event {
            Ok(event) => !event.kind.is_access() && event.paths.iter().any(|path|
                path.file_name().is_some_and(|name| name == "todos.json" || name == "done.json" || name == "todos")),
            Err(_) => true,
        };
        if relevant { let _ = change.try_send(()); }
    }, notify::Config::default()).map_err(|_| "无法监听 Todos 文件。")?;
    watcher.watch(&root, RecursiveMode::NonRecursive).map_err(|_| "无法监听 Todos 文件。")?;
    let machine = crate::ssh::Machine::local();
    let mut previous = None;
    loop {
        let snapshot = machine.read_todos().await?;
        if previous.as_ref() != Some(&snapshot) {
            previous = Some(snapshot.clone());
            if send.send(snapshot).await.is_err() { return Ok(()); }
        }
        tokio::select! {
            _ = send.closed() => return Ok(()),
            signal = signals.recv() => if signal.is_none() { return Ok(()); },
        }
        // Coalesce notifications from an atomic rename and its metadata update.
        tokio::time::sleep(std::time::Duration::from_millis(70)).await;
        while signals.try_recv().is_ok() {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;
    use tauri::ipc::InvokeResponseBody;
    use tokio::sync::watch as source;

    fn subscribe(
        watchers: &Watch,
        window: &str,
        updates: source::Receiver<Value>,
    ) -> (uuid::Uuid, mpsc::UnboundedReceiver<Value>) {
        let id = uuid::Uuid::new_v4();
        let (send, receive) = mpsc::unbounded_channel();
        let events = Channel::new(move |event| {
            if let InvokeResponseBody::Json(raw) = event {
                let event: Value = serde_json::from_str(&raw).unwrap();
                let _ = send.send(event["snapshot"].clone());
            }
            Ok(())
        });
        start_watch(watchers, window, id, events, move |send| async move {
            let mut updates = updates;
            loop {
                let snapshot = updates.borrow_and_update().clone();
                if send.send(snapshot).await.is_err() { break; }
                tokio::select! {
                    _ = send.closed() => break,
                    changed = updates.changed() => if changed.is_err() { break; },
                }
            }
            Ok(())
        });
        (id, receive)
    }

    async fn next_snapshot(recv: &mut mpsc::UnboundedReceiver<Value>, window: &str) -> Value {
        tokio::time::timeout(Duration::from_secs(2), recv.recv()).await.ok().flatten()
            .unwrap_or_else(|| panic!("{window} did not receive its Todos snapshot"))
    }

    #[tokio::test]
    async fn main_and_secondary_todos_subscribers_both_receive_plans() {
        let snapshot = if let Ok(path) = std::env::var("HAPPIEST_TEST_TODOS_SNAPSHOT") {
            serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap()
        } else {
            serde_json::json!({"content": {
                "version": 2, "date": "2026-12-09",
                "items": [{"id":"today", "time":"09:00-10:00", "title":"Write report"}],
                "plans": [{"date":"2026-12-12", "summary":"Review report"}]
            }, "done": [], "updatedAt": 1})
        };
        let watchers = Watch::default();
        let (updates, _) = source::channel(snapshot.clone());
        let (main_id, mut main) = subscribe(&watchers, "main", updates.subscribe());
        assert_eq!(next_snapshot(&mut main, "main alone").await, snapshot);

        let (old_secondary, mut secondary) = subscribe(&watchers, "workbench-test", updates.subscribe());
        assert_eq!(next_snapshot(&mut secondary, "secondary").await, snapshot);
        let mut newer = snapshot;
        newer["updatedAt"] = serde_json::json!(newer["updatedAt"].as_u64().unwrap() + 1);
        updates.send(newer.clone()).unwrap();
        assert_eq!(next_snapshot(&mut main, "main with secondary open").await, newer);
        assert_eq!(next_snapshot(&mut secondary, "secondary after update").await, newer);

        // A delayed cleanup from an old subscription must leave its replacement and other windows alone.
        let (_, mut replacement) = subscribe(&watchers, "workbench-test", updates.subscribe());
        watchers.stop("workbench-test", Some(old_secondary));
        watchers.stop("workbench-test", Some(main_id));
        assert_eq!(next_snapshot(&mut replacement, "replacement").await, newer);
        watchers.close_window("workbench-test");
        assert!(tokio::time::timeout(Duration::from_secs(2), replacement.recv()).await.unwrap().is_none());
        newer["updatedAt"] = serde_json::json!(newer["updatedAt"].as_u64().unwrap() + 1);
        updates.send(newer.clone()).unwrap();
        assert_eq!(next_snapshot(&mut main, "main after secondary has closed").await, newer);
    }
}
