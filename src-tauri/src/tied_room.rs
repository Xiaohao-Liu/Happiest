//! Tied Room on the Mac: one workbench window schedules wakes, and a wake fills an empty idle composer
//! and presses Enter after a quiet interval. A key during staging leaves Enter to the user.
//! Read-only takeovers, drafts and busy CLIs are left alone; the room keeps their events queued.
use crate::{ssh::Paste, AppState, SshError};
use serde_json::Value;
#[cfg(not(happiest_server))]
use std::{sync::Mutex, time::{Duration, Instant}};
use crate::State;
use uuid::Uuid;

const OPERATIONS: &[&str] = &[
    "coord_retry", "room_open", "room_state", "room_settings", "room_user", "room_answer", "room_view",
    "room_wake_begin", "room_wake_finish", "room_wake_release", "room_import", "room_queue",
];
/// The phone may read and decide; only the Mac schedules wakes.
#[cfg(not(happiest_server))]
pub(crate) const PHONE_OPERATIONS: &[&str] = &["coord_retry", "room_state", "room_user", "room_answer", "room_view"];

pub(crate) fn is_operation(operation: &str) -> bool {
    OPERATIONS.contains(&operation)
}

fn plain_text(value: &Value) -> bool {
    match value {
        Value::String(text) => !text.chars().any(|ch| ch.is_control() && !matches!(ch, '\n' | '\t')),
        Value::Array(items) => items.iter().all(plain_text),
        Value::Object(map) => map.iter().all(|(key, value)| key.len() <= 64 && plain_text(value)),
        _ => true,
    }
}

/// Shape checks before the helper validates every field itself.
pub(crate) fn checked_payload(operation: &str, payload: Value) -> Result<Value, SshError> {
    if operation == "room_user" && payload.get("attachments").is_some() {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let files = payload["attachments"].as_array().filter(|files| (1..=4).contains(&files.len()))
            .ok_or("每条消息可添加 1–4 个附件。")?;
        let mut left = 4 * 1024 * 1024;
        let mut encoded = 0;
        for file in files {
            let data = file["data"].as_str().ok_or("无效的附件。")?;
            if data.len() > 4 * ((left + 2) / 3) { return Err("附件合计不能超过 4 MiB。".into()); }
            let bytes = STANDARD.decode(data).map_err(|_| "无效的附件。")?;
            if bytes.len() > left { return Err("附件合计不能超过 4 MiB。".into()); }
            left -= bytes.len();
            encoded += data.len();
        }
        if payload.to_string().len() > encoded + 24 * 1024 || !plain_text(&payload)
            || ["roomId", "messageId"].iter().any(|key| payload[*key].as_str().and_then(|id| Uuid::parse_str(id).ok()).is_none())
            || !matches!(payload["kind"].as_str(), Some("task" | "say" | "note")) {
            return Err("无效的 Room 附件消息。".into());
        }
        return Ok(payload);
    }
    // An edit carries the previous list for compare-and-set. Keep the existing
    // 24 KiB limit on the actual update, including large goals and charters.
    let limit = match operation {
        "room_open" => 64 * 1024,
        "room_settings" if payload["expectedDeliverables"].is_array() =>
            24 * 1024 + payload["expectedDeliverables"].to_string().len().min(16 * 1024),
        _ => 24 * 1024,
    };
    if !payload.is_object() || payload.to_string().len() > limit || !plain_text(&payload) {
        return Err("无效的 Room 操作。".into());
    }
    if matches!(operation, "room_user" | "room_answer")
        && payload["roomId"].as_str().and_then(|id| Uuid::parse_str(id).ok()).is_none() {
        return Err("请重新打开对应的 Room 轮次。".into());
    }
    if operation.starts_with("room_wake_") {
        if !payload["member"].as_str().is_some_and(crate::ssh::valid_session) {
            return Err("无效的 Room 成员。".into());
        }
        if operation != "room_wake_begin" && payload["receipt"].as_str().and_then(|id| Uuid::parse_str(id).ok()).is_none() {
            return Err("无效的唤醒凭据。".into());
        }
    }
    Ok(payload)
}

#[cfg(not(happiest_server))]
#[derive(Default)]
pub(crate) struct Scheduler(Mutex<Option<(String, Instant)>>);

