use super::{protocol::{MacFileAction, Request}, LanState, RoomArtifact, RoomFileAction};
use crate::{remote_files, AppState, SshError};
use bytes::BytesMut;
#[cfg(desktop)]
use {super::protocol, bytes::Bytes, futures_util::SinkExt};
use futures_util::{stream, Stream, StreamExt};
use std::{io, time::Duration};
use tauri::AppHandle;
use tokio::{io::AsyncRead, time::timeout};
#[cfg(any(desktop, test))]
use tokio::io::AsyncReadExt;
use tokio_util::io::StreamReader;

pub(super) async fn action(
    app: AppHandle, machines: &AppState, state: &LanState,
    request: RoomArtifact, relay: bool, action: RoomFileAction,
) -> Result<bool, SshError> {
    if relay {
        let name = remote_files::file_name(&request.path).to_owned();
        // Choose before starting the network stream; an open save dialog cannot stall the Mac sender.
        let destination = if matches!(action, RoomFileAction::Download) {
            let Some(path) = remote_files::download_destination(&app, &name).await? else { return Ok(false); };
            Some(path)
        } else { None };
        let (stream, size) = state.link()?.request(Request::MacFiles {
            session_id: request.anchor.clone(), action: MacFileAction::RoomDownload { request },
        }).await?;
        let reader = received_file(stream, size.as_u64().ok_or("Mac 返回了无效的文件大小。")?);
        return match action {
            RoomFileAction::Download => {
                remote_files::save_download_choice(&app, reader, destination.ok_or("缺少保存位置。")?).await?;
                Ok(true)
            },
            RoomFileAction::OpenExternal => remote_files::open_external_reader(&app, reader, &name).await.map(|_| true),
        };
    }
    let machine = machines.machine(&request.machine_id)?;
    let parent = request.verify(&machine).await?;
    match action {
        RoomFileAction::Download => remote_files::download(app, &machine, &request.path, Some(&parent)).await,
        RoomFileAction::OpenExternal => remote_files::open_external(&app, &machine, &request.path, Some(&parent)).await.map(|_| true),
    }
}

// Downloads use bounded frames instead of the 24 MiB, single-frame preview path.
// A truncated, oversized or stalled reply must fail before atomic save commits.
pub(crate) fn received_file<S>(stream: S, size: u64) -> impl AsyncRead + Unpin
where S: Stream<Item = Result<BytesMut, io::Error>> + Unpin + Send + 'static {
    let chunks = stream::unfold((stream, size), |(mut stream, remaining)| async move {
        if remaining == 0 { return None; }
        let frame = match timeout(Duration::from_secs(30), stream.next()).await {
            Ok(Some(Ok(frame))) if !frame.is_empty() && frame.len() as u64 <= remaining => Ok(frame),
            Ok(Some(Err(error))) => Err(error),
            Ok(Some(Ok(_))) => Err(io::Error::new(io::ErrorKind::InvalidData, "下载文件的大小与声明不符。")),
            Ok(None) => Err(io::Error::new(io::ErrorKind::UnexpectedEof, "下载文件未完整接收。")),
            Err(_) => Err(io::Error::new(io::ErrorKind::TimedOut, "读取下载文件超时。")),
        };
        let left = frame.as_ref().map(|bytes| remaining - bytes.len() as u64).unwrap_or(0);
        Some((frame.map(BytesMut::freeze), (stream, left)))
    });
    StreamReader::new(Box::pin(chunks))
}

#[cfg(desktop)]
pub(super) async fn serve_download(
    stream: &mut super::host::HostStream, machine: &crate::ssh::Machine, path: &str, request: Option<&RoomArtifact>, session_id: &str,
) -> io::Result<()> {
    let opened = timeout(Duration::from_secs(25), async {
        let parent = if let Some(request) = request {
            Some(request.verify(machine).await?)
        } else {
            machine.session_file_context(session_id).await?;
            None
        };
        let connection = machine.sftp().await?;
        let file = remote_files::open_file(&connection.sftp, path, parent.as_deref()).await?;
        let size = file.metadata().await.map_err(|error| error.to_string())?.size.ok_or("无法读取下载文件大小。")?;
        Ok::<_, SshError>((connection, file, size))
    }).await;
    let (_connection, file, size) = match opened {
        Ok(Ok(value)) => value,
        Ok(Err(error)) => return protocol::send(stream, &protocol::Reply::Err(error)).await,
        Err(_) => return protocol::send(stream, &protocol::Reply::Err("读取下载文件超时。".into())).await,
    };
    protocol::send(stream, &protocol::Reply::Ok(serde_json::json!(size))).await?;
    let mut file = file.take(size);
    let mut left = size;
    let mut bytes = vec![0; 64 * 1024];
    while left > 0 {
        let count = timeout(Duration::from_secs(30), file.read(&mut bytes)).await??;
        if count == 0 { return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "文件在下载过程中发生变化。")); }
        timeout(Duration::from_secs(30), stream.send(Bytes::copy_from_slice(&bytes[..count]))).await??;
        left -= count as u64;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn incomplete_room_download_keeps_the_existing_destination() {
        for frames in [vec![Ok(BytesMut::from(&b"ab"[..]))], vec![Ok(BytesMut::from(&b"abcde"[..]))], vec![Ok(BytesMut::new())]] {
            let directory = tempfile::tempdir().unwrap();
            let target = directory.path().join("report.pdf");
            std::fs::write(&target, b"original").unwrap();
            let reader = received_file(stream::iter(frames), 4);
            assert!(remote_files::save_download(reader, &target).await.is_err());
            assert_eq!(std::fs::read(&target).unwrap(), b"original");
        }
    }

    #[tokio::test]
    async fn room_download_accepts_empty_and_chunked_files() {
        for (frames, expected) in [(vec![], b"".as_slice()), (vec![Ok(BytesMut::from(&b"a"[..])), Ok(BytesMut::from(&b"bc"[..]))], b"abc".as_slice())] {
            let mut reader = received_file(stream::iter(frames), expected.len() as u64);
            let mut bytes = Vec::new();
            reader.read_to_end(&mut bytes).await.unwrap();
            assert_eq!(bytes, expected);
        }
    }
}
