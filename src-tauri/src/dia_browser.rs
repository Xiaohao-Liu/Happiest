//! Dia Browser: installs the Dia extension, its native messaging host and the `dia-browser` agent command,
//! and reads their state. Dia launches the host only while the extension runs, so nothing stays resident here.

use std::{
    fs,
    io::{ErrorKind, Read, Write},
    os::unix::{fs::{FileTypeExt, PermissionsExt}, net::UnixStream},
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};

use serde::Serialize;
use serde_json::{json, Value};

const SCRIPT: &str = include_str!("dia-browser.py");
const VERSION: u64 = 7;
const HOST_NAME: &str = "dev.happiest.dia_browser";
const EXTENSION_ID: &str = "caehegedeikdcljpfoolicpleeejbcnk";
static INSTALLATION: Mutex<()> = Mutex::new(());
macro_rules! extension_files {
    ($($name:literal),* $(,)?) => {
        &[$(($name, include_bytes!(concat!("../../extensions/dia-browser/", $name)) as &[u8])),*]
    };
}
const EXTENSION: &[(&str, &[u8])] = extension_files![
    "manifest.json", "background.js", "page.js", "i18n.js", "popup.html", "popup.css", "popup.js",
    "approve.html", "approve.js", "design-capture.js", "design-targets.js", "design-mode.js", "README.md",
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

fn remove_file(path: &Path) -> Result<(), String> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("无法移除 {}：{error}", path.display())),
    }
}

fn uninstall_at(paths: &Paths) -> Result<(), String> {
    for directory in &paths.hosts {
        let manifest = directory.join(format!("{HOST_NAME}.json"));
        if fs::read(&manifest).ok().and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
            .is_some_and(|value| value["name"] == HOST_NAME && value["path"].as_str().is_some_and(|path| Path::new(path) == paths.script))
        {
            remove_file(&manifest)?;
        }
    }
    if fs::symlink_metadata(&paths.socket).is_ok_and(|entry| entry.file_type().is_socket()) {
        remove_file(&paths.socket)?;
    }
    if fs::read_link(&paths.link).is_ok_and(|target| target == paths.script) {
        remove_file(&paths.link)?;
    }

    if fs::symlink_metadata(&paths.extension).is_ok_and(|entry| entry.is_dir()) {
        let icons = paths.extension.join("icons");
        let has_icons = fs::symlink_metadata(&icons).is_ok_and(|entry| entry.is_dir());
        for (name, _) in EXTENSION {
            if !name.contains('/') || has_icons {
                remove_file(&paths.extension.join(name))?;
            }
        }
        if has_icons {
            let _ = fs::remove_dir(&icons);
        }
        let _ = fs::remove_dir(&paths.extension);
    }
    if installed_version(&paths.script).is_some() {
        remove_file(&paths.script)?;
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
    let installed_version = installed_version(&paths.script);
    let extension = installed_version.and_then(|_| request(&paths.socket, "status", json!({})).ok());
    let on_path = fs::read_link(&paths.link).is_ok_and(|target| target == paths.script);
    DiaBrowserStatus {
        dia_installed: Path::new("/Applications/Dia.app").exists() || paths.hosts[1].parent().is_some_and(Path::exists),
        installed_version,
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
    let _guard = INSTALLATION.lock().unwrap();
    if let Ok(paths) = paths() {
        if paths.script.is_file() && outdated(&paths) {
            if let Err(error) = install_at(&paths) {
                eprintln!("无法更新 Dia 浏览器连接程序 {error}");
            }
        }
    }
}

// Design mode mailbox (see dia-browser.py): Happiest lists its sessions, the host queues batches for Happiest.
const DESIGN_BATCH_LIMIT: u64 = 24 << 20;

// One watcher for all workbenches. The existing take operation arbitrates
// ownership and the periodic scan recovers missed filesystem notifications.
static DESIGN_WATCH: Mutex<Option<notify::RecommendedWatcher>> = Mutex::new(None);

fn watch_outbox(root: &Path, wake: impl Fn() + Send + 'static) -> notify::Result<notify::RecommendedWatcher> {
    use notify::{RecursiveMode, Watcher};
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        if event.is_ok_and(|event| !event.kind.is_access() && event.paths.iter().any(|path| {
            path.file_name().and_then(|name| name.to_str()).is_some_and(|name| {
                !name.starts_with('.') && name.ends_with(".json")
            })
        })) {
            wake();
        }
    })?;
    watcher.watch(root, RecursiveMode::NonRecursive)?;
    Ok(watcher)
}

fn start_design_watch(app: tauri::AppHandle, base: &Path) {
    use tauri::{Emitter, EventTarget, Manager};
    let mut watch = DESIGN_WATCH.lock().unwrap();
    if watch.is_some() || !base.join("design").is_dir() { return; }
    let outbox = base.join("design/outbox");
    if fs::create_dir_all(&outbox).is_err() { return; }
    *watch = watch_outbox(&outbox, move || {
        for label in app.webview_windows().keys().filter(|label| crate::windows::is_workbench_window(label)) {
            let _ = app.emit_to(EventTarget::webview(label), "dia-design-ready", ());
        }
    }).ok();
}

