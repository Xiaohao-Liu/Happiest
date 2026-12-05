use std::{path::PathBuf, time::Duration};

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    AppHandle, Manager, State, Wry,
};
use tokio::{io::AsyncWriteExt, time::timeout};
use uuid::Uuid;

use super::{
    delete, load,
    protocol::{
        self, AndroidDevice, AndroidUpdate, Envelope, Link, Request, APK_CHUNK_SIZE, MAX_APK_SIZE,
    },
    save, storage, LanState,
};
use crate::SshError;

struct NativeUpdate(PluginHandle<Wry>);

const RECORD: &str = "lan-android-update.json";

#[derive(Serialize, Deserialize)]
struct Cached {
    token: Uuid,
    update: AndroidUpdate,
}

#[derive(Serialize)]
pub struct UpdatePrompt {
    update: AndroidUpdate,
    ready: bool,
}

pub fn plugin() -> TauriPlugin<Wry> {
    Builder::new("happiest-phone-update")
        .setup(|app, api| {
            let handle =
                api.register_android_plugin("dev.happiest.prototype", "PhoneUpdatePlugin")?;
            app.manage(NativeUpdate(handle));
            Ok(())
        })
        .build()
}

fn path(app: &AppHandle, id: Uuid) -> Result<PathBuf, SshError> {
    Ok(app
        .path()
        .app_cache_dir()
        .map_err(|_| "无法访问手机更新缓存。")?
        .join("updates")
        .join(format!("{id}.apk")))
}

async fn device(app: &AppHandle) -> Result<AndroidDevice, SshError> {
    app.state::<NativeUpdate>()
        .0
        .run_mobile_plugin_async("deviceInfo", ())
        .await
        .map_err(|error| error.to_string().into())
}

async fn open(
    link: &Link,
    request: Request,
) -> Result<
    (
        tokio_util::codec::Framed<protocol::PhoneStream, tokio_util::codec::LengthDelimitedCodec>,
        serde_json::Value,
    ),
    SshError,
> {
    protocol::open(
        &link.addresses,
        link.port,
        &link.certificate,
        Envelope {
            token: Some(link.token),
            request,
        },
    )
    .await
}

fn compatible(update: &AndroidUpdate, current: &AndroidDevice) -> bool {
    update.package == current.package
        && update.version_code > current.version_code
        && (1..=MAX_APK_SIZE).contains(&update.size)
}

#[tauri::command]
pub async fn lan_android_check(
    app: AppHandle,
    state: State<'_, LanState>,
) -> Result<Option<UpdatePrompt>, SshError> {
    let link = state.link()?;
    let current = device(&app).await?;
    let record = storage(&app, RECORD)?;
    let cleanup = state.android_download.try_lock().ok();
    let cached = load::<Cached>(&record).filter(|cache| cache.token == link.token);
    let ready = if let Some(cache) = cached {
        let path = path(&app, cache.update.id)?;
        if compatible(&cache.update, &current)
            && path
                .metadata()
                .is_ok_and(|entry| entry.len() == cache.update.size)
        {
            Some(cache.update.id)
        } else {
            if cleanup.is_some() {
                let _ = std::fs::remove_file(path);
                let _ = delete(&record);
            }
            None
        }
    } else {
        None
    };
    drop(cleanup);
    let (_, offer) = open(
        &link,
        Request::AndroidReport {
            device: current.clone(),
            ready,
        },
    )
    .await?;
    let offer: Option<AndroidUpdate> =
        serde_json::from_value(offer).map_err(|_| "更新信息无效。")?;
    Ok(offer
        .filter(|update| compatible(update, &current))
        .map(|update| UpdatePrompt {
            ready: ready == Some(update.id),
            update,
        }))
}

#[tauri::command]
pub async fn lan_android_download(
    app: AppHandle,
    state: State<'_, LanState>,
    id: Uuid,
) -> Result<(), SshError> {
    let _download = state
        .android_download
        .try_lock()
        .map_err(|_| "已有更新正在下载。")?;
    let link = state.link()?;
    let current = device(&app).await?;
    let (mut stream, metadata) = open(&link, Request::AndroidDownload { id }).await?;
    let update: AndroidUpdate = serde_json::from_value(metadata).map_err(|_| "更新信息无效。")?;
    if update.id != id || !compatible(&update, &current) {
        return Err("APK 与当前应用或版本不兼容。".into());
    }

    let destination = path(&app, id)?;
    let folder = destination.parent().ok_or("手机更新缓存路径无效。")?;
    tokio::fs::create_dir_all(folder)
        .await
        .map_err(|_| "无法创建手机更新缓存。")?;
    let stage = tempfile::NamedTempFile::new_in(folder).map_err(|_| "无法创建手机临时文件。")?;
    let mut file = tokio::fs::File::from_std(stage.reopen().map_err(|_| "无法写入手机临时文件。")?);
    let mut received = 0_u64;
    let mut digest = Sha256::new();
    timeout(Duration::from_secs(150), async {
        while received < update.size {
            let chunk = timeout(Duration::from_secs(12), stream.next())
                .await
                .map_err(|_| "等待更新数据超时。")?
                .ok_or("更新传输中断。")?
                .map_err(|_| "读取更新数据失败。")?;
            received += chunk.len() as u64;
            if chunk.is_empty() || chunk.len() > APK_CHUNK_SIZE || received > update.size {
                return Err("更新包的大小不正确。");
            }
            digest.update(&chunk);
            file.write_all(&chunk)
                .await
                .map_err(|_| "无法写入更新包，可能是存储空间不足。")?;
        }
        file.flush().await.map_err(|_| "保存更新包失败。")
    })
    .await
    .map_err(|_| "下载更新超时，请重试。")??;
    drop(file);
    if format!("{:x}", digest.finalize()) != update.sha256 {
        return Err("更新包校验失败，请重新下载。".into());
    }
    let phone = state.phone.lock().unwrap();
    if !phone.as_ref().is_some_and(|pair| pair.token == link.token) {
        return Err("同步配对已更改，请重试。".into());
    }
    let record = storage(&app, RECORD)?;
    let previous = load::<Cached>(&record);
    stage
        .persist(&destination)
        .map_err(|_| "无法保存更新包。")?;
    if let Err(error) = save(
        &record,
        &Cached {
            token: link.token,
            update,
        },
    ) {
        let _ = std::fs::remove_file(destination);
        return Err(error);
    }
    if let Some(previous) = previous.filter(|cache| cache.update.id != id) {
        if let Ok(old) = path(&app, previous.update.id) {
            let _ = std::fs::remove_file(old);
        }
    }
    Ok(())
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallResult {
    needs_permission: bool,
}

#[tauri::command]
pub async fn lan_android_install(
    app: AppHandle,
    state: State<'_, LanState>,
    id: Uuid,
) -> Result<InstallResult, SshError> {
    let link = state.link()?;
    let current = device(&app).await?;
    let cached = load::<Cached>(&storage(&app, RECORD)?)
        .filter(|cache| {
            cache.token == link.token
                && cache.update.id == id
                && compatible(&cache.update, &current)
        })
        .ok_or("请先下载该更新。")?;
    let path = path(&app, cached.update.id)?;
    app.state::<NativeUpdate>()
        .0
        .run_mobile_plugin_async(
            "installUpdate",
            serde_json::json!({
                "path": path, "versionCode": cached.update.version_code,
            }),
        )
        .await
        .map_err(|error| error.to_string().into())
}
