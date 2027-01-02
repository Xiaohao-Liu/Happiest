//! An import never clears the source. Cleanup requires a durable, verified receipt,
//! a second server read, an OS confirmation, and an unchanged local snapshot.
use super::{confirm, directory, persist, transport, workbench, Link, Remote};
use crate::{credentials, machine_store::MachineStore, ssh::Login, AppState, SshError};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager, State, Webview};
use uuid::Uuid;

#[derive(Serialize, Deserialize)]
struct Backup {
    host: Uuid,
    attempt: Uuid,
    local_digest: String,
    snapshot: String,
    digest: String,
    local: Value,
    receipt: Option<Value>,
    #[serde(default)]
    cleared: bool,
    #[serde(default)]
    pending: Option<bool>,
    #[serde(default)]
    credential_count: usize,
}
pub(super) struct LocalCopy {
    host: Uuid,
    nonce: Uuid,
    clear: bool,
    digest: String,
    window: String,
    at: Instant,
}
fn path(dir: &Path, host: Uuid) -> PathBuf {
    dir.join("workspace-backups").join(format!("{host}.json"))
}
fn hash(snapshot: &str) -> String {
    format!("{:x}", Sha256::digest(snapshot.as_bytes()))
}
fn read(path: PathBuf, default: Value) -> Result<Value, SshError> {
    match fs::read(path) {
        Ok(bytes) => {
            serde_json::from_slice(&bytes).map_err(|_| "本地工作区数据损坏，已取消操作。".into())
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(default),
        Err(_) => Err("无法读取本地工作区。".into()),
    }
}
fn locals(dir: &Path, cache: &Value) -> Result<Value, SshError> {
    Ok(json!({"cache":cache, "lan":read(dir.join("lan-workspace.json"), json!({}))?}))
}
fn snapshot(dir: &Path, values: &Value, scheduler: &Value) -> Result<String, SshError> {
    capture(dir, values, scheduler, true)
}
fn capture(
    dir: &Path,
    values: &Value,
    scheduler: &Value,
    require_match: bool,
) -> Result<String, SshError> {
    let mut machines = read(
        dir.join("machines.json"),
        json!({"version":1,"profiles":[],"hostKeys":{}}),
    )?;
    let profiles = values["happiest.profiles"]
        .as_str()
        .map(serde_json::from_str::<Value>)
        .transpose()
        .map_err(|_| "本地机器记录格式无效。")?
        .unwrap_or_else(|| json!([]));
    if !machines.is_object() {
        return Err("本地机器列表无效。".into());
    }
    if machines["profiles"].is_null() {
        machines["profiles"] = profiles.clone();
    }
    if require_match && machines["profiles"] != profiles {
        return Err("本地机器配置仍在保存，请稍后重试。".into());
    }
    if !values.is_object() || !scheduler.is_object() || !profiles.is_array() {
        return Err("缺少工作区数据。".into());
    }
    let forwards = read(dir.join("port-forwards.json"), json!([]))?;
    let removals = read(dir.join("session-removals.json"), json!({}))?;
    if dir.join("session-archives.json").exists()
        || removals
            .as_object()
            .is_none_or(|rows| rows.values().any(|v| *v != false))
    {
        return Err("旧版会话移除操作尚未完成，请先在本地处理。".into());
    }
    let data = json!({"version":1,"values":values,"scheduler":scheduler,"machines":machines,"forwards":forwards,"removals":removals});
    Ok(data.to_string())
}
fn backup(dir: &Path, host: Uuid) -> Result<Backup, SshError> {
    let b: Backup = serde_json::from_value(read(path(dir, host), Value::Null)?)
        .map_err(|_| "找不到本地备份。")?;
    if b.host != host
        || hash(&b.snapshot) != b.digest
        || hash(&b.local.to_string()) != b.local_digest
        || b.receipt.as_ref().is_some_and(|r| !receipt_matches(&b, r))
    {
        return Err("本地备份未通过校验。".into());
    }
    Ok(b)
}
fn info(b: &Backup) -> Result<Value, SshError> {
    let data: Value = serde_json::from_str(&b.snapshot).map_err(|_| "本地备份格式无效。")?;
    let spaces: Value =
        serde_json::from_str(data["values"]["happiest.spaces"].as_str().unwrap_or("{}"))
            .map_err(|_| "Space 数据无效。")?;
    Ok(
        json!({"digest":b.digest,"cleared":b.cleared,"pending":b.pending,"verified":b.receipt.is_some(),"receipt":b.receipt,
        "spaces":spaces["items"].as_array().map_or(0,Vec::len),
        "sessions":spaces["assignments"].as_object().map_or(0,|items|items.len()),
        "localSessions":spaces["assignments"].as_object().map_or(0,|items|items.values().filter(|v|v["session"]["machineId"]=="local").count()),
        "groups":spaces["ties"].as_array().map_or(0,Vec::len),
        "machines":data["machines"]["profiles"].as_array().map_or(0,Vec::len),
        "forwards":data["forwards"].as_array().map_or(0,Vec::len)}),
    )
}
async fn server(link: &Link, args: Value) -> Result<Value, SshError> {
    let (mut wire, _) = transport::open(link, json!({"type":"migration"})).await?;
    tokio::time::timeout(
        Duration::from_secs(120),
        transport::exchange(&mut wire, &args),
    )
    .await
    .map_err(|_| transport::offline())?
}
fn receipt_matches(saved: &Backup, result: &Value) -> bool {
    result["digest"] == saved.digest
        && result["attempt"] == saved.attempt.to_string()
        && result["credentials"] == saved.credential_count
        && result["id"]
            .as_str()
            .and_then(|s| Uuid::parse_str(s).ok())
            .is_some()
}
async fn verify(link: &Link, saved: &Backup) -> Result<Value, SshError> {
    let result = server(link, json!({"action":"verify","digest":saved.digest})).await?;
    if !receipt_matches(saved, &result) || saved.receipt.as_ref().is_some_and(|r| r != &result) {
        return Err("主机返回的副本与本地备份不一致。".into());
    }
    Ok(result)
}
async fn verify_cleanup(link: &Link, saved: &Backup) -> Result<(), SshError> {
    let result = server(
        link,
        json!({"action":"verifyCleanup","digest":saved.digest,"attempt":saved.attempt}),
    )
    .await?;
    if saved.receipt.as_ref() != Some(&result) || !receipt_matches(saved, &result) {
        return Err("主机返回的副本与本地备份不一致，已保留本地副本。".into());
    }
    Ok(())
}
async fn selected_logins(app: &AppHandle, saved: &Backup) -> Result<Value, SshError> {
    let data: Value = serde_json::from_str(&saved.snapshot).map_err(|_| "备份无效。")?;
    #[cfg(target_os = "macos")]
    let mut secrets = {
        let path = directory(app)?;
        tauri::async_runtime::spawn_blocking(move || crate::overleaf::migration_accounts(&path))
            .await
            .map_err(|_| "无法读取 Overleaf 账户。")?
            .map_err(|_| "无法复制 Overleaf 账户，请检查登录后重试或取消复制凭据。")?
    };
    #[cfg(not(target_os = "macos"))]
    let mut secrets = json!({});
    let profiles = data["machines"]["profiles"]
        .as_array()
        .ok_or("机器列表无效。")?;
    for p in profiles.iter().filter(|p| p["remembered"] == true) {
        let account = credentials::account(
            p["host"].as_str().ok_or("地址无效。")?,
            p["port"]
                .as_str()
                .and_then(|v| v.parse().ok())
                .ok_or("端口无效。")?,
            p["username"].as_str().ok_or("用户名无效。")?,
        );
        let login = credentials::load(app, &account)
            .await
            .map_err(|_| "无法读取已保存的 SSH 凭据，已取消复制。可取消勾选凭据后重试。")?;
        if matches!(&login, Login::Password { .. } | Login::Key { .. }) {
            secrets[&account] = serde_json::to_value(login).map_err(|_| "SSH 凭据无效。")?;
        }
    }
    if saved.local["cache"]["happiest.veryHappy.enabled"]
        .as_str()
        .is_some()
    {
        let login = credentials::load(app, "very-happy.web.v1")
            .await
            .map_err(|_| "请先检查本地 Very Happy 登录。")?;
        secrets["very-happy.web.v1"] =
            serde_json::to_value(login).map_err(|_| "Very Happy 凭据无效。")?;
    }
    Ok(secrets)
}
fn empty_native() -> Value {
    json!({"machines":{"version":1,"profiles":[],"hostKeys":{}},"forwards":[],"removals":{}})
}
fn write_native(dir: &Path, data: &Value, lan: &Value) -> Result<(), SshError> {
    for (name, key) in [
        ("machines.json", "machines"),
        ("port-forwards.json", "forwards"),
        ("session-removals.json", "removals"),
    ] {
        persist(&dir.join(name), &data[key])?;
    }
    persist(&dir.join("lan-workspace.json"), lan)
}
// Visiting the cleared workspace can publish an empty LAN snapshot. Accept
// only the factory space and empty collections, never real pins or removals.
fn default_lan(data: &Value) -> bool {
    data.as_object().is_some_and(|rows| {
        rows.iter().all(|(field, value)| match field.as_str() {
            "profiles" | "pins" | "recent" | "sessionRemovals" => value == &json!([]),
            "machineRemovals" => value == &json!({}),
            "spaces" if value.is_null() => true,
            "spaces" => {
                value["items"] == json!([{"id":"default","name":"默认空间"}])
                    && value["updatedAt"] == 0
                    && value.as_object().is_some_and(|spaces| {
                        spaces.iter().all(|(key, child)| match key.as_str() {
                            "items" | "updatedAt" => true,
                            "active" => child == "default",
                            "views" => {
                                child == &json!({})
                                    || child == &json!({"default":{"group":"all","tag":""}})
                            }
                            "assignments" | "tieEdits" | "tieRemovals" => child == &json!({}),
                            "ties" | "collapsedGroups" | "pinnedGroups" => child == &json!([]),
                            _ => false,
                        })
                    })
            }
            _ => false,
        })
    })
}
fn check_source(dir: &Path, saved: &Backup, input: &Value, clear: bool) -> Result<(), SshError> {
    // The native and WebView writes cannot be committed in the same transaction.
    // A journaled retry may find the native profiles blank and the old WebView
    // profiles intact, or the inverse. Check both against the backup individually.
    let current = capture(
        dir,
        &input["values"],
        &input["scheduler"],
        saved.pending != Some(clear),
    )?;
    if saved.pending == Some(clear) {
        let partial: Value = serde_json::from_str(&current).map_err(|_| "无法检查本地副本。")?;
        let original: Value =
            serde_json::from_str(&saved.snapshot).map_err(|_| "无法检查迁移备份。")?;
        let blank = empty_native();
        let lan = read(dir.join("lan-workspace.json"), json!({}))?;
        let unchanged = |rows: &Value, old: &Value| {
            rows.as_object()
                .is_some_and(|obj| obj.iter().all(|(key, value)| old.get(key) == Some(value)))
        };
        if ["machines", "forwards", "removals"]
            .iter()
            .all(|k| partial[*k] == blank[*k] || partial[*k] == original[*k])
            && (lan == saved.local["lan"] || lan == json!({}) || (!clear && default_lan(&lan)))
            && unchanged(&input["values"], &original["values"])
            && unchanged(&input["scheduler"], &original["scheduler"])
            && unchanged(&input["cache"], &saved.local["cache"])
        {
            return Ok(());
        }
        return Err("上次操作后有本地改动，已停止处理。".into());
    }
    if clear {
        if current == saved.snapshot && saved.local == locals(dir, &input["cache"])? {
            return Ok(());
        }
        return Err("复制后本地工作区又有变化，已阻止清除。".into());
    }
    let original: Value = serde_json::from_str(&current).map_err(|_| "工作区格式无效。")?;
    let empty = empty_native();
    if ["machines", "forwards", "removals"]
        .iter()
        .any(|key| original[*key] != empty[*key])
        || ["values", "scheduler", "cache"]
            .iter()
            .any(|k| input[*k] != json!({}))
        || !default_lan(&read(dir.join("lan-workspace.json"), json!({}))?)
    {
        return Err("本地已有新内容，已阻止覆盖。".into());
    }
    Ok(())
}
pub(super) fn check_recovery(dir: &Path, host: Uuid, input: &Value) -> Result<(), SshError> {
    let saved = backup(dir, host)?;
    if !saved.cleared || saved.receipt.is_none() || input["digest"] != saved.digest {
        return Err("没有匹配的已清除工作区备份。".into());
    }
    check_source(dir, &saved, input, false)
}

fn apply_native(
    app: &AppHandle,
    dir: &Path,
    saved: &mut Backup,
    clear: bool,
) -> Result<Value, SshError> {
    apply_files(dir, saved, clear, || {
        let state = app.state::<AppState>();
        *state.machine_store.lock().unwrap() = MachineStore::load(dir.join("machines.json"))?;
        state
            .removals
            .load(dir)
            .map_err(|_| "本地会话状态重载失败。")?;
        app.state::<crate::forwarding::Tunnels>()
            .load(dir.join("port-forwards.json"))?;
        #[cfg(desktop)]
        crate::lan::host::reload_workspace(app);
        Ok(())
    })
}

fn apply_files(
    dir: &Path,
    saved: &mut Backup,
    clear: bool,
    reload: impl Fn() -> Result<(), SshError>,
) -> Result<Value, SshError> {
    let previous: Value = serde_json::from_str(&saved.snapshot).map_err(|_| "备份格式无效。")?;
    let blank = empty_native();
    let empty_lan = json!({});
    let (data, lan, undo, undo_lan) = if clear {
        (&blank, &empty_lan, &previous, &saved.local["lan"])
    } else {
        (&previous, &saved.local["lan"], &blank, &empty_lan)
    };
    saved.pending = Some(clear);
    persist(&path(dir, saved.host), saved)?;
    if let Err(error) = write_native(dir, data, lan).and_then(|_| reload()) {
        write_native(dir, undo, undo_lan)?;
        reload()?;
        return Err(error);
    }
    Ok(
        json!({"clear":clear,"values":previous["values"],"scheduler":previous["scheduler"],"cache":saved.local["cache"]}),
    )
}

fn consume(
    ticket: Option<LocalCopy>,
    saved: &Backup,
    window: &str,
    nonce: &Value,
) -> Result<(), SshError> {
    let ticket = ticket.ok_or("尚未确认清理或恢复。")?;
    if ticket.host != saved.host
        || ticket.at.elapsed() > Duration::from_secs(30)
        || ticket.nonce.to_string() != *nonce
        || ticket.digest != saved.digest
        || ticket.clear == saved.cleared
        || ticket.window != window
    {
        return Err("确认已失效，请重新核对。".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn workspace_migration(
    app: AppHandle,
    webview: Webview,
    state: State<'_, Remote>,
    action: String,
    input: Value,
) -> Result<Value, SshError> {
    workbench(&webview)?;
    if !cfg!(target_os = "macos") {
        return Err("请在 Mac 上迁移本地工作区。".into());
    }
    let _changes = state.changes.lock().await;
    state.require_epoch(&input)?;
    // Inspecting or restoring an existing backup needs neither the remote
    // credentials nor the host. Only network actions unlock the device token.
    let link = state
        .session
        .lock()
        .unwrap()
        .link
        .clone()
        .ok_or("请先配对主机。")?;
    if link.role != "owner" {
        return Err("只有主机管理员可以复制工作区。".into());
    }
    let dir = directory(&app)?;
    if action == "status" {
        return if path(&dir, link.id).exists() {
            info(&backup(&dir, link.id)?)
        } else {
            Ok(Value::Null)
        };
    }
    if matches!(action.as_str(), "preview" | "copy") {
        if link.active {
            return Err("请从本地工作区发起复制。".into());
        }
        let link = state.link(&app).await?;
        let snapshot = snapshot(&dir, &input["values"], &input["scheduler"])?;
        let local = locals(&dir, &input["cache"])?;
        let mut saved = Backup {
            host: link.id,
            attempt: Uuid::new_v4(),
            digest: hash(&snapshot),
            snapshot,
            local_digest: hash(&local.to_string()),
            local,
            receipt: None,
            cleared: false,
            pending: None,
            credential_count: 0,
        };
        if action == "preview" {
            let remote = server(&link, json!({"action":"preview"})).await?;
            let mut summary = info(&saved)?;
            summary["available"] = json!(remote["empty"] == true);
            return Ok(summary);
        }
        if input["digest"] != saved.digest {
            return Err("预览后本地内容已变化，请重新核对。".into());
        }
        let secrets = if input["credentials"] == true {
            if !confirm(&app, &json!({"action":"复制凭据","message":format!(
                "将已保存的 SSH 密码、可导出私钥、Very Happy 和 Overleaf 登录复制到「{}」的加密凭据库。请确认你信任该主机。不会复制系统 SSH 文件或删除钥匙串。", link.name)})).await {
                return Ok(Value::Null);
            }
            selected_logins(&app, &saved).await?
        } else {
            json!({})
        };
        saved.credential_count = secrets.as_object().map_or(0, |s| s.len());
        let target = path(&dir, link.id);
        if target.exists() {
            let earlier = backup(&dir, link.id)?;
            if earlier.cleared || earlier.pending.is_some() || earlier.receipt.is_some() {
                return Err("已有经过验证的备份，无法覆盖。".into());
            }
            let preview = server(&link, json!({"action":"preview"})).await?;
            if preview["empty"] != true {
                return Err("远端已有内容，请先重新校验现有的本地备份。".into());
            }
        }
        check_source(&dir, &saved, &input, true)?;
        persist(&target, &saved)?;
        let saved_on_disk = backup(&dir, link.id)?;
        let reply = server(&link, json!({"action":"copy","attempt":saved.attempt,"digest":saved.digest,"snapshot":saved_on_disk.snapshot,"credentials":secrets})).await;
        if let Err(error) = reply.as_ref() {
            if !matches!(error, SshError::SyncUnavailable { .. }) {
                return Err(error.clone());
            }
        }
        let verified = verify(&link, &saved).await?;
        if let Ok(sent) = reply {
            if sent != verified {
                return Err("主机校验结果已变化。".into());
            }
        }
        saved.receipt = Some(verified);
        persist(&target, &saved)?;
        return info(&backup(&dir, link.id)?);
    }
    let mut saved = backup(&dir, link.id)?;
    if action == "verify" {
        let link = state.link(&app).await?;
        saved.receipt = Some(verify(&link, &saved).await?);
        persist(&path(&dir, link.id), &saved)?;
        return info(&saved);
    }
    if !link.active || saved.receipt.is_none() {
        return Err("请在远程工作区核对副本后再操作。".into());
    }
    if action == "finish" {
        let clear = saved.pending.take().ok_or("没有待完成的操作。")?;
        check_source(&dir, &saved, &input, !clear)?;
        saved.cleared = clear;
        persist(&path(&dir, link.id), &saved)?;
        return info(&saved);
    }
    let clear = !saved.cleared;
    let link = if clear { state.link(&app).await? } else { link };
    check_source(&dir, &saved, &input, clear)?;
    match action.as_str() {
        "confirm" => {
            state.migration.lock().unwrap().take();
            if input["clear"] != clear {
                return Err("本地副本状态已变化，请重新查看工作区迁移。".into());
            }
            if clear {
                verify_cleanup(&link, &saved).await?;
            }
            let question = if clear {
                json!({"action":"清除本地副本","message":format!(
                "「{}」已通过二次校验。清除这台 Mac 上已复制的空间、机器配置、会话归属和转发记录？将保留本地备份、项目文件、钥匙串与运行中的进程。",link.name)})
            } else {
                json!({"action":"恢复本地副本","message":"将迁移前的工作区配置恢复到此 Mac。远程工作区不受影响。"})
            };
            if !confirm(&app, &question).await {
                return Ok(Value::Null);
            }
            let nonce = Uuid::new_v4();
            *state.migration.lock().unwrap() = Some(LocalCopy {
                host: link.id,
                nonce,
                clear,
                digest: saved.digest,
                window: webview.label().into(),
                at: Instant::now(),
            });
            Ok(json!({"nonce":nonce}))
        }
        "apply" => {
            consume(
                state.migration.lock().unwrap().take(),
                &saved,
                webview.label(),
                &input["nonce"],
            )?;
            if clear {
                verify_cleanup(&link, &saved).await?;
            }
            check_source(&dir, &saved, &input, clear)?;
            apply_native(&app, &dir, &mut saved, clear)
        }
        _ => Err("未知的迁移操作。".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    fn empty() -> Value {
        json!({"values": {}, "scheduler": {}, "cache": {}})
    }
    fn fixture() -> (tempfile::TempDir, Backup, Value) {
        let dir = tempfile::tempdir().unwrap();
        let profile =
            json!({"host":"fixture.invalid", "username":"alice", "port":"22", "remembered":true});
        let config = json!({"version":1, "profiles":[profile], "hostKeys":{"fixture.invalid:22":"SHA256:example"}});
        let local =
            json!({"cache":{"happiest.endpoint":profile.to_string()},"lan":{"enabled":true}});
        let input = json!({"values":{"happiest.profiles":config["profiles"].to_string(),
            "happiest.spaces":json!({"items":[{"id":"default","name":"A"}],"ties":[],
                "assignments":{"test":{"session":{"id":"alpha","machineId":"local"}}}}).to_string()},
            "cache":local["cache"], "scheduler":{"happiest.councilRecipients":"alpha,beta"}});
        persist(&dir.path().join("machines.json"), &config).unwrap();
        persist(
            &dir.path().join("session-removals.json"),
            &json!({"removed":false}),
        )
        .unwrap();
        persist(&dir.path().join("lan-workspace.json"), &local["lan"]).unwrap();
        persist(
            &dir.path().join("port-forwards.json"),
            &json!([{"id":Uuid::new_v4()}]),
        )
        .unwrap();
        let snapshot = snapshot(dir.path(), &input["values"], &input["scheduler"]).unwrap();
        let digest = hash(&snapshot);
        let attempt = Uuid::new_v4();
        let receipt =
            Some(json!({"id":Uuid::new_v4(),"attempt":attempt,"credentials":1,"digest":digest}));
        let b = Backup {
            snapshot,
            host: Uuid::new_v4(),
            digest,
            attempt,
            receipt,
            pending: None,
            cleared: false,
            credential_count: 1,
            local_digest: hash(&local.to_string()),
            local,
        };
        persist(&path(dir.path(), b.host), &b).unwrap();
        (dir, b, input)
    }
    #[tokio::test]
    #[ignore = "requires an empty, disposable linux-migration-test server"]
    async fn native_migration_fixture() {
        use super::super::invitation;
        let path_to_code = std::env::var_os("HAPPIEST_TEST_MIGRATION_INVITATION").unwrap();
        let (mut link, key) = invitation(&fs::read_to_string(path_to_code).unwrap()).unwrap();
        assert_eq!(link.name, "linux-migration-test");
        assert!(link.address.starts_with("127.0.0.1:"));
        let (_, auth) = transport::open(
            &link,
            json!({"type":"pair","key":key,"name":"Mac migration fixture"}),
        )
        .await
        .unwrap();
        link.device = serde_json::from_value(auth["id"].clone()).unwrap();
        link.token = auth["token"].as_str().unwrap().to_string().into();
        assert_eq!(
            server(&link, json!({"action":"preview"})).await.unwrap()["empty"],
            true
        );

        // This generated Mac directory and dummy credential never touch Keychain,
        // live tmux processes, or a real workbench profile.
        let (dir, mut b, mut input) = fixture();
        let d = dir.path();
        let sid = format!("claude-{}", Uuid::new_v4());
        let original_key = json!(["local", sid]).to_string();
        let machine = json!(["fixture.invalid", 22, "alice"]).to_string();
        let forward = Uuid::new_v4();
        let config = json!([{"id":forward,"name":"Fixture","machineId":machine,
            "localPort":38100,"remoteHost":"127.0.0.1","remotePort":38101}]);
        persist(&d.join("port-forwards.json"), &config).unwrap();
        persist(&d.join("session-removals.json"), &json!({})).unwrap();
        input["values"]["happiest.spaces"] = json!(json!({"items":[{"id":"default","name":"工作区 ✓"}],
            "assignments":{(original_key.clone()):{"space":"default","session":{"id":sid,"machineId":"local"}}},
            "ties":[],"views":{},"active":"default","updatedAt":123}).to_string());
        input["values"]["happiest.noAutoReconnect"] = json!(json!([machine]).to_string());
        b.host = link.id;
        b.snapshot = snapshot(d, &input["values"], &input["scheduler"]).unwrap();
        b.digest = hash(&b.snapshot);
        b.receipt = None;
        persist(&path(d, b.host), &b).unwrap();
        let mut saved = backup(d, link.id).unwrap();
        let request = json!({"action":"copy","attempt":saved.attempt,"digest":saved.digest,"snapshot":saved.snapshot,
            "credentials":{(machine.clone()):{"method":"password","password":"test-only"}}});
        let reply = server(&link, request.clone()).await.unwrap();
        assert_eq!(verify(&link, &saved).await.unwrap(), reply);
        assert_eq!(server(&link, request).await.unwrap(), reply);
        saved.receipt = Some(reply.clone());
        persist(&path(d, b.host), &saved).unwrap();
        let (mut wire, _) = transport::open(&link, json!({"type":"control"}))
            .await
            .unwrap();
        let state = transport::exchange(
            &mut wire,
            &json!({"id":Uuid::new_v4(),"command":"workspace_snapshot","args":{}}),
        )
        .await
        .unwrap();
        assert_eq!(state["scheduler"]["pending"], true);
        assert!(verify_cleanup(&link, &saved).await.is_err());
        let activated = transport::exchange(
            &mut wire,
            &json!({"id":Uuid::new_v4(),"command":"workspace_schedule",
                "args":{"enabled":true,"activate":true,"digest":saved.digest,"source":saved.attempt}}),
        )
        .await
        .unwrap();
        assert_eq!(activated["running"], true);
        verify_cleanup(&link, &saved).await.unwrap();
        assert!(!state.to_string().contains("test-only"));
        let project: Value =
            serde_json::from_str(state["values"]["happiest.spaces"].as_str().unwrap()).unwrap();
        assert_eq!(project["items"][0]["name"], "工作区 ✓");
        assert!(project["assignments"].get(&original_key).is_none());
        let source = format!("source-mac:{}", reply["id"].as_str().unwrap());
        assert_eq!(
            project["assignments"][json!([source, sid]).to_string()]["session"]["machineId"],
            source
        );
        let ports = transport::exchange(
            &mut wire,
            &json!({"id":Uuid::new_v4(),
            "command":"list_port_forwards","args":{"machineId":machine}}),
        )
        .await
        .unwrap();
        assert_eq!(ports[0]["id"], forward.to_string());
        assert!(consume(None, &saved, "main", &Value::Null).is_err());
        check_source(d, &saved, &input, true).unwrap();
        assert_eq!(backup(d, link.id).unwrap().snapshot, saved.snapshot);
        assert_eq!(verify(&link, &saved).await.unwrap(), reply);
    }

    #[test]
    fn preview_verified_copy_and_confirmation_preserve_the_source() {
        let (dir, b, input) = fixture();
        let saved = backup(dir.path(), b.host).unwrap();
        let summary = info(&saved).unwrap();
        for field in [
            "spaces",
            "sessions",
            "localSessions",
            "machines",
            "forwards",
        ] {
            assert_eq!(summary[field], 1);
        }
        assert_eq!(summary["verified"], true);
        check_source(dir.path(), &saved, &input, true).unwrap();
        let id = Uuid::new_v4();
        let ticket = || LocalCopy {
            host: b.host,
            nonce: id,
            clear: true,
            window: "main".to_string(),
            digest: b.digest.clone(),
            at: Instant::now(),
        };
        let nonce = json!(id);
        assert!(consume(None, &b, "main", &nonce).is_err());
        assert!(consume(Some(ticket()), &b, "other", &nonce).is_err());
        assert!(consume(Some(ticket()), &b, "main", &json!(Uuid::new_v4())).is_err());
        assert!(consume(
            Some(LocalCopy {
                at: Instant::now() - Duration::from_secs(31),
                ..ticket()
            }),
            &b,
            "main",
            &nonce
        )
        .is_err());
        assert!(consume(
            Some(LocalCopy {
                host: Uuid::new_v4(),
                ..ticket()
            }),
            &b,
            "main",
            &nonce
        )
        .is_err());
        assert!(consume(
            Some(LocalCopy {
                clear: false,
                ..ticket()
            }),
            &b,
            "main",
            &nonce
        )
        .is_err());
        let mut single = Some(ticket());
        consume(single.take(), &b, "main", &nonce).unwrap();
        assert!(consume(single.take(), &b, "main", &nonce).is_err());
        check_source(dir.path(), &saved, &input, true).unwrap();
        let mut mismatch = b.receipt.clone().unwrap();
        mismatch["attempt"] = json!(Uuid::new_v4());
        assert!(!receipt_matches(&b, &mismatch));
        mismatch["attempt"] = json!(b.attempt);
        mismatch["credentials"] = json!(0);
        assert!(!receipt_matches(&b, &mismatch));
    }
    #[test]
    fn changed_data_and_pending_legacy_removals_block_cleanup() {
        let (dir, mut b, input) = fixture();
        for key in ["scheduler", "cache", "values"] {
            let mut edited = input.clone();
            edited[key]["extra"] = json!("new");
            assert!(check_source(dir.path(), &b, &edited, true).is_err());
        }
        let verify = || check_source(dir.path(), &b, &input, true);
        for (filename, change) in [
            ("lan-workspace.json", json!({"enabled":false})),
            ("machines.json", json!({"profiles":[],"version":1})),
            ("port-forwards.json", json!([])),
            ("session-removals.json", json!({"pending":true})),
        ] {
            let file = dir.path().join(filename);
            let original = fs::read(&file).unwrap();
            persist(&file, &change).unwrap();
            assert!(verify().is_err());
            fs::write(file, original).unwrap();
        }
        verify().unwrap();
        persist(&dir.path().join("session-archives.json"), &json!([])).unwrap();
        assert!(verify().is_err());
        b.local["cache"] = json!({});
        persist(&path(dir.path(), b.host), &b).unwrap();
        assert!(backup(dir.path(), b.host).is_err());
    }
    #[test]
    fn cleanup_and_restore_can_resume_after_partial_native_or_browser_writes() {
        let (dir, mut b, input) = fixture();
        let d = dir.path();
        b.pending = Some(true);
        persist(&path(d, b.host), &b).unwrap();
        persist(&d.join("machines.json"), &empty_native()["machines"]).unwrap();
        let mut interrupted = backup(d, b.host).unwrap();
        check_source(d, &interrupted, &input, true).unwrap();
        let mut partial = input.clone();
        partial["cache"] = json!({});
        partial["values"]
            .as_object_mut()
            .unwrap()
            .remove("happiest.profiles");
        check_source(d, &interrupted, &partial, true).unwrap();
        partial["cache"] = json!({"new":"value"});
        assert!(check_source(d, &interrupted, &partial, true).is_err());
        let values = apply_files(d, &mut interrupted, true, || Ok(())).unwrap();
        assert_eq!(values["values"], input["values"]);
        let mut cleared = backup(d, b.host).unwrap();
        assert_eq!(cleared.pending, Some(true));
        cleared.pending = None;
        check_source(d, &cleared, &empty(), false).unwrap();
        assert!(check_source(d, &cleared, &partial, false).is_err());
        cleared.cleared = true;
        apply_files(d, &mut cleared, false, || Ok(())).unwrap();
        let mut recovered = backup(d, b.host).unwrap();
        assert_eq!(recovered.pending, Some(false));
        check_source(d, &recovered, &empty(), false).unwrap();
        apply_files(d, &mut recovered, false, || Ok(())).unwrap();
        recovered.pending = None;
        check_source(d, &recovered, &input, true).unwrap();
        assert_eq!(recovered.snapshot, b.snapshot);
    }
    #[test]
    fn offline_restore_needs_a_matching_cleared_backup_and_an_unchanged_mac() {
        let (dir, mut b, _) = fixture();
        let input = json!({"digest":b.digest,"values":{},"scheduler":{},"cache":{}});
        assert!(check_recovery(dir.path(), b.host, &input).is_err());
        apply_files(dir.path(), &mut b, true, || Ok(())).unwrap();
        assert!(check_recovery(dir.path(), b.host, &input).is_err());
        b.pending = None;
        b.cleared = true;
        persist(&path(dir.path(), b.host), &b).unwrap();
        check_recovery(dir.path(), b.host, &input).unwrap();
        let mut changed = input.clone();
        changed["values"]["happiest.spaces"] = json!("new");
        assert!(check_recovery(dir.path(), b.host, &changed).is_err());
        changed = input.clone();
        changed["digest"] = json!("another");
        assert!(check_recovery(dir.path(), b.host, &changed).is_err());
        assert!(check_recovery(dir.path(), Uuid::new_v4(), &input).is_err());
        b.receipt = None;
        persist(&path(dir.path(), b.host), &b).unwrap();
        assert!(check_recovery(dir.path(), b.host, &input).is_err());
    }
    #[test]
    fn local_read_only_visit_allows_restore_but_new_lan_data_blocks_it() {
        let (dir, mut b, _) = fixture();
        apply_files(dir.path(), &mut b, true, || Ok(())).unwrap();
        b.pending = None;
        b.cleared = true;
        let lan = dir.path().join("lan-workspace.json");
        let mut blank = json!({"profiles":[],"pins":[],"machineRemovals":{},"recent":[],"sessionRemovals":[],
            "spaces":{"items":[{"id":"default","name":"默认空间"}],"assignments":{},"ties":[],
            "views":{"default":{"group":"all","tag":""}},"updatedAt":0}});
        persist(&lan, &blank).unwrap();
        check_source(dir.path(), &b, &empty(), false).unwrap();
        blank["spaces"]["updatedAt"] = json!(1);
        persist(&lan, &blank).unwrap();
        assert!(check_source(dir.path(), &b, &empty(), false).is_err());
        blank["spaces"]["updatedAt"] = json!(0);
        blank["pins"] = json!([{"name":"new"}]);
        persist(&lan, &blank).unwrap();
        assert!(check_source(dir.path(), &b, &empty(), false).is_err());
    }
    #[test]
    fn failed_reload_rolls_back_native_files_before_browser_changes() {
        let (dir, mut b, input) = fixture();
        let count = Cell::new(0);
        assert!(apply_files(dir.path(), &mut b, true, || {
            count.set(count.get() + 1);
            if count.get() == 1 {
                Err("test reload failed".into())
            } else {
                Ok(())
            }
        })
        .is_err());
        assert_eq!(count.get(), 2);
        b.pending = None;
        check_source(dir.path(), &b, &input, true).unwrap();
        assert_eq!(backup(dir.path(), b.host).unwrap().pending, Some(true));
    }
    #[test]
    fn credential_shape_matches_the_host_and_never_enters_the_backup() {
        let key = Login::Key {
            private_key: "fixture-private".into(),
            passphrase: "fixture-pass".into(),
        };
        assert_eq!(
            serde_json::to_value(key).unwrap(),
            json!({"method":"key","privateKey":"fixture-private","passphrase":"fixture-pass"})
        );
        let (dir, b, _) = fixture();
        let file = fs::read_to_string(path(dir.path(), b.host)).unwrap();
        assert!(!file.contains("privateKey"));
        assert!(!file.contains("passphrase"));
    }
}
