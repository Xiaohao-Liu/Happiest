#[cfg(desktop)]
mod experiments;
mod tailscale;
#[cfg(target_os = "macos")]
mod overleaf;
mod agent_usage;
#[cfg(target_os = "android")]
mod android_back;
mod credentials;
mod very_happy;
#[cfg(target_os = "macos")]
mod dia_browser;
mod forwarding;
#[cfg(target_os = "macos")]
mod html_preview;
mod lan;
mod machine_store;
mod machine_groups;
#[cfg(target_os = "macos")]
pub mod ssh_key_migration;
mod remote_files;
mod file_download;
mod remote_workspace;
mod file_open;
mod remote_status;
mod session_removal;
mod ssh;
mod terminal_clipboard;
mod todos;
mod todos_model;
mod overview_brief;
#[cfg(target_os = "macos")]
mod autopilot;
#[cfg(target_os = "macos")]
mod trackpad;
#[cfg(target_os = "macos")]
mod mac_panels;
#[cfg(target_os = "macos")]
mod menu_bar;
#[cfg(target_os = "macos")]
mod space_keys;
#[cfg(target_os = "macos")]
mod web_preview;
#[cfg(target_os = "macos")]
mod web_preview_design;
#[cfg(target_os = "macos")]
mod web_preview_note;
mod tied_room;
mod windows;

use std::{
    collections::HashMap,
    future::Future,
    path::PathBuf,
    time::{Duration, Instant},
    sync::{Arc, Mutex},
};

use base64::{engine::general_purpose::STANDARD, Engine};
use russh::ChannelMsg;
use serde::Serialize;
use ssh::{Agent, Login, Machine, SessionListing, SshError};
use tauri::{async_runtime as runtime, ipc::Channel, AppHandle, Manager, State, Webview, WindowEvent};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::{mpsc, oneshot};
use zeroize::Zeroizing;

const LOCAL_MACHINE: &str = "local";

#[tauri::command]
fn open_web_link(app: tauri::AppHandle, url: String) -> Result<(), SshError> {
    let url = tauri::Url::parse(&url).map_err(|_| "网址无效。")?;
    if !matches!(url.scheme(), "http" | "https") || url.host().is_none() {
        return Err("仅支持 HTTP 和 HTTPS 链接。".into());
    }
    app.opener()
        .open_url(url.to_string(), None::<&str>)
        .map_err(|error| format!("无法打开浏览器：{error}").into())
}

const FILE_DROP_TTL: Duration = Duration::from_secs(30);
const MAX_FILE_DROP_RECEIPTS: usize = 32;

struct FileDrop {
    paths: Vec<PathBuf>,
    received: Instant,
}

#[derive(Default)]
struct FileDropReceipts {
    entries: HashMap<String, FileDrop>,
}

impl FileDropReceipts {
    fn prune(&mut self, now: Instant) {
        self.entries
            .retain(|_, entry| now.saturating_duration_since(entry.received) <= FILE_DROP_TTL);
    }

    fn record(&mut self, paths: Vec<PathBuf>, now: Instant) -> Option<String> {
        if !(1..=64).contains(&paths.len()) {
            return None;
        }
        self.prune(now);
        if self.entries.len() >= MAX_FILE_DROP_RECEIPTS {
            if let Some(oldest) = self
                .entries
                .iter()
                .min_by_key(|(_, entry)| entry.received)
                .map(|(id, _)| id.clone())
            {
                self.entries.remove(&oldest);
            }
        }
        let id = uuid::Uuid::new_v4().to_string();
        self.entries.insert(id.clone(), FileDrop { paths, received: now });
        Some(id)
    }

    fn take(&mut self, id: &str, now: Instant) -> Option<Vec<PathBuf>> {
        self.prune(now);
        self.entries.remove(id).map(|entry| entry.paths)
    }
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeFileDragPosition {
    x: f64,
    y: f64,
}

#[derive(Clone, serde::Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum NativeFileDragEvent {
    Enter {
        position: NativeFileDragPosition,
        count: usize,
    },
    Over {
        position: NativeFileDragPosition,
    },
    Drop {
        id: String,
        position: NativeFileDragPosition,
        names: Vec<String>,
    },
    Leave,
}

include!("workspace_commands.rs");

