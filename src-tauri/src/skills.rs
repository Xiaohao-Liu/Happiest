use crate::{
    lan::{self, LanState},
    ssh::Machine,
    AppState, SshError,
};
use futures_util::{stream, StreamExt};
use semver::Version;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    cmp::Ordering,
    collections::{BTreeSet, HashMap},
    path::PathBuf,
};
use tauri::{AppHandle, Manager, State};

#[derive(Default)]
pub(crate) struct Skills(tokio::sync::Mutex<()>);

#[derive(Clone, Debug, Eq, Ord, PartialEq, PartialOrd, Deserialize, Serialize)]
struct Target {
    name: String,
    machine: String,
    agent: String,
}

#[derive(Default, Deserialize, Serialize)]
struct Config {
    owner: String,
    targets: BTreeSet<Target>,
    retired: BTreeSet<Target>,
    trusted: BTreeSet<String>,
}

#[derive(Clone, Deserialize, Serialize)]
pub(crate) struct Device {
    id: String,
    label: String,
    online: bool,
}

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum Operation {
    Read,
    Sync {
        machines: Option<Vec<String>>,
    },
    Target {
        name: String,
        machine: String,
        agent: String,
        enabled: bool,
        approve: bool,
    },
    Import {
        name: String,
        machine: String,
        agent: String,
        destination: String,
        overwrite: bool,
    },
    Resolve {
        name: String,
        machine: String,
        agent: String,
        use_library: bool,
        expected: Option<String>,
    },
    Open {
        name: String,
    },
}

const AGENTS: [&str; 3] = ["claude", "codex", "antigravity"];

fn canonical_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && name.split('-').all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
        })
}

fn config_path(app: &AppHandle) -> Result<PathBuf, SshError> {
    app.path()
        .app_data_dir()
        .map(|path| path.join("skills-sync.json"))
        .map_err(|_| "无法访问 Skills 配置。".into())
}

fn load(path: &PathBuf) -> Result<Config, SshError> {
    match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| "无法读取 Skills 配置。".into()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(Config {
            owner: uuid::Uuid::new_v4().to_string(),
            ..Config::default()
        }),
        Err(_) => Err("无法读取 Skills 配置。".into()),
    }
}

fn save(path: &PathBuf, config: &Config) -> Result<(), SshError> {
    let parent = path.parent().ok_or("找不到 Skills 配置目录。")?;
    std::fs::create_dir_all(parent).map_err(|_| "无法创建 Skills 配置目录。")?;
    let mut file = tempfile::NamedTempFile::new_in(parent).map_err(|_| "无法创建 Skills 配置。")?;
    serde_json::to_writer(&mut file, config).map_err(|_| "无法写入 Skills 配置。")?;
    file.persist(path).map_err(|_| "无法保存 Skills 配置。")?;
    Ok(())
}

fn rows(scan: &Value) -> &[Value] {
    scan["rows"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default()
}

fn find_row<'a>(scan: &'a Value, name: &str, agent: &str) -> Option<&'a Value> {
    rows(scan)
        .iter()
        .find(|row| row["name"] == name && row["agent"] == agent)
}

fn row_state(scan: &Value, name: &str, agent: &str) -> &'static str {
    if scan.get("error").is_some() {
        return "error";
    }
    if scan["supported"][agent] != true {
        return "unsupported";
    }
    match find_row(scan, name, agent).and_then(|row| row["state"].as_str()) {
        Some("synced") => "synced",
        Some("pending") => "pending",
        Some("modified") => "modified",
        Some("conflict") => "conflict",
        Some("missing") | None => "missing",
        _ => "error",
    }
}

fn skill_version(row: &Value) -> Option<Version> {
    let raw = row["version"].as_str()?;
    let raw = raw.strip_prefix('v').unwrap_or(raw);
    let suffix = raw.find(['-', '+']).unwrap_or(raw.len());
    let (core, tail) = raw.split_at(suffix);
    let segments = core.split('.').count();
    if segments > 3 || (segments < 3 && !tail.is_empty()) { return None; }
    Version::parse(&format!("{core}{}{tail}", ".0".repeat(3 - segments))).ok()
}

