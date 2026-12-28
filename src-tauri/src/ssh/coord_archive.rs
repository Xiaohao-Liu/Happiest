//! Mac-owned receipts survive deletion of the remote Tied directory. Archive
//! reads never execute Room operations or resolve links from old discussions.
use super::{coord_approval, Machine, SshError, SSH_TIMEOUT};
use serde_json::{json, Value};
use std::{fs, io::Write, path::PathBuf};
use uuid::Uuid;

fn uuid(value: &Value) -> Result<Uuid, SshError> {
    value
        .as_str()
        .and_then(|s| Uuid::parse_str(s).ok())
        .ok_or_else(|| "无效的 Room 归档标识。".into())
}

fn directory() -> Result<PathBuf, SshError> {
    Ok(
        PathBuf::from(std::env::var_os("HOME").ok_or("未找到本地目录。")?)
            .join(".local/share/happiest/room-archives"),
    )
}

fn path(id: Uuid) -> Result<PathBuf, SshError> {
    Ok(directory()?.join(format!("{id}.json")))
}

fn save(data: &Value) -> Result<Uuid, SshError> {
    let dir = directory()?;
    fs::create_dir_all(&dir).map_err(|_| "无法创建归档目录。")?;
    let id = Uuid::new_v4();
    let mut temp = tempfile::NamedTempFile::new_in(&dir).map_err(|_| "无法创建归档。")?;
    let write = || "无法保存归档，已保留原组。";
    temp.write_all(data.to_string().as_bytes())
        .map_err(|_| write())?;
    let mut mode = temp
        .as_file()
        .metadata()
        .map_err(|_| write())?
        .permissions();
    mode.set_readonly(true);
    temp.as_file().set_permissions(mode).map_err(|_| write())?;
    temp.as_file().sync_all().map_err(|_| write())?;
    temp.persist_noclobber(path(id)?).map_err(|_| write())?;
    fs::File::open(&dir)
        .and_then(|dir| dir.sync_all())
        .map_err(|_| write())?;
    Ok(id)
}

pub(crate) fn view(host: Uuid, request: &Value) -> Result<Value, SshError> {
    let file = path(uuid(&request["archive"])?)?;
    let error = "归档不可用，或不属于当前任务。";
    if file.is_symlink() {
        return Err(error.into());
    }
    let data: Value =
        serde_json::from_slice(&fs::read(file).map_err(|_| error)?).map_err(|_| error)?;
    if data["host"] != host.to_string()
        || ["round", "task", "id"]
            .iter()
            .any(|k| data[*k] != request[*k])
    {
        return Err(error.into());
    }
    let snapshot = &data["snapshot"];
    let rounds = snapshot["rounds"].as_array().ok_or(error)?;
    let index = request["index"].as_u64().unwrap_or(0) as usize;
    let start = request["offset"].as_u64().unwrap_or(0) as usize;
    let titles: Vec<_> = rounds
        .iter()
        .map(|r| {
            r["meta"]["goal"]
                .as_str()
                .unwrap_or("")
                .chars()
                .take(100)
                .collect::<String>()
        })
        .collect();
    let mut result = json!({"rounds":titles,"members":snapshot["members"],"items":[]});
    if rounds.is_empty() {
        return Ok(result);
    }
    let round = rounds.get(index).ok_or(error)?;
    let items = round["items"].as_array().ok_or(error)?;
    result["meta"] = round["meta"].clone();
    let mut page = Vec::new();
    let mut bytes = 0;
    for item in items.get(start..).ok_or(error)? {
        bytes += item.to_string().len();
        if !page.is_empty() && (page.len() >= 60 || bytes > 96000) {
            break;
        }
        page.push(item);
    }
    let next = start + page.len();
    if next < items.len() {
        result["next"] = next.into();
    }
    result["items"] = json!(page);
    Ok(result)
}

pub(super) async fn dissolve(
    machine: &Machine,
    source: &str,
    group: Uuid,
    request: &Value,
) -> Result<Value, SshError> {
    let host = uuid(&request["host"])?;
    let job = &request["job"];
    let round = &request["round"];
    if job["op"] != "propose-end"
        || uuid(&job["group"])? != group
        || host == group
        || !coord_approval::approved(host, round, job)
    {
        return Err("未批准解散该组。".into());
    }
    let mut args = json!({"roomId":job["roomId"],"memberIds":request["memberIds"],"actionId":uuid(&job["id"])?});
    let snapshot = machine
        .run_tied_helper(source, group, "coord_snapshot", &args, SSH_TIMEOUT)
        .await?;
    let binding = json!({"host":host,"round":round,"task":job["task"],"id":job["id"]});
    if let Some(saved) = snapshot.get("archived") {
        let mut lookup = binding;
        lookup["archive"] = saved.clone();
        view(host, &lookup)?;
        return Ok(json!({"archive":saved}));
    }
    if snapshot["group"] != group.to_string()
        || !snapshot["rounds"].is_array()
        || !snapshot["revision"].is_string()
    {
        return Err("归档数据无效，已保留原组。".into());
    }
    args["archiveRevision"] = snapshot["revision"].clone();
    let mut record = binding;
    record["snapshot"] = snapshot;
    let archive = save(&record)?;
    args["archive"] = json!(archive);
    machine
        .run_tied_helper(source, group, "disable", &args, SSH_TIMEOUT)
        .await?;
    Ok(json!({"archive":archive}))
}
