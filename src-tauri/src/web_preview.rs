use std::{collections::HashMap, ffi::CStr, sync::Mutex};

use objc2::{class, msg_send, runtime::{AnyObject, Bool}};
use serde::{Deserialize, Serialize};
use tauri::{
    LogicalPosition, LogicalSize, Rect,
    webview::{NewWindowResponse, WebviewBuilder, WebviewWindowBuilder},
    AppHandle, Emitter, EventTarget, Manager, Url, Webview, WebviewUrl, Window,
};

use crate::{html_preview::{FilePage, Previews}, ssh::SshError, windows::is_workbench_window, AppState};

const WINDOW_PREFIX: &str = "web-preview-window-";
const CONTENT_PREFIX: &str = "web-preview-content-";

#[derive(Default)]
pub struct PreviewWindows(Mutex<HashMap<String, PreviewWindow>>);

// Tauri excludes windows with child WebViews from webview_windows(), even when the
// children are hidden. Both the workbench and the floating preview can have children.
pub(crate) fn focused_workbench(app: &AppHandle) -> Option<Window> {
    app.get_focused_window().filter(|window| is_workbench_window(window.label()))
        .or_else(|| app.state::<crate::windows::WindowManager>().focused_workbench(&app.windows()))
}

pub(super) fn preview_source(app: &AppHandle, label: &str) -> Option<String> {
    floating_preview(app, label)?.source?["session"].as_str().map(str::to_owned)
}

fn floating_preview(app: &AppHandle, label: &str) -> Option<PreviewWindow> {
    app.state::<PreviewWindows>().0.lock().unwrap().get(label).cloned()
}

#[tauri::command]
pub fn list_web_preview_windows(app: AppHandle, webview: Webview) -> Result<Vec<PreviewWindow>, SshError> {
    if !is_workbench_window(webview.label()) { return Err("网页预览操作无效。".into()); }
    Ok(window_list(&app))
}

fn window_list(app: &AppHandle) -> Vec<PreviewWindow> {
    let mut windows: Vec<_> = app.state::<PreviewWindows>().0.lock().unwrap().values().cloned().collect();
    windows.sort_by(|a, b| a.label.cmp(&b.label));
    windows
}

pub(crate) fn switch_workspace(app: &AppHandle) {
    for (label, view) in app.webviews() {
        if is_preview_child(&label) { let _ = view.close(); }
    }
    for (label, window) in app.windows() {
        if is_floating_preview(&label) { let _ = window.destroy(); }
        if is_workbench_window(&label) {
            crate::web_preview_design::forget_workbench(app, &label);
            app.state::<Previews>().close_window(&label);
        }
    }
    app.state::<PreviewWindows>().0.lock().unwrap().clear();
    load_web_preview_windows(app);
}

pub fn load_web_preview_windows(app: &AppHandle) {
    let Ok(directory) = app.path().app_data_dir() else { return };
    let directory = app.state::<crate::remote_workspace::Remote>().storage(directory);
    let Ok(data) = std::fs::read(directory.join("web-preview-windows.json")) else { return };
    let Ok(entries) = serde_json::from_slice::<Vec<PreviewWindow>>(&data) else { return };
    let windows = app.state::<PreviewWindows>();
    let mut windows = windows.0.lock().unwrap();
    windows.extend(entries.into_iter().take(40).filter_map(|mut entry| {
        if !entry.label.starts_with(WINDOW_PREFIX) || validated(app, &entry.url).is_err() { return None; }
        entry.minimized = true;
        Some((entry.label.clone(), entry))
    }));
}

