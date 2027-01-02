//! File previews on a weak network (T-10). A preview streams in chunks with progress, can be cancelled when the
//! user moves on, tells a stalled link (no data for 25 seconds) from a refusal, and after a dropped link resumes
//! from the bytes it already has, twice, one and three seconds apart.
#[cfg(not(happiest_server))]
use std::collections::HashMap;
use std::{
    io::SeekFrom,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};

#[cfg(not(happiest_server))]
use tauri::{ipc::Channel, State};
use tokio::{
    io::{AsyncReadExt, AsyncSeekExt},
    sync::Notify,
    time::{timeout, Instant},
};

use super::{open_file, PREVIEW_LIMIT};
use crate::ssh::{Machine, SshError};

/// No byte for this long means the link stalled, not that it is slow.
pub(crate) const STALL: Duration = Duration::from_secs(25);
pub(crate) const RETRY_DELAYS: [Duration; 2] = [Duration::from_secs(1), Duration::from_secs(3)];
const CHUNK: usize = 64 * 1024;
const REPORT_EVERY: Duration = Duration::from_millis(150);

pub(crate) const CANCELLED: &str = "已取消预览。";

#[derive(Clone, Copy, serde::Serialize)]
pub struct PreviewProgress {
    bytes: u64,
    total: Option<u64>,
}

/// Cancels one preview. Cheap to clone; every clone sees the same cancellation.
#[derive(Clone, Default)]
pub struct PreviewControl {
    cancelled: Arc<AtomicBool>,
    notify: Arc<Notify>,
}

impl PreviewControl {
    #[cfg(not(happiest_server))]
    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::Release);
        self.notify.notify_waiters();
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::Acquire)
    }

    /// Resolves once the preview is cancelled.
    pub async fn cancelled(&self) {
        let notified = self.notify.notified();
        tokio::pin!(notified);
        notified.as_mut().enable();
        if self.is_cancelled() {
            return;
        }
        notified.await;
    }

    /// Waits for `delay` unless the preview is cancelled first; returns false when cancelled.
    pub async fn pause(&self, delay: Duration) -> bool {
        tokio::select! {
            _ = tokio::time::sleep(delay) => !self.is_cancelled(),
            _ = self.cancelled() => false,
        }
    }
}

/// Previews in flight by the id the workbench gave them, so `cancel_preview` can reach them.
#[cfg(not(happiest_server))]
#[derive(Default)]
pub struct Previews(Mutex<HashMap<String, PreviewControl>>);

#[cfg(not(happiest_server))]
pub struct Claim<'a>(&'a Previews, Option<String>);

#[cfg(not(happiest_server))]
impl Drop for Claim<'_> {
    fn drop(&mut self) {
        if let Some(id) = &self.1 {
            self.0 .0.lock().unwrap().remove(id);
        }
    }
}

#[cfg(not(happiest_server))]
impl Previews {
    pub fn claim(&self, id: Option<String>) -> (Claim<'_>, PreviewControl) {
        let control = PreviewControl::default();
        let id = id.filter(|id| !id.is_empty() && id.len() <= 64);
        if let Some(id) = &id {
            self.0.lock().unwrap().insert(id.clone(), control.clone());
        }
        (Claim(self, id), control)
    }
}

#[cfg(not(happiest_server))]
#[tauri::command]
pub fn cancel_preview(previews: State<'_, Previews>, id: String) -> bool {
    previews.0.lock().unwrap().get(&id).map(PreviewControl::cancel).is_some()
}

/// Sends progress at most every 150 ms; the last chunk always gets through.
/// The Happiest Server engine builds without Tauri and previews without progress.
pub struct Reporter {
    send: Option<Box<dyn Fn(PreviewProgress) + Send + Sync>>,
    last: Mutex<Option<Instant>>,
}

impl Reporter {
    #[cfg(not(happiest_server))]
    pub fn new(channel: Option<Channel<PreviewProgress>>) -> Self {
        let send = channel.map(|channel| Box::new(move |progress| { let _ = channel.send(progress); }) as Box<dyn Fn(PreviewProgress) + Send + Sync>);
        Self { send, last: Mutex::new(None) }
    }

    pub fn none() -> Self {
        Self { send: None, last: Mutex::new(None) }
    }

    pub fn report(&self, bytes: u64, total: Option<u64>) {
        let Some(send) = &self.send else { return };
        let now = Instant::now();
        let mut last = self.last.lock().unwrap();
        let done = total.is_some_and(|total| bytes >= total);
        if !done && last.is_some_and(|at| now.duration_since(at) < REPORT_EVERY) {
            return;
        }
        *last = Some(now);
        send(PreviewProgress { bytes, total });
    }
}

/// How a read attempt ended when it did not finish.
pub(crate) enum Failure {
    /// The link dropped or stalled: worth another try.
    Link(SshError),
    /// The machine answered and refused: a retry would get the same answer.
    Refused(SshError),
}

