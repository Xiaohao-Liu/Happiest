use super::{transport, Remote};
use crate::{remote_files, AppState, SshError};
use bytes::{Bytes, BytesMut};
use futures_util::{stream, SinkExt, Stream, StreamExt};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};
use tokio::{fs::File, io::AsyncReadExt, time::timeout};
use tokio_util::io::StreamReader;
use uuid::Uuid;

pub fn is_transfer(command: &str, args: &Value) -> bool {
    matches!(
        command,
        "remote_download"
            | "remote_open_external"
            | "room_artifact_action"
            | "add_session_file"
            | "drop_session_files"
    ) || (command == "remote_file_change" && args["change"]["operation"] == "upload")
}

async fn upload(
    app: &AppHandle,
    state: &Remote,
    epoch: Uuid,
    args: &Value,
    name: &str,
    mut source: File,
) -> Result<Value, SshError> {
    let initial = source.metadata().await.map_err(|_| "读取上传文件失败。")?;
    let size = initial.len();
    let mut digest = Sha256::new();
    if size > 32 * 1024 * 1024 * 1024 {
        return Err("单次传输文件不能超过 32 GiB。".into());
    }
    let request = json!({"command":"upload","size":size,"args":{"name":name,"machineId":args["machineId"],
        "sessionId":args["sessionId"],"root":args["root"],"directory":args["change"]["directory"]}});
    if !state.matches(epoch, true) {
        return Err("工作区已切换。".into());
    }
    let (mut wire, _) =
        transport::open(&state.link(app).await?, json!({"type":"transfer"})).await?;
    transport::send(&mut wire, &request).await?;
    let mut left = size;
    let mut buffer = vec![0; 128 * 1024];
    while left > 0 {
        if !state.matches(epoch, true) {
            return Err("工作区已切换。".into());
        }
        let n = source
            .read(&mut buffer)
            .await
            .map_err(|_| "读取上传文件失败。")?;
        if n == 0 || n as u64 > left {
            return Err("本地文件已变化，请重新选择。".into());
        }
        timeout(
            Duration::from_secs(30),
            wire.send(Bytes::copy_from_slice(&buffer[..n])),
        )
        .await
        .map_err(|_| transport::offline())?
        .map_err(|_| transport::offline())?;
        digest.update(&buffer[..n]);
        left -= n as u64;
    }
    let end = source.metadata().await.map_err(|_| "读取上传文件失败。")?;
    if size != end.len()
        || initial.modified().ok() != end.modified().ok()
        || source
            .read(&mut buffer[..1])
            .await
            .map_err(|_| "读取上传文件失败。")?
            != 0
    {
        return Err("本地文件已变化，请重新选择。".into());
    }
    if !state.matches(epoch, true) {
        return Err("工作区已切换。".into());
    }
    transport::send(
        &mut wire,
        &json!({"sha256":format!("{:x}",digest.finalize())}),
    )
    .await?;
    timeout(Duration::from_secs(610), transport::reply(&mut wire, app))
        .await
        .map_err(|_| transport::offline())?
}
/// Verify the terminal digest before yielding EOF. The destination is
/// replaced only after the existing native save helper has seen a clean EOF.
pub(super) fn verified_file<S, F>(
    stream: S,
    size: u64,
    current: F,
) -> impl tokio::io::AsyncRead + Unpin
where
    S: Stream<Item = io::Result<BytesMut>> + Unpin + Send,
    F: Fn() -> bool + Send,
{
    let chunks = stream::try_unfold(
        (stream, size, Sha256::new(), current),
        |(mut stream, remaining, mut digest, current)| async move {
            let bytes = timeout(Duration::from_secs(30), stream.next())
                .await
                .map_err(|_| io::Error::new(io::ErrorKind::TimedOut, "读取文件超时。"))?
                .ok_or_else(|| {
                    io::Error::new(io::ErrorKind::UnexpectedEof, "下载中断，文件未完整接收。")
                })??;
            // AsyncRead consumers retry Interrupted, which would turn a cancelled
            // stream into successful EOF and replace the destination.
            if !current() {
                return Err(io::Error::new(
                    io::ErrorKind::ConnectionAborted,
                    "工作区已切换。",
                ));
            }
            if remaining == 0 {
                if bytes[..] != digest.finalize()[..] {
                    return Err(io::Error::new(
                        io::ErrorKind::InvalidData,
                        "文件传输校验失败。",
                    ));
                }
                return Ok(None);
            }
            if bytes.is_empty() || bytes.len() > 256 * 1024 || bytes.len() as u64 > remaining {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "下载文件的大小与声明不符。",
                ));
            }
            digest.update(&bytes);
            let left = remaining - bytes.len() as u64;
            Ok(Some((bytes.freeze(), (stream, left, digest, current))))
        },
    );
    StreamReader::new(Box::pin(chunks))
}