fn save_window_list(app: &AppHandle) {
    let Ok(directory) = app.path().app_data_dir() else { return };
    let directory = app.state::<crate::remote_workspace::Remote>().storage(directory);
    if std::fs::create_dir_all(&directory).is_err() { return; }
    let Ok(mut file) = tempfile::NamedTempFile::new_in(&directory) else { return };
    let windows = app.state::<PreviewWindows>();
    let windows = windows.0.lock().unwrap();
    let mut entries: Vec<_> = windows.values().collect();
    entries.sort_by(|a, b| a.label.cmp(&b.label));
    if serde_json::to_writer(&mut file, &entries).is_ok() {
        let _ = file.persist(directory.join("web-preview-windows.json"));
    }
}

fn forget_window(app: &AppHandle, label: &str) {
    app.state::<PreviewWindows>().0.lock().unwrap().remove(label);
    save_window_list(app);
    emit_workbenches(app, "web-preview-windows", window_list(app));
}

fn emit_workbenches<T: Serialize + Clone>(app: &AppHandle, event: &str, payload: T) {
    for label in app.windows().keys().filter(|label| is_workbench_window(label)) {
        let _ = app.emit_to(EventTarget::webview(label), event, payload.clone());
    }
}

fn update_window(app: &AppHandle, label: &str, url: Option<&Url>, minimized: Option<bool>) {
    {
        let windows = app.state::<PreviewWindows>();
        let mut windows = windows.0.lock().unwrap();
        let Some(window) = windows.get_mut(label) else { return };
        if let Some(url) = url { window.url = url.to_string(); }
        if let Some(minimized) = minimized { window.minimized = minimized; }
    }
    save_window_list(app);
    emit_workbenches(app, "web-preview-windows", window_list(app));
}

pub(crate) fn workbench_unavailable() -> SshError {
    "请先打开一个 Happiest 工作台。".into()
}

pub(crate) fn is_preview_child(label: &str) -> bool {
    label.starts_with(CONTENT_PREFIX) || crate::web_preview_note::is_editor(label)
}

pub(crate) fn is_floating_preview(label: &str) -> bool {
    label.starts_with(WINDOW_PREFIX)
}

pub fn allows_app_command(label: &str, command: &str) -> bool {
    if crate::web_preview_note::is_editor(label) { return command == "web_preview_design"; }
    if label.starts_with(CONTENT_PREFIX) {
        return false;
    }
    !label.starts_with(WINDOW_PREFIX)
        || matches!(command, "web_preview_layout" | "web_preview_history" | "web_preview_action" | "web_preview_design" | "open_web_preview_window" | "terminal_clipboard_write")
}

fn permitted(app: &AppHandle, url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        && url.host_str().is_some_and(|host| {
            !matches!(host.trim_end_matches('.'), "tauri.localhost" | "ipc.localhost" | "asset.localhost")
        })
        && url.username().is_empty()
        && url.password().is_none()
        && !app.config().build.dev_url.as_ref().is_some_and(|dev| dev.origin() == url.origin())
}

fn same_document(first: &Url, second: &Url) -> bool {
    first.scheme() == second.scheme() && first.host_str() == second.host_str()
        && first.port() == second.port() && first.path() == second.path() && first.query() == second.query()
        && second.username().is_empty() && second.password().is_none()
}

fn validated(app: &AppHandle, url: &str) -> Result<Url, SshError> {
    let url = Url::parse(url).map_err(|_| "网址无效。")?;
    (permitted(app, &url) || FilePage::parse(&url).is_some()).then_some(url).ok_or_else(|| "此网址无法在应用内预览。".into())
}

pub(crate) fn content_label(caller: &str, id: &str) -> Result<String, SshError> {
    let id = uuid::Uuid::parse_str(id).map_err(|_| "预览标识无效。")?;
    if !is_workbench_window(caller) && !caller.starts_with(WINDOW_PREFIX) {
        return Err("此窗口无法打开预览。".into());
    }
    Ok(format!("{CONTENT_PREFIX}{caller}-{id}"))
}

