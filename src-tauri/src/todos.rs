use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::future::Future;
use tauri::{ipc::Channel, AppHandle, State};
use tokio::sync::{mpsc, oneshot};

use crate::{lan::LanState, AppState, SshError};

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub(crate) enum Action {
    Install,
    Check { id: String, checked: bool },
    RequestUpdate { session_id: String, today: Option<String>, instruction: Option<String> },
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum WatchEvent {
    Snapshot { snapshot: Value },
    Error { error: SshError },
}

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
pub(crate) struct Watch(std::sync::Mutex<Option<(uuid::Uuid, oneshot::Sender<()>)>>);

#[tauri::command]
pub(crate) async fn todos_action(
    state: State<'_, AppState>, lan: State<'_, LanState>, machine_id: String, paired: bool, action: Action,
) -> Result<Value, SshError> {
    if paired {
        return crate::lan::todos_action(&lan, action).await;
    }
    state.machine(&machine_id)?.todos_action(action).await
}

#[tauri::command]
pub(crate) fn todos_watch(
    state: State<'_, AppState>, lan: State<'_, LanState>, watch: State<'_, Watch>,
    machine_id: String, paired: bool, id: String, events: Channel<WatchEvent>,
) -> Result<(), SshError> {
    let id = uuid::Uuid::parse_str(&id).map_err(|_| "无效的 Todos 订阅。")?;
    let link = paired.then(|| lan.link()).transpose()?;
    let machine = (!paired).then(|| state.machine(&machine_id)).transpose()?;
    start_watch(&watch, id, events, move |send| async move {
        if let Some(link) = link {
            crate::lan::watch_todos(link, send).await
        } else {
            machine.expect("direct Todos source").watch_todos(send).await
        }
    });
    Ok(())
}

#[tauri::command]
pub(crate) fn todos_publish(lan: State<'_, LanState>, board: SharedTodos) {
    #[cfg(desktop)]
    crate::lan::publish_todos(&lan, board);
    #[cfg(not(desktop))]
    let _ = (lan, board);
}

#[tauri::command]
pub(crate) fn todos_phone_cache(app: AppHandle, lan: State<'_, LanState>) -> Option<SharedTodos> {
    crate::lan::cached_todos(&app, &lan)
}

#[tauri::command]
pub(crate) fn todos_phone_watch(
    app: AppHandle, lan: State<'_, LanState>, watch: State<'_, Watch>, id: String, events: Channel<WatchEvent>,
) -> Result<(), SshError> {
    let id = uuid::Uuid::parse_str(&id).map_err(|_| "无效的 Todos 订阅。")?;
    let link = lan.link()?;
    start_watch(&watch, id, events, move |send| crate::lan::watch_shared_todos(app, link, send));
    Ok(())
}

fn start_watch<F: Future<Output = Result<(), SshError>> + Send + 'static>(
    watch: &Watch, id: uuid::Uuid, events: Channel<WatchEvent>, subscribe: impl FnOnce(mpsc::Sender<Value>) -> F,
) {
    let (stop, mut stopped) = oneshot::channel();
    *watch.0.lock().unwrap() = Some((id, stop));
    let (send, mut receive) = mpsc::channel(8);
    let stream = subscribe(send);
    tauri::async_runtime::spawn(async move {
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

#[tauri::command]
pub(crate) fn todos_unwatch(watch: State<'_, Watch>, id: String) {
    let Ok(id) = uuid::Uuid::parse_str(&id) else { return; };
    let mut current = watch.0.lock().unwrap();
    if current.as_ref().is_some_and(|(active, _)| *active == id) {
        current.take();
    }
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
