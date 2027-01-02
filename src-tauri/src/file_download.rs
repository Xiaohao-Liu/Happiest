// One reservation per machine/path, shared by workbenches. A dropped transfer removes its staging file.
use crate::{lan, remote_files, AppState, SshError};
use std::{
    collections::HashMap,
    path::Path,
    sync::{
        atomic::{AtomicU8, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use tauri::{ipc::Channel, AppHandle, State};
use tokio::{
    fs::File,
    io::{AsyncRead, AsyncReadExt, AsyncWriteExt},
    sync::Notify,
    time::Instant,
};

#[derive(serde::Serialize, Clone, Copy)]
pub(crate) struct Progress {
    bytes: u64,
    total: Option<u64>,
    complete: bool,
}

#[derive(Default)]
struct Control {
    phase: AtomicU8,
    cancel: Notify,
}
const READING: u8 = 0;
const CANCELLED: u8 = 1;
const COMMITTING: u8 = 2;
impl Control {
    fn change(&self, next: u8) -> bool {
        self.phase
            .compare_exchange(READING, next, Ordering::AcqRel, Ordering::Acquire)
            .is_ok()
    }
    fn stop(&self) -> bool {
        if !self.change(CANCELLED) {
            return false;
        }
        self.cancel.notify_one();
        true
    }
}

#[derive(Default)]
pub(crate) struct Downloads(Mutex<HashMap<String, ((String, String), Arc<Control>)>>);
struct Reservation<'a>(&'a Downloads, String);
impl Drop for Reservation<'_> {
    fn drop(&mut self) {
        self.0 .0.lock().unwrap().remove(&self.1);
    }
}
impl Downloads {
    fn claim(
        &self,
        id: String,
        key: (String, String),
    ) -> Result<(Reservation<'_>, Arc<Control>), SshError> {
        let mut jobs = self.0.lock().unwrap();
        if jobs.contains_key(&id) || jobs.values().any(|(source, _)| source == &key) {
            return Err("该文件正在下载。".into());
        }
        let control = Arc::new(Control::default());
        jobs.insert(id.clone(), (key, control.clone()));
        Ok((Reservation(self, id), control))
    }
}

#[tauri::command]
pub(crate) fn cancel_download(downloads: State<'_, Downloads>, id: String) -> bool {
    downloads
        .0
        .lock()
        .unwrap()
        .get(&id)
        .is_some_and(|(_, job)| job.stop())
}

#[tauri::command]
pub(crate) fn reveal_download(path: String) -> Result<(), String> {
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(|error| error.to_string())
}

const INTERVAL: Duration = Duration::from_millis(100);
struct Meter<F> {
    send: F,
    last: Option<Instant>,
}
impl<F: Fn(Progress)> Meter<F> {
    fn report(&mut self, event: Progress) {
        if self.last.is_none_or(|when| when.elapsed() >= INTERVAL) {
            (self.send)(event);
            self.last = Some(Instant::now());
        }
    }
    async fn finish(&mut self, bytes: u64) {
        if let Some(when) = self.last {
            tokio::time::sleep_until(when + INTERVAL).await;
        }
        self.report(Progress {
            bytes,
            total: Some(bytes),
            complete: true,
        });
    }
}

async fn stage(
    mut reader: impl AsyncRead + Unpin,
    total: Option<u64>,
    dir: &Path,
    meter: &mut Meter<impl Fn(Progress)>,
) -> Result<(tempfile::NamedTempFile, u64), SshError> {
    let error = |e: std::io::Error| format!("文件下载失败：{e}");
    let temp = tempfile::NamedTempFile::new_in(dir).map_err(error)?;
    let mut file = File::from_std(temp.reopen().map_err(error)?);
    let mut buf = vec![0; 64 * 1024];
    let mut bytes = 0;
    meter.report(Progress {
        bytes,
        total,
        complete: false,
    });
    loop {
        let n = reader.read(&mut buf).await.map_err(error)?;
        if n == 0 {
            break;
        }
        bytes += n as u64;
        if total.is_some_and(|limit| bytes > limit) {
            return Err("下载期间文件大小发生变化。".into());
        }
        file.write_all(&buf[..n]).await.map_err(error)?;
        meter.report(Progress {
            bytes,
            total,
            complete: false,
        });
    }
    if total.is_some_and(|expected| bytes != expected) {
        return Err("下载的文件不完整。".into());
    }
    file.flush().await.map_err(error)?;
    file.sync_all().await.map_err(error)?;
    Ok((temp, bytes))
}

async fn cancellable<T>(
    job: &Control,
    work: impl std::future::Future<Output = Result<T, SshError>>,
) -> Result<Option<T>, SshError> {
    tokio::select! {
       biased;
       _=job.cancel.notified()=>Ok(None),
       result=work=>if job.change(COMMITTING){result.map(Some)}else{Ok(None)}
    }
}

#[tauri::command]
pub(crate) async fn remote_download(
    app: AppHandle,
    state: State<'_, AppState>,
    lan_state: State<'_, lan::LanState>,
    downloads: State<'_, Downloads>,
    machine_id: String,
    path: String,
    root: Option<String>,
    mac_session_id: Option<String>,
    id: String,
    progress: Channel<Progress>,
) -> Result<Option<String>, SshError> {
    let (_claim, job) = downloads.claim(id, (machine_id.clone(), path.clone()))?;
    let Some(destination) =
        remote_files::download_destination(&app, remote_files::file_name(&path)).await?
    else {
        return Ok(None);
    };
    let mut meter = Meter {
        send: |event| {
            let _ = progress.send(event);
        },
        last: None,
    };
    meter.report(Progress {
        bytes: 0,
        total: None,
        complete: false,
    });
    #[cfg(target_os = "android")]
    let document =
        matches!(&destination,tauri_plugin_dialog::FilePath::Url(url) if url.scheme()=="content");
    #[cfg(not(target_os = "android"))]
    let document = false;
    let target = if document {
        None
    } else {
        Some(destination.clone().into_path().map_err(|e| e.to_string())?)
    };
    let dir = if let Some(target) = &target {
        target.parent().ok_or("无效的保存位置。")?.to_owned()
    } else {
        use tauri::Manager;
        let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
        tokio::fs::create_dir_all(&dir)
            .await
            .map_err(|e| e.to_string())?;
        dir
    };
    let transfer = async {
        if let Some(session) = mac_session_id {
            let (reader, total) = lan::download_stream(&lan_state, session, path.clone()).await?;
            stage(reader, Some(total), &dir, &mut meter).await
        } else {
            let machine = state.machine(&machine_id)?;
            let connection = machine.sftp().await?;
            let reader = remote_files::open_file(&connection.sftp, &path, root.as_deref()).await?;
            let total = reader.metadata().await.ok().and_then(|meta| meta.size);
            stage(reader, total, &dir, &mut meter).await
        }
    };
    let Some((temp, bytes)) = cancellable(&job, transfer).await? else {
        return Ok(None);
    };
    // Cancellation ends before the atomic rename or Android provider commit.
    let saved = if let Some(local) = target {
        temp.persist(&local)
            .map_err(|e| format!("无法保存下载文件：{e}"))?;
        local.to_string_lossy().into_owned()
    } else {
        #[cfg(target_os = "android")]
        remote_files::export_document(&app, temp.path(), destination).await?;
        String::new()
    };
    meter.finish(bytes).await;
    Ok(Some(saved))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ssh::{Login, Machine};

    async fn transfer(machine: Machine, path: &str, dir: &Path) {
        let conn = machine.sftp().await.unwrap();
        let file = remote_files::open_file(&conn.sftp, path, None)
            .await
            .unwrap();
        let size = file.metadata().await.unwrap().size.unwrap();
        assert_eq!(size, 50 * 1024 * 1024);
        let events = Mutex::new(Vec::new());
        let mut meter = Meter {
            send: |p| events.lock().unwrap().push((Instant::now(), p)),
            last: None,
        };
        let (temp, bytes) = stage(file, Some(size), dir, &mut meter).await.unwrap();
        temp.persist(dir.join("copy")).unwrap();
        meter.finish(bytes).await;
        let events = events.lock().unwrap();
        assert!(events.len() >= 2);
        assert!(events
            .windows(2)
            .all(|p| p[1].0.duration_since(p[0].0) >= INTERVAL && p[1].1.bytes >= p[0].1.bytes));
        let end = events.last().unwrap().1;
        assert!(end.complete && end.total == Some(size) && end.bytes == size);
        assert_eq!(std::fs::metadata(dir.join("copy")).unwrap().len(), size);
        println!("{} events, {} bytes confirmed", events.len(), end.bytes);
    }

    #[tokio::test]
    async fn local_large_download() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("input");
        std::fs::File::create(&path)
            .unwrap()
            .set_len(50 * 1024 * 1024)
            .unwrap();
        transfer(Machine::local(), path.to_str().unwrap(), dir.path()).await;
    }
    #[tokio::test]
    #[ignore = "requires loopback-only SFTP fixture"]
    async fn loopback_large_download() {
        let dir = tempfile::tempdir().unwrap();
        let var = |k| std::env::var(k).unwrap();
        let machine = Machine::new(
            "127.0.0.1".into(),
            var("HAPPIEST_FILES_PORT").parse().unwrap(),
            "fixture".into(),
            Login::Key {
                private_key: std::fs::read_to_string(var("HAPPIEST_FILES_SSH_KEY")).unwrap(),
                passphrase: String::new(),
            },
            Some(var("HAPPIEST_FILES_FINGERPRINT")),
        )
        .unwrap();
        transfer(machine, "/input", dir.path()).await;
    }
    #[tokio::test]
    async fn cancel_stalled_reader_and_short_reply_leave_original_alone() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("target");
        std::fs::write(&target, b"existing").unwrap();
        let jobs = Downloads::default();
        let key = ("machine".into(), "path".into());
        let (guard, job) = jobs.claim("a".into(), key.clone()).unwrap();
        assert!(jobs.claim("b".into(), key.clone()).is_err());
        let (_other, other) = jobs
            .claim("c".into(), ("machine".into(), "other".into()))
            .unwrap();
        let (mut writer, reader) = tokio::io::duplex(100);
        writer.write_all(b"partial").await.unwrap();
        let mut meter = Meter {
            send: |_| {},
            last: None,
        };
        let cancel = async {
            tokio::time::sleep(Duration::from_millis(50)).await;
            assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 2);
            assert!(job.stop());
        };
        let (result, _) = tokio::join!(
            cancellable(&job, stage(reader, None, dir.path(), &mut meter)),
            cancel
        );
        assert!(result.unwrap().is_none());
        assert!(other.change(COMMITTING) && !other.stop());
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
        drop(guard);
        assert!(jobs.claim("b".into(), key).is_ok());
        assert!(stage(&b"x"[..], Some(2), dir.path(), &mut meter)
            .await
            .is_err());
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
        assert_eq!(std::fs::read(target).unwrap(), b"existing");
    }
}