#[derive(Deserialize)]
pub struct PreviewBounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl PreviewBounds {
    pub(super) fn logical(self) -> Result<(LogicalPosition<f64>, LogicalSize<f64>), SshError> {
        if ![self.x, self.y, self.width, self.height].into_iter().all(|n| n.is_finite() && (0.0..=32_768.0).contains(&n))
            || self.width < 1.0 || self.height < 1.0
        {
            return Err("预览尺寸无效。".into());
        }
        Ok((LogicalPosition::new(self.x, self.y), LogicalSize::new(self.width, self.height)))
    }
}

pub(super) fn preview_error(error: tauri::Error) -> SshError {
    format!("网页预览操作失败：{error}").into()
}

// These views belong to AppKit and are only accessed in Tauri's main-thread callback.
fn round_surface(view: &AnyObject, radius: f64) {
    unsafe {
        let _: () = msg_send![view, setWantsLayer: Bool::YES];
        let layer: *mut AnyObject = msg_send![view, layer];
        if let Some(layer) = layer.as_ref() {
            let _: () = msg_send![layer, setCornerRadius: radius];
            let _: () = msg_send![layer, setMasksToBounds: Bool::YES];
        }
    }
}

pub(super) fn round_preview_note(view: &Webview) -> Result<(), SshError> {
    view.with_webview(|platform| {
        let view: &AnyObject = unsafe { &*platform.inner().cast() };
        round_surface(view, 9.0);
    }).map_err(preview_error)
}

fn emit_page_title(view: &Webview, chrome: String, id: String, url: String, display_url: String) {
    let app = view.app_handle().clone();
    let _ = view.with_webview(move |platform| {
        // Read the title from WKWebView itself, with no script or page IPC.
        let native: &AnyObject = unsafe { &*platform.inner().cast() };
        let title = unsafe {
            let address: *mut AnyObject = msg_send![native, URL];
            let absolute: *mut AnyObject = msg_send![address, absoluteString];
            let address: *const std::ffi::c_char = msg_send![absolute, UTF8String];
            if address.is_null() || CStr::from_ptr(address).to_bytes() != url.as_bytes() { return; }
            let value: *mut AnyObject = msg_send![native, title];
            let bytes: *const std::ffi::c_char = msg_send![value, UTF8String];
            if bytes.is_null() { return; }
            CStr::from_ptr(bytes).to_string_lossy().trim().chars().take(256).collect::<String>()
        };
        if title.is_empty() { return; }
        if chrome.starts_with(WINDOW_PREFIX) {
            if let Some(window) = floating_preview(&app, &chrome) {
                emit_workbenches(&app, "web-preview-title-changed",
                    serde_json::json!({"source":window.source,"url":display_url,"title":title}));
            }
        } else {
            let _ = app.emit_to(EventTarget::webview(&chrome), "web-preview-title", (id, display_url, title));
        }
    });
}

