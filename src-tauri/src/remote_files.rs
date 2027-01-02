mod mutations;
pub(crate) mod preview;
pub use preview::{preview_with, PreviewControl, Reporter};
#[cfg(not(happiest_server))]
pub use preview::{PreviewProgress, Previews};
pub use mutations::{change, read_text, save_text, upload_bytes, TextFile};
#[cfg(not(happiest_server))]
pub(crate) use mutations::{pick_file, open_picker_source};
#[cfg(not(happiest_server))]
pub use mutations::{upload_dropped_files, upload_file, FileChange, FileDropResult};
#[cfg(happiest_server)]
pub(crate) use mutations::upload_from;

use std::{collections::VecDeque, time::Duration};
#[cfg(not(happiest_server))]
use std::path::Path;

use futures_util::{stream, StreamExt};
use russh_sftp::{client::{error::Error as SftpError, SftpSession}, protocol::StatusCode};
use serde::Serialize;
#[cfg(not(happiest_server))]
use tauri::{AppHandle, Manager};
#[cfg(not(happiest_server))]
use tauri_plugin_dialog::DialogExt;
#[cfg(not(happiest_server))]
use tauri_plugin_opener::OpenerExt;
use tokio::{io, time::{timeout_at, Instant}};
#[cfg(not(happiest_server))]
use tokio::{fs::File, io::AsyncRead, sync::oneshot};

use crate::ssh::{Machine, SshError};

const DIRECTORY_LIMIT: usize = 1_000;
const SCAN_DIRECTORY_LIMIT: usize = 100;
const SCAN_ENTRY_LIMIT: usize = 8_000;
const RECENT_LIMIT: usize = 160;
pub(crate) const PREVIEW_LIMIT: u64 = 24 * 1024 * 1024;