/// One workbench window runs the scheduler at a time; a window that stops renewing loses it after 20 s.
#[cfg(not(happiest_server))]
#[tauri::command]
pub(crate) fn tied_room_claim(scheduler: State<'_, Scheduler>, window: tauri::Window) -> bool {
    let mut owner = scheduler.0.lock().unwrap();
    let now = Instant::now();
    if owner.as_ref().is_some_and(|(label, at)| label != window.label() && now.duration_since(*at) < Duration::from_secs(20)) {
        return false;
    }
    *owner = Some((window.label().to_owned(), now));
    true
}

#[cfg(not(happiest_server))]
impl Scheduler {
    pub(crate) fn owns(&self, window: &str) -> bool {
        self.0.lock().unwrap().as_ref().is_some_and(|(label, _)| label == window)
    }
}

/// Phone notification feed: at most 40 pending cards with short plain fields.
#[cfg(not(happiest_server))]
pub(crate) fn checked_room_asks(asks: Value) -> Result<Value, SshError> {
    let items = asks.as_array().filter(|items| items.len() <= 40).ok_or("无效的决策卡列表。")?;
    let mut result = Vec::with_capacity(items.len());
    for item in items {
        let text = |key: &str, limit: usize| item[key].as_str().filter(|value| value.chars().count() <= limit).map(str::to_owned);
        let (Some(group), Some(id), Some(title)) = (text("group", 64), text("id", 8), text("title", 200)) else {
            return Err("无效的决策卡列表。".into());
        };
        if Uuid::parse_str(&group).is_err() || !plain_text(&item["title"]) {
            return Err("无效的决策卡列表。".into());
        }
        result.push(serde_json::json!({
            "group": group, "id": id, "title": title,
            "project": text("project", 80).unwrap_or_default(),
            "kind": text("kind", 16).unwrap_or_default(),
        }));
    }
    Ok(Value::Array(result))
}

/// Which pending cards the phone has not announced yet. The first pull after pairing only records them.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub(crate) fn room_notifications(seen: Option<&[String]>, asks: &Value) -> (Vec<String>, Vec<Value>) {
    let items = asks.as_array().map(Vec::as_slice).unwrap_or_default();
    let keys: Vec<String> = items.iter().filter_map(|item| Some(format!("{}:{}", item["group"].as_str()?, item["id"].as_str()?))).collect();
    let fresh = match seen {
        None => Vec::new(),
        Some(seen) => items.iter().zip(&keys).filter(|(_, key)| !seen.contains(key)).map(|(item, key)| {
            let project = item["project"].as_str().filter(|value| !value.is_empty()).unwrap_or("Tied Room");
            serde_json::json!({"key": key, "title": format!("{project} · 等你决定"), "text": item["title"]})
        }).collect(),
    };
    (keys, fresh)
}

#[cfg(not(happiest_server))]
pub(crate) fn release(scheduler: &Scheduler, window: &str) {
    let mut owner = scheduler.0.lock().unwrap();
    if owner.as_ref().is_some_and(|(label, _)| label == window) {
        *owner = None;
    }
}

/// A window showing this terminal read-only means another device holds its input: leave it alone.
fn read_only(state: &AppState, key: &str) -> bool {
    !cfg!(happiest_server) && state.terminal.lock().unwrap().values().any(|item| item.session_key.as_deref() == Some(key) && item.read_only)
}