#[tauri::command]
pub async fn web_preview_layout(
    app: AppHandle,
    webview: Webview,
    id: String,
    url: String,
    bounds: Option<PreviewBounds>,
) -> Result<(), SshError> {
    let label = content_label(webview.label(), &id)?;
    let existing = app.get_webview(&label);
    let Some(bounds) = bounds else {
        let chrome = webview.clone();
        let handle = app.clone();
        let (send, result) = tokio::sync::oneshot::channel();
        app.run_on_main_thread(move || {
            let restore_focus = existing.as_ref().is_some_and(crate::space_keys::child_has_focus)
                || crate::web_preview_note::has_focus(&handle, chrome.label(), &id);
            crate::web_preview_note::hide(&handle, chrome.label(), &id, false);
            let hidden = existing.map_or(Ok(()), |view| view.hide().map_err(preview_error));
            if hidden.is_ok() && restore_focus { let _ = chrome.set_focus(); }
            let _ = send.send(hidden);
        }).map_err(preview_error)?;
        return result.await.map_err(|_| SshError::from("网页预览操作失败。"))?;
    };
    let (position, size) = bounds.logical()?;
    if let Some(view) = existing {
        view.set_bounds(Rect { position: position.into(), size: size.into() }).map_err(preview_error)?;
        return view.show().map_err(preview_error);
    }

    let address = validated(&app, &url)?;
    let file_url = if let Some(file) = FilePage::parse(&address) {
        let state = app.state::<AppState>();
        Some(app.state::<Previews>().open(&state, Some(&app), &label, file).await?)
    } else {
        None
    };
    let view_url = file_url.as_ref().unwrap_or(&address).clone();
    let navigation_app = app.clone();
    let popup_app = app.clone();
    let chrome_label = webview.label().to_owned();
    let allowed_file_url = file_url.clone();
    let popup_content = label.clone();
    let builder = WebviewBuilder::new(label.clone(), WebviewUrl::External(view_url));
    // A named WebKit store keeps site sign-ins independent of the workbench.
    // Older systems lack named stores. Local file previews also use an ephemeral store.
    let builder = if file_url.is_none() && objc2::available!(macos = 14.0) {
        builder.data_store_identifier(*b"HappiestPreview1")
    } else {
        builder.incognito(true)
    };
    let builder = builder
        .devtools(false)
        .disable_drag_drop_handler()
        .on_navigation(move |url| {
            permitted(&navigation_app, url) || allowed_file_url.as_ref().is_some_and(|file| same_document(file, url))
        })
        .on_new_window(move |url, _| {
            // Keep target=_blank inside the preview. The page never creates app windows.
            if permitted(&popup_app, &url) {
                if let Some(view) = popup_app.get_webview(&popup_content) {
                    let _ = view.navigate(url);
                }
            }
            NewWindowResponse::Deny
        })
        .on_page_load(move |view, page| {
            let url = page.url();
            let display = if file_url.as_ref().is_some_and(|file| same_document(file, url)) { &address } else { url };
            let _ = view.emit_to(EventTarget::webview(&chrome_label), "web-preview-page", (&id, display.as_str()));
            if matches!(page.event(), tauri::webview::PageLoadEvent::Finished) {
                if chrome_label.starts_with(WINDOW_PREFIX) {
                    if let Some(window) = floating_preview(view.app_handle(), &chrome_label) {
                        if window.url != display.as_str() {
                            emit_workbenches(view.app_handle(), "web-preview-address-changed",
                                serde_json::json!({"source":window.source,"url":display}));
                        }
                    }
                    update_window(view.app_handle(), &chrome_label, Some(display), None);
                }
                let (view, chrome, id, address, display) =
                    (view, chrome_label.clone(), id.clone(), url.to_string(), display.to_string());
                tauri::async_runtime::spawn(async move {
                    // WKWebView may publish its title just after the load callback.
                    tokio::time::sleep(std::time::Duration::from_millis(100)).await;
                    emit_page_title(&view, chrome, id, address, display);
                });
            }
        });

    let view = match webview.window().add_child(builder, position, size) {
        Ok(view) => view,
        Err(error) => {
            app.state::<Previews>().close(&label);
            return Err(preview_error(error));
        }
    };
    view.with_webview(|platform| {
        // The platform handle is a live WKWebView on the main thread.
        let view: &AnyObject = unsafe { &*platform.inner().cast() };
        unsafe {
            let _: () = msg_send![view, setAllowsMagnification: Bool::YES];
        }
        round_surface(view, 10.0);
    }).map_err(preview_error)?;
    Ok(())
}

