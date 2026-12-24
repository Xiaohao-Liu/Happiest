//! The scheduler can start a process without an Activity, WebView or Tauri AppHandle.
//! Keep one outgoing workspace and one incoming snapshot, scoped to this pairing.
use super::{
    delete, load, protocol, save, todos, workspace::Metadata, Link, Request, SshError, Value,
    PHONE_RECORD,
};
use serde::{Deserialize, Serialize};
use std::{path::Path, sync::Mutex, time::Duration};
use tokio::time::timeout;

const CACHE: &str = "lan-background.json";
// Serializes short disk transactions only. Any foreground change invalidates an in-flight pull.
static REVISION: Mutex<u64> = Mutex::new(0);

#[derive(Serialize, Deserialize)]
struct Exchange {
    pairing: String,
    pending: Option<Metadata>,
    snapshot: Option<Value>,
}

fn read(dir: &Path, link: &Link) -> Exchange {
    let pairing = todos::pairing_id(link);
    load::<Exchange>(&dir.join(CACHE))
        .filter(|saved| saved.pairing == pairing)
        .unwrap_or(Exchange {
            pairing,
            pending: None,
            snapshot: None,
        })
}

pub(super) fn clear(dir: &Path) {
    let mut rev = REVISION.lock().unwrap();
    *rev += 1;
    let _ = delete(&dir.join(CACHE));
}

pub(super) fn begin_live() -> u64 {
    let mut rev = REVISION.lock().unwrap();
    *rev += 1;
    *rev
}

pub(super) fn finish_live(dir: &Path, revision: u64) {
    let mut rev = REVISION.lock().unwrap();
    if *rev == revision {
        *rev += 1;
        let _ = delete(&dir.join(CACHE));
    }
}

pub(super) fn exchange(
    dir: &Path,
    link: &Link,
    workspace: Option<Metadata>,
) -> Result<Option<Value>, SshError> {
    let mut rev = REVISION.lock().unwrap();
    *rev += 1;
    let mut saved = read(dir, link);
    if let Some(metadata) = workspace {
        saved.pending = Some(metadata);
        save(&dir.join(CACHE), &saved)?;
        return Ok(None);
    }
    Ok(saved.snapshot)
}

#[cfg(target_os = "android")]
#[tauri::command]
pub(crate) fn lan_background_cache(
    app: tauri::AppHandle,
    state: tauri::State<'_, super::LanState>,
    workspace: Option<Metadata>,
) -> Result<Option<Value>, SshError> {
    use tauri::Manager;
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "无法访问同步缓存。")?;
    let current = state.phone.lock().unwrap();
    exchange(&dir, current.as_ref().ok_or("请先配对 Mac。")?, workspace)
}

async fn first_board(link: &Link) -> Option<crate::todos::SharedTodos> {
    let (mut stream, _) = link.request(Request::WatchSharedTodos).await.ok()?;
    let value = protocol::receive::<_, protocol::Reply>(&mut stream)
        .await
        .ok()?
        .ok()?;
    serde_json::from_value(value).ok()
}

pub(super) async fn sync(dir: &Path, mut active: impl FnMut() -> bool) -> Result<(), SshError> {
    let (link, mut saved, revision) = {
        let rev = REVISION.lock().unwrap();
        let Some(link) = load::<Link>(&dir.join(PHONE_RECORD)) else {
            return Ok(());
        };
        let saved = read(dir, &link);
        (link, saved, *rev)
    };
    if !active() {
        return Ok(());
    }
    let request = match saved.pending.take() {
        Some(workspace) => Request::SyncWorkspace { workspace },
        None => Request::Workspace,
    };
    let snapshot = link.call(request).await?;
    if !snapshot["profiles"].is_array() || !snapshot["recent"].is_array() {
        return Err("Mac 工作区数据无效。".into());
    }
    saved.snapshot = Some(snapshot);
    if !active() {
        return Ok(());
    }
    // Older hosts may have no Todos channel. Workspace delivery remains independent.
    let board = timeout(Duration::from_secs(4), first_board(&link))
        .await
        .ok()
        .flatten();
    let mut rev = REVISION.lock().unwrap();
    if *rev != revision
        || !active()
        || !load::<Link>(&dir.join(PHONE_RECORD)).is_some_and(|now| {
            now.token == link.token
                && now.certificate == link.certificate
                && now.addresses == link.addresses
                && now.port == link.port
        })
    {
        return Ok(());
    }
    save(&dir.join(CACHE), &saved)?;
    *rev += 1;
    if let Some(board) = board {
        todos::save_board(&dir.join(todos::CACHE_FILE), saved.pairing, board)?;
    }
    Ok(())
}

#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn Java_dev_happiest_prototype_WorkspacePull_syncOnce(
    mut env: jni::JNIEnv,
    job: jni::objects::JObject,
    path: jni::objects::JString,
) -> jni::sys::jboolean {
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let Ok(path) = env.get_string(&path) else {
            return false;
        };
        let path = String::from(path);
        let Ok(runtime) = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
        else {
            return false;
        };
        runtime.block_on(async {
            let active = || {
                env.call_method(&job, "isActive", "()Z", &[])
                    .and_then(|v| v.z())
                    .unwrap_or(false)
            };
            matches!(
                timeout(Duration::from_secs(20), sync(Path::new(&path), active)).await,
                Ok(Ok(()))
            )
        })
    }))
    .unwrap_or(false) as jni::sys::jboolean
}
