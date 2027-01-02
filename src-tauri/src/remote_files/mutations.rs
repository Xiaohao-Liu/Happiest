use std::future::Future;
#[cfg(not(happiest_server))]
use std::path::PathBuf;

use russh_sftp::{
    client::{error::Error as SftpError, SftpSession},
    protocol::{FileAttributes, OpenFlags, StatusCode},
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use crate::AppHandle;
#[cfg(not(happiest_server))]
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tokio::io::{self, AsyncRead, AsyncReadExt, AsyncWriteExt};
#[cfg(not(happiest_server))]
use tokio::{fs::File, sync::oneshot};
use uuid::Uuid;

use super::{permitted_path, resolve};
use crate::ssh::{Machine, SshError};

#[derive(Deserialize)]
#[serde(tag = "operation", rename_all = "camelCase")]
pub enum FileChange {
    #[cfg(not(happiest_server))]
    Upload { directory: String },
    Mkdir { directory: String, name: String },
    Rename { path: String, name: String },
    Delete { path: String },
}

fn validate_name(name: &str) -> Result<(), SshError> {
    if name.trim().is_empty() || matches!(name, "." | "..") || name.contains(['/', '\0']) {
        return Err("请输入一个有效的文件或文件夹名称。".into());
    }
    Ok(())
}

fn child(directory: &str, name: &str) -> String {
    format!("{}/{name}", directory.trim_end_matches('/'))
}

async fn target(
    sftp: &SftpSession,
    path: &str,
    root: Option<&str>,
) -> Result<(String, String), SshError> {
    let (parent, name) = permitted_path(path)?
        .rsplit_once('/')
        .ok_or("远端路径无效。")?;
    if !path.starts_with('/') {
        return Err("远端路径必须是绝对路径。".into());
    }
    validate_name(name)?;
    let (parent, _) = resolve(sftp, if parent.is_empty() { "/" } else { parent }, root).await?;
    Ok((child(&parent, name), parent))
}

async fn metadata(sftp: &SftpSession, path: &str) -> Result<Option<FileAttributes>, SshError> {
    match sftp.symlink_metadata(path).await {
        Ok(attributes) => Ok(Some(attributes)),
        Err(SftpError::Status(status)) if status.status_code == StatusCode::NoSuchFile => Ok(None),
        Err(error) => Err(format!("无法读取远端文件信息：{error}").into()),
    }
}

const TEXT_LIMIT: usize = 2 * 1024 * 1024;

#[derive(Serialize)]
pub struct TextFile {
    text: String,
    revision: String,
}

async fn text_target(
    sftp: &SftpSession,
    path: &str,
    root: Option<&str>,
) -> Result<(String, String), SshError> {
    if path.starts_with('/') {
        return target(sftp, path, root).await;
    }
    let (home, _) = resolve(sftp, ".", None).await?;
    target(sftp, &child(&home, path), root).await
}

async fn text_bytes(
    sftp: &SftpSession,
    path: &str,
    flags: OpenFlags,
) -> Result<(Vec<u8>, FileAttributes), SshError> {
    if !metadata(sftp, path)
        .await?
        .is_some_and(|attrs| attrs.is_regular())
    {
        return Err("只能编辑已存在的普通文本文件。".into());
    }
    let file = sftp
        .open_with_flags(path, flags)
        .await
        .map_err(|error| format!("无法打开文本文件：{error}"))?;
    let attrs = file
        .metadata()
        .await
        .map_err(|error| format!("无法读取文本文件信息：{error}"))?;
    if !attrs.is_regular() || attrs.size.is_some_and(|size| size > TEXT_LIMIT as u64) {
        return Err("只能编辑不超过 2 MiB 的普通文本文件。".into());
    }
    let mut bytes = Vec::new();
    file.take(TEXT_LIMIT as u64 + 1)
        .read_to_end(&mut bytes)
        .await
        .map_err(|error| format!("无法读取文本文件：{error}"))?;
    if bytes.len() > TEXT_LIMIT {
        return Err("文本文件超过 2 MiB。".into());
    }
    Ok((bytes, attrs))
}

fn utf8_text(bytes: &[u8]) -> Result<&str, SshError> {
    std::str::from_utf8(bytes)
        .ok()
        .filter(|text| !text.contains('\0'))
        .ok_or_else(|| "此文件不是可编辑的 UTF-8 文本。".into())
}

fn text_revision(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

pub async fn read_text(
    machine: &Machine,
    path: &str,
    root: Option<&str>,
) -> Result<TextFile, SshError> {
    let connection = machine.sftp().await?;
    let (path, _) = text_target(&connection.sftp, path, root).await?;
    let (bytes, _) = text_bytes(&connection.sftp, &path, OpenFlags::READ).await?;
    let source = utf8_text(&bytes)?;
    let text = source
        .strip_prefix('\u{feff}')
        .unwrap_or(source)
        .replace("\r\n", "\n")
        .replace('\r', "\n");
    Ok(TextFile {
        text,
        revision: text_revision(&bytes),
    })
}

pub async fn save_text(
    machine: &Machine,
    path: &str,
    root: Option<&str>,
    revision: &str,
    text: &str,
) -> Result<(), SshError> {
    static SAVING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    if text.len() > TEXT_LIMIT || text.contains('\0') {
        return Err("只能保存不超过 2 MiB 的 UTF-8 文本。".into());
    }
    let _saving = SAVING.lock().await;
    let connection = machine.sftp().await?;
    let sftp = &connection.sftp;
    let (path, parent) = text_target(sftp, path, root).await?;
    let (original, attrs) = text_bytes(sftp, &path, OpenFlags::READ | OpenFlags::WRITE).await?;
    let conflict = "文件已在其他地方修改。请保留草稿，重新打开文件并合并修改。";
    if text_revision(&original) != revision {
        return Err(conflict.into());
    }
    let original = utf8_text(&original)?;
    let mut content = match (original.contains("\r\n"), original.contains('\n')) {
        (true, _) if !original.replace("\r\n", "").contains('\n') => text.replace('\n', "\r\n"),
        (false, false) if original.contains('\r') => text.replace('\n', "\r"),
        _ => text.to_owned(),
    };
    if original.starts_with('\u{feff}') {
        content.insert(0, '\u{feff}');
    }
    if content.len() > TEXT_LIMIT {
        return Err("保存后的文本文件超过 2 MiB。".into());
    }
    let staged = child(&parent, &format!(".happiest-edit-{}", Uuid::new_v4()));
    let mut pending = sftp
        .open_with_flags(
            &staged,
            OpenFlags::WRITE | OpenFlags::CREATE | OpenFlags::EXCLUDE,
        )
        .await
        .map_err(|error| format!("无法创建临时文件：{error}"))?;
    let result = async {
        pending
            .set_metadata(FileAttributes {
                permissions: Some(0o600),
                ..FileAttributes::default()
            })
            .await
            .map_err(|error| format!("无法设置临时文件权限：{error}"))?;
        let written = pending.write_all(content.as_bytes()).await;
        let closed = pending.shutdown().await;
        written
            .and(closed)
            .map_err(|error| format!("无法写入文本文件：{error}"))?;
        let temp_attrs = metadata(sftp, &staged).await?.ok_or("临时文件已丢失。")?;
        let preserve_owner = (attrs.uid, attrs.gid) != (temp_attrs.uid, temp_attrs.gid);
        sftp.set_metadata(
            &staged,
            FileAttributes {
                permissions: attrs.permissions,
                uid: if preserve_owner { attrs.uid } else { None },
                gid: if preserve_owner { attrs.gid } else { None },
                ..FileAttributes::default()
            },
        )
        .await
        .map_err(|error| format!("无法保留原文件权限：{error}"))?;
        let (current, current_attrs) =
            text_bytes(sftp, &path, OpenFlags::READ | OpenFlags::WRITE).await?;
        if text_revision(&current) != revision
            || (attrs.permissions, attrs.uid, attrs.gid)
                != (
                    current_attrs.permissions,
                    current_attrs.uid,
                    current_attrs.gid,
                )
        {
            return Err(conflict.into());
        }
        match sftp.posix_rename(&staged, &path).await {
            Ok(true) => Ok(()),
            Ok(false) => Err("此 SFTP 服务不支持原子保存。".into()),
            Err(error) => Err(format!("无法替换文本文件：{error}").into()),
        }
    }
    .await;
    if result.is_err() {
        let _ = sftp.remove_file(&staged).await;
    }
    result
}

#[cfg(not(happiest_server))]
async fn confirm(app: &AppHandle, action: &str, message: String) -> Result<bool, SshError> {
    let (send, recv) = oneshot::channel();
    app.dialog()
        .message(message)
        .title(format!("确认{action}"))
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            action.to_owned(),
            "取消".to_owned(),
        ))
        .show(move |confirmed| {
            let _ = send.send(confirmed);
        });
    recv.await.map_err(|_| "确认对话框已关闭。".into())
}

