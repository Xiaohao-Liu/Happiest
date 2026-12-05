use std::{
    collections::{BTreeMap, HashSet},
    fs::{self, File},
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    process::Stdio,
    time::{Duration, SystemTime},
};

use serde::Serialize;
use serde_json::{json, Value};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::Command,
    time::timeout,
};
use uuid::Uuid;

use super::{Agent, SshError, REMOTE_PATH};

const PAGE_SIZE: usize = 40;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryItem {
    id: String,
    title: String,
    cwd: String,
    updated_at: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryPage {
    items: Vec<HistoryItem>,
    next_cursor: Option<String>,
}

pub async fn list(agent: Agent, cursor: Option<String>) -> Result<HistoryPage, SshError> {
    match agent {
        Agent::Claude => {
            let offset = cursor
                .as_deref()
                .unwrap_or("0")
                .parse()
                .map_err(|_| "历史分页无效。")?;
            tokio::task::spawn_blocking(move || claude_page(offset))
                .await
                .map_err(|error| format!("无法读取 Claude Code 历史：{error}"))?
        }
        Agent::Codex => timeout(Duration::from_secs(12), codex_page(cursor))
            .await
            .map_err(|_| "读取 Codex 历史超时。")?,
        Agent::Antigravity => {
            let offset = cursor
                .as_deref()
                .unwrap_or("0")
                .parse()
                .map_err(|_| "历史分页无效。")?;
            let home = std::env::var_os("HOME").ok_or("找不到 Antigravity 的本机配置目录。")?;
            let cache =
                PathBuf::from(home).join(".gemini/antigravity-cli/cache/last_conversations.json");
            tokio::task::spawn_blocking(move || antigravity_page(&cache, offset))
                .await
                .map_err(|error| format!("无法读取 Antigravity 历史：{error}"))?
        }
    }
}

// The documented CLI cache stores one recent conversation ID per workspace.
fn antigravity_page(cache: &Path, offset: usize) -> Result<HistoryPage, SshError> {
    let file = match File::open(cache) {
        Ok(file) => file,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(HistoryPage {
                items: Vec::new(),
                next_cursor: None,
            });
        }
        Err(error) => return Err(format!("无法读取 Antigravity 历史：{error}").into()),
    };
    let entries: BTreeMap<String, String> = serde_json::from_reader(std::io::BufReader::new(file))
        .map_err(|error| format!("无法读取 Antigravity 工作区缓存：{error}"))?;
    let mut ids = HashSet::new();
    let mut items = entries
        .into_iter()
        .filter_map(|(cwd, id)| {
            let id = normalize_id(&id)?;
            if !Path::new(&cwd).is_absolute()
                || cwd.chars().any(char::is_control)
                || !ids.insert(id.clone())
            {
                return None;
            }
            let title = Path::new(&cwd)
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or(&cwd);
            Some(HistoryItem {
                id,
                title: format!("工作区 · {title}"),
                cwd,
                updated_at: 0,
            })
        })
        .skip(offset)
        .take(PAGE_SIZE + 1)
        .collect::<Vec<_>>();
    let next_cursor =
        (items.len() > PAGE_SIZE).then(|| offset.saturating_add(PAGE_SIZE).to_string());
    items.truncate(PAGE_SIZE);
    Ok(HistoryPage { items, next_cursor })
}

#[cfg(test)]
#[test]
fn antigravity_history_uses_valid_workspace_conversations() {
    let folder = tempfile::tempdir().unwrap();
    let cache = folder.path().join("last_conversations.json");
    assert!(antigravity_page(&cache, 0).unwrap().items.is_empty());
    let id = "34a7f6f4-0ec5-498b-b668-91b36c69ee11";
    fs::write(
        &cache,
        json!({
            "/projects/app": id,
            "/projects/duplicate": id,
            "/projects/broken": "invalid",
            "relative/path": "93dc7d06-e838-4f4a-a475-2abd0b6d10b5",
        })
        .to_string(),
    )
    .unwrap();
    let page = antigravity_page(&cache, 0).unwrap();
    assert_eq!(page.items.len(), 1);
    assert_eq!(page.items[0].id, id);
    assert_eq!(page.items[0].cwd, "/projects/app");
    assert!(page.next_cursor.is_none());
}

