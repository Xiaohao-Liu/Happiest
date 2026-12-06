//! Dia Browser: installs the Dia extension, its native messaging host and the `dia-browser` agent command,
//! and reads their state. Dia launches the host only while the extension runs, so nothing stays resident here.

use std::{
    fs,
    io::{Read, Write},
    os::unix::{fs::PermissionsExt, net::UnixStream},
    path::{Path, PathBuf},
    time::Duration,
};

use serde::Serialize;
use serde_json::{json, Value};

const SCRIPT: &str = include_str!("dia-browser.py");
const VERSION: u64 = 1;
const HOST_NAME: &str = "dev.happiest.dia_browser";
const EXTENSION_ID: &str = "caehegedeikdcljpfoolicpleeejbcnk";
macro_rules! extension_files {
    ($($name:literal),* $(,)?) => {
        &[$(($name, include_bytes!(concat!("../../extensions/dia-browser/", $name)) as &[u8])),*]
    };
}
const EXTENSION: &[(&str, &[u8])] = extension_files![
    "manifest.json", "background.js", "page.js", "i18n.js", "popup.html", "popup.css", "popup.js",
    "approve.html", "approve.js", "README.md",
    "icons/icon-16.png", "icons/icon-32.png", "icons/icon-48.png", "icons/icon-128.png",
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiaBrowserStatus {
    dia_installed: bool,
    installed_version: Option<u64>,
    current_version: u64,
    bundled_extension: String,
    extension_path: String,
    command: String,
    connected: bool,
    extension: Option<Value>,
    log: Vec<Value>,
}

struct Paths {
    base: PathBuf,
    script: PathBuf,
    extension: PathBuf,
    socket: PathBuf,
    log: PathBuf,
    link: PathBuf,
    hosts: Vec<PathBuf>,
}

fn paths() -> Result<Paths, String> {
    let home = std::env::var_os("HOME").map(PathBuf::from).ok_or("找不到用户主目录。")?;
    let base = home.join(".local/share/happiest/dia-browser");
    // Dia's Chromium build reads user-level hosts from Google Chrome's directory, not from its own profile.
    let support = home.join("Library/Application Support");
    Ok(Paths {
        script: base.join("dia-browser"),
        extension: base.join("extension"),
        socket: base.join("dia.sock"),
        log: base.join("log.jsonl"),
        link: home.join(".local/bin/dia-browser"),
        hosts: vec![support.join("Google/Chrome/NativeMessagingHosts"), support.join("Dia/User Data/NativeMessagingHosts")],
        base,
    })
}

fn installed_version(script: &Path) -> Option<u64> {
    let text = fs::read_to_string(script).ok()?;
    text.lines().take(3).find_map(|line| line.strip_prefix("# Happiest dia-browser version: ")?.trim().parse().ok())
}

fn host_manifest(script: &Path) -> Value {
    json!({
        "name": HOST_NAME,
        "description": "Happiest Dia Browser host",
        "path": script,
        "type": "stdio",
        "allowed_origins": [format!("chrome-extension://{EXTENSION_ID}/")],
    })
}

fn write_private(path: &Path, contents: &[u8], mode: u32) -> Result<(), String> {
    let temporary = path.with_extension("partial");
    fs::write(&temporary, contents).map_err(|error| format!("无法写入 {}：{error}", path.display()))?;
    fs::set_permissions(&temporary, fs::Permissions::from_mode(mode)).map_err(|error| error.to_string())?;
    fs::rename(&temporary, path).map_err(|error| format!("无法写入 {}：{error}", path.display()))
}

fn install_at(paths: &Paths) -> Result<(), String> {
    fs::create_dir_all(&paths.base).map_err(|error| format!("无法创建 {}：{error}", paths.base.display()))?;
    fs::set_permissions(&paths.base, fs::Permissions::from_mode(0o700)).map_err(|error| error.to_string())?;
    write_private(&paths.script, SCRIPT.as_bytes(), 0o700)?;
    for (name, contents) in EXTENSION {
        let path = paths.extension.join(name);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        write_private(&path, contents, 0o600)?;
    }
    let manifest = serde_json::to_vec_pretty(&host_manifest(&paths.script)).map_err(|error| error.to_string())?;
    for directory in &paths.hosts {
        fs::create_dir_all(directory).map_err(|error| format!("无法创建 {}：{error}", directory.display()))?;
        write_private(&directory.join(format!("{HOST_NAME}.json")), &manifest, 0o644)?;
    }
    // Put the command on PATH unless something else already uses the name.
    if let Some(bin) = paths.link.parent() {
        let _ = fs::create_dir_all(bin);
    }
    match fs::read_link(&paths.link) {
        Ok(target) if target == paths.script => {}
        Ok(_) | Err(_) if fs::symlink_metadata(&paths.link).is_ok() => {}
        _ => {
            let _ = std::os::unix::fs::symlink(&paths.script, &paths.link);
        }
    }
    Ok(())
}

fn request(socket: &Path, command: &str, args: Value) -> Result<Value, String> {
    let mut stream = UnixStream::connect(socket).map_err(|_| "Dia 浏览器插件未连接。")?;
    stream.set_read_timeout(Some(Duration::from_secs(5))).map_err(|error| error.to_string())?;
    let body = json!({"command": command, "args": args, "caller": {"session": "happiest", "label": "Happiest"}});
    stream.write_all(format!("{body}\n").as_bytes()).map_err(|error| error.to_string())?;
    let mut answer = String::new();
    stream.read_to_string(&mut answer).map_err(|_| "Dia 浏览器插件没有响应。")?;
    let answer: Value = serde_json::from_str(&answer).map_err(|_| "Dia 浏览器插件没有响应。")?;
    if answer["ok"].as_bool() == Some(true) {
        Ok(answer["result"].clone())
    } else {
        Err(answer["error"].as_str().unwrap_or("Dia 浏览器插件无法完成操作。").to_owned())
    }
}

fn recent_log(path: &Path) -> Vec<Value> {
    let text = fs::read_to_string(path).unwrap_or_default();
    text.lines().rev().take(30).filter_map(|line| serde_json::from_str(line).ok()).collect()
}

fn status_at(paths: &Paths) -> DiaBrowserStatus {
    let extension = request(&paths.socket, "status", json!({})).ok();
    let on_path = fs::read_link(&paths.link).is_ok_and(|target| target == paths.script);
    DiaBrowserStatus {
        dia_installed: Path::new("/Applications/Dia.app").exists() || paths.hosts[1].parent().is_some_and(Path::exists),
        installed_version: installed_version(&paths.script),
        current_version: VERSION,
        bundled_extension: serde_json::from_slice::<Value>(EXTENSION[0].1).ok()
            .and_then(|manifest| manifest["version"].as_str().map(str::to_owned)).unwrap_or_default(),
        extension_path: paths.extension.display().to_string(),
        command: if on_path { "dia-browser".into() } else { paths.script.display().to_string() },
        connected: extension.is_some(),
        extension,
        log: recent_log(&paths.log),
    }
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|error| error.to_string())?
}