#[cfg(happiest_server)]
async fn confirm(app: &AppHandle, action: &str, message: String) -> Result<bool, SshError> {
    app.confirm(action, message).await
}

#[cfg(happiest_server)]
pub(crate) async fn upload_from(app: &AppHandle, machine: &Machine, root: Option<&str>, directory: &str, name: &str,
    source: impl AsyncRead + Unpin + Send,
) -> Result<Option<String>, SshError> {
    validate_name(name)?;
    if name.len() > 255 || name.chars().any(char::is_control) { return Err("文件名称无效。".into()); }
    let connection = machine.sftp().await?;
    let (directory, _) = resolve(&connection.sftp, directory, root).await?;
    let destination = child(&directory, name);
    let saved = upload(&connection.sftp, &directory, name, source, || {
        confirm(app, "覆盖", format!("将覆盖文件「{destination}」。"))
    }).await?;
    Ok(saved.then_some(destination))
}

async fn publish<F, Decision>(
    sftp: &SftpSession,
    source: &str,
    destination: &str,
    regular_file: bool,
    approve_overwrite: F,
) -> Result<bool, SshError>
where
    F: FnOnce() -> Decision + Send,
    Decision: Future<Output = Result<bool, SshError>> + Send,
{
    // The SFTP v3 rename rejects an existing destination. POSIX rename can replace it.
    let rename_error = match sftp.rename(source, destination).await {
        Ok(()) => return Ok(true),
        Err(error) => error,
    };
    let Some(existing) = metadata(sftp, destination).await? else {
        return Err(format!("无法保存到目标位置：{rename_error}").into());
    };
    if !regular_file || !existing.is_regular() {
        return Err("目标名称已被占用。请选择其他名称。".into());
    }
    if !approve_overwrite().await? {
        return Ok(false);
    }
    if metadata(sftp, destination)
        .await?
        .is_some_and(|entry| !entry.is_regular())
    {
        return Err("确认期间目标类型已改变，请刷新后重试。".into());
    }
    match sftp.posix_rename(source, destination).await {
        Ok(true) => Ok(true),
        Ok(false) => Err("此 SFTP 服务不支持原子覆盖。请选择其他名称。".into()),
        Err(error) => Err(format!("无法覆盖目标文件：{error}").into()),
    }
}

