use std::{
    io::{Read, Write},
    process::Stdio,
    sync::{Arc, Mutex},
    time::Duration,
};

use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use tokio::{io::AsyncWriteExt, process::Command, sync::mpsc, time::timeout};

use super::{FileConnection, SshError, prepare_command};

fn has_utf8_locale() -> bool {
    ["LC_ALL", "LC_CTYPE", "LANG"]
        .into_iter()
        .filter_map(|key| std::env::var(key).ok())
        .find(|value| !value.is_empty())
        .is_some_and(|value| {
            let locale = value.to_ascii_lowercase();
            locale.ends_with("utf-8") || locale.ends_with("utf8")
        })
}

pub(super) async fn capture(command: String, limit: Duration) -> Result<String, SshError> {
    capture_with_input(command, limit, None).await
}

pub(super) async fn capture_with_input(
    command: String, limit: Duration, input: Option<&[u8]>,
) -> Result<String, SshError> {
    capture_bounded(command, limit, input, 262_144).await
}

pub(super) async fn capture_bounded(
    command: String, limit: Duration, input: Option<&[u8]>, max_output: usize,
) -> Result<String, SshError> {
    let mut child = Command::new("/bin/sh");
    child
        .args(["-c", &prepare_command(&command)])
        .env_remove("TMUX")
        .env_remove("TMUX_PANE")
        .kill_on_drop(true);
    if !has_utf8_locale() {
        child.env_remove("LC_ALL").env("LANG", "en_US.UTF-8").env("LC_CTYPE", "en_US.UTF-8");
    }
    if let Some(home) = std::env::var_os("HOME") {
        child.current_dir(home);
    }
    let output = timeout(limit, async {
        if let Some(input) = input {
            let mut process = child.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
            let mut stdin = process.stdin.take().ok_or_else(|| std::io::Error::other("本机命令缺少输入通道。"))?;
            let (_, output) = tokio::try_join!(
                async move { stdin.write_all(input).await },
                process.wait_with_output(),
            )?;
            Ok(output)
        } else {
            child.output().await
        }
    })
        .await
        .map_err(|_| "本机命令超时。")?
        .map_err(|error| format!("无法执行本机命令：{error}"))?;
    if !output.status.success() {
        let detail = String::from_utf8_lossy(&output.stderr);
        return Err(if detail.trim().is_empty() {
            format!("本机命令失败（{}）。", output.status)
        } else {
            detail.trim().chars().take(8192).collect()
        }
        .into());
    }
    if output.stdout.len() >= max_output {
        return Err("本机命令输出过大。".into());
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

pub(super) async fn sftp() -> Result<FileConnection, SshError> {
    let executable = [
        "/usr/libexec/sftp-server",
        "/usr/lib/openssh/sftp-server",
        "/usr/lib/ssh/sftp-server",
    ]
    .into_iter()
    .find(|path| std::path::Path::new(path).is_file())
    .ok_or("本机缺少 OpenSSH SFTP 文件服务。")?;
    let mut command = Command::new(executable);
    command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    if let Some(home) = std::env::var_os("HOME") {
        command.current_dir(home);
    }
    let mut child = command
        .spawn()
        .map_err(|error| format!("无法启动本机文件服务：{error}"))?;
    let stream = tokio::io::join(
        child.stdout.take().ok_or("本机文件服务缺少输出通道。")?,
        child.stdin.take().ok_or("本机文件服务缺少输入通道。")?,
    );
    let sftp = timeout(
        super::SSH_TIMEOUT,
        russh_sftp::client::SftpSession::new(stream),
    )
    .await
    .map_err(|_| "本机文件服务超时。")?
    .map_err(|error| format!("无法初始化本机文件服务：{error}"))?;
    Ok(FileConnection {
        _connection: None,
        _process: Some(child),
        sftp: Arc::new(sftp),
    })
}

pub(super) struct LocalTerminal {
    master: Mutex<Box<dyn MasterPty + Send>>,
    writer: Arc<Mutex<Box<dyn Write + Send>>>,
    killer: Arc<Mutex<Option<Box<dyn ChildKiller + Send + Sync>>>>,
    output: mpsc::Receiver<Vec<u8>>,
}

fn size(cols: u32, rows: u32) -> PtySize {
    PtySize {
        rows: rows as u16,
        cols: cols as u16,
        pixel_width: 0,
        pixel_height: 0,
    }
}

impl LocalTerminal {
    pub(super) async fn open(
        cols: u32,
        rows: u32,
        command: Option<String>,
    ) -> Result<Self, SshError> {
        tokio::task::spawn_blocking(move || Self::spawn(cols, rows, command))
            .await
            .map_err(|error| format!("本机终端启动失败：{error}"))?
    }

    fn spawn(cols: u32, rows: u32, command: Option<String>) -> Result<Self, SshError> {
        fn error(error: impl std::fmt::Display) -> SshError {
            format!("本机终端启动失败：{error}").into()
        }
        let pair = native_pty_system()
            .openpty(size(cols, rows))
            .map_err(error)?;
        let mut reader = pair.master.try_clone_reader().map_err(error)?;
        // portable-pty's Unix writer sends Enter and Ctrl+D on drop. A tmux attachment
        // can forward both to the running Agent before its client finishes disconnecting.
        #[cfg(unix)]
        let writer: Box<dyn Write + Send> = {
            use std::os::fd::BorrowedFd;
            let descriptor = pair
                .master
                .as_raw_fd()
                .ok_or_else(|| error("missing PTY descriptor"))?;
            // The master remains alive while the descriptor is duplicated.
            let descriptor = unsafe { BorrowedFd::borrow_raw(descriptor) };
            Box::new(std::fs::File::from(
                descriptor.try_clone_to_owned().map_err(error)?,
            ))
        };
        #[cfg(not(unix))]
        let writer = pair.master.take_writer().map_err(error)?;
        let writer = Arc::new(Mutex::new(writer));
        let mut builder = if let Some(command) = command {
            let mut builder = CommandBuilder::new("/bin/sh");
            builder.args(["-c", &command]);
            builder
        } else {
            let shell = std::env::var_os("SHELL").unwrap_or_else(|| "/bin/sh".into());
            let mut builder = CommandBuilder::new(shell);
            builder.arg("-l");
            builder
        };
        builder.env("TERM", "xterm-256color");
        if !has_utf8_locale() {
            builder.env_remove("LC_ALL");
            builder.env("LANG", "en_US.UTF-8");
            builder.env("LC_CTYPE", "en_US.UTF-8");
        }
        builder.env_remove("TMUX");
        builder.env_remove("TMUX_PANE");
        if let Some(home) = std::env::var_os("HOME") {
            builder.cwd(home);
        }
        let mut child = pair.slave.spawn_command(builder).map_err(error)?;
        let killer = Arc::new(Mutex::new(Some(child.clone_killer())));
        let (send, output) = mpsc::channel(64);
        std::thread::spawn(move || {
            let mut buffer = [0u8; 8192];
            loop {
                match reader.read(&mut buffer) {
                    Ok(0) => break,
                    Ok(count) => {
                        if send.blocking_send(buffer[..count].to_vec()).is_err() {
                            break;
                        }
                    }
                    Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                    Err(_) => break,
                }
            }
        });
        let active = killer.clone();
        std::thread::spawn(move || {
            let _ = child.wait();
            active.lock().unwrap().take();
        });
        Ok(Self {
            master: Mutex::new(pair.master),
            writer,
            killer,
            output,
        })
    }

    pub(super) async fn receive(&mut self) -> Option<Vec<u8>> {
        self.output.recv().await
    }

    pub(super) fn close(&self) {
        if let Some(mut killer) = self.killer.lock().unwrap().take() {
            let _ = killer.kill();
        }
    }

    pub(super) async fn input(&self, bytes: Vec<u8>) -> Result<(), SshError> {
        let writer = self.writer.clone();
        let write = tokio::task::spawn_blocking(move || writer.lock().unwrap().write_all(&bytes));
        timeout(Duration::from_secs(4), write)
            .await
            .map_err(|_| "本机终端输入超时。")?
            .map_err(|error| format!("本机终端写入失败：{error}"))?
            .map_err(|error| format!("本机终端写入失败：{error}").into())
    }

    pub(super) fn resize(&self, cols: u32, rows: u32) -> Result<(), SshError> {
        self.master
            .lock()
            .unwrap()
            .resize(size(cols, rows))
            .map_err(|error| format!("本机终端尺寸调整失败：{error}").into())
    }
}

impl Drop for LocalTerminal {
    fn drop(&mut self) {
        self.close();
    }
}