#[tauri::command]
pub async fn open_web_preview_window(
    app: AppHandle, webview: Webview, url: String, id: Option<String>, language: Option<String>,
    source: Option<serde_json::Value>, draft_key: Option<String>,
) -> Result<PreviewWindow, SshError> {
    if !is_workbench_window(webview.label()) && floating_preview(&app, webview.label()).is_none() {
        return Err("网页预览操作无效。".into());
    }
    if source.as_ref().is_some_and(|source| !source.is_object() || source.to_string().len() > 24_576) {
        return Err("网页预览来源无效。".into());
    }
    let url = if let Some(id) = id {
        current_url(&app, &webview, &id, &url)?
    } else {
        validated(&app, &url)?
    };
    let mut location = Url::parse("http://localhost/index.html").expect("static preview route");
    location.query_pairs_mut().append_pair("web-preview", url.as_str())
        .append_pair("preview-language", if language.as_deref() == Some("en") { "en" } else { "zh-CN" });
    let label = format!("{WINDOW_PREFIX}{}", uuid::Uuid::new_v4());
    let draft_key = draft_key.filter(|key| !key.is_empty() && key.len() <= 128).unwrap_or_else(|| label.clone());
    location.query_pairs_mut().append_pair("preview-draft", &draft_key);
    let route = format!("index.html?{}", location.query().unwrap_or_default());
    let previews = app.state::<PreviewWindows>();
    let entry = PreviewWindow { label: label.clone(), url: url.to_string(), source, draft_key: Some(draft_key), minimized: false };
    let window = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(route.into()))
        .disable_drag_drop_handler()
        .title("Happiest")
        .decorations(false)
        .visible(false)
        .inner_size(900.0, 650.0)
        .min_inner_size(360.0, 240.0)
        .build().map_err(preview_error)?;
    window.with_webview(|platform| {
        // Round the full content view, including Happiest's local toolbar.
        let native_window: &AnyObject = unsafe { &*platform.ns_window().cast() };
        unsafe {
            let clear: *mut AnyObject = msg_send![class!(NSColor), clearColor];
            let _: () = msg_send![native_window, setOpaque: Bool::NO];
            let _: () = msg_send![native_window, setBackgroundColor: clear];
            let content: *mut AnyObject = msg_send![native_window, contentView];
            if let Some(content) = content.as_ref() {
                round_surface(content, 14.0);
            }
        }
    }).map_err(preview_error)?;
    previews.0.lock().unwrap().insert(label, entry.clone());
    window.show().map_err(preview_error)?;
    window.set_focus().map_err(preview_error)?;
    save_window_list(&app);
    emit_workbenches(&app, "web-preview-windows", window_list(&app));
    Ok(entry)
}

#[derive(Clone, Deserialize, Serialize)]
pub struct PreviewWindow {
    label: String,
    #[serde(rename = "draftKey", default)]
    draft_key: Option<String>,
    url: String,
    source: Option<serde_json::Value>,
    minimized: bool,
}

pub fn window_destroyed(window: &tauri::Window) {
    crate::web_preview_design::forget_workbench(window.app_handle(), window.label());
    crate::web_preview_note::forget_owner(window.app_handle(), window.label());
    window.state::<Previews>().close_window(window.label());
    if window.label().starts_with(WINDOW_PREFIX) {
        window.state::<PreviewWindows>().0.lock().unwrap().remove(window.label());
        emit_workbenches(window.app_handle(), "web-preview-windows", window_list(window.app_handle()));
    }
}

fn pin_window(webview: &Webview, pinned: bool) -> Result<(), SshError> {
    webview.with_webview(move |platform| {
        let window: &AnyObject = unsafe { &*platform.ns_window().cast() };
        unsafe {
            let _: () = msg_send![window, setHidesOnDeactivate: Bool::new(pinned)];
            let _: () = msg_send![window, setLevel: if pinned { 3isize } else { 0isize }];
        }
    }).map_err(preview_error)
}

