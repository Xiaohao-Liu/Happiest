use tauri::AppHandle;

use crate::SshError;

const MAX_SIZE: usize = 64 * 1024;

#[tauri::command]
pub async fn terminal_clipboard_write(app: AppHandle, text: String) -> Result<(), SshError> {
    if text.is_empty() || text.len() > MAX_SIZE || text.contains('\0') {
        return Err("剪贴板内容无效或超过 64 KiB。".into());
    }
    write(app, text).await
}

#[cfg(target_os = "macos")]
async fn write(_app: AppHandle, text: String) -> Result<(), SshError> {
    use std::process::Stdio;
    use tokio::{io::AsyncWriteExt, process::Command};

    let mut copy = Command::new("/usr/bin/pbcopy")
        .stdin(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true)
        .env("LANG", "en_US.UTF-8").spawn().map_err(|_| "无法打开系统剪贴板。")?;
    copy.stdin.take().ok_or("无法写入系统剪贴板。")?.write_all(text.as_bytes()).await
        .map_err(|_| "无法写入系统剪贴板。")?;
    if copy.wait().await.is_ok_and(|status| status.success()) { Ok(()) }
    else { Err("无法写入系统剪贴板。".into()) }
}

#[cfg(target_os = "android")]
struct AndroidClipboard(tauri::plugin::PluginHandle<tauri::Wry>);

#[cfg(target_os = "android")]
pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    use tauri::Manager;
    tauri::plugin::Builder::new("happiest-terminal-clipboard").setup(|app, api| {
        let handle = api.register_android_plugin("dev.happiest.prototype", "TerminalClipboardPlugin")?;
        app.manage(AndroidClipboard(handle));
        Ok(())
    }).build()
}

#[cfg(target_os = "android")]
async fn write(app: AppHandle, text: String) -> Result<(), SshError> {
    use tauri::Manager;
    app.state::<AndroidClipboard>().0.run_mobile_plugin_async::<()>("copyText", serde_json::json!({ "text": text }))
        .await.map_err(|_| "无法写入系统剪贴板。".into())
}

#[cfg(not(any(target_os = "android", target_os = "macos")))]
async fn write(_app: AppHandle, _text: String) -> Result<(), SshError> {
    Err("此设备的终端剪贴板不可用。".into())
}