pub(super) async fn transfer(
    app: &AppHandle,
    state: &Remote,
    epoch: Uuid,
    command: &str,
    args: Value,
) -> Result<Value, SshError> {
    if command == "drop_session_files"
        || (command == "add_session_file" && args["multiple"] == true)
    {
        use tauri_plugin_dialog::{DialogExt, FilePath};
        let selected = if command == "drop_session_files" {
            let id = args["dropId"].as_str().ok_or("请重新拖入文件。")?;
            let dropped = app
                .state::<AppState>()
                .file_drop
                .lock()
                .unwrap()
                .take(id, Instant::now())
                .ok_or("请重新拖入文件。")?;
            dropped.into_iter().map(FilePath::Path).collect()
        } else {
            let (send, recv) = tokio::sync::oneshot::channel();
            app.dialog()
                .file()
                .set_title("选择要添加的文件")
                .pick_files(move |files| {
                    let _ = send.send(files);
                });
            recv.await
                .map_err(|_| "选取文件的对话框已关闭。")?
                .unwrap_or_default()
        };
        if selected.len() > 64 {
            return Err("每次最多可添加 64 个文件。".into());
        }
        let mut paths = Vec::new();
        let mut errors = Vec::new();
        for (index, path) in selected.into_iter().enumerate() {
            if !state.matches(epoch, true) {
                return Err("工作区已切换。".into());
            }
            let mut name = match &path {
                FilePath::Path(file) => file
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .into_owned(),
                FilePath::Url(_) => format!("文件 {}", index + 1),
            };
            // Keep only one provider's temporary file open at a time.
            let saved = match remote_files::open_picker_source(app, path).await {
                Ok((_, actual_name, file)) => {
                    name = actual_name;
                    upload(app, state, epoch, &args, &name, file).await
                }
                Err(error) => Err(error),
            };
            match saved {
                Ok(Value::String(path)) => paths.push(path),
                Ok(_) => {}
                Err(SshError::Message { message }) => errors.push(format!("{name} · {message}")),
                Err(_) => errors.push(format!("{name} · 请确认主机连接和目标文件。")),
            }
        }
        return Ok(json!({"paths":paths,"errors":errors}));
    }
    if command == "remote_file_change" || command == "add_session_file" {
        let Some((_, name, source)) = remote_files::pick_file(app).await? else {
            return Ok(if command == "remote_file_change" {
                json!(false)
            } else {
                Value::Null
            });
        };
        let saved = upload(app, state, epoch, &args, &name, source).await?;
        return Ok(if command == "remote_file_change" {
            json!(saved.is_string())
        } else {
            saved
        });
    }
    let external = command == "remote_open_external"
        || (command == "room_artifact_action" && args["action"] == "openExternal");
    let path = args["path"]
        .as_str()
        .or_else(|| args["request"]["path"].as_str())
        .ok_or("文件地址无效。")?;
    let name = remote_files::file_name(path);
    let destination = if external {
        None
    } else {
        let Some(dst) = remote_files::download_destination(app, name).await? else {
            return Ok(json!(false));
        };
        Some(dst)
    };
    if !state.matches(epoch, true) {
        return Err("工作区已切换。".into());
    }
    let (mut wire, _) =
        transport::open(&state.link(app).await?, json!({"type":"transfer"})).await?;
    let length = timeout(
        Duration::from_secs(610),
        transport::exchange(&mut wire, &json!({"command":"download","args":args})),
    )
    .await
    .map_err(|_| transport::offline())??;
    let reader = verified_file(
        wire,
        length.as_u64().ok_or("主机返回了无效的文件长度。")?,
        || state.matches(epoch, true),
    );
    if !state.matches(epoch, true) {
        return Err("工作区已切换。".into());
    }
    if let Some(destination) = destination {
        remote_files::save_download_choice(app, reader, destination).await?;
    } else {
        remote_files::open_external_reader(app, reader, name).await?;
    }
    Ok(json!(true))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn download_publishes_only_after_the_digest_and_workspace_match() {
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("result.txt");
        let chunk = || BytesMut::from(&b"abc"[..]);
        let digest = || BytesMut::from(&Sha256::digest(b"abc")[..]);
        for (frames, current) in [
            (vec![chunk()], true),
            (vec![chunk(), BytesMut::from(&[0; 32][..])], true),
            (vec![chunk(), digest()], false),
            (vec![BytesMut::new(), digest()], true),
            (vec![BytesMut::from(&b"abcd"[..]), digest()], true),
        ] {
            std::fs::write(&dest, b"original").unwrap();
            let reader =
                verified_file(stream::iter(frames.into_iter().map(Ok)), 3, move || current);
            assert!(remote_files::save_download(reader, &dest).await.is_err());
            assert_eq!(std::fs::read(&dest).unwrap(), b"original");
        }
        let reader = verified_file(stream::iter([Ok(chunk()), Ok(digest())]), 3, || true);
        remote_files::save_download(reader, &dest).await.unwrap();
        assert_eq!(std::fs::read(&dest).unwrap(), b"abc");
        let reader = verified_file(
            stream::iter([Ok(BytesMut::from(&Sha256::digest(b"")[..]))]),
            0,
            || true,
        );
        remote_files::save_download(reader, &dest).await.unwrap();
        assert!(std::fs::read(&dest).unwrap().is_empty());
    }
}