fn display_title(value: &str) -> Option<String> {
    let text: String = value
        .trim()
        .chars()
        .filter(|c| !c.is_control())
        .take(150)
        .collect();
    (!text.trim().is_empty()).then_some(text)
}

fn normalize_id(value: &str) -> Option<String> {
    Uuid::parse_str(value).ok().map(|id| id.to_string())
}

fn claude_page(offset: usize) -> Result<HistoryPage, SshError> {
    let home = std::env::var_os("CLAUDE_CONFIG_DIR")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".claude")))
        .ok_or("找不到 Claude Code 的本机配置目录。")?;
    let projects = match fs::read_dir(home.join("projects")) {
        Ok(projects) => projects,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(HistoryPage {
                items: Vec::new(),
                next_cursor: None,
            });
        }
        Err(error) => return Err(format!("无法读取 Claude Code 历史：{error}").into()),
    };

    let mut candidates = Vec::new();
    for project in projects.flatten() {
        if !project.file_type().is_ok_and(|kind| kind.is_dir()) {
            continue;
        }
        let Ok(files) = fs::read_dir(project.path()) else {
            continue;
        };
        for file in files.flatten() {
            let path = file.path();
            if path.extension().and_then(|extension| extension.to_str()) != Some("jsonl")
                || !file.file_type().is_ok_and(|kind| kind.is_file())
            {
                continue;
            }
            let Some(id) = path
                .file_stem()
                .and_then(|stem| stem.to_str())
                .and_then(normalize_id)
            else {
                continue;
            };
            let modified = file
                .metadata()
                .ok()
                .and_then(|metadata| metadata.modified().ok())
                .unwrap_or(SystemTime::UNIX_EPOCH);
            candidates.push((modified, id, path));
        }
    }
    candidates.sort_unstable_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    let mut items = Vec::new();
    let mut seen = HashSet::new();
    let mut next_cursor = None;
    for (index, (modified, id, path)) in candidates.into_iter().enumerate() {
        if !seen.insert(id.clone()) || index < offset {
            continue;
        }
        if let Some(item) = claude_item(&path, id, modified) {
            if items.len() == PAGE_SIZE {
                next_cursor = Some(index.to_string());
                break;
            }
            items.push(item);
        }
    }
    Ok(HistoryPage { items, next_cursor })
}

fn claude_item(path: &Path, id: String, modified: SystemTime) -> Option<HistoryItem> {
    const WINDOW: u64 = 256 * 1024;
    let mut file = File::open(path).ok()?;
    let size = file.metadata().ok()?.len();
    let mut head = Vec::new();
    (&mut file).take(WINDOW).read_to_end(&mut head).ok()?;
    let mut tail = Vec::new();
    if size > WINDOW {
        file.seek(SeekFrom::Start(size.saturating_sub(WINDOW)))
            .ok()?;
        (&mut file).take(WINDOW).read_to_end(&mut tail).ok()?;
    }

    let mut cwd = None;
    let mut first_prompt = None;
    let mut auto_title = None;
    let mut custom_title = None;
    let mut has_message = false;
    for line in head
        .split(|&b| b == b'\n')
        .chain(tail.split(|&b| b == b'\n'))
    {
        let Ok(record) = serde_json::from_slice::<Value>(line) else {
            continue;
        };
        if record["sessionId"].as_str() != Some(id.as_str()) || record["isSidechain"] == true {
            continue;
        }
        match record["type"].as_str() {
            Some("custom-title") => {
                custom_title = record["customTitle"].as_str().and_then(display_title)
            }
            Some("ai-title") => auto_title = record["aiTitle"].as_str().and_then(display_title),
            Some("user" | "assistant") => {
                if let Some(path) = record["cwd"].as_str().filter(|path| path.starts_with('/')) {
                    cwd = Some(path.to_owned());
                }
                has_message = true;
                if record["type"] == "user" && record["isMeta"] != true && first_prompt.is_none() {
                    let content = &record["message"]["content"];
                    first_prompt = content
                        .as_str()
                        .or_else(|| {
                            content
                                .as_array()?
                                .iter()
                                .find(|block| block["type"] == "text")?["text"]
                                .as_str()
                        })
                        .filter(|text| !text.trim_start().starts_with('<'))
                        .and_then(display_title);
                }
            }
            _ => {}
        }
    }
    if !has_message {
        return None;
    }
    let cwd = cwd.unwrap_or_default();
    let title = custom_title
        .or(auto_title)
        .or(first_prompt)
        .unwrap_or_else(|| "Claude Code 会话".to_owned());
    let updated_at = modified
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    Some(HistoryItem {
        id,
        title,
        cwd,
        updated_at,
    })
}