fn outdated(paths: &Paths) -> bool {
    let differs = |path: &Path, contents: &[u8]| fs::read(path).map_or(true, |current| current != contents);
    let manifest = serde_json::to_vec_pretty(&host_manifest(&paths.script)).unwrap_or_default();
    differs(&paths.script, SCRIPT.as_bytes())
        || paths.hosts.iter().any(|directory| differs(&directory.join(format!("{HOST_NAME}.json")), &manifest))
        || EXTENSION.iter().any(|(name, contents)| differs(&paths.extension.join(name), contents))
}

/// Refresh installed files after an app update; first installs need the user's click.
pub fn upgrade() {
    if let Ok(paths) = paths() {
        if paths.script.is_file() && outdated(&paths) {
            if let Err(error) = install_at(&paths) {
                eprintln!("无法更新 Dia 浏览器连接程序 {error}");
            }
        }
    }
}

#[tauri::command]
pub async fn dia_browser_status() -> Result<DiaBrowserStatus, String> {
    blocking(|| Ok(status_at(&paths()?))).await
}

#[tauri::command]
pub async fn dia_browser_install() -> Result<DiaBrowserStatus, String> {
    blocking(|| {
        let paths = paths()?;
        install_at(&paths)?;
        Ok(status_at(&paths))
    }).await
}

