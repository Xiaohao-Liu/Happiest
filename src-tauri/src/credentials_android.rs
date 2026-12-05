use serde::{Deserialize, Serialize};
use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    AppHandle, Manager, Wry,
};
use zeroize::Zeroizing;

use crate::ssh::Login;

struct AndroidCredentials(PluginHandle<Wry>);

pub fn plugin() -> TauriPlugin<Wry> {
    Builder::new("happiest-ssh-credentials")
        .setup(|app, api| {
            let handle =
                api.register_android_plugin("dev.happiest.prototype", "SshCredentialsPlugin")?;
            app.manage(AndroidCredentials(handle));
            Ok(())
        })
        .build()
}

#[derive(Serialize)]
struct Args<'a> {
    account: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    credential: Option<&'a str>,
}

#[derive(Deserialize)]
struct Record {
    credential: String,
}

pub async fn load(app: &AppHandle, account: &str) -> Result<Login, String> {
    let record: Record = app
        .state::<AndroidCredentials>()
        .0
        .run_mobile_plugin_async(
            "readCredential",
            Args {
                account,
                credential: None,
            },
        )
        .await
        .map_err(|error| error.to_string())?;
    let data = Zeroizing::new(record.credential);
    serde_json::from_str(&data).map_err(|_| "无法读取已保存的 SSH 凭据。".into())
}

pub async fn save(app: &AppHandle, account: &str, data: &[u8]) -> Result<(), String> {
    let credential = std::str::from_utf8(data).map_err(|_| "无法准备 SSH 凭据。")?;
    app.state::<AndroidCredentials>()
        .0
        .run_mobile_plugin_async(
            "saveCredential",
            Args {
                account,
                credential: Some(credential),
            },
        )
        .await
        .map_err(|error| error.to_string())
}

pub async fn forget(app: &AppHandle, account: &str) -> Result<(), String> {
    app.state::<AndroidCredentials>()
        .0
        .run_mobile_plugin_async(
            "forgetCredential",
            Args {
                account,
                credential: None,
            },
        )
        .await
        .map_err(|error| error.to_string())
}
