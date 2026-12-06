use std::{
    collections::HashMap,
    fs::File,
    io::{Cursor, Read, Write},
    path::Path,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use bytes::Bytes;
use futures_util::SinkExt;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use tempfile::NamedTempFile;
use tokio::{io::AsyncReadExt, sync::oneshot, time::timeout};
use uuid::Uuid;

use super::{
    host::HostStream,
    protocol::{self, AndroidDevice, AndroidUpdate, Reply, APK_CHUNK_SIZE, MAX_APK_SIZE},
    LanState,
};
use crate::SshError;

const ONLINE_DURATION: Duration = Duration::from_secs(30);

#[derive(Default)]
pub struct Devices(Mutex<HashMap<Uuid, ConnectedDevice>>);

struct ConnectedDevice {
    id: Uuid,
    info: AndroidDevice,
    last_seen: Instant,
    ready: Option<Uuid>,
    update: Option<Arc<Bundle>>,
}

pub(super) struct Bundle {
    file: NamedTempFile,
    info: AndroidUpdate,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceStatus {
    pub(super) id: Uuid,
    model: String,
    manufacturer: String,
    variant: &'static str,
    version: String,
    online: bool,
    /// Seconds since this device last reached the Mac, while the Mac app has been running.
    last_seen_secs: Option<u64>,
    address: Option<String>,
    update: Option<DeviceUpdate>,
}

#[derive(Serialize)]
struct DeviceUpdate {
    version: String,
    status: &'static str,
}

impl DeviceStatus {
    pub(super) fn offline(id: Uuid, info: Option<&AndroidDevice>) -> Self {
        Self {
            id,
            model: info.map(|device| device.model.clone()).unwrap_or_default(),
            manufacturer: info.map(|device| device.manufacturer.clone()).unwrap_or_default(),
            variant: info.and_then(|device| protocol::android_variant(&device.package)).unwrap_or("phone"),
            version: info.map(|device| device.version.clone()).unwrap_or_default(),
            online: false,
            last_seen_secs: None,
            address: None,
            update: None,
        }
    }

    pub(super) fn sort(rows: &mut [Self]) {
        rows.sort_by(|a, b| (&a.model, &a.variant, a.id).cmp(&(&b.model, &b.variant, b.id)));
    }
}

impl Devices {
    pub(super) fn clean_info(mut info: AndroidDevice) -> Result<AndroidDevice, SshError> {
        if protocol::android_variant(&info.package).is_none() || info.version_code == 0 {
            return Err("设备版本信息无效。".into());
        }
        for label in [&mut info.manufacturer, &mut info.model, &mut info.version] {
            *label = label
                .trim()
                .chars()
                .filter(|ch| !ch.is_control())
                .take(80)
                .collect();
        }
        Ok(info)
    }

    pub fn report(&self, token: Uuid, id: Uuid, info: AndroidDevice, ready: Option<Uuid>) -> Reply {
        let mut devices = self.0.lock().unwrap();
        let device = devices.entry(token).or_insert_with(|| ConnectedDevice {
            id,
            info: info.clone(),
            last_seen: Instant::now(),
            ready: None,
            update: None,
        });
        if device.info.package != info.package {
            return Err("此配对的应用版本类型已改变，请重新配对。".into());
        }
        device.info = info;
        device.last_seen = Instant::now();
        device.ready = ready;
        let offer = device
            .update
            .as_ref()
            .filter(|offer| offer.info.version_code > device.info.version_code)
            .map(|offer| &offer.info);
        serde_json::to_value(offer).map_err(|_| "无法读取更新任务。".into())
    }

    pub fn status(&self, seen: &HashMap<Uuid, (Instant, std::net::IpAddr)>) -> Vec<DeviceStatus> {
        let mut rows: Vec<_> = self
            .0
            .lock()
            .unwrap()
            .iter()
            .map(|(token, device)| DeviceStatus {
                id: device.id,
                model: device.info.model.clone(),
                manufacturer: device.info.manufacturer.clone(),
                variant: protocol::android_variant(&device.info.package)
                    .expect("registered device variant"),
                version: device.info.version.clone(),
                online: device.last_seen.elapsed() < ONLINE_DURATION,
                last_seen_secs: seen.get(token).map(|(at, _)| at.elapsed().as_secs()),
                address: seen.get(token).map(|(_, address)| address.to_string()),
                update: device.update.as_ref().map(|update| DeviceUpdate {
                    version: update.info.version.clone(),
                    status: if device.info.version_code >= update.info.version_code {
                        "installed"
                    } else if device.ready == Some(update.info.id) {
                        "downloaded"
                    } else {
                        "offered"
                    },
                }),
            })
            .collect();
        DeviceStatus::sort(&mut rows);
        rows
    }

    pub(super) fn forget(&self, token: Uuid) {
        self.0.lock().unwrap().remove(&token);
    }

    pub(super) fn stage(&self, id: Uuid, bundle: Bundle) -> Result<(), SshError> {
        let mut devices = self.0.lock().unwrap();
        let device = devices
            .values_mut()
            .find(|device| device.id == id)
            .ok_or("找不到此配对设备。请让手机打开 Happiest。")?;
        if device.info.package != bundle.info.package {
            return Err("APK 与该手机安装的普通版或 HD 版不匹配。".into());
        }
        if bundle.info.version_code <= device.info.version_code {
            return Err("请选择比手机已安装版本更新的 APK。".into());
        }
        device.update = Some(Arc::new(bundle));
        device.ready = None;
        Ok(())
    }

    pub async fn download(
        &self,
        stream: &mut HostStream,
        token: Uuid,
        id: Uuid,
    ) -> std::io::Result<()> {
        let bundle = {
            let devices = self.0.lock().unwrap();
            devices
                .get(&token)
                .and_then(|device| {
                    device.update.as_ref().filter(|update| {
                        update.info.id == id && update.info.version_code > device.info.version_code
                    })
                })
                .cloned()
        };
        let Some(bundle) = bundle else {
            return protocol::send(stream, &Reply::Err("更新已替换或不可用。".into())).await;
        };
        let mut file = tokio::fs::File::open(bundle.file.path()).await?;
        let reply = serde_json::to_value(&bundle.info).map_err(std::io::Error::other)?;
        protocol::send(stream, &Reply::Ok(reply)).await?;
        let mut chunk = vec![0; APK_CHUNK_SIZE];
        loop {
            let read = file.read(&mut chunk).await?;
            if read == 0 {
                return Ok(());
            }
            timeout(
                Duration::from_secs(12),
                stream.send(Bytes::copy_from_slice(&chunk[..read])),
            )
            .await??;
        }
    }
}

pub(super) fn stage_file(path: &Path) -> Result<Bundle, SshError> {
    let mut file = NamedTempFile::new().map_err(|_| "无法创建临时更新包。")?;
    let source = File::open(path).map_err(|_| "无法打开 APK。")?;
    let size = source.metadata().map_err(|_| "无法读取 APK。")?.len();
    if size == 0 || size > MAX_APK_SIZE {
        return Err("请选择不超过 128 MiB 的 APK。".into());
    }
    let mut reader = source.take(MAX_APK_SIZE + 1);
    let mut digest = Sha256::new();
    let mut copied = 0_u64;
    let mut chunk = vec![0; APK_CHUNK_SIZE];
    loop {
        let length = reader.read(&mut chunk).map_err(|_| "读取 APK 失败。")?;
        if length == 0 {
            break;
        }
        copied += length as u64;
        if copied > MAX_APK_SIZE {
            return Err("APK 超过 128 MiB。".into());
        }
        digest.update(&chunk[..length]);
        file.write_all(&chunk[..length])
            .map_err(|_| "保存临时 APK 失败。")?;
    }
    let (package, version, version_code) =
        apk_version(file.reopen().map_err(|_| "无法读取临时 APK。")?)?;
    Ok(Bundle {
        file,
        info: AndroidUpdate {
            id: Uuid::new_v4(),
            package,
            version,
            version_code,
            size: copied,
            sha256: format!("{:x}", digest.finalize()),
        },
    })
}

fn apk_version(file: File) -> Result<(String, String, u64), SshError> {
    let invalid = || SshError::from("无法读取此 APK 的应用标识和版本。");
    let mut archive = zip::ZipArchive::new(file).map_err(|_| invalid())?;
    let mut manifest = Vec::new();
    const MAX_MANIFEST: u64 = 1024 * 1024;
    archive
        .by_name("AndroidManifest.xml")
        .map_err(|_| invalid())?
        .take(MAX_MANIFEST + 1)
        .read_to_end(&mut manifest)
        .map_err(|_| invalid())?;
    if manifest.len() as u64 > MAX_MANIFEST {
        return Err(invalid());
    }
    let manifest = rusty_axml::parse_from_cursor(Cursor::new(manifest)).map_err(|_| invalid())?;
    let root = manifest.root().borrow();
    let package = root
        .get_attr("package")
        .filter(|name| protocol::android_variant(name).is_some())
        .ok_or("只支持 Happiest 普通版和 HD 版 APK。")?;
    let version = root
        .get_attr("android:versionName")
        .filter(|v| !v.is_empty())
        .ok_or_else(invalid)?;
    let code = root
        .get_attr("android:versionCode")
        .and_then(android_integer)
        .ok_or_else(invalid)?;
    let major = match root.get_attr("android:versionCodeMajor") {
        Some(value) => android_integer(value).ok_or_else(invalid)?,
        None => 0,
    };
    Ok((
        package.to_owned(),
        version.to_owned(),
        (u64::from(major) << 32) | u64::from(code),
    ))
}

fn android_integer(value: &str) -> Option<u32> {
    let token = value.split_ascii_whitespace().last()?;
    if let Some(hex) = token.strip_prefix("0x") {
        u32::from_str_radix(hex, 16).ok()
    } else {
        token.parse().ok()
    }
}

#[tauri::command]
pub async fn lan_host_stage_update(
    app: AppHandle,
    state: State<'_, LanState>,
    device_id: Uuid,
) -> Result<bool, SshError> {
    let (reply, result) = oneshot::channel();
    app.dialog()
        .file()
        .add_filter("Android APK", &["apk"])
        .set_title("选择 Happiest 更新 APK")
        .pick_file(move |file| {
            let _ = reply.send(file);
        });
    let Some(path) = result.await.map_err(|_| "文件选择已关闭。")? else {
        return Ok(false);
    };
    let path = path.into_path().map_err(|_| "请选择 Mac 本地的 APK。")?;
    let bundle = tokio::task::spawn_blocking(move || stage_file(&path))
        .await
        .map_err(|_| "无法准备 APK。")??;
    let host = state.host.lock().await;
    host.as_ref()
        .ok_or("请先开启局域网同步。")?
        .devices()
        .stage(device_id, bundle)?;
    Ok(true)
}