#[derive(Debug, PartialEq, Eq)]
enum Newest<'a> { Library, Target(&'a Target), Ambiguous }

fn newest_copy<'a, 'b>(library: &Value, candidates: impl Iterator<Item = (&'a Target, &'b Value)>) -> Newest<'a> {
    let (Some(mut version), Some(mut hash)) = (skill_version(library), library["hash"].as_str()) else {
        return Newest::Library;
    };
    let mut winner = Newest::Library;
    let mut ambiguous = false;
    for (target, remote) in candidates {
        let (Some(candidate), Some(candidate_hash)) = (skill_version(remote), remote["hash"].as_str()) else { continue };
        match candidate.cmp_precedence(&version) {
            Ordering::Greater => {
                winner = Newest::Target(target);
                ambiguous = false;
                version = candidate;
                hash = candidate_hash;
            }
            Ordering::Equal if candidate_hash != hash => {
                // A clean copy awaiting a library update is not an independent edit.
                if winner != Newest::Library || remote["state"] == "modified" {
                    ambiguous = true;
                }
            }
            _ => {}
        }
    }
    if ambiguous { Newest::Ambiguous } else { winner }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn target(machine: &str) -> Target {
        Target { name: "example".into(), machine: machine.into(), agent: "codex".into() }
    }

    #[test]
    fn selects_the_highest_known_version_and_holds_divergent_copies() {
        let library = json!({"version":"v1.9", "hash":"library"});
        let first = target("first");
        let second = target("second");
        let newer = json!({"version":"1.10.0-rc.1", "hash":"candidate","state":"modified"});
        let newest = json!({"version":"1.10", "hash":"release","state":"pending"});
        assert_eq!(newest_copy(&library, [(&second, &newest), (&first, &newer)].into_iter()), Newest::Target(&second));
        let same_version_edit = json!({"version":"1.10.0+rebuild", "hash":"other","state":"modified"});
        assert_eq!(newest_copy(&library, [(&first, &newest), (&second, &same_version_edit)].into_iter()), Newest::Ambiguous);
        assert_eq!(newest_copy(&newest, [(&first, &same_version_edit)].into_iter()), Newest::Ambiguous);
        assert_eq!(newest_copy(&json!({"hash":"local"}), [(&first, &newest)].into_iter()), Newest::Library);
        assert_eq!(newest_copy(&newest, [(&first, &newer)].into_iter()), Newest::Library);
    }
}

fn update_row(scan: &mut Value, name: &str, agent: &str, new: Option<Value>) {
    let Some(rows) = scan["rows"].as_array_mut() else {
        return;
    };
    rows.retain(|row| row["name"] != name || row["agent"] != agent);
    if let Some(row) = new {
        rows.push(row);
    }
}

async fn write_target(
    host: &Machine,
    cfg: &Config,
    target: &Target,
    archive: &Value,
    expected: Option<&Value>,
    automatic: bool,
) -> Result<Value, SshError> {
    host.skills_helper(json!({
        "action": "write", "agent": target.agent, "name": target.name, "owner": cfg.owner,
        "archive": archive["archive"], "hash": archive["hash"], "expected": expected,
        "overwrite": expected.is_some(),
        "automatic": automatic,
    }))
    .await
}

async fn source_archive(config: &Config, name: &str) -> Result<Value, SshError> {
    Machine::local()
        .skills_helper(json!({"action":"read","agent":"library","name":name,"owner":config.owner}))
        .await
}

async fn promote_newest(host: &Machine, config: &Config, target: &Target, remote: &Value, library: &Value) -> Result<Value, SshError> {
    let archive = host.skills_helper(json!({
        "action":"read", "agent":target.agent, "name":target.name, "owner":config.owner,
        "managed":true, "expected":remote["hash"],
    })).await?;
    if archive["hash"] != remote["hash"] || archive["version"] != remote["version"] || archive["skipped"] != 0 {
        return Err("目标 Skill 已变更或包含排除文件，请检查后手动处理。".into());
    }
    Machine::local().skills_helper(json!({
        "action":"write", "agent":"library", "name":target.name, "owner":config.owner,
        "archive":archive["archive"], "overwrite":true, "expected":library["hash"], "automatic":true,
    })).await
}