/// Writes a wake packet and submits it. A terminal the user is watching is written too: the paste waits for a
/// quiet second and Enter is skipped if the user types meanwhile (`filled`), and a draft refuses it (`busy`).
#[cfg_attr(not(happiest_server), tauri::command)]
pub(crate) async fn tied_room_wake(
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
    text: String,
) -> Result<&'static str, SshError> {
    if !crate::ssh::valid_session(&session_id) || !text.starts_with("[Tied Room · 唤醒]") {
        return Err("无效的 Room 唤醒。".into());
    }
    if read_only(&state, &format!("{machine_id}:{session_id}")) {
        return Ok("readonly");
    }
    let machine = state.machine(&machine_id)?;
    let result = tokio::time::timeout(std::time::Duration::from_secs(30), machine.submit_ready_tied(&session_id, &text))
        .await.map_err(|_| SshError::from("未收到 tmux 的粘贴结果：Room 唤醒超时，请检查终端。"))??;
    Ok(match result {
        Paste::NotReady => "busy",
        Paste::Staged => "filled",
        Paste::Submitted => "submitted",
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn room_upload_limit_does_not_relax_message_limits() {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let mut payload = json!({"roomId":Uuid::new_v4(),"messageId":Uuid::new_v4(),"kind":"say","text":"test",
            "attachments":[{"name":"file","data":STANDARD.encode(vec![0; 4 * 1024 * 1024])}]});
        assert!(checked_payload("room_user", payload.clone()).is_ok());
        assert!(checked_payload("room_settings", payload.clone()).is_err());
        payload["attachments"].as_array_mut().unwrap().push(json!({"name":"extra","data":"YQ=="}));
        assert!(checked_payload("room_user", payload.clone()).is_err());
        payload["attachments"][0]["data"] = json!("AQ==");
        payload["text"] = json!("a".repeat(25_000));
        assert!(checked_payload("room_user", payload).is_err());
    }

    #[test]
    fn room_operations_reject_control_text_oversize_and_foreign_members() {
        assert!(is_operation("room_answer") && !is_operation("room_delete"));
        assert!(checked_payload("room_user", json!({"kind":"note","text":"missing round"})).is_err());
        assert!(checked_payload("room_answer", json!({"roomId":"bad","ask":"A-1"})).is_err());
        assert!(checked_payload("room_user", json!({"roomId":Uuid::new_v4().to_string(), "kind": "say", "task": "T-1", "text": "中文\n第二行"})).is_ok());
        assert!(checked_payload("room_user", json!({"roomId":Uuid::new_v4().to_string(), "kind": "say", "text": "bad\u{1b}[2J"})).is_err());
        assert!(checked_payload("room_user", json!("text")).is_err());
        assert!(checked_payload("room_settings", json!({"goal": "x".repeat(30_000)})).is_err());
        let items = vec!["图".repeat(300); 12];
        assert!(checked_payload("room_settings", json!({"expectedDeliverables":items, "goal":"x".repeat(30_000)})).is_err());
        assert!(checked_payload("room_settings", json!({"expectedDeliverables":items, "deliverables":items})).is_ok());
        assert!(checked_payload("room_open", json!({"goal": "x".repeat(30_000)})).is_ok());
        let member = "codex-12345678-1234-1234-1234-123456789012";
        assert!(checked_payload("room_wake_begin", json!({"member": member})).is_ok());
        assert!(checked_payload("room_wake_begin", json!({"member": "codex-1"})).is_err());
        assert!(checked_payload("room_wake_finish", json!({"member": member, "receipt": "nope", "outcome": "submitted"})).is_err());
        assert!(checked_payload("room_wake_finish", json!({"member": member, "receipt": Uuid::new_v4().to_string(), "outcome": "submitted"})).is_ok());
        assert!(PHONE_OPERATIONS.iter().all(|operation| is_operation(operation) && !operation.starts_with("room_wake")));
    }

    #[test]
    fn phone_feed_is_bounded_and_notifies_each_card_once() {
        let group = Uuid::new_v4().to_string();
        let card = |id: &str| json!({"group": group, "id": id, "title": "选择实验方向", "project": "Paper", "kind": "choose"});
        assert!(checked_room_asks(json!([card("A-1")])).is_ok());
        assert!(checked_room_asks(json!([{"group": "x", "id": "A-1", "title": "t"}])).is_err());
        assert!(checked_room_asks(json!([{"group": group, "id": "A-1", "title": "bad\u{7}"}])).is_err());
        assert!(checked_room_asks(Value::Array((0..41).map(|_| card("A-1")).collect())).is_err());
        let asks = json!([card("A-1"), card("A-2")]);
        let (seen, fresh) = room_notifications(None, &asks);
        assert_eq!((seen.len(), fresh.len()), (2, 0), "first pull after pairing stays silent");
        let (seen, fresh) = room_notifications(Some(&seen[..1]), &asks);
        assert_eq!(fresh.len(), 1);
        assert_eq!(fresh[0]["key"], format!("{group}:A-2"));
        assert_eq!(fresh[0]["title"], "Paper · 等你决定");
        let (_, fresh) = room_notifications(Some(&seen), &asks);
        assert!(fresh.is_empty(), "a card is announced once");
    }
}