async fn upload<F, Decision>(
    sftp: &SftpSession,
    directory: &str,
    name: &str,
    mut local: impl AsyncRead + Unpin + Send,
    approve_overwrite: F,
) -> Result<bool, SshError>
where
    F: FnOnce() -> Decision + Send,
    Decision: Future<Output = Result<bool, SshError>> + Send,
{
    let staged = child(directory, &format!(".happiest-upload-{}", Uuid::new_v4()));
    let destination = child(directory, name);
    let mut remote = sftp
        .open_with_flags(
            &staged,
            OpenFlags::WRITE | OpenFlags::CREATE | OpenFlags::EXCLUDE,
        )
        .await
        .map_err(|error| format!("无法创建远端临时文件：{error}"))?;
    let copied = io::copy(&mut local, &mut remote).await;
    let closed = remote.shutdown().await;
    let result = match copied.and(closed) {
        Ok(_) => publish(sftp, &staged, &destination, true, approve_overwrite).await,
        Err(error) => Err(format!("上传失败：{error}").into()),
    };
    if !matches!(result, Ok(true)) {
        let _ = sftp.remove_file(&staged).await;
    }
    result
}

async fn remove<F, Decision>(
    sftp: &SftpSession,
    path: &str,
    directory: bool,
    approve_delete: F,
) -> Result<bool, SshError>
where
    F: FnOnce() -> Decision + Send,
    Decision: Future<Output = Result<bool, SshError>> + Send,
{
    if !approve_delete().await? {
        return Ok(false);
    }
    if directory {
        sftp.remove_dir(path)
            .await
            .map_err(|error| format!("无法删除文件夹，请检查目录为空且有写入权限：{error}"))?;
    } else {
        sftp.remove_file(path)
            .await
            .map_err(|error| format!("无法删除文件：{error}"))?;
    }
    Ok(true)
}

