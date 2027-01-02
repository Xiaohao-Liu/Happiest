use serde::Deserialize;
use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    Manager, State, Wry,
};

pub struct BackNavigation(PluginHandle<Wry>);

pub(crate) async fn document_name(app: &tauri::AppHandle, uri: &str) -> Result<String, String> {
    #[derive(Deserialize)]
    struct DocumentName { name: String }
    let result: DocumentName = app.state::<BackNavigation>().0
        .run_mobile_plugin_async("documentName", serde_json::json!({ "uri": uri }))
        .await.map_err(|_| "无法读取所选文件名。".to_string())?;
    Ok(result.name)
}

pub fn plugin() -> TauriPlugin<Wry> {
    Builder::new("happiest-back-navigation")
        .setup(|app, api| {
            let handle =
                api.register_android_plugin("dev.happiest.prototype", "BackNavigationPlugin")?;
            app.manage(BackNavigation(handle));
            Ok(())
        })
        .build()
}

#[derive(Deserialize)]
struct ResultPayload {
    handled: bool,
}

#[tauri::command]
pub async fn android_back(
    plugin: State<'_, BackNavigation>,
    background: bool,
) -> Result<bool, String> {
    let command = if background {
        "moveToBackground"
    } else {
        "hideKeyboard"
    };
    let result: ResultPayload = plugin
        .0
        .run_mobile_plugin_async(command, ())
        .await
        .map_err(|error| error.to_string())?;
    Ok(result.handled)
}

#[derive(Deserialize, serde::Serialize)]
pub struct Geometry {
    radii: Vec<f32>,
    insets: [f32; 4],
}

#[tauri::command]
pub async fn android_system_bars(
    plugin: State<'_, BackNavigation>,
    background: u32,
) -> Result<Geometry, String> {
    let geometry: Geometry = plugin
        .0
        .run_mobile_plugin_async(
            "systemBars",
            serde_json::json!({ "background": background }),
        )
        .await
        .map_err(|error| error.to_string())?;
    Ok(geometry)
}

#[tauri::command]
pub async fn android_background_sync(
    plugin: State<'_, BackNavigation>,
    enabled: Option<bool>,
) -> Result<bool, String> {
    let result: ResultPayload = plugin.0
        .run_mobile_plugin_async("backgroundSync", serde_json::json!({ "enabled": enabled }))
        .await
        .map_err(|error| error.to_string())?;
    Ok(result.handled)
}

/// Ask once for notification permission so Tied Room decision cards can reach the phone in the background.
#[tauri::command]
pub async fn android_room_notifications(plugin: State<'_, BackNavigation>) -> Result<bool, String> {
    let result: ResultPayload = plugin.0
        .run_mobile_plugin_async("roomNotifications", ())
        .await
        .map_err(|error| error.to_string())?;
    Ok(result.handled)
}