async fn codex_page(cursor: Option<String>) -> Result<HistoryPage, SshError> {
    let mut command = Command::new("/bin/sh");
    command
        .args([
            "-c",
            &format!("{REMOTE_PATH}exec codex app-server --listen stdio://"),
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    if let Some(home) = std::env::var_os("HOME") {
        command.current_dir(home);
    }
    let mut child = command
        .spawn()
        .map_err(|error| format!("无法打开 Codex 历史：{error}"))?;
    let mut input = child.stdin.take().ok_or("无法初始化 Codex 历史读取。")?;
    let mut output = BufReader::new(child.stdout.take().ok_or("无法读取 Codex 历史。")?);
    let initialize = json!({"id":1,"method":"initialize","params":{"clientInfo":{"name":"happiest_history","version":"0.1.0"}}});
    input
        .write_all(format!("{initialize}\n").as_bytes())
        .await
        .map_err(|_| "无法连接 Codex 历史服务。")?;
    rpc_response(&mut output, 1).await?;
    let request = json!({"id":2,"method":"thread/list","params":{
        "cursor":cursor,"limit":PAGE_SIZE,"sourceKinds":["cli","vscode"],"sortKey":"updated_at","modelProviders":[]
    }});
    input
        .write_all(format!("{{\"method\":\"initialized\"}}\n{request}\n").as_bytes())
        .await
        .map_err(|_| "无法请求 Codex 历史。")?;
    let response = rpc_response(&mut output, 2).await?;
    codex_result(&response)
}

async fn rpc_response(
    output: &mut BufReader<tokio::process::ChildStdout>,
    id: u64,
) -> Result<Value, SshError> {
    let mut line = Vec::new();
    loop {
        line.clear();
        let read = (&mut *output)
            .take(2 * 1024 * 1024)
            .read_until(b'\n', &mut line)
            .await
            .map_err(|_| "Codex 历史读取失败。")?;
        if read == 0 || line.last() != Some(&b'\n') {
            return Err("Codex 历史服务未返回完整响应。".into());
        }
        let Ok(mut reply) = serde_json::from_slice::<Value>(&line) else {
            continue;
        };
        if reply["id"] == id {
            return reply
                .as_object_mut()
                .and_then(|value| value.remove("result"))
                .ok_or_else(|| "当前 Codex 无法列出本机历史，请确认 CLI 已更新。".into());
        }
    }
}

fn codex_result(response: &Value) -> Result<HistoryPage, SshError> {
    let items = response["data"]
        .as_array()
        .ok_or("Codex 历史返回格式无效。")?
        .iter()
        .filter_map(|item| {
            if item["ephemeral"] == true {
                return None;
            }
            let id = normalize_id(item["id"].as_str()?)?;
            let title = item["name"]
                .as_str()
                .and_then(display_title)
                .or_else(|| item["preview"].as_str().and_then(display_title))
                .unwrap_or_else(|| "Codex 会话".to_owned());
            let cwd = item["cwd"].as_str().unwrap_or_default().to_owned();
            let updated_at = item["updatedAt"]
                .as_u64()
                .or_else(|| item["createdAt"].as_u64())
                .unwrap_or(0);
            Some(HistoryItem {
                id,
                title,
                cwd,
                updated_at,
            })
        })
        .collect();
    let next_cursor = response["nextCursor"].as_str().map(str::to_owned);
    Ok(HistoryPage { items, next_cursor })
}
