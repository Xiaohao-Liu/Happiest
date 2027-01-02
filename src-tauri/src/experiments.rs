use serde_json::Value;
#[cfg(not(happiest_server))]
use serde_json::json;
use std::sync::Mutex;

#[cfg(not(happiest_server))]
static SHARED: Mutex<Option<Value>> = Mutex::new(None);

#[cfg(not(happiest_server))]
pub(crate) fn shared() -> Value {
    SHARED.lock().unwrap().clone().unwrap_or_else(|| json!({"enabled": false, "records": []}))
}

#[cfg(desktop)]
#[cfg_attr(not(happiest_server), tauri::command)]
pub(crate) async fn experiments_action(
    state: crate::State<'_, crate::AppState>, machine_id: String, action: String, payload: Value,
) -> Result<Value, crate::SshError> {
    if action == "collect" && payload["manual"] == true {
        use std::{collections::HashMap, time::{Duration, Instant}};
        static MANUAL: std::sync::LazyLock<Mutex<HashMap<uuid::Uuid, Instant>>> =
            std::sync::LazyLock::new(|| Mutex::new(HashMap::new()));
        let id = payload["ids"].as_array().filter(|items| items.len() == 1)
            .and_then(|items| items[0].as_str()).and_then(|id| uuid::Uuid::parse_str(id).ok())
            .ok_or("实验标识无效。")?;
        let mut recent = MANUAL.lock().unwrap();
        recent.retain(|_, at| at.elapsed() < Duration::from_secs(60));
        if recent.contains_key(&id) { return Err("请等一分钟再更新。".into()); }
        recent.insert(id, Instant::now());
    }
    state.machine(&machine_id)?.experiments(&action, payload).await
}

#[cfg(all(desktop, not(happiest_server)))]
#[tauri::command]
pub(crate) fn experiments_publish(snapshot: Value) -> Result<(), crate::SshError> {
    if !snapshot["enabled"].is_boolean() || !snapshot["records"].is_array() || snapshot.to_string().len() > 900_000 {
        return Err("实验同步数据超出上限。".into());
    }
    *SHARED.lock().unwrap() = Some(snapshot);
    Ok(())
}