/// SFTP errors that come from the link rather than the file: timeouts, a closed channel, I/O.
pub(crate) fn link_error(message: &str) -> bool {
    const SIGNS: [&str; 10] = ["Timeout", "timeout", "超时", "I/O", "closed", "Closed", "EOF", "Broken pipe", "reset", "Unexpected"];
    SIGNS.iter().any(|sign| message.contains(sign))
}

fn message(error: &SshError) -> String {
    match error {
        SshError::Message { message } | SshError::SyncUnavailable { message } => message.clone(),
        SshError::HostKey { .. } => String::new(),
    }
}

fn classify(error: SshError) -> Failure {
    if link_error(&message(&error)) { Failure::Link(error) } else { Failure::Refused(error) }
}

/// One attempt: opens the file (or reuses nothing), continues after `bytes`, and appends what arrives.
async fn read_once(
    machine: &Machine,
    path: &str,
    root: Option<&str>,
    bytes: &mut Vec<u8>,
    report: &Reporter,
) -> Result<(), Failure> {
    let connection = machine.files().await.map_err(classify)?;
    let mut file = open_file(&connection.sftp, path, root).await.map_err(classify)?;
    let total = file.metadata().await.ok().and_then(|attrs| attrs.size);
    if total.is_some_and(|size| size > PREVIEW_LIMIT) {
        return Err(Failure::Refused("文件超过 24 MiB，建议下载查看。".into()));
    }
    if !bytes.is_empty() {
        file.seek(SeekFrom::Start(bytes.len() as u64)).await
            .map_err(|error| Failure::Link(format!("无法续读文件：{error}").into()))?;
    }
    let mut chunk = vec![0; CHUNK];
    loop {
        let read = timeout(STALL, file.read(&mut chunk)).await
            .map_err(|_| Failure::Link(format!("网络中断：{} 秒没有收到数据。", STALL.as_secs()).into()))?
            .map_err(|error| Failure::Link(format!("读取文件失败：{error}").into()))?;
        if read == 0 {
            report.report(bytes.len() as u64, Some(bytes.len() as u64));
            return Ok(());
        }
        bytes.extend_from_slice(&chunk[..read]);
        if bytes.len() as u64 > PREVIEW_LIMIT {
            return Err(Failure::Refused("文件超过 24 MiB，建议下载查看。".into()));
        }
        report.report(bytes.len() as u64, total);
    }
}

/// Reads a whole file for preview with progress, cancellation and resumed retries.
pub async fn preview_with(
    machine: &Machine,
    path: &str,
    root: Option<&str>,
    control: &PreviewControl,
    report: &Reporter,
) -> Result<Vec<u8>, SshError> {
    let mut bytes = Vec::new();
    let mut retries = 0;
    loop {
        let attempt = tokio::select! {
            result = read_once(machine, path, root, &mut bytes, report) => result,
            _ = control.cancelled() => return Err(CANCELLED.into()),
        };
        match attempt {
            Ok(()) => return Ok(bytes),
            Err(Failure::Refused(error)) => return Err(error),
            Err(Failure::Link(error)) => {
                // A stalled channel may hold the shared session; the next attempt opens a new one.
                machine.forget_files().await;
                let Some(delay) = RETRY_DELAYS.get(retries) else {
                    let reason = message(&error);
                    let stop = if reason.ends_with('。') { "" } else { "。" };
                    return Err(SshError::SyncUnavailable {
                        message: format!("{reason}{stop}已重试 {retries} 次，可稍后重试或下载查看。"),
                    });
                };
                retries += 1;
                if !control.pause(*delay).await {
                    return Err(CANCELLED.into());
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn link_errors_are_told_apart_from_refusals() {
        for message in ["读取文件失败：Timeout", "连接远端文件系统超时。", "读取文件失败：I/O: Broken pipe", "无法读取文件信息：Session closed"] {
            assert!(link_error(message), "{message}");
        }
        for message in ["该路径位于会话目录之外。", "只能打开普通文件。", "无法打开文件：Permission denied", "无法定位远端路径：No such file"] {
            assert!(!link_error(message), "{message}");
        }
    }

    #[tokio::test]
    async fn cancelling_wakes_a_waiting_preview_and_later_waits_return_at_once() {
        let previews = Previews::default();
        let (claim, control) = previews.claim(Some("a".into()));
        let waiting = tokio::spawn({
            let control = control.clone();
            async move { control.pause(Duration::from_secs(30)).await }
        });
        tokio::time::sleep(Duration::from_millis(20)).await;
        previews.0.lock().unwrap().get("a").unwrap().cancel();
        assert!(!timeout(Duration::from_secs(1), waiting).await.unwrap().unwrap(), "cancel ends the backoff");
        assert!(timeout(Duration::from_millis(50), control.cancelled()).await.is_ok());
        drop(claim);
        assert!(previews.0.lock().unwrap().is_empty(), "a finished preview leaves the registry");
        let (_unnamed, _) = previews.claim(None);
        assert!(previews.0.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn an_uncancelled_backoff_waits_its_full_delay() {
        let control = PreviewControl::default();
        let start = Instant::now();
        assert!(control.pause(Duration::from_millis(60)).await);
        assert!(start.elapsed() >= Duration::from_millis(60));
    }
}