#[derive(Clone, Copy, Hash, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
enum FileKind {
    Directory,
    File,
    Symlink,
    Other,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteEntry {
    name: String,
    path: String,
    kind: FileKind,
    size: Option<u64>,
    modified_at: Option<u32>,
}

#[derive(Serialize)]
pub struct Directory {
    path: String,
    root: Option<String>,
    entries: Vec<RemoteEntry>,
    partial: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    next: Option<String>,
}

#[derive(Serialize)]
#[serde(tag = "kind", content = "value", rename_all = "lowercase")]
pub enum BrowsePath {
    Directory(Directory),
    File(RemoteEntry),
}

fn permitted_path(path: &str) -> Result<&str, SshError> {
    if path.len() > 4096 || path.contains('\0') {
        return Err("远端路径无效。".into());
    }
    Ok(if path.is_empty() { "." } else { path })
}

fn within(path: &str, root: &str) -> bool {
    path == root
        || root == "/"
        || path
            .strip_prefix(root)
            .is_some_and(|tail| tail.starts_with('/'))
}

async fn resolve(
    sftp: &SftpSession,
    path: &str,
    root: Option<&str>,
) -> Result<(String, Option<String>), SshError> {
    let root = match root {
        Some(root) => Some(
            sftp.canonicalize(permitted_path(root)?)
                .await
                .map_err(|error| format!("无法定位会话目录：{error}"))?,
        ),
        None => None,
    };
    let requested = if path.is_empty() {
        root.as_deref().unwrap_or(".")
    } else {
        path
    };
    let path = sftp
        .canonicalize(permitted_path(requested)?)
        .await
        .map_err(|error| format!("无法定位远端路径：{error}"))?;
    if root.as_ref().is_some_and(|root| !within(&path, root)) {
        return Err("该路径位于会话目录之外。".into());
    }
    Ok((path, root))
}

async fn entries(sftp: &SftpSession, path: &str) -> Result<Vec<RemoteEntry>, SshError> {
    let entries = sftp
        .read_dir(path)
        .await
        .map_err(|error| format!("无法读取目录：{error}"))?;
    Ok(entries
        .filter_map(|entry| {
            let name = entry.file_name();
            if name.is_empty() || name == "." || name == ".." || name.contains(['/', '\0']) {
                return None;
            }
            let attrs = entry.metadata();
            let kind = if attrs.is_symlink() {
                FileKind::Symlink
            } else if attrs.is_dir() {
                FileKind::Directory
            } else if attrs.is_regular() {
                FileKind::File
            } else {
                FileKind::Other
            };
            Some(RemoteEntry {
                path: format!("{}/{name}", path.trim_end_matches('/')),
                name,
                kind,
                size: attrs.size.filter(|_| kind == FileKind::File),
                modified_at: attrs.mtime,
            })
        })
        .collect())
}

#[cfg(any(not(happiest_server), test))]
pub async fn list(
    machine: &Machine,
    path: &str,
    root: Option<&str>,
) -> Result<Directory, SshError> {
    list_page(machine, path, root, None).await
}

pub async fn list_page(
    machine: &Machine,
    path: &str,
    root: Option<&str>,
    cursor: Option<&str>,
) -> Result<Directory, SshError> {
    let connection = machine.files().await?;
    let result = async {
        let (path, root) = resolve(&connection.sftp, path, root).await?;
        let rows = entries(&connection.sftp, &path).await?;
        directory_page(path, root, rows, cursor)
    }.await;
    forget_after_link_error(machine, result).await
}

/// A listing that failed on the link drops the shared session, so the next one opens a new channel.
async fn forget_after_link_error<T>(machine: &Machine, result: Result<T, SshError>) -> Result<T, SshError> {
    if let Err(SshError::Message { message }) = &result {
        if preview::link_error(message) {
            machine.forget_files().await;
        }
    }
    result
}

// Re-read with the same root check on every request. This cursor identifies the
// ordered listing, not a capability. Appending to a log does not change the order.
fn directory_page(path: String, root: Option<String>, mut entries: Vec<RemoteEntry>, cursor: Option<&str>) -> Result<Directory, SshError> {
    use std::hash::{DefaultHasher, Hash, Hasher};
    entries.sort_by_cached_key(|e| (e.kind != FileKind::Directory, e.name.to_lowercase(), e.name.clone()));
    let mut hash = DefaultHasher::new();
    (&path, &root).hash(&mut hash);
    for entry in &entries {
        (&entry.name, entry.kind).hash(&mut hash);
    }
    let version = format!("{:016x}", hash.finish());
    let start = match cursor {
        None => 0,
        Some(value) => value.split_once(':')
            .filter(|(id, _)| *id == version)
            .and_then(|(_, offset)| offset.parse::<usize>().ok())
            .filter(|n| *n != 0 && *n < entries.len() && *n % DIRECTORY_LIMIT == 0)
            .ok_or("目录内容已变化，请刷新后重试。")?,
    };
    let end = start + DIRECTORY_LIMIT;
    let partial = end < entries.len();
    let next = partial.then(|| format!("{version}:{end}"));
    entries.truncate(end);
    entries.drain(..start);
    Ok(Directory { path, root, entries, partial, next })
}

pub async fn browse_path(
    machine: &Machine,
    path: &str,
    base: &str,
    root: Option<&str>,
) -> Result<BrowsePath, SshError> {
    let connection = machine.files().await?;
    let result = browse_in(&connection.sftp, path, base, root).await;
    forget_after_link_error(machine, result).await
}

async fn browse_in(sftp: &SftpSession, path: &str, base: &str, root: Option<&str>) -> Result<BrowsePath, SshError> {
    let path = permitted_path(path)?;
    let requested = if path == "~" || path.starts_with("~/") {
        let home = sftp.canonicalize(".").await.map_err(|error| format!("无法定位主目录：{error}"))?;
        format!("{}/{}", home.trim_end_matches('/'), path.strip_prefix("~/").unwrap_or(""))
    } else if path.starts_with('/') || base.is_empty() {
        path.to_owned()
    } else {
        format!("{}/{}", permitted_path(base)?.trim_end_matches('/'), path)
    };
    let (path, root) = resolve(sftp, &requested, root).await?;
    let attrs = sftp.metadata(&path).await.map_err(|error| format!("无法读取路径：{error}"))?;
    if attrs.is_dir() {
        let rows = entries(sftp, &path).await?;
        return Ok(BrowsePath::Directory(directory_page(path, root, rows, None)?));
    }
    if !attrs.is_regular() {
        return Err("只能打开目录或普通文件。".into());
    }
    let name = path.rsplit('/').next().unwrap_or(&path).to_owned();
    Ok(BrowsePath::File(RemoteEntry {
        name, path, kind: FileKind::File, size: attrs.size, modified_at: attrs.mtime,
    }))
}

pub async fn missing_paths(machine: &Machine, paths: Vec<String>) -> Result<Vec<String>, SshError> {
    if paths.len() > 32 || paths.iter().any(|path| !path.starts_with('/') || permitted_path(path).is_err()) {
        return Err("无效的文件检查路径。".into());
    }
    let remote = if machine.is_local() || paths.is_empty() { None } else { Some(machine.files().await?) };
    let sftp = remote.as_ref().map(|connection| &connection.sftp);
    let deadline = Instant::now() + Duration::from_secs(8);
    let missing = stream::iter(paths).map(|path| async move {
        let absent = timeout_at(deadline, async {
            // Permission and transport failures do not establish that a file was removed.
            if let Some(sftp) = sftp {
                matches!(sftp.metadata(&path).await,
                    Err(SftpError::Status(status)) if status.status_code == StatusCode::NoSuchFile)
            } else {
                matches!(tokio::fs::metadata(&path).await, Err(error)
                    if matches!(error.kind(), io::ErrorKind::NotFound | io::ErrorKind::NotADirectory))
            }
        }).await.unwrap_or(false);
        absent.then_some(path)
    }).buffered(8).filter_map(|path| async move { path }).collect().await;
    Ok(missing)
}

pub async fn recent(machine: &Machine, root: &str, since: u64) -> Result<Directory, SshError> {
    let connection = machine.sftp().await?;
    let (path, _) = resolve(&connection.sftp, root, None).await?;
    let mut pending = VecDeque::from([path.clone()]);
    let mut scanned = 0;
    let mut matches = Vec::new();
    let mut partial = false;
    let deadline = Instant::now() + Duration::from_secs(14);
    for _ in 0..SCAN_DIRECTORY_LIMIT {
        let Some(next) = pending.pop_front() else {
            break;
        };
        let listed = match timeout_at(deadline, entries(&connection.sftp, &next)).await {
            Ok(Ok(listed)) => listed,
            Ok(Err(error)) if next == path => return Err(error),
            Ok(Err(_)) => {
                partial = true;
                continue;
            }
            Err(_) => {
                partial = true;
                break;
            }
        };
        for entry in listed {
            scanned += 1;
            if scanned > SCAN_ENTRY_LIMIT {
                break;
            }
            if entry.name.starts_with('.') {
                continue;
            }
            match entry.kind {
                FileKind::Directory
                    if !matches!(
                        entry.name.as_str(),
                        "node_modules" | "target" | "__pycache__" | "venv"
                    ) =>
                {
                    pending.push_back(entry.path);
                }
                FileKind::File
                    if entry
                        .modified_at
                        .is_some_and(|time| u64::from(time) >= since) =>
                {
                    matches.push(entry);
                }
                _ => {}
            }
        }
        if scanned > SCAN_ENTRY_LIMIT {
            partial = true;
            break;
        }
    }
    matches.sort_by(|a, b| {
        b.modified_at
            .cmp(&a.modified_at)
            .then_with(|| a.path.cmp(&b.path))
    });
    partial |= !pending.is_empty() || matches.len() > RECENT_LIMIT;
    matches.truncate(RECENT_LIMIT);
    Ok(Directory {
        root: Some(path.clone()),
        path,
        entries: matches,
        partial,
        next: None,
    })
}

pub(crate) async fn open_file(
    sftp: &SftpSession,
    path: &str,
    root: Option<&str>,
) -> Result<russh_sftp::client::fs::File, SshError> {
    let (path, _) = resolve(sftp, path, root).await?;
    let attrs = sftp
        .metadata(&path)
        .await
        .map_err(|error| format!("无法读取文件信息：{error}"))?;
    if !attrs.is_regular() {
        return Err("只能打开普通文件。".into());
    }
    sftp.open(path)
        .await
        .map_err(|error| format!("无法打开文件：{error}").into())
}

/// A whole file for preview, without progress or cancellation (HTML previews, Room artifacts, the Mac host).
pub async fn preview(
    machine: &Machine,
    path: &str,
    root: Option<&str>,
) -> Result<Vec<u8>, SshError> {
    preview_with(machine, path, root, &PreviewControl::default(), &Reporter::none()).await
}

#[cfg(not(happiest_server))]
pub async fn download(
    app: AppHandle,
    machine: &Machine,
    path: &str,
    root: Option<&str>,
) -> Result<bool, SshError> {
    let connection = machine.sftp().await?;
    let remote = open_file(&connection.sftp, path, root).await?;
    let result = download_reader(app, remote, file_name(path)).await;
    drop(connection);
    result
}

#[cfg(not(happiest_server))]
pub(crate) fn file_name(path: &str) -> &str {
    Path::new(path).file_name().and_then(|name| name.to_str())
        .filter(|name| !name.is_empty() && *name != "." && *name != "..")
        .unwrap_or("download")
}

#[cfg(not(happiest_server))]
pub(crate) async fn download_reader(
    app: AppHandle, remote: impl AsyncRead + Unpin, name: &str,
) -> Result<bool, SshError> {
    let Some(local) = download_destination(&app, name).await? else { return Ok(false); };
    save_download_choice(&app, remote, local).await?;
    Ok(true)
}

#[cfg(not(happiest_server))]
pub(crate) async fn download_destination(app: &AppHandle, name: &str) -> Result<Option<tauri_plugin_dialog::FilePath>, SshError> {
    let (send, recv) = oneshot::channel();
    app.dialog().file().set_title("保存远端文件").set_file_name(name).save_file(move |choice| {
        let _ = send.send(choice);
    });
    let Some(local) = recv.await.map_err(|_| "保存对话框已关闭。")? else { return Ok(None); };
    Ok(Some(local))
}

#[cfg(not(happiest_server))]
pub(crate) async fn save_download_choice(
    app: &AppHandle, remote: impl AsyncRead + Unpin, destination: tauri_plugin_dialog::FilePath,
) -> Result<(), SshError> {
    #[cfg(target_os = "android")]
    if matches!(&destination, tauri_plugin_dialog::FilePath::Url(url) if url.scheme() == "content") {
        let io_error = |error: std::io::Error| format!("保存文件失败：{error}");
        // Finish receiving before opening/truncating the provider's selected document.
        let cache = app.path().app_cache_dir().map_err(|error| error.to_string())?;
        tokio::fs::create_dir_all(&cache).await.map_err(io_error)?;
        let staged = tempfile::NamedTempFile::new_in(cache).map_err(io_error)?;
        let mut writer = File::from_std(staged.reopen().map_err(io_error)?);
        let mut remote = remote;
        io::copy(&mut remote, &mut writer).await.map_err(|error| format!("文件下载失败：{error}"))?;
        writer.sync_all().await.map_err(io_error)?;
        drop(writer);
        return export_document(app, staged.path(), destination).await;
    }
    #[cfg(not(target_os = "android"))]
    let _ = app;
    let path = destination.into_path().map_err(|error| format!("无法使用保存位置：{error}"))?;
    save_download(remote, &path).await.map_err(Into::into)
}

#[cfg(target_os = "android")]
pub(crate) async fn export_document(app: &AppHandle, staged: &Path, destination: tauri_plugin_dialog::FilePath) -> Result<(), SshError> {
    use tauri_plugin_fs::FsExt;
    let io_error = |error: std::io::Error| format!("保存文件失败：{error}");
    let mut options = tauri_plugin_fs::OpenOptions::new();
    options.read(false).write(true).truncate(true);
    let mut output = File::from_std(app.fs().open(destination, options).map_err(io_error)?);
    let mut input = File::open(staged).await.map_err(io_error)?;
    io::copy(&mut input, &mut output).await.map_err(io_error)?;
    use tokio::io::AsyncWriteExt;
    output.flush().await.map_err(io_error)?;
    Ok(())
}

#[cfg(not(happiest_server))]
pub async fn open_local_directory(
    app: &AppHandle,
    path: &str,
    root: Option<&str>,
) -> Result<(), SshError> {
    if !cfg!(target_os = "macos") {
        return Err("此设备不支持在 Finder 中打开目录。".into());
    }
    let connection = Machine::local().sftp().await?;
    let (path, _) = resolve(&connection.sftp, path, root).await?;
    let metadata = connection.sftp.metadata(&path).await
        .map_err(|error| format!("无法读取目录：{error}"))?;
    if !metadata.is_dir() {
        return Err("请选择一个文件夹。".into());
    }
    app.opener().open_path(path, Some("Finder"))
        .map_err(|error| format!("无法在 Finder 中打开目录：{error}"))?;
    Ok(())
}

#[cfg(not(happiest_server))]
pub async fn open_external(
    app: &AppHandle,
    machine: &Machine,
    path: &str,
    root: Option<&str>,
) -> Result<(), SshError> {
    let connection = machine.sftp().await?;
    let mut remote = open_file(&connection.sftp, path, root).await?;
    let result = open_external_reader(app, &mut remote, file_name(path)).await;
    drop(connection);
    result
}

#[cfg(not(happiest_server))]
pub(crate) async fn open_external_reader(
    app: &AppHandle, mut remote: impl AsyncRead + Unpin, name: &str,
) -> Result<(), SshError> {
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|error| format!("无法定位应用缓存目录：{error}"))?
        .join("external-files");
    tokio::fs::create_dir_all(&cache)
        .await
        .map_err(|error| format!("无法创建外部打开缓存：{error}"))?;
    let local = cache.join(format!("{}-{name}", uuid::Uuid::new_v4()));
    let mut file = File::create(&local)
        .await
        .map_err(|error| format!("无法创建本地临时文件：{error}"))?;
    io::copy(&mut remote, &mut file)
        .await
        .map_err(|error| format!("文件下载失败：{error}"))?;
    file.sync_all()
        .await
        .map_err(|error| format!("无法写入本地临时文件：{error}"))?;
    drop(file);
    crate::file_open::open_downloaded(app, &local).await?;
    Ok(())
}