#[cfg(not(happiest_server))]
pub(crate) async fn pick_file(app: &AppHandle) -> Result<Option<(PathBuf, String, File)>, SshError> {
    let (send, recv) = oneshot::channel();
    app.dialog()
        .file()
        .set_title("选择要添加的文件")
        .pick_file(move |choice| {
            let _ = send.send(choice);
        });
    let Some(local) = recv.await.map_err(|_| "选取文件的对话框已关闭。")? else {
        return Ok(None);
    };
    open_picker_source(app, local).await.map(Some)
}

#[cfg(not(happiest_server))]
pub(crate) async fn open_picker_source(
    app: &AppHandle, local: tauri_plugin_dialog::FilePath,
) -> Result<(PathBuf, String, File), SshError> {
    #[cfg(not(target_os = "android"))]
    let _ = app;
    #[cfg(target_os = "android")]
    if let tauri_plugin_dialog::FilePath::Url(url) = &local {
        if url.scheme() == "content" {
            use tauri::Manager;
            use tauri_plugin_fs::FsExt;
            use tokio::io::AsyncSeekExt;
            let name = crate::android_back::document_name(app, url.as_str()).await?;
            validate_name(&name)?;
            if name.len() > 255 || name.chars().any(char::is_control) {
                return Err("文件名称无效。".into());
            }
            let mut options = tauri_plugin_fs::OpenOptions::new();
            options.read(true);
            let source = File::from_std(app.fs().open(local, options)
                .map_err(|_| "无法打开所选文件，请重新选择。")?);
            // A cloud document can be a pipe with no length and no seek
            // support. Stage it on this device before declaring its size.
            let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
            let io_error = |e: std::io::Error| format!("读取所选文件失败：{e}");
            tokio::fs::create_dir_all(&cache).await.map_err(io_error)?;
            let mut file = File::from_std(tempfile::tempfile_in(cache).map_err(io_error)?);
            const LIMIT: u64 = 32 * 1024 * 1024 * 1024;
            if io::copy(&mut source.take(LIMIT + 1), &mut file).await.map_err(io_error)? > LIMIT {
                return Err("单次传输文件不能超过 32 GiB。".into());
            }
            file.rewind().await.map_err(io_error)?;
            return Ok((PathBuf::new(), name, file));
        }
    }
    let local = local
        .into_path()
        .map_err(|error| format!("无法使用所选文件：{error}"))?;
    open_upload_source(local).await
}

#[cfg(not(happiest_server))]
pub(crate) async fn open_upload_source(local: PathBuf) -> Result<(PathBuf, String, File), SshError> {
    let name = local
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or("所选文件的名称无效。")?
        .to_owned();
    validate_name(&name)?;
    let attrs = tokio::fs::metadata(&local)
        .await
        .map_err(|error| format!("无法读取所选文件：{error}"))?;
    if !attrs.is_file() {
        return Err("请选择普通文件。".into());
    }
    let file = File::open(&local)
        .await
        .map_err(|error| format!("无法打开所选文件：{error}"))?;
    Ok((local, name, file))
}

// Keep the transfer and overwrite behavior shared by the file browser and terminal.
#[cfg(not(happiest_server))]
pub async fn upload_file(
    app: AppHandle,
    machine: &Machine,
    root: Option<&str>,
    directory: &str,
) -> Result<Option<String>, SshError> {
    let Some((local, name, file)) = pick_file(&app).await? else {
        return Ok(None);
    };
    let connection = machine.sftp().await?;
    let (directory, _) = resolve(&connection.sftp, directory, root).await?;
    save_upload_source(&app, machine, &connection.sftp, &directory, local, name, file).await
}

pub async fn upload_bytes(
    app: &AppHandle, machine: &Machine, root: &str, name: &str, bytes: &[u8],
) -> Result<Option<String>, SshError> {
    validate_name(name)?;
    if name.len() > 255 || name.chars().any(char::is_control) {
        return Err("文件名称无效。".into());
    }
    let connection = machine.sftp().await?;
    let (directory, _) = resolve(&connection.sftp, "", Some(root)).await?;
    let destination = child(&directory, name);
    let saved = upload(&connection.sftp, &directory, name, bytes, || {
        confirm(app, "覆盖", format!("将覆盖文件「{destination}」。"))
    }).await?;
    Ok(saved.then_some(destination))
}