#[tauri::command]
pub async fn dia_browser_reveal(app: tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let paths = paths()?;
    if !paths.extension.is_dir() {
        return Err("请先安装连接程序。".into());
    }
    app.opener().open_path(paths.extension.display().to_string(), None::<&str>).map_err(|error| error.to_string())
}

/// Only narrows access: granting a site always happens in Dia's own approval window.
#[tauri::command]
pub async fn dia_browser_revoke(host: Option<String>) -> Result<DiaBrowserStatus, String> {
    blocking(move || {
        let paths = paths()?;
        match host {
            Some(host) => request(&paths.socket, "revoke", json!({"host": host}))?,
            None => request(&paths.socket, "restrict", json!({}))?,
        };
        Ok(status_at(&paths))
    }).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::{engine::general_purpose::STANDARD, Engine};
    use sha2::{Digest, Sha256};

    #[test]
    fn extension_key_matches_the_allowed_origin() {
        let manifest: Value = serde_json::from_slice(EXTENSION[0].1).unwrap();
        let key = STANDARD.decode(manifest["key"].as_str().unwrap()).unwrap();
        let id: String = Sha256::digest(key)[..16].iter()
            .flat_map(|byte| [byte >> 4, byte & 15])
            .map(|nibble| (b'a' + nibble) as char)
            .collect();
        assert_eq!(id, EXTENSION_ID);
        assert_eq!(installed_version(Path::new(file!()).with_file_name("dia-browser.py").as_path()), Some(VERSION));
    }

    #[test]
    fn install_writes_the_host_manifest_extension_and_command() {
        let root = tempfile::tempdir().unwrap();
        let base = root.path().join("share/dia-browser");
        let paths = Paths {
            script: base.join("dia-browser"),
            extension: base.join("extension"),
            socket: base.join("dia.sock"),
            log: base.join("log.jsonl"),
            link: root.path().join("bin/dia-browser"),
            hosts: vec![root.path().join("Google/Chrome/NativeMessagingHosts"), root.path().join("Dia/User Data/NativeMessagingHosts")],
            base,
        };
        install_at(&paths).unwrap();
        assert!(!outdated(&paths));
        fs::write(paths.extension.join("popup.js"), "old").unwrap();
        assert!(outdated(&paths));
        install_at(&paths).unwrap();
        fs::remove_file(paths.hosts[0].join("dev.happiest.dia_browser.json")).unwrap();
        assert!(outdated(&paths));
        install_at(&paths).unwrap();
        let manifest: Value = serde_json::from_slice(&fs::read(paths.hosts[0].join("dev.happiest.dia_browser.json")).unwrap()).unwrap();
        assert_eq!(manifest["path"], paths.script.display().to_string());
        assert_eq!(manifest["allowed_origins"][0], format!("chrome-extension://{EXTENSION_ID}/"));
        assert!(paths.extension.join("icons/icon-128.png").is_file());
        assert_eq!(fs::read_link(&paths.link).unwrap(), paths.script);
        assert_eq!(fs::metadata(&paths.script).unwrap().permissions().mode() & 0o777, 0o700);
        let status = status_at(&paths);
        assert_eq!(status.installed_version, Some(VERSION));
        assert!(!status.connected);
        assert_eq!(status.command, "dia-browser");
    }
}
