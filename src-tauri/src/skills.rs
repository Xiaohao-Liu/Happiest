use crate::{
    lan::{self, LanState},
    ssh::Machine,
    AppState, SshError,
};
use futures_util::{stream, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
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
) -> Result<Value, SshError> {
    host.skills_helper(json!({
        "action": "write", "agent": target.agent, "name": target.name, "owner": cfg.owner,
        "archive": archive["archive"], "hash": archive["hash"], "expected": expected,
        "overwrite": expected.is_some(),
    }))
    .await
}

async fn source_archive(config: &Config, name: &str) -> Result<Value, SshError> {
    Machine::local()
        .skills_helper(json!({"action":"read","agent":"library","name":name,"owner":config.owner}))
        .await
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
                .filter(|row| row["state"] == "modified")
                .ok_or("该目标没有可处理的修改，请刷新。")?;
            if row["hash"].as_str() != expected.as_deref() {
                return Err("目标 Skill 已变更，请刷新后再确认。".into());
            }
            if use_library {
                let archive = source_archive(&config, &target.name).await?;
                write_target(&host, &config, &target, &archive, Some(&row["hash"])).await?;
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

    let library = Machine::local()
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

    let mut errors = Vec::new();
    let mut archives = HashMap::new();
    let selected = |target: &Target| {
        synchronize.contains(&target.machine)
            && only_target.as_ref().is_none_or(|only| only == target)
    };
    for target in config.targets.iter().filter(|target| selected(target)) {
        let Some(scan) = remotes.get_mut(&target.machine) else {
            continue;
        };
        if !config.trusted.contains(&target.machine)
            || !hashes.contains_key(target.name.as_str())
            || !matches!(
                row_state(scan, &target.name, &target.agent),
                "missing" | "pending"
            )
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
                Ok(host) => write_target(&host, &config, target, archive, None).await,
                Err(error) => Err(error),
            },
            Err(error) => Err(error.clone()),
        };
        match result {
            Ok(result) => update_row(
                scan,
                &target.name,
                &target.agent,
                Some(json!({
                    "name":target.name, "agent":target.agent, "state":"synced", "hash":result["hash"], "description":result["description"],
                })),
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
        "targets":config.targets,"trusted":config.trusted,"errors":errors});
    lan::publish_skills(&lan, &board);
    Ok(board)
}