#[cfg(not(happiest_server))]
async fn save_upload_source(
    app: &AppHandle, machine: &Machine, sftp: &SftpSession, directory: &str,
    local: PathBuf, name: String, file: File,
) -> Result<Option<String>, SshError> {
    let destination = child(directory, &name);
    if machine.is_local()
        && tokio::fs::canonicalize(local).await.ok().as_deref()
            == Some(std::path::Path::new(&destination))
    {
        return Ok(Some(destination));
    }

    let saved = upload(sftp, directory, &name, file, || {
        confirm(app, "覆盖", format!("将覆盖文件「{destination}」。"))
    }).await?;
    Ok(saved.then_some(destination))
}

#[cfg(not(happiest_server))]
#[derive(Serialize, Default)]
pub struct FileDropResult {
    paths: Vec<String>,
    errors: Vec<String>,
}

#[cfg(not(happiest_server))]
pub async fn upload_dropped_files(
    app: &AppHandle, machine: &Machine, root: &str, paths: Vec<PathBuf>,
) -> Result<FileDropResult, SshError> {
    let connection = machine.sftp().await?;
    let (directory, _) = resolve(&connection.sftp, "", Some(root)).await?;
    let mut result = FileDropResult::default();
    for path in paths {
        let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
        let saved = match open_upload_source(path).await {
            Ok((local, name, file)) =>
                save_upload_source(app, machine, &connection.sftp, &directory, local, name, file).await,
            Err(error) => Err(error),
        };
        match saved {
            Ok(Some(path)) => result.paths.push(path),
            Ok(None) => {}
            Err(error) => {
                let message = match error {
                    SshError::Message { message } | SshError::SyncUnavailable { message } => message,
                    SshError::HostKey { .. } => "请重新确认这台机器的身份。".to_owned(),
                };
                result.errors.push(format!("{name} · {message}"));
            }
        }
    }
    Ok(result)
}

pub async fn change(
    app: AppHandle,
    machine: &Machine,
    root: Option<&str>,
    change: FileChange,
) -> Result<bool, SshError> {
    #[cfg(not(happiest_server))]
    if let FileChange::Upload { directory } = change {
        return upload_file(app, machine, root, &directory)
            .await
            .map(|path| path.is_some());
    }

    let connection = machine.sftp().await?;
    let sftp = &connection.sftp;
    match change {
        FileChange::Mkdir { directory, name } => {
            validate_name(&name)?;
            let (directory, _) = resolve(sftp, &directory, root).await?;
            sftp.create_dir(child(&directory, &name))
                .await
                .map_err(|error| format!("无法新建文件夹：{error}"))?;
            Ok(true)
        }
        FileChange::Rename { path, name } => {
            validate_name(&name)?;
            let (source, parent) = target(sftp, &path, root).await?;
            let destination = child(&parent, &name);
            if source == destination {
                return Ok(false);
            }
            let source_attrs = metadata(sftp, &source).await?.ok_or("远端条目已不存在。")?;
            publish(
                sftp,
                &source,
                &destination,
                source_attrs.is_regular(),
                || {
                    confirm(
                        &app,
                        "覆盖",
                        format!("将用「{source}」覆盖「{destination}」。"),
                    )
                },
            )
            .await
        }
        FileChange::Delete { path } => {
            let (path, _) = target(sftp, &path, root).await?;
            let attrs = metadata(sftp, &path).await?.ok_or("远端条目已不存在。")?;
            let note = if attrs.is_dir() {
                "\n只能删除空文件夹。"
            } else {
                ""
            };
            remove(sftp, &path, attrs.is_dir(), || {
                confirm(&app, "删除", format!("将删除远端条目「{path}」。{note}"))
            })
            .await
        }
        #[cfg(not(happiest_server))]
        FileChange::Upload { .. } => Err("请先选择要上传的文件。".into()),
    }
}