#[tauri::command]
pub async fn manage_web_preview_window(
    app: AppHandle, webview: Webview, label: String, action: String,
) -> Result<bool, SshError> {
    if !is_workbench_window(webview.label()) || !label.starts_with(WINDOW_PREFIX) {
        return Err("网页预览操作无效。".into());
    }
    let Some(window) = app.get_window(&label) else {
        forget_window(&app, &label);
        return Ok(false);
    };
    match action.as_str() {
        "restore" => {
            if window.is_minimized().map_err(preview_error)? { window.unminimize().map_err(preview_error)?; }
            window.show().map_err(preview_error)?;
            window.set_focus().map_err(preview_error)?;
            update_window(&app, &label, None, Some(false));
        }
        "close" => {
            window.close().map_err(preview_error)?;
            forget_window(&app, &label);
        }
        _ => return Err("网页预览操作无效。".into()),
    }
    Ok(true)
}

fn current_url(app: &AppHandle, caller: &Webview, id: &str, fallback: &str) -> Result<Url, SshError> {
    let label = content_label(caller.label(), id)?;
    if let Some(url) = app.get_webview(&label).and_then(|view| view.url().ok()).filter(|url| permitted(app, url)) {
        return Ok(url);
    }
    validated(app, fallback)
}

#[tauri::command]
pub async fn web_preview_history(
    app: AppHandle, webview: Webview, id: String, direction: Option<String>,
) -> Result<(bool, bool), SshError> {
    let label = content_label(webview.label(), &id)?;
    let view = app.get_webview(&label).ok_or("网页尚未就绪。")?;
    let (send, result) = tokio::sync::oneshot::channel();
    view.with_webview(move |platform| {
        // These selectors operate on this preview's own WKBackForwardList on the main thread.
        let native: &AnyObject = unsafe { &*platform.inner().cast() };
        unsafe {
            let back: Bool = msg_send![native, canGoBack];
            let forward: Bool = msg_send![native, canGoForward];
            match direction.as_deref() {
                Some("back") if back.as_bool() => { let _: *mut AnyObject = msg_send![native, goBack]; }
                Some("forward") if forward.as_bool() => { let _: *mut AnyObject = msg_send![native, goForward]; }
                _ => {}
            }
            let _ = send.send((back.as_bool(), forward.as_bool()));
        }
    }).map_err(preview_error)?;
    result.await.map_err(|_| "无法读取浏览历史。".into())
}

