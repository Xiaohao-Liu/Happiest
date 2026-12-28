use std::path::Path;
use tauri::AppHandle;
use crate::SshError;

#[cfg(target_os = "android")]
struct FileOpener(tauri::plugin::PluginHandle<tauri::Wry>);

#[cfg(target_os = "android")]
pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    use tauri::Manager;
    tauri::plugin::Builder::new("happiest-file-open").setup(|app, api| {
        let handle = api.register_android_plugin("dev.happiest.prototype", "FileOpenPlugin")?;
        app.manage(FileOpener(handle));
        Ok(())
    }).build()
}

#[cfg(target_os = "android")]
pub async fn open_downloaded(app: &AppHandle, path: &Path) -> Result<(), SshError> {
    use tauri::Manager;
    app.state::<FileOpener>().0.run_mobile_plugin_async::<()>("openFile", serde_json::json!({ "path":path }))
        .await.map_err(|error| format!("无法使用外部应用打开文件：{error}").into())
}

#[cfg(not(target_os = "android"))]
pub async fn open_downloaded(app: &AppHandle, path: &Path) -> Result<(), SshError> {
    use tauri_plugin_opener::OpenerExt;
    app.opener().open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|error| format!("无法使用外部应用打开文件：{error}").into())
}
