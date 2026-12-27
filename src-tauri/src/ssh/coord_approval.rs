//! A coordinator machine may return arbitrary JSON. A remote "accepted" flag
//! alone never authorizes a Mac operation. Bind the exact local decision to
//! the group, Room round and card. Only fingerprints persist across restarts.
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use uuid::Uuid;

fn token(group: Uuid, round: &Value, ask: &Value, body: &Value) -> Option<PathBuf> {
    let text = body.as_str()?.strip_prefix("Happiest · coord\n")?;
    let _: Value = serde_json::from_str(text).ok()?;
    let id = format!(
        "{:x}",
        Sha256::digest(serde_json::json!([group, round, ask, body]).to_string())
    );
    Some(
        PathBuf::from(std::env::var_os("HOME")?)
            .join(".local/share/happiest/coord-approvals")
            .join(id),
    )
}

pub(super) fn applied(
    group: Uuid,
    operation: &str,
    args: &Value,
    result: &mut Value,
) -> Result<(), &'static str> {
    if operation == "room_answer" && args["action"] == "accept" {
        if let Some(path) = token(group, &args["roomId"], &args["ask"], &args["coordCard"]) {
            std::fs::create_dir_all(path.parent().unwrap())
                .and_then(|_| std::fs::write(path, b""))
                .map_err(|_| "协调组批准记录未保存，未执行下派。")?;
        }
    } else if operation == "bridge_sync" && result["coord"].is_object() {
        let round = result["coord"]["round"].clone();
        if let Some(jobs) = result["coord"]["jobs"].as_array_mut() {
            jobs.retain(|job| job["op"] == "tail" || approved(group, &round, job));
        }
    }
    Ok(())
}

pub(super) fn approved(group: Uuid, round: &Value, job: &Value) -> bool {
    token(group, round, &job["ask"], &job["card"]).is_some_and(|path| path.is_file())
        && matches_action(job)
}

fn matches_action(job: &Value) -> bool {
    let Some(body) = job["card"]
        .as_str()
        .and_then(|v| v.strip_prefix("Happiest · coord\n"))
    else {
        return false;
    };
    let Ok(approved) = serde_json::from_str::<Value>(body) else {
        return false;
    };
    ["id", "op", "group", "grant", "lead", "roomId", "params"]
        .iter()
        .all(|key| approved.get(*key).is_some() && approved[*key] == job[*key])
}

#[test]
fn changed_action_is_not_the_approved_card() {
    let mut job = serde_json::json!({"id":"1","op":"assign","group":"g","grant":"test","lead":"a","roomId":"r","params":{"title":"review"}});
    job["card"] = format!("Happiest · coord\n{job}").into();
    assert!(matches_action(&job));
    job["params"]["title"] = "replace".into();
    assert!(!matches_action(&job));
    job["op"] = "propose-end".into();
    assert!(!matches_action(&job));
}
