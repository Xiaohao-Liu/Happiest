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

// A single channel carries UI choices back to the originating main WebView.
// Never expose an Android JavascriptInterface to frames or remote content.
#[tauri::command]
pub async fn android_workbench(
    webview: tauri::Webview,
    plugin: State<'_, BackNavigation>,
    model: String,
    events: Option<tauri::ipc::JavaScriptChannelId>,
) -> Result<bool, String> {
    if webview.label() != "main" {
        return Err("Only the main window can present the workbench".into());
    }
    // Register once. Re-registering a JS channel resets its ordered message index.
    let events: Option<tauri::ipc::Channel<serde_json::Value>> =
        events.map(|channel| channel.channel_on(webview));
    let result: ResultPayload = plugin
        .0
        .run_mobile_plugin_async(
            "workbench",
            serde_json::json!({ "model": model, "events": events }),
        )
        .await
        .map_err(|error| error.to_string())?;
    Ok(result.handled)
}