// Keep a short-lived handoff for pages opened through “Open in Dia”.
// No raw URL, query or fragment is stored in the connector.
pub(crate) fn remember_page(page: &str, key: &str) -> Result<(), String> {
    use sha2::{Digest, Sha256};
    let _guard = INSTALLATION.lock().unwrap();
    let folder = paths()?.base.join("design");
    if !folder.is_dir() || key.len() > 300 { return Ok(()); }
    let path = folder.join("sources.json");
    let hash = format!("{:x}", Sha256::digest(page.as_bytes()));
    let mut pages: Vec<Value> = fs::read(&path).ok().and_then(|data| serde_json::from_slice(&data).ok()).unwrap_or_default();
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|e| e.to_string())?.as_secs();
    pages.retain(|entry| entry["page"] != hash && entry["expires"].as_u64().unwrap_or_default() > now);
    pages.insert(0, json!({"page":hash,"key":key,"expires":now + 1800}));
    pages.truncate(32);
    write_private(&path, &serde_json::to_vec(&pages).map_err(|e| e.to_string())?, 0o600)
}

fn publish_design_targets(base: &Path, targets: &Value) -> Result<(), String> {
    if !base.is_dir() {
        return Ok(());
    }
    let folder = base.join("design");
    fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    fs::set_permissions(&folder, fs::Permissions::from_mode(0o700)).map_err(|error| error.to_string())?;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|error| error.to_string())?.as_millis() as u64;
    let body = serde_json::to_vec(&json!({"updatedAt": now, "targets": targets})).map_err(|error| error.to_string())?;
    write_private(&folder.join("targets.json"), &body, 0o600)
}

fn take_design_batches(base: &Path, targets: &[String]) -> Vec<Value> {
    let outbox = base.join("design/outbox");
    let mut names: Vec<PathBuf> = fs::read_dir(&outbox).into_iter().flatten().flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_file()))
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|extension| extension == "json")
            && !path.file_name().and_then(|name| name.to_str()).is_some_and(|name| name.starts_with('.')))
        .collect();
    names.sort();

    let mut batches = Vec::new();
    for path in names {
        let readable = fs::metadata(&path).is_ok_and(|meta| meta.len() <= DESIGN_BATCH_LIMIT);
        let batch = if readable { fs::read(&path).ok().and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok()) } else { None };
        let Some(mut batch) = batch.filter(|value| value["target"].is_string() && value["items"].is_array()) else {
            let _ = fs::remove_file(path);
            continue;
        };
        if !targets.iter().any(|key| batch["target"].as_str() == Some(key.as_str())) {
            continue;
        }
        // Only the window that successfully removes this file owns the delivery.
        if fs::remove_file(&path).is_ok() {
            if batch["confirm"] == true {
                batch["receipt"] = json!(path.file_stem().and_then(|name| name.to_str()));
            }
            batches.push(batch);
            if batches.len() == 8 { break; }
        }
    }
    batches
}

#[tauri::command]
pub async fn dia_design_publish(app: tauri::AppHandle, webview: tauri::Webview, targets: Value) -> Result<(), String> {
    if !targets.is_array() {
        return Err("Invalid targets.".into());
    }
    // The web preview's design mode offers the same list, without going through Dia.
    let label = webview.label().to_owned();
    if !crate::windows::is_workbench_window(&label) { return Err("Expected a workbench window.".into()); }
    blocking(move || {
        let _guard = INSTALLATION.lock().unwrap();
        let all_targets = crate::web_preview_design::remember_targets(&app, &label, targets);
        let base = paths()?.base;
        publish_design_targets(&base, &all_targets)?;
        start_design_watch(app, &base);
        Ok(())
    }).await
}

#[tauri::command]
pub async fn dia_design_take(targets: Vec<String>) -> Result<Vec<Value>, String> {
    blocking(move || Ok(take_design_batches(&paths()?.base, &targets))).await
}

#[tauri::command]
pub async fn dia_design_done(receipt: String, error: Option<String>, result: Option<Value>) -> Result<(), String> {
    let valid = receipt.split_once('-').is_some_and(|(time, nonce)| {
        (1..=20).contains(&time.len()) && time.bytes().all(|b| b.is_ascii_digit())
            && nonce.len() == 12 && nonce.bytes().all(|b| b.is_ascii_hexdigit())
    });
    if !valid { return Err("Invalid delivery receipt.".into()); }
    blocking(move || {
        let path = paths()?.base.join("design/outbox").join(format!("{receipt}.receipt"));
        let body = serde_json::to_vec(&json!({"ok": error.is_none(), "error": error, "result": result})).map_err(|e| e.to_string())?;
        write_private(&path, &body, 0o600)
    }).await
}