#[cfg(not(happiest_server))]
pub(crate) async fn save_download(mut remote: impl AsyncRead + Unpin, local: &Path) -> Result<(), String> {
    let parent = local.parent().ok_or("保存位置无效。")?;
    let temp = tempfile::NamedTempFile::new_in(parent)
        .map_err(|error| format!("无法创建临时文件：{error}"))?;
    let mut writer = File::from_std(
        temp.reopen()
            .map_err(|error| format!("无法打开临时文件：{error}"))?,
    );
    io::copy(&mut remote, &mut writer)
        .await
        .map_err(|error| format!("文件下载失败：{error}"))?;
    writer
        .sync_all()
        .await
        .map_err(|error| format!("无法写入下载文件：{error}"))?;
    drop(writer);
    temp.persist(local)
        .map_err(|error| format!("无法保存下载文件：{error}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn directory_scope_requires_a_path_component_boundary() {
        assert!(within("/work/app", "/work/app"));
        assert!(within("/work/app/data", "/work/app"));
        assert!(within("/work", "/"));
        assert!(!within("/work/app-backup/data", "/work/app"));
    }

    #[test]
    fn directory_pages_are_stable_bounded_and_scoped() {
        let rows = || (0..2500).rev().map(|i| RemoteEntry {
            name: format!("file-{i:04}"), path: format!("/root/file-{i:04}"),
            kind: FileKind::File, size: Some(1), modified_at: None,
        }).collect::<Vec<_>>();
        let page = |rows, cursor| directory_page("/root".into(), Some("/root".into()), rows, cursor).unwrap();
        let first = page(rows(), None);
        assert_eq!(first.entries.len(), 1000);
        let next = first.next.as_deref();
        let mut reversed = rows();
        reversed.reverse();
        let second = page(reversed, next);
        assert_eq!(second.entries[0].name, "file-1000");
        let last = page(rows(), second.next.as_deref());
        assert_eq!(last.entries.len(), 500);
        assert_eq!(last.entries[499].name, "file-2499");
        assert!(!last.partial && last.next.is_none());
        let mut changed = rows();
        changed.pop();
        assert!(directory_page("/root".into(), Some("/root".into()), changed, next).is_err());
        assert!(directory_page("/root".into(), None, rows(), next).is_err());
        assert!(directory_page("/root".into(), Some("/root".into()), rows(), Some("invalid")).is_err());
    }

    #[tokio::test]
    async fn output_scan_reports_only_missing_paths() {
        let folder = tempfile::tempdir().unwrap();
        let present = folder.path().join("图表.png");
        let missing = folder.path().join("deleted.md");
        let nested_under_file = present.join("not-a-directory");
        std::fs::write(&present, b"image").unwrap();
        let paths = [&present, &missing, &nested_under_file, &folder.path().to_owned()]
            .into_iter().map(|path| path.to_str().unwrap().to_owned()).collect();
        assert_eq!(missing_paths(&Machine::local(), paths).await.unwrap(),
            [missing.to_str().unwrap(), nested_under_file.to_str().unwrap()]);
        assert!(missing_paths(&Machine::local(), vec!["relative.md".into()]).await.is_err());
    }

    #[tokio::test]
    #[ignore = "requires a local SFTP server executable"]
    async fn browse_path_resolves_files_and_folders_within_the_root() {
        let workspace = tempfile::tempdir().unwrap();
        let root = workspace.path().join("project");
        let folder = root.join("sub folder");
        std::fs::create_dir_all(&folder).unwrap();
        let file = folder.join("note.md");
        std::fs::write(&file, b"sample").unwrap();
        let root = root.to_str().unwrap();
        let folder = folder.to_str().unwrap();
        let machine = Machine::local();
        let entry = browse_path(&machine, "sub folder", root, Some(root)).await.unwrap();
        assert!(matches!(entry, BrowsePath::Directory(value) if value.entries.len() == 1));
        let entry = browse_path(&machine, "note.md", folder, Some(root)).await.unwrap();
        assert!(matches!(entry, BrowsePath::File(value) if value.name == "note.md" && value.size == Some(6)));
        assert!(browse_path(&machine, "../..", folder, Some(root)).await.is_err());
    }

    #[tokio::test]
    #[ignore = "requires a local or dedicated SSH/SFTP fixture"]
    async fn sftp_project_listing_preview_and_download() {
        use crate::ssh::Login;
        let variable = |key| std::env::var(key).unwrap();
        let root = variable("HAPPIEST_FILES_ROOT");
        let machine = Machine::new(
            "127.0.0.1".to_owned(),
            variable("HAPPIEST_FILES_PORT").parse().unwrap(),
            variable("HAPPIEST_FILES_USER"),
            Login::Key {
                private_key: std::fs::read_to_string(variable("HAPPIEST_FILES_SSH_KEY")).unwrap(),
                passphrase: "".to_owned(),
            },
            Some(variable("HAPPIEST_FILES_FINGERPRINT")),
        )
        .unwrap();

        let snapshot = crate::remote_status::status(&machine).await.unwrap();
        let snapshot = serde_json::to_value(snapshot).unwrap();
        assert!(snapshot["os"].as_str().is_some_and(|os| !os.is_empty()));
        assert!(snapshot["gpus"].is_array());

        let directory = list(&machine, "", Some(&root)).await.unwrap();
        assert!(directory
            .entries
            .iter()
            .any(|entry| entry.name == "reports" && entry.kind == FileKind::Directory));
        let recent = recent(&machine, &root, 1_700_000_000).await.unwrap();
        let report = recent
            .entries
            .iter()
            .find(|entry| entry.name == "report.md")
            .unwrap();
        assert!(recent.entries.iter().all(|entry| entry.name != "old.md"));
        let expected = "# SFTP test\n例：数据产出\n".as_bytes();
        assert_eq!(
            preview(&machine, &report.path, Some(&root)).await.unwrap(),
            expected
        );
        assert!(
            preview(&machine, &format!("{root}/outside-link"), Some(&root))
                .await
                .is_err()
        );

        let connection = machine.sftp().await.unwrap();
        let remote = open_file(&connection.sftp, &report.path, Some(&root))
            .await
            .unwrap();
        let downloads = tempfile::tempdir().unwrap();
        let saved = downloads.path().join("report.md");
        save_download(remote, &saved).await.unwrap();
        assert_eq!(std::fs::read(saved).unwrap(), expected);

        mutations::check_mutations(&connection.sftp, &directory.path).await;
    }
}