fn synced_row(target: &Target, content: &Value) -> Value {
    json!({"name":target.name,"agent":target.agent,"state":"synced","hash":content["hash"],
        "description":content["description"],"version":content["version"]})
}

fn target_for(
    machines: &[Device],
    name: String,
    machine: String,
    agent: String,
) -> Result<Target, SshError> {
    if !canonical_name(&name)
        || !AGENTS.contains(&agent.as_str())
        || !machines.iter().any(|item| item.id == machine)
    {
        return Err("无效的 Skills 目标。".into());
    }
    Ok(Target {
        name,
        machine,
        agent,
    })
}

#[tauri::command]
pub(crate) async fn skills_action(
    app: AppHandle,
    state: State<'_, Skills>,
    app_state: State<'_, AppState>,
    lan: State<'_, LanState>,
    mut devices: Vec<Device>,
    operation: Operation,
) -> Result<Value, SshError> {
    if devices.len() > 128
        || devices
            .iter()
            .any(|device| device.id.len() > 1024 || device.label.len() > 1024)
    {
        return Err("Skills 机器列表无效。".into());
    }
    let _guard = state.0.lock().await;
    if !devices.iter().any(|device| device.id == "local") {
        devices.insert(
            0,
            Device {
                id: "local".into(),
                label: "Mac".into(),
                online: true,
            },
        );
    }
    devices
        .iter_mut()
        .filter(|device| device.id == "local")
        .for_each(|device| device.online = true);
    let path = config_path(&app)?;
    let mut config = load(&path)?;
    let mut synchronize = BTreeSet::new();
    let mut only_target = None;
    match operation {
        Operation::Target {
            name,
            machine,
            agent,
            enabled,
            approve,
        } => {
            let target = target_for(&devices, name, machine, agent)?;
            if enabled {
                if approve {
                    config.trusted.insert(target.machine.clone());
                }
                if !config.trusted.contains(&target.machine) {
                    return Err("首次同步前需要确认该机器。".into());
                }
                config.retired.remove(&target);
                config.targets.insert(target.clone());
            } else {
                config.targets.remove(&target);
                config.retired.insert(target.clone());
            }
            synchronize.insert(target.machine.clone());
            only_target = Some(target);
            save(&path, &config)?;
        }
        Operation::Sync { machines } => {
            synchronize.extend(
                devices
                    .iter()
                    .filter(|device| machines.as_ref().is_none_or(|ids| ids.contains(&device.id)))
                    .map(|device| device.id.clone()),
            );
        }
        Operation::Import {
            name,
            machine,
            agent,
            destination,
            overwrite,
        } => {
            let target = target_for(&devices, name, machine, agent)?;
            if !canonical_name(&destination) {
                return Err("无效的库 Skill 名称。".into());
            }
            let archive = app_state.machine(&target.machine)?.skills_helper(json!({
                "action": "read", "agent": target.agent, "name": target.name, "owner": config.owner,
            })).await?;
            Machine::local().skills_helper(json!({
                "action": "write", "agent":"library", "name":destination, "owner":config.owner,
                "archive":archive["archive"], "overwrite":overwrite, "rename":destination != target.name,
            })).await?;
        }
        Operation::Resolve {
            name,
            machine,
            agent,
            use_library,
            expected,
        } => {
            let target = target_for(&devices, name, machine, agent)?;
            if !config.targets.contains(&target) {
                return Err("该 Skill 尚未勾选此目标。".into());
            }
            let host = app_state.machine(&target.machine)?;
            let remote = host
                .skills_helper(json!({"action":"scan","hashes":{},"owner":config.owner}))
                .await?;
            let row = find_row(&remote, &target.name, &target.agent)
                .filter(|row| matches!(row["state"].as_str(), Some("modified" | "pending")))
                .ok_or("该目标没有可处理的修改，请刷新。")?;
            if row["hash"].as_str() != expected.as_deref() {
                return Err("目标 Skill 已变更，请刷新后再确认。".into());
            }
            if use_library {
                let archive = source_archive(&config, &target.name).await?;
                write_target(&host, &config, &target, &archive, Some(&row["hash"]), false).await?;
            } else {
                if expected.is_none() {
                    return Err("目标含有无法读取的内容，不能拉回库。".into());
                }
                let archive = host.skills_helper(json!({
                    "action":"read","agent":target.agent,"name":target.name,"owner":config.owner,"managed":true,"expected":expected,
                })).await?;
                Machine::local()
                    .skills_helper(json!({
                        "action":"write","agent":"library","name":target.name,"owner":config.owner,
                        "archive":archive["archive"],"overwrite":true,
                    }))
                    .await?;
                host.skills_helper(json!({
                    "action":"acknowledge","agent":target.agent,"name":target.name,"owner":config.owner,
                    "expected":row["hash"],"hash":archive["hash"],
                })).await?;
            }
        }
        Operation::Open { name } => {
            if !canonical_name(&name) {
                return Err("无效的库 Skill 名称。".into());
            }
            let home = std::env::var_os("HOME").ok_or("找不到本机用户目录。")?;
            let folder = PathBuf::from(home)
                .join(".local/share/happiest/skills")
                .join(name);
            if !folder.is_dir() || folder.is_symlink() {
                return Err("找不到 Skill 库目录。".into());
            }
            std::process::Command::new("/usr/bin/open")
                .arg(folder)
                .spawn()
                .map_err(|_| "无法打开 Skill 库目录。")?;
        }
        Operation::Read => {}
    }

    let mut library = Machine::local()
        .skills_helper(json!({"action":"scan","library":true}))
        .await?;
    let hashes: HashMap<_, _> = rows(&library)
        .iter()
        .filter_map(|row| Some((row["name"].as_str()?, row["hash"].as_str()?)))
        .collect();
    let inputs: Vec<_> = devices
        .iter()
        .filter(|device| device.online)
        .map(|device| (device.id.clone(), app_state.machine(&device.id)))
        .collect();
    let mut remotes: HashMap<_, _> = stream::iter(inputs)
        .map(|(id, host)| {
            let payload = json!({"action":"scan","owner":config.owner,"hashes":hashes});
            async move {
                let scan = match host {
                    Ok(host) => host.skills_helper(payload).await,
                    Err(error) => Err(error),
                }
                .unwrap_or_else(|error| json!({"error":error}));
                (id, scan)
            }
        })
        .buffer_unordered(4)
        .collect()
        .await;

    let selected = |target: &Target| {
        synchronize.contains(&target.machine)
            && only_target.as_ref().is_none_or(|only| only == target)
    };
    let mut errors = Vec::new();
    let mut promoted = BTreeSet::new();
    let mut blocked = BTreeSet::new();
    let mut version_conflicts = BTreeSet::new();
    let selected_names: BTreeSet<_> = config.targets.iter().filter(|target| selected(target))
        .map(|target| target.name.as_str()).collect();
    for item in library["rows"].as_array_mut().into_iter().flatten() {
        let Some(name) = item["name"].as_str() else { continue };
        let candidates = config.targets.iter()
            .filter(|target| target.name == name && config.trusted.contains(&target.machine))
            .filter_map(|target| {
                let scan = remotes.get(&target.machine)?;
                if !matches!(row_state(scan, name, &target.agent), "modified" | "pending") { return None; }
                let remote = find_row(scan, name, &target.agent)?;
                remote.get("error").is_none().then_some((target, remote))
            });
        let target = match newest_copy(item, candidates) {
            Newest::Library => continue,
            Newest::Target(target) if selected_names.contains(name) => target,
            Newest::Target(_) => continue,
            Newest::Ambiguous => {
                blocked.insert(name.to_owned());
                version_conflicts.insert(name.to_owned());
                continue;
            }
        };
        let Some(remote) = remotes.get(&target.machine).and_then(|scan| find_row(scan, name, &target.agent)) else { continue };
        let result = async {
            let host = app_state.machine(&target.machine)?;
            let content = promote_newest(&host, &config, target, remote, item).await?;
            let acknowledged = host.skills_helper(json!({
                "action":"acknowledge","agent":target.agent,"name":name,"owner":config.owner,
                "expected":remote["hash"],"hash":content["hash"],
            })).await;
            Ok::<_, SshError>((content, acknowledged))
        }.await;
        match result {
            Ok((mut content, acknowledged)) => {
                let name = name.to_owned();
                content["name"] = json!(name);
                content["agent"] = json!("library");
                *item = content;
                for scan in remotes.values_mut() {
                    for row in scan["rows"].as_array_mut().into_iter().flatten() {
                        if row["name"] == name && row["state"] == "synced" { row["state"] = json!("pending"); }
                    }
                }
                match acknowledged {
                    Ok(_) => {
                        if let Some(scan) = remotes.get_mut(&target.machine) {
                            update_row(scan, &name, &target.agent, Some(synced_row(target, item)));
                        }
                        promoted.insert(name);
                    }
                    Err(error) => {
                        errors.push(json!({"target":target,"error":error}));
                        blocked.insert(name);
                    }
                }
            }
            Err(error) => {
                errors.push(json!({"target":target,"error":error}));
                blocked.insert(name.to_owned());
            }
        }
    }

    let mut archives = HashMap::new();
    for target in config.targets.iter().filter(|target| selected(target) || promoted.contains(&target.name)) {
        let Some(scan) = remotes.get_mut(&target.machine) else {
            continue;
        };
        let state = row_state(scan, &target.name, &target.agent);
        let Some(item) = find_row(&library, &target.name, "library").filter(|item| item["hash"].is_string()) else { continue };
        let remote = find_row(scan, &target.name, &target.agent);
        let ordering = skill_version(item).zip(remote.and_then(skill_version))
            .map(|(library, remote)| library.cmp_precedence(&remote));
        let expected = remote.filter(|row| state == "modified" && ordering == Some(Ordering::Greater) && row["hash"].is_string())
            .map(|row| &row["hash"]);
        if !config.trusted.contains(&target.machine)
            || blocked.contains(&target.name)
            || ordering == Some(Ordering::Less)
            || (!matches!(state, "missing" | "pending") && expected.is_none())
        {
            continue;
        }
        if !archives.contains_key(&target.name) {
            archives.insert(
                target.name.clone(),
                source_archive(&config, &target.name).await,
            );
        }
        let result = match &archives[&target.name] {
            Ok(archive) => match app_state.machine(&target.machine) {
                Ok(host) if archive["hash"] == item["hash"] => write_target(&host, &config, target, archive, expected, expected.is_some()).await,
                Ok(_) => Err("库中的 Skill 已变更，请重新同步。".into()),
                Err(error) => Err(error),
            },
            Err(error) => Err(error.clone()),
        };
        match result {
            Ok(result) => update_row(
                scan,
                &target.name,
                &target.agent,
                Some(synced_row(target, &result)),
            ),
            Err(error) => errors.push(json!({"target":target,"error":error})),
        }
    }

    let retiring: Vec<_> = config
        .retired
        .iter()
        .filter(|target| selected(target))
        .cloned()
        .collect();
    for target in retiring {
        let Some(scan) = remotes.get_mut(&target.machine) else {
            continue;
        };
        if scan.get("error").is_some() {
            continue;
        }
        let result = match app_state.machine(&target.machine) {
            Ok(host) => host.skills_helper(json!({"action":"remove","agent":target.agent,"name":target.name,"owner":config.owner})).await,
            Err(error) => Err(error),
        };
        match result {
            Ok(_) => {
                if row_state(scan, &target.name, &target.agent) != "conflict" {
                    update_row(scan, &target.name, &target.agent, None);
                }
                config.retired.remove(&target);
                save(&path, &config)?;
            }
            Err(error) => errors.push(json!({"target":target,"error":error})),
        }
    }

    let board = json!({"library":library["rows"],"machines":devices,"remotes":remotes,
        "targets":config.targets,"trusted":config.trusted,"errors":errors,"versionConflicts":version_conflicts});
    lan::publish_skills(&lan, &board);
    Ok(board)
}