#[tauri::command]
async fn remote_preview(
    state: State<'_, AppState>,
    previews: State<'_, remote_files::Previews>,
    machine_id: String,
    path: String,
    root: Option<String>,
    id: Option<String>,
    progress: tauri::ipc::Channel<remote_files::PreviewProgress>,
) -> Result<tauri::ipc::Response, SshError> {
    let (_claim, control) = previews.claim(id);
    let report = remote_files::Reporter::new(Some(progress));
    let bytes = remote_files::preview_with(&state.machine(&machine_id)?, &path, root.as_deref(), &control, &report).await?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
async fn open_local_directory(
    app: tauri::AppHandle,
    path: String,
    root: Option<String>,
) -> Result<(), SshError> {
    remote_files::open_local_directory(&app, &path, root.as_deref()).await
}

#[tauri::command]
async fn remote_open_external(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    machine_id: String,
    path: String,
    root: Option<String>,
) -> Result<(), SshError> {
    remote_files::open_external(&app, &state.machine(&machine_id)?, &path, root.as_deref()).await
}

#[tauri::command]
async fn remote_file_change(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    machine_id: String,
    root: Option<String>,
    change: remote_files::FileChange,
) -> Result<bool, SshError> {
    remote_files::change(app, &state.machine(&machine_id)?, root.as_deref(), change).await
}

#[tauri::command]
async fn add_session_file(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
) -> Result<Option<String>, SshError> {
    let machine = state.machine(&machine_id)?;
    let directory = machine.session_directory(&session_id).await?;
    remote_files::upload_file(app, &machine, Some(&directory), "").await
}

#[tauri::command]
async fn upload_session_file(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
    name: String,
    data: String,
) -> Result<Option<String>, SshError> {
    // Bound clipboard and WebView file data before allocating the decoded buffer.
    const MAX_BYTES: usize = 24 * 1024 * 1024;
    if data.len() > MAX_BYTES.div_ceil(3) * 4 {
        return Err("每个文件不能超过 24 MiB。".into());
    }
    let bytes = STANDARD.decode(data).map_err(|_| "无法读取文件数据。")?;
    let machine = state.machine(&machine_id)?;
    let directory = machine.session_directory(&session_id).await?;
    remote_files::upload_bytes(&app, &machine, &directory, &name, &bytes).await
}

#[tauri::command]
async fn room_drop_files(
    webview: tauri::Webview,
    state: State<'_, AppState>,
    drop_id: String,
) -> Result<Vec<serde_json::Value>, String> {
    if !windows::is_workbench_window(webview.label()) { return Err("Invalid window".into()); }
    let paths = state.file_drop.lock().unwrap().take(&drop_id, Instant::now()).ok_or("Invalid drop")?;
    if paths.len() > 4 { return Err("最多添加 4 个附件。".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        use base64::{engine::general_purpose::STANDARD, Engine};
        use std::io::Read;
        let mut left = 4 * 1024 * 1024;
        paths.into_iter().map(|path| -> Result<_, String> {
            if !path.symlink_metadata().is_ok_and(|m| m.is_file()) { return Err("只支持普通文件。".into()); }
            let mut options = std::fs::OpenOptions::new();
            options.read(true);
            #[cfg(unix)]
            std::os::unix::fs::OpenOptionsExt::custom_flags(&mut options, libc::O_NOFOLLOW | libc::O_NONBLOCK);
            let file = options.open(&path).map_err(|e| e.to_string())?;
            if !file.metadata().is_ok_and(|m| m.is_file()) { return Err("只支持普通文件。".into()); }
            let mut bytes = Vec::new();
            file.take(left + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
            if bytes.len() as u64 > left { return Err("附件合计不能超过 4 MiB。".into()); }
            left -= bytes.len() as u64;
            Ok(serde_json::json!({"name":path.file_name().unwrap().to_string_lossy(), "data":STANDARD.encode(bytes)}))
        }).collect()
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn design_references(
    webview: tauri::Webview,
    state: State<'_, AppState>,
    drop_id: String,
) -> Result<Vec<String>, String> {
    if !windows::is_workbench_window(webview.label()) { return Err("Invalid window".into()); }
    let paths = state.file_drop.lock().unwrap().take(&drop_id, Instant::now()).ok_or("Invalid drop")?;
    if paths.len() > 3 { return Err("Too many references".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::Read;
        const LIMIT: u64 = 20 * 1024 * 1024;
        paths.into_iter().map(|path| {
            let metadata = path.symlink_metadata().map_err(|e| e.to_string())?;
            if !metadata.is_file() || metadata.len() > LIMIT { return Err("Invalid file".into()); }
            let mut bytes = Vec::new();
            std::fs::File::open(path).map_err(|e| e.to_string())?.take(LIMIT + 1)
                .read_to_end(&mut bytes).map_err(|e| e.to_string())?;
            let mime = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") { "png" }
                else if bytes.starts_with(b"\xff\xd8\xff") { "jpeg" }
                else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") { "webp" }
                else { return Err("Unsupported image".into()); };
            if bytes.len() as u64 > LIMIT { return Err("Image too large".into()); }
            Ok(format!("data:image/{mime};base64,{}", STANDARD.encode(bytes)))
        }).collect::<Result<Vec<_>, String>>()
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn drop_session_files(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    machine_id: String,
    session_id: String,
    drop_id: String,
) -> Result<remote_files::FileDropResult, SshError> {
    let paths = state
        .file_drop
        .lock()
        .unwrap()
        .take(&drop_id, Instant::now())
        .ok_or("无法确认拖入的文件，请重新拖入。")?;
    let machine = state.machine(&machine_id)?;
    let directory = machine.session_directory(&session_id).await?;
    remote_files::upload_dropped_files(&app, &machine, &directory, paths).await
}

#[cfg(target_os = "macos")]
#[tauri::command]
fn set_preview_accelerator(app: tauri::AppHandle, accelerator: Option<String>, design: Option<String>) -> Result<(), SshError> {
    let valid = |value: &Option<String>| !value.as_ref().is_some_and(|value| value.len() > 64 || !value.chars().all(|c| c.is_ascii_alphanumeric() || c == '+'));
    if !valid(&accelerator) || !valid(&design) {
        return Err("预览快捷键无效。".into());
    }
    if let Some(menu) = app.menu() {
        for entry in menu.items().map_err(|error| error.to_string())? {
            let Some(submenu) = entry.as_submenu() else { continue };
            for (id, value) in [("refresh-preview", &accelerator), ("preview-design", &design)] {
                if let Some(item) = submenu.get(id).as_ref().and_then(|item| item.as_menuitem()) {
                    item.set_accelerator(value.as_deref()).map_err(|error| error.to_string())?;
                }
            }
        }
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        );
    #[cfg(target_os = "android")]
    let builder = builder.plugin(tauri_plugin_fs::init()).plugin(file_open::plugin());
    #[cfg(target_os = "macos")]
    let builder = builder
        .manage(html_preview::Previews::default())
        .register_asynchronous_uri_scheme_protocol("happiest-preview", html_preview::serve)
        .menu(|app| {
            use tauri::menu::{Menu, MenuItem};

            let menu = Menu::default(app)?;
            for item in menu.items()? {
                if let Some(submenu) = item.as_submenu() {
                    let text = submenu.text()?;
                    if text == "File" {
                        submenu.prepend(&MenuItem::with_id(app, "new-window", "New Window", true, Some("Super+Shift+N"))?)?;
                    } else if text == "View" {
                        submenu.append(&MenuItem::with_id(app, "refresh-preview", "Refresh Preview", true, Some("Super+R"))?)?;
                        submenu.append(&MenuItem::with_id(app, "preview-design", "Web Preview Design Mode", true, Some("Alt+Shift+D"))?)?;
                    }
                }
            }
            Ok(menu)
        })
        .on_menu_event(|app, event| {
            use tauri::{Emitter, EventTarget};

            if event.id() == "refresh-preview" || event.id() == "preview-design" {
                if let Some(window) = app.get_focused_window() {
                    let _ = app.emit_to(EventTarget::webview(window.label()), event.id().as_ref(), ());
                }
            } else if event.id() == "new-window" {
                if let Some(window) = app.get_focused_window().filter(|w| windows::is_workbench_window(w.label())) {
                    let _ = app.emit_to(EventTarget::webview(window.label()), "new-window-request", ());
                } else if let Some(main) = app.get_webview_window("main") {
                    let _ = app.emit_to(EventTarget::webview(main.label()), "new-window-request", ());
                }
            }
        });
    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_barcode_scanner::init());
    #[cfg(target_os = "android")]
    let builder = builder
        .plugin(lan::update_phone::plugin())
        .plugin(android_back::plugin())
        .plugin(credentials::plugin())
        .plugin(terminal_clipboard::plugin());
    let builder = builder.manage(forwarding::Tunnels::default()).manage(todos::Watch::default()).manage(todos_model::Monitor::default())
        .manage(overview_brief::BriefGate::default());
    #[cfg(target_os = "macos")]
    let builder = builder.manage(menu_bar::MenuBar::default()).manage(web_preview::PreviewWindows::default()).manage(web_preview_design::PreviewDesign::default()).manage(web_preview_note::PreviewNotes::default()).manage(space_keys::SpaceKeys::default());
    #[cfg(target_os = "macos")]
    let builder = builder.manage(overleaf::Overleaf::default());

    builder
        .manage(file_download::Downloads::default())
        .manage(remote_files::Previews::default())
        .manage(remote_workspace::Remote::default())
        .manage(lan::LanState::default())
        .manage(tied_room::Scheduler::default())
        .manage(windows::WindowManager::default())
        .setup(|app| {
            let remote = app.state::<remote_workspace::Remote>();
            remote.restore(app.handle());
            #[cfg(target_os = "macos")]
            trackpad::install(app.handle().clone());
            #[cfg(target_os = "macos")]
            web_preview::load_web_preview_windows(app.handle());
            #[cfg(target_os = "macos")]
            if !remote.active() { tauri::async_runtime::spawn(Machine::reap_detached_codex_servers()); }
            #[cfg(target_os = "macos")]
            tauri::async_runtime::spawn_blocking(dia_browser::upgrade);
            if let Ok(directory) = app.path().app_data_dir() {
                let storage = remote.storage(directory.clone());
                let _ = std::fs::create_dir_all(&storage);
                app.state::<windows::WindowManager>().set_storage_dir(&storage);
                if !remote.active() { remote_workspace::load_local(app.handle(), &directory); }
            }
            #[cfg(target_os = "macos")]
            windows::restore_saved_windows(app.handle());
            #[cfg(target_os = "macos")]
            remote.start_services(app.handle());
            if !remote.active() { app.state::<lan::LanState>().restore_phone(app.handle()); }
            #[cfg(desktop)]
            if !remote.active() {
                lan::host::load_workspace(app.handle());
                tauri::async_runtime::spawn(lan::host::restore_host(app.handle().clone()));
            }
            Ok(())
        })
        .manage(AppState::default())
        .on_window_event(|window, event| {
            #[cfg(target_os = "macos")]
            if matches!(event, WindowEvent::Destroyed) {
                web_preview::window_destroyed(window);
            }
            if windows::is_workbench_window(window.label()) {
                match event {
                    WindowEvent::Focused(true) => {
                        window.state::<windows::WindowManager>().note_focus(window.label());
                    }
                    #[cfg(target_os = "macos")]
                    WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
                        let scale = window.scale_factor().unwrap_or(1.0);
                        if let (Ok(pos), Ok(size)) = (window.outer_position(), window.inner_size()) {
                            window.state::<windows::WindowManager>().update_bounds(
                                window.label(),
                                (pos.x as f64 / scale).round() as i32,
                                (pos.y as f64 / scale).round() as i32,
                                (size.width as f64 / scale).round() as u32,
                                (size.height as f64 / scale).round() as u32,
                            );
                        }
                    }
                    WindowEvent::DragDrop(drag) => {
                        use tauri::{Emitter, EventTarget};
                        let payload = match drag {
                            tauri::DragDropEvent::Enter { paths, position } => Some(NativeFileDragEvent::Enter {
                                position: NativeFileDragPosition { x: position.x, y: position.y },
                                count: paths.len(),
                            }),
                            tauri::DragDropEvent::Over { position } => Some(NativeFileDragEvent::Over {
                                position: NativeFileDragPosition { x: position.x, y: position.y },
                            }),
                            tauri::DragDropEvent::Drop { paths, position } => {
                                let names = paths
                                    .iter()
                                    .map(|path| {
                                        path.file_name()
                                            .map(|name| name.to_string_lossy().into_owned())
                                            .unwrap_or_default()
                                    })
                                    .collect();
                                window
                                    .state::<AppState>()
                                    .file_drop
                                    .lock()
                                    .unwrap()
                                    .record(paths.clone(), Instant::now())
                                    .map(|id| NativeFileDragEvent::Drop {
                                        id,
                                        position: NativeFileDragPosition { x: position.x, y: position.y },
                                        names,
                                    })
                            }
                            tauri::DragDropEvent::Leave => Some(NativeFileDragEvent::Leave),
                            _ => None,
                        };
                        if let Some(payload) = payload {
                            let _ = window.app_handle().emit_to(
                                EventTarget::webview(window.label()),
                                "happiest-file-drag",
                                payload,
                            );
                        }
                    }
                    WindowEvent::Destroyed => {
                        let label = window.label();
                        let owner = label.to_owned();
                        let handle = window.app_handle().clone();
                        tauri::async_runtime::spawn(async move {
                            let remote = handle.state::<remote_workspace::Remote>();
                            remote.close_window(&owner).await;
                            remote.close_window(&format!("{owner}/files")).await;
                        });
                        window.state::<todos::Watch>().close_window(label);
                        #[cfg(any(target_os = "macos", mobile))]
                        very_happy::socket::close_window(label);
                        lan::release_bridge_relay(&window.state::<lan::LanState>(), label);
                        tied_room::release(&window.state::<tied_room::Scheduler>(), label);
                        window.state::<AppState>().terminal.lock().unwrap().retain(|_, a| a.window != label);
                        window.state::<AppState>().temporary_terminal.lock().unwrap().retain(|_, a| a.window != label);
                        #[cfg(target_os = "macos")]
                        space_keys::forget(window.app_handle(), label);
                        let remaining = windows::handle_window_destroyed(window.app_handle(), label);
                        #[cfg(target_os = "macos")]
                        menu_bar::closed(window.app_handle(), label, remaining);
                        if remaining == 0 {
                            window.state::<forwarding::Tunnels>().clear();
                        }
                    }
                    _ => {}
                }
            }
        })
        .invoke_handler({
            let dispatch: Box<dyn Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync> = Box::new(tauri::generate_handler![
            remote_workspace::workspace_config,
            remote_workspace::workspace_call,
            remote_workspace::migration::workspace_migration,
            #[cfg(desktop)]
            lan::host::lan_host_offer,
            #[cfg(desktop)]
            lan::host::lan_host_status,
            #[cfg(desktop)]
            lan::host::lan_host_publish,
            #[cfg(desktop)]
            lan::host::lan_host_publish_spaces,
            #[cfg(desktop)]
            lan::host::lan_host_workspace,
            #[cfg(desktop)]
            lan::host::lan_host_stop,
            #[cfg(desktop)]
            lan::host::lan_host_revoke,
            #[cfg(desktop)]
            lan::update_host::lan_host_stage_update,
            #[cfg(target_os = "android")]
            lan::update_phone::lan_android_check,
            #[cfg(target_os = "android")]
            lan::update_phone::lan_android_download,
            #[cfg(target_os = "android")]
            lan::update_phone::lan_android_install,
            #[cfg(target_os = "android")]
            android_back::android_back,
            #[cfg(target_os = "android")]
            android_back::android_system_bars,
            #[cfg(target_os = "android")]
            android_back::android_background_sync,
            #[cfg(target_os = "android")]
            android_back::android_room_notifications,
            #[cfg(target_os = "android")]
            lan::background::lan_background_cache,
            lan::lan_phone_status,
            lan::lan_phone_pair,
            lan::lan_phone_edit,
            lan::lan_phone_forget,
            lan::lan_phone_call,
            #[cfg(desktop)]
            experiments::experiments_action,
            #[cfg(desktop)]
            experiments::experiments_publish,
            todos::todos_action,
            todos::todos_watch,
            todos::todos_unwatch,
            todos::todos_publish,
            todos::todos_phone_cache,
            todos::todos_phone_watch,
            todos_model::todos_models,
            todos_model::todos_associate,
            overview_brief::overview_brief,
            #[cfg(target_os = "macos")]
            autopilot::autopilot_check,
            lan::lan_mac_file_preview,
            lan::room_artifact_preview,
            lan::room_artifact_action,
            lan::terminal::lan_mac_attach,
            #[cfg(target_os = "android")]
            lan::discovery::discover_macs,
            can_remember_credentials,
            local_machine,
            install_missing_agents,
            connect,
            #[cfg(target_os = "macos")]
            ssh_config_aliases,
            #[cfg(target_os = "macos")]
            tailscale::tailscale_status,
            #[cfg(target_os = "macos")]
            tailscale::tailscale_login,
            answer_ssh_challenge,
            verify_ssh_host,
            machine_store_load,
            machine_groups::probe_gateway_machine,
            machine_store_save,
            machine_store_import,
            forget_credential,
            probe_machine,
            list_sessions,
            open_web_link,
            #[cfg(target_os = "macos")]
            dia_browser::dia_browser_status,
            #[cfg(target_os = "macos")]
            dia_browser::dia_design_publish,
            #[cfg(target_os = "macos")]
            dia_browser::dia_design_take,
            #[cfg(target_os = "macos")]
            dia_browser::dia_design_done,
            #[cfg(target_os = "macos")]
            overleaf::overleaf_ui,
            #[cfg(target_os = "macos")]
            dia_browser::dia_browser_install,
            #[cfg(target_os = "macos")]
            dia_browser::dia_browser_uninstall,
            #[cfg(target_os = "macos")]
            dia_browser::dia_browser_revoke,
            #[cfg(target_os = "macos")]
            dia_browser::dia_browser_reveal,
            #[cfg(target_os = "macos")]
            web_preview::web_preview_layout,
            #[cfg(target_os = "macos")]
            web_preview::web_preview_action,
            #[cfg(target_os = "macos")]
            web_preview::web_preview_history,
            #[cfg(target_os = "macos")]
            web_preview_design::web_preview_design,
            #[cfg(target_os = "macos")]
            menu_bar::menu_subscribe,
            #[cfg(target_os = "macos")]
            menu_bar::menu_update,
            #[cfg(target_os = "macos")]
            mac_panels::mac_panel,
            #[cfg(target_os = "macos")]
            mac_panels::mac_form,
            #[cfg(target_os = "macos")]
            space_keys::set_space_preview_keys,
            #[cfg(target_os = "macos")]
            web_preview::open_web_preview_window,
            #[cfg(target_os = "macos")]
            web_preview::list_web_preview_windows,
            #[cfg(target_os = "macos")]
            web_preview::manage_web_preview_window,
            forwarding::list_port_forwards,
            forwarding::start_port_forward,
            forwarding::rename_port_forward,
            forwarding::retry_port_forward,
            forwarding::stop_port_forward,
            session_removals,
            local_session_history,
            resume_local_session,
            resume_exited_session,
            create_session,
            tied_exchange,
            end_session,
            rotation_context,
            archive_workspace,
            git_tools,
            machine_status,
            machine_agent_usage,
            remote_directory,
            remote_browse_path,
            remote_recent,
            remote_missing_paths,
            remote_preview,
            remote_read_text,
            remote_save_text,
            file_download::remote_download,
            file_download::cancel_download,
            remote_files::preview::cancel_preview,
            file_download::reveal_download,
            remote_open_external,
            open_local_directory,
            remote_file_change,
            add_session_file,
            upload_session_file,
            room_drop_files,
            design_references,
            drop_session_files,
            codex_session_models,
            apply_agent_setting,
            session_terminal_state,
            attach,
            set_terminal_parked,
            open_temporary_terminal,
            detach,
            terminal_input,
            terminal_clipboard::terminal_clipboard_write,
            #[cfg(target_os = "macos")]
            set_preview_accelerator,
            #[cfg(any(target_os = "macos", mobile))]
            very_happy::account::vh_account,
            #[cfg(any(target_os = "macos", mobile))]
            very_happy::socket::vh_socket_open,
            #[cfg(any(target_os = "macos", mobile))]
            very_happy::socket::vh_socket_write,
            #[cfg(any(target_os = "macos", mobile))]
            very_happy::socket::vh_socket_close,
            very_happy::vh_bind,
            very_happy::vh_reply,
            very_happy::vh_output,
            terminal_auto_tied,
            terminal_stage_tied,
            tied_room::tied_room_claim,
            tied_room::tied_room_wake,
            lan::tied_publish_room_asks,
            lan::tied_publish_bridges,
            lan::tied_read_bridges,
            lan::tied_claim_bridge_relay,
            terminal_resize,
            terminal_scroll_history,
            windows::window_seed,
            windows::save_window_state,
            windows::ownership_snapshot,
            windows::claim_session,
            windows::release_session,
            windows::focus_owner_window,
            windows::broadcast_shared_sync,
            #[cfg(target_os = "macos")]
            windows::create_workbench_window,
            #[cfg(target_os = "macos")]
            windows::set_new_window_accelerator
            ]);
            move |invoke: tauri::ipc::Invoke<tauri::Wry>| {
                #[cfg(target_os = "macos")]
                if !web_preview::allows_app_command(invoke.message.webview_ref().label(), invoke.message.command()) {
                    invoke.resolver.reject("This preview cannot access Happiest commands.");
                    return true;
                }
                if !remote_workspace::client_command(invoke.message.command())
                    && invoke.message.webview_ref().state::<remote_workspace::Remote>().active() {
                    invoke.resolver.reject("远程工作区不能直接操作本地连接。");
                    return true;
                }
                dispatch(invoke)
            }
        })
        .build({
            let context = tauri::generate_context!();
            #[cfg(target_os = "macos")]
            let context = {
                let mut context = context;
                if let Some(main) = context.config_mut().app.windows.iter_mut().find(|w| w.label == "main") {
                    let pos = windows::traffic_lights();
                    main.traffic_light_position = Some(tauri::utils::config::LogicalPosition { x: pos.x, y: pos.y });
                }
                context
            };
            context
        })
        .expect("Happiest failed to launch")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if matches!(_event, tauri::RunEvent::Exit) { trackpad::remove(); }
            #[cfg(target_os = "macos")]
            if matches!(_event, tauri::RunEvent::ExitRequested { .. }) {
                let windows = _app.webview_windows();
                _app.state::<windows::WindowManager>().save_live_windows(windows.keys().map(String::as_str));
            }
        });
}

#[cfg(test)]
mod file_drop_tests {
    use super::*;

    #[test]
    fn receipts_are_single_use_expire_and_reject_unknown_ids() {
        let mut receipts = FileDropReceipts::default();
        let t0 = Instant::now();

        // Unknown id is rejected.
        assert!(receipts.take("unknown-id", t0).is_none());

        // Empty or oversized drops are not recorded.
        assert!(receipts.record(vec![], t0).is_none());
        let too_many = (0..65).map(|i| PathBuf::from(format!("/tmp/f{i}"))).collect();
        assert!(receipts.record(too_many, t0).is_none());

        // Valid drop produces a token usable exactly once.
        let paths_a = vec![PathBuf::from("/tmp/中文 文件.txt"), PathBuf::from("/tmp/b.png")];
        let paths_b = vec![PathBuf::from("/tmp/c.pdf")];
        let id_a = receipts.record(paths_a.clone(), t0).expect("id_a");
        let id_b = receipts.record(paths_b.clone(), t0).expect("id_b");
        assert_ne!(id_a, id_b);

        // Second drop does not overwrite the first drop's receipt.
        assert_eq!(receipts.take(&id_a, t0 + Duration::from_secs(5)), Some(paths_a));
        // Second consumption of the same token fails.
        assert!(receipts.take(&id_a, t0 + Duration::from_secs(6)).is_none());

        // Expired token (> 30s) is rejected.
        assert!(receipts.take(&id_b, t0 + FILE_DROP_TTL + Duration::from_secs(1)).is_none());
    }
}

#[cfg(test)]
mod terminal_slot_tests {
    use super::*;

    #[test]
    fn parked_terminal_survives_slot_reuse_but_rejects_stale_input_and_takeover() {
        let state = AppState::default();
        let mut active = state.terminal.lock().unwrap();
        let mut receivers = Vec::new();
        for id in ["first", "second"] {
            let (sender, receiver) = mpsc::channel(8);
            receivers.push(receiver);
            let (stop, _) = oneshot::channel();
            insert_desktop_attachment(&mut active, id.into(), Attachment {
                parked: false, window: "main".into(), slot: 1, session_key: Some(id.into()),
                read_only: false, session: None, agent_machine: None, sender, _stop: stop,
            }).unwrap();
            if id == "first" { assert!(change_parking(&mut active, "main", 1, id, id, true)); }
        }
        assert_eq!(active.len(), 2);
        assert!(!change_parking(&mut active, "main", 1, "first", "first", false));
        drop(active);
        assert!(terminal_command(&state, "first", TerminalCommand::Input(vec![1])).is_err());
        let mut active = state.terminal.lock().unwrap();
        active.remove("second");
        assert!(!change_parking(&mut active, "other", 1, "first", "first", false));
        assert!(!change_parking(&mut active, "main", 1, "first", "other", false));
        assert!(change_parking(&mut active, "main", 1, "first", "first", false));
        assert!(matches!(receivers[0].try_recv(), Ok(TerminalCommand::Park(true))));
        assert!(matches!(receivers[0].try_recv(), Ok(TerminalCommand::Park(false))));
    }

    #[cfg(target_os = "macos")]
    #[tokio::test]
    #[ignore = "requires tmux and an isolated TMUX_TMPDIR"]
    async fn parked_tmux_replays_then_drops_a_flood_without_ending_the_session() {
        use tokio::time::{sleep, timeout};
        assert!(std::env::var_os("TMUX_TMPDIR").is_some());
        let machine = Machine::local();
        let id = format!("codex-{}", uuid::Uuid::new_v4());
        let tmux = "tmux -u -L happiest-prototype -f /dev/null";
        let script = r#"stty -echo; echo READY; read a; echo FIRST; sleep .05; echo SECOND; read b; yes 0123456789abcdef | head -n 30000; sleep 30"#;
        machine.capture(format!("{tmux} new-session -d -s {id} '{script}'")).await.unwrap();
        let active = Arc::new(Mutex::new(HashMap::new()));
        let (tx, mut rx) = mpsc::unbounded_channel();
        let events = Channel::new(move |body| {
            let value = body.deserialize::<serde_json::Value>().unwrap();
            let _ = tx.send(value["data"].as_str().map(|s| STANDARD.decode(s).unwrap()));
            Ok(())
        });
        let key = format!("local:{id}");
        start_terminal(active.clone(), "main".into(), "client".into(), 0, Some(key.clone()),
            false, None, None, events, machine.attach(&id, 80, 24, false)).await.unwrap();
        let park = |value| assert!(change_parking(&mut active.lock().unwrap(), "main", 0, "client", &key, value));
        timeout(Duration::from_secs(5), async {
            let mut screen = Vec::new();
            while !String::from_utf8_lossy(&screen).contains("READY") {
                screen.extend(rx.recv().await.unwrap().unwrap());
            }
        }).await.unwrap();
        park(true);
        sleep(Duration::from_millis(100)).await;
        while rx.try_recv().is_ok() {}
        machine.capture(format!("{tmux} send-keys -t '{id}:' Enter")).await.unwrap();
        sleep(Duration::from_millis(300)).await;
        assert!(rx.try_recv().is_err());
        park(false);
        let bytes = timeout(Duration::from_secs(3), rx.recv()).await.unwrap().unwrap().unwrap();
        let replay = String::from_utf8_lossy(&bytes);
        assert!(replay.find("FIRST").unwrap() < replay.find("SECOND").unwrap());
        park(true);
        sleep(Duration::from_millis(100)).await;
        machine.capture(format!("{tmux} send-keys -t '{id}:' Enter")).await.unwrap();
        assert!(timeout(Duration::from_secs(8), rx.recv()).await.unwrap().unwrap().is_none());
        assert!(active.lock().unwrap().is_empty());
        assert!(machine.session_terminal_state(&id).await.unwrap().is_some());
        machine.capture(format!("{tmux} kill-session -t '={id}'")).await.unwrap();
    }

    #[tokio::test]
    async fn retained_space_slot_reaches_open_without_evicting_visible_slot() {
        let active = Arc::new(Mutex::new(HashMap::new()));
        let (sender, _) = mpsc::channel(2);
        let (stop, _stopped) = oneshot::channel();
        active.lock().unwrap().insert("visible".into(), Attachment {
            parked: false,
            window: "main".into(), slot: 0, session_key: Some("local:visible".into()), read_only: false,
            session: None, agent_machine: None, sender, _stop: stop,
        });
        let observed = active.clone();
        let result = start_terminal(active.clone(), "main".into(), "retained".into(), 300,
            Some("local:retained".into()), false, None, None, Channel::new(|_| Ok(())), async move {
                let entries = observed.lock().unwrap();
                assert!(entries.contains_key("visible"));
                assert_eq!(entries["retained"].slot, 300);
                Err::<ssh::Terminal, SshError>("fixture reached terminal open".into())
            }).await;
        assert!(matches!(result, Err(SshError::Message { message }) if message == "fixture reached terminal open"));
        assert!(active.lock().unwrap().contains_key("visible"));
        assert!(!active.lock().unwrap().contains_key("retained"));
    }

    #[test]
    fn terminal_input_and_detach_use_the_attachment_id() {
        let state = AppState::default();
        let mut receivers = Vec::new();
        for (slot, id) in [(0, "upper"), (1, "lower")] {
            let (sender, receiver) = mpsc::channel(2);
            let (stop, _) = oneshot::channel();
            state.terminal.lock().unwrap().insert(id.into(), Attachment {
                parked: false,
                window: "main".into(), slot, session_key: None, read_only: false, session: None, agent_machine: None, sender, _stop: stop,
            });
            receivers.push(receiver);
        }
        terminal_command(&state, "lower", TerminalCommand::Input(b"b".to_vec())).unwrap();
        terminal_command(&state, "upper", TerminalCommand::Input(b"a".to_vec())).unwrap();
        assert!(matches!(receivers[0].try_recv(), Ok(TerminalCommand::Input(bytes)) if bytes == b"a"));
        assert!(matches!(receivers[1].try_recv(), Ok(TerminalCommand::Input(bytes)) if bytes == b"b"));
        clear_attachment(&state.terminal, "upper");
        assert!(terminal_command(&state, "upper", TerminalCommand::Input(vec![0])).is_err());
        assert!(terminal_command(&state, "lower", TerminalCommand::Input(vec![1])).is_ok());
    }

    #[test]
    fn single_desktop_attachment_per_session_evicts_previous_window() {
        let mut attachments = HashMap::new();
        let make = |window: &str, slot: u32, session_key: &str| {
            let (sender, _rx) = mpsc::channel(2);
            let (stop, _stopped) = oneshot::channel();
            Attachment {
                parked: false,
                window: window.into(),
                slot,
                session_key: Some(session_key.into()),
                read_only: false,
                session: None,
                agent_machine: None,
                sender,
                _stop: stop,
            }
        };

        insert_desktop_attachment(&mut attachments, "att-main".into(), make("main", 0, "local:s1")).unwrap();
        insert_desktop_attachment(&mut attachments, "att-other-session".into(), make("workbench-1", 1, "local:s2")).unwrap();
        assert_eq!(attachments.len(), 2);

        // Second window attaching the same session_key evicts main's attachment; never two attachments for local:s1.
        insert_desktop_attachment(&mut attachments, "att-win1".into(), make("workbench-1", 0, "local:s1")).unwrap();
        assert!(!attachments.contains_key("att-main"));
        assert!(attachments.contains_key("att-win1"));
        assert!(attachments.contains_key("att-other-session"));
        let count_s1 = attachments
            .values()
            .filter(|a| a.session_key.as_deref() == Some("local:s1"))
            .count();
        assert_eq!(count_s1, 1);
    }
}
