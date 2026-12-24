use serde::Deserialize;
use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    Manager, State, Wry,
};

pub struct BackNavigation(PluginHandle<Wry>);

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

#[tauri::command]
pub async fn android_system_bars(
    plugin: State<'_, BackNavigation>,
    background: u32,
) -> Result<Vec<f32>, String> {
    #[derive(Deserialize)]
    struct Geometry {
        radii: Vec<f32>,
    }
    let geometry: Geometry = plugin
        .0
        .run_mobile_plugin_async(
            "systemBars",
            serde_json::json!({ "background": background }),
        )
        .await
        .map_err(|error| error.to_string())?;
    Ok(geometry.radii)
}