#[tauri::command]
pub async fn web_preview_action(
    app: AppHandle, webview: Webview, id: String, action: String, url: Option<String>, source_session: Option<String>,
) -> Result<(), SshError> {
    let label = content_label(webview.label(), &id)?;
    let view = app.get_webview(&label);
    match action.as_str() {
        "dispose" => {
            crate::web_preview_note::hide(&app, webview.label(), &id, true);
            app.state::<Previews>().close(&label);
            view.map_or(Ok(()), |view| view.close().map_err(preview_error))
        }
        "navigate" => {
            let address = Url::parse(url.as_deref().unwrap_or_default()).map_err(|_| "网址无效。")?;
            if !permitted(&app, &address) { return Err("请使用有效的 HTTP 或 HTTPS 网址。".into()); }
            view.ok_or("网页尚未就绪。")?.navigate(address).map_err(preview_error)
        }
        "refresh" => view.ok_or("网页尚未就绪。")?.reload().map_err(preview_error),
        "download" => {
            let address = current_url(&app, &webview, &id, url.as_deref().unwrap_or_default())?;
            let file = FilePage::parse(&address).ok_or("只能下载 HTML 文件。")?;
            file.download(app).await
        }
        "dia" => {
            let address = current_url(&app, &webview, &id, url.as_deref().unwrap_or_default())?;
            if !permitted(&app, &address) { return Err("只能在 Dia 中打开 HTTP 或 HTTPS 网页。".into()); }
            let result = tokio::process::Command::new("/usr/bin/open").args(["-a", "Dia", address.as_str()])
                .output().await.map_err(|e| e.to_string())?;
            if !result.status.success() { return Err("无法打开 Dia，请确认已安装 Dia 浏览器。".into()); }
            if let Some(key) = source_session.or_else(|| preview_source(&app, webview.label())) {
                let page = format!("{}{}", address.origin().ascii_serialization(), address.path());
                let _ = crate::dia_browser::remember_page(&page, &key);
            }
            Ok(())
        }
        "browser" => {
            let address = current_url(&app, &webview, &id, url.as_deref().unwrap_or_default())?;
            if let Some(file) = FilePage::parse(&address) {
                file.open_external(&app).await
            } else {
                crate::open_web_link(app, address.to_string())
            }
        }
        "dock" if webview.label().starts_with(WINDOW_PREFIX) => {
            let url = current_url(&app, &webview, &id, url.as_deref().unwrap_or_default())?;
            let preview = floating_preview(&app, webview.label());
            let draft_key = preview.as_ref().and_then(|window| window.draft_key.as_deref()).unwrap_or(webview.label());
            let source = preview.as_ref().and_then(|window| window.source.as_ref());
            if let Some(target) = focused_workbench(&app) {
                target.show().map_err(preview_error)?;
                target.set_focus().map_err(preview_error)?;
                target.emit_to(EventTarget::webview(target.label()), "web-preview-docked",
                    serde_json::json!({"url":url,"source":source,"draftKey":draft_key})).map_err(preview_error)?;
            } else {
                let mut location = Url::parse("http://localhost/index.html").expect("static workbench route");
                location.query_pairs_mut().append_pair("dock-web-preview", url.as_str()).append_pair("preview-draft", draft_key);
                if let Some(source) = source {
                    location.query_pairs_mut().append_pair("dock-web-source", &source.to_string());
                }
                let route = format!("index.html?{}", location.query().unwrap_or_default());
                crate::windows::open_workbench_window(&app, webview.label(), None, None, &route)?;
            }
            webview.window().close().map_err(preview_error)?;
            forget_window(&app, webview.label());
            Ok(())
        }
        "pin" | "unpin" if webview.label().starts_with(WINDOW_PREFIX) => pin_window(&webview, action == "pin"),
        "minimize" if webview.label().starts_with(WINDOW_PREFIX) => {
            let url = current_url(&app, &webview, &id, url.as_deref().unwrap_or_default())?;
            let window = webview.window();
            window.hide().map_err(preview_error)?;
            update_window(&app, window.label(), Some(&url), Some(true));
            Ok(())
        }
        "close" if webview.label().starts_with(WINDOW_PREFIX) => {
            webview.window().close().map_err(preview_error)?;
            forget_window(&app, webview.label());
            Ok(())
        }
        _ => Err("网页预览操作无效。".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::{allows_app_command, content_label};

    #[test]
    fn web_preview_can_open_in_each_workbench() {
        let id = "7ba0e510-b6bf-4dde-b1c8-be88784b22e9";
        assert_eq!(content_label("main", id).unwrap(), format!("web-preview-content-main-{id}"));
        assert_eq!(content_label("workbench-a", id).unwrap(), format!("web-preview-content-workbench-a-{id}"));
        assert!(content_label("web-preview-content-main-id", id).is_err());
    }

    #[test]
    fn isolates_preview_content_from_app_commands() {
        assert!(!allows_app_command("web-preview-content-main-id", "list_sessions"));
        assert!(!allows_app_command("web-preview-content-main-id", "web_preview_design"));
        assert!(!allows_app_command("web-preview-window-id", "list_sessions"));
        assert!(!allows_app_command("web-preview-window-id", "manage_web_preview_window"));
        assert!(allows_app_command("web-preview-window-id", "web_preview_layout"));
        assert!(allows_app_command("web-preview-window-id", "terminal_clipboard_write"));
        assert!(!allows_app_command("web-preview-content-main-id", "terminal_clipboard_write"));
        assert!(!allows_app_command("web-preview-note-id", "terminal_clipboard_write"));
        assert!(allows_app_command("web-preview-note-id", "web_preview_design"));
        assert!(!allows_app_command("web-preview-note-id", "list_sessions"));
        assert!(allows_app_command("main", "list_sessions"));
    }
}