#[cfg(test)]
#[tokio::test]
#[ignore = "requires a local SFTP server executable"]
async fn text_save_preserves_file_and_rejects_stale_edits() {
    use std::os::unix::fs::PermissionsExt;

    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("notes.md");
    std::fs::write(&path, "\u{feff}# Notes\r\n中文\r\n").unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o640)).unwrap();
    let machine = Machine::local();
    let path_str = path.to_str().unwrap();
    let document = read_text(&machine, path_str, None).await.unwrap();
    assert_eq!(document.text, "# Notes\n中文\n");
    save_text(
        &machine,
        path_str,
        None,
        &document.revision,
        "# Updated\n新一行\n",
    )
    .await
    .unwrap();
    assert_eq!(
        std::fs::read_to_string(&path).unwrap(),
        "\u{feff}# Updated\r\n新一行\r\n"
    );
    assert_eq!(
        std::fs::metadata(&path).unwrap().permissions().mode() & 0o777,
        0o640
    );
    assert!(
        save_text(&machine, path_str, None, &document.revision, "old draft")
            .await
            .is_err()
    );
    assert_eq!(
        std::fs::read_to_string(&path).unwrap(),
        "\u{feff}# Updated\r\n新一行\r\n"
    );
    std::fs::write(&path, b"binary\x00").unwrap();
    assert!(read_text(&machine, path_str, None).await.is_err());
    std::fs::remove_file(&path).unwrap();
    assert!(
        save_text(&machine, path_str, None, &document.revision, "deleted")
            .await
            .is_err()
    );
    assert!(std::fs::read_dir(folder.path()).unwrap().next().is_none());
}

#[cfg(test)]
#[tokio::test]
#[ignore = "requires a local SFTP server executable"]
async fn in_memory_upload_preserves_bytes() {
    let folder = tempfile::tempdir().unwrap();
    let connection = Machine::local().sftp().await.unwrap();
    let directory = folder.path().to_str().unwrap();
    let name = "pasted-image.png";
    let image = b"\x89PNG\r\n\x1a\n";
    let saved = upload(&connection.sftp, directory, name, &image[..], || async { Ok(false) }).await;
    assert!(saved.unwrap());
    assert_eq!(std::fs::read(folder.path().join(name)).unwrap(), image);
    assert_eq!(std::fs::read_dir(folder.path()).unwrap().count(), 1);
}

#[cfg(test)]
pub(super) async fn check_mutations(sftp: &SftpSession, root: &str) {
    use std::future::ready;
    use tokio::io::AsyncReadExt;
    let allow = || ready(Ok(true));
    let cancel = || ready(Ok(false));
    let local = tempfile::tempdir().unwrap();
    let input = local.path().join("local");
    let work = child(root, "新文件夹");
    let original = child(&work, "résumé.txt");
    let renamed = child(&work, "-报告 'a'.txt");
    let name = "résumé.txt";
    assert!(validate_name("../escape").is_err());
    assert!(target(sftp, root, Some(root)).await.is_err());
    assert!(target(sftp, &child(root, "../file"), Some(root))
        .await
        .is_err());
    sftp.create_dir(&work).await.unwrap();

    let first = b"original";
    let second = vec![0xBE; 131_072];
    let read = |path: String| async move {
        let mut file = sftp.open(path).await.unwrap();
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes).await.unwrap();
        bytes
    };
    tokio::fs::write(&input, first).await.unwrap();
    assert!(
        upload(sftp, &work, name, File::open(&input).await.unwrap(), cancel)
            .await
            .unwrap()
    );
    assert_eq!(read(original.clone()).await, first);
    tokio::fs::write(&input, &second).await.unwrap();
    assert!(
        !upload(sftp, &work, name, File::open(&input).await.unwrap(), cancel)
            .await
            .unwrap()
    );
    assert_eq!(read(original.clone()).await, first);
    assert_eq!(sftp.read_dir(&work).await.unwrap().count(), 1);
    assert!(
        upload(sftp, &work, name, File::open(&input).await.unwrap(), allow)
            .await
            .unwrap()
    );
    assert_eq!(read(original.clone()).await, second);

    let (source, _) = target(sftp, &original, Some(root)).await.unwrap();
    assert!(publish(sftp, &source, &renamed, true, cancel)
        .await
        .unwrap());
    assert!(metadata(sftp, &original).await.unwrap().is_none());
    assert!(!remove(sftp, &renamed, false, cancel).await.unwrap());
    assert!(remove(sftp, &work, true, allow).await.is_err());
    assert_eq!(read(renamed.clone()).await, second);
    assert!(remove(sftp, &renamed, false, allow).await.unwrap());
    assert!(remove(sftp, &work, true, allow).await.unwrap());
    assert!(metadata(sftp, &work).await.unwrap().is_none());
}