#[tauri::command]
pub async fn dia_browser_status() -> Result<DiaBrowserStatus, String> {
    blocking(|| Ok(status_at(&paths()?))).await
}

#[tauri::command]
pub async fn dia_browser_install() -> Result<DiaBrowserStatus, String> {
    blocking(|| {
        let paths = paths()?;
        {
            let _guard = INSTALLATION.lock().unwrap();
            install_at(&paths)?;
        }
        Ok(status_at(&paths))
    }).await
}

#[tauri::command]
pub async fn dia_browser_uninstall() -> Result<DiaBrowserStatus, String> {
    blocking(|| {
        let paths = paths()?;
        {
            let _guard = INSTALLATION.lock().unwrap();
            DESIGN_WATCH.lock().unwrap().take();
            uninstall_at(&paths)?;
        }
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

    #[test]
    fn uninstall_disconnects_dia_and_preserves_unrelated_files() {
        let root = tempfile::tempdir().unwrap();
        let base = root.path().join("dia");
        let paths = Paths {
            script: base.join("dia-browser"),
            extension: base.join("extension"),
            socket: base.join("dia.sock"),
            log: base.join("log.jsonl"),
            link: root.path().join("bin/dia-browser"),
            hosts: vec![root.path().join("Chrome/hosts"), root.path().join("Dia/hosts")],
            base,
        };
        install_at(&paths).unwrap();
        let _active_host = std::os::unix::net::UnixListener::bind(&paths.socket).unwrap();
        let registration = format!("{HOST_NAME}.json");
        let unrelated_host = paths.hosts[1].join(&registration);
        fs::write(&unrelated_host, br#"{"name":"dev.happiest.dia_browser","path":"/other/host"}"#).unwrap();
        fs::write(&paths.log, "{}\n").unwrap();
        fs::write(paths.extension.join("local.txt"), "Keep this").unwrap();

        uninstall_at(&paths).unwrap();
        uninstall_at(&paths).unwrap();
        assert!(!paths.script.exists());
        assert!(!paths.socket.exists());
        assert!(fs::symlink_metadata(&paths.link).is_err());
        assert!(!paths.hosts[0].join(&registration).exists());
        assert!(unrelated_host.exists());
        assert!(!paths.extension.join("manifest.json").exists());
        assert!(paths.extension.join("local.txt").exists());
        assert!(paths.log.exists());
        let status = status_at(&paths);
        assert_eq!(status.installed_version, None);
        assert!(!status.connected);
    }

    #[test]
    fn wakes_workbench_when_design_batch_is_published() {
        let root = tempfile::tempdir().unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        let _watch = watch_outbox(root.path(), move || { let _ = tx.send(()); }).unwrap();
        fs::write(root.path().join(".1.json"), b"{}").unwrap();
        fs::write(root.path().join("1.receipt"), b"{}").unwrap();
        assert!(rx.recv_timeout(Duration::from_millis(120)).is_err());
        fs::rename(root.path().join(".1.json"), root.path().join("1.json")).unwrap();
        rx.recv_timeout(Duration::from_secs(3)).unwrap();
    }

    #[test]
    fn design_mailbox_publishes_only_when_installed_and_takes_each_batch_once() {
        let root = std::env::temp_dir().join(format!("happiest-design-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        publish_design_targets(&root, &json!([{"key": "k", "title": "t"}])).unwrap();
        assert!(!root.join("design/targets.json").exists(), "nothing is written before the host is installed");
        fs::create_dir_all(root.join("design/outbox")).unwrap();
        publish_design_targets(&root, &json!([{"key": "k", "title": "t"}])).unwrap();
        let published: Value = serde_json::from_slice(&fs::read(root.join("design/targets.json")).unwrap()).unwrap();
        assert_eq!(published["targets"][0]["key"], "k");
        fs::write(root.join("design/outbox/1-aabbccddeeff.json"), br#"{"target":"k","items":[],"confirm":true}"#).unwrap();
        fs::write(root.join("design/outbox/2-b.json"), b"not json").unwrap();
        fs::write(root.join("design/outbox/.3-c.json"), br#"{"target":"k","items":[]}"#).unwrap();
        assert!(take_design_batches(&root, &["other".into()]).is_empty());
        let batches = take_design_batches(&root, &["k".into()]);
        assert_eq!(batches.len(), 1);
        assert_eq!(batches[0]["receipt"], "1-aabbccddeeff");
        assert!(!root.join("design/outbox/2-b.json").exists(), "unreadable batches are dropped");
        assert!(root.join("design/outbox/.3-c.json").exists(), "partial writes are left for the host");
        assert!(take_design_batches(&root, &["k".into()]).is_empty());
        let _ = fs::remove_dir_all(&root);
    }
}
