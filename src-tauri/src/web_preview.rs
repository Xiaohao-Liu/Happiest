use objc2::{class, msg_send, runtime::{AnyObject, Bool}};
use serde::{Deserialize, Serialize};
use tauri::{
    LogicalPosition, LogicalSize, Rect,
    webview::{NewWindowResponse, WebviewBuilder, WebviewWindowBuilder},
    AppHandle, Emitter, EventTarget, Manager, Url, Webview, WebviewUrl,
};

use crate::{ssh::SshError, web_preview_element::{self, ElementCapture}};

const WINDOW_PREFIX: &str = "web-preview-window-";
const CONTENT_PREFIX: &str = "web-preview-content-";

pub fn allows_app_command(label: &str, command: &str) -> bool {
    if label.starts_with(CONTENT_PREFIX) {
        return false;
    }
    !label.starts_with(WINDOW_PREFIX)
        || matches!(command, "web_preview_layout" | "web_preview_action" | "web_preview_picker" | "open_web_preview_window")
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

fn validated(app: &AppHandle, url: &str) -> Result<Url, SshError> {
    let url = Url::parse(url).map_err(|_| "网址无效。")?;
    permitted(app, &url).then_some(url).ok_or_else(|| "此网址无法在应用内预览。".into())
}

fn content_label(caller: &Webview, id: &str) -> Result<String, SshError> {
    let id = uuid::Uuid::parse_str(id).map_err(|_| "预览标识无效。")?;
    if caller.label() != "main" && !caller.label().starts_with(WINDOW_PREFIX) {
        return Err("此窗口无法打开预览。".into());
    }
    Ok(format!("{CONTENT_PREFIX}{}-{id}", caller.label()))
}

#[derive(Deserialize)]
pub struct PreviewBounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl PreviewBounds {
    fn logical(self) -> Result<(LogicalPosition<f64>, LogicalSize<f64>), SshError> {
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

#[tauri::command]
pub async fn web_preview_layout(
    app: AppHandle,
    webview: Webview,
    id: String,
    url: String,
    bounds: Option<PreviewBounds>,
) -> Result<(), SshError> {
    let label = content_label(&webview, &id)?;
    let existing = app.get_webview(&label);
    let Some(bounds) = bounds else {
        return existing.map_or(Ok(()), |view| view.hide().map_err(preview_error));
    };
    let (position, size) = bounds.logical()?;
    if let Some(view) = existing {
        view.set_bounds(Rect { position: position.into(), size: size.into() }).map_err(preview_error)?;
        return view.show().map_err(preview_error);
    }

    let url = validated(&app, &url)?;
    let navigation_app = app.clone();
    let popup_app = app.clone();
    let chrome_label = webview.label().to_owned();
    let builder = WebviewBuilder::new(label.clone(), WebviewUrl::External(url))
        .incognito(true)
        .devtools(false)
        .disable_drag_drop_handler()
        .on_navigation(move |url| permitted(&navigation_app, url))
        .on_new_window(move |url, _| {
            // Keep target=_blank inside the preview. The page never creates app windows.
            if permitted(&popup_app, &url) {
                if let Some(view) = popup_app.get_webview(&label) {
                    let _ = view.navigate(url);
                }
            }
            NewWindowResponse::Deny
        })
        .on_page_load(move |view, page| {
            let _ = view.emit_to(EventTarget::webview(&chrome_label), "web-preview-page",
                (&id, page.url().as_str()));
            if chrome_label.starts_with(WINDOW_PREFIX) && matches!(page.event(), tauri::webview::PageLoadEvent::Finished) {
                let _ = emit_window_event(view.app_handle(), "navigated", &chrome_label, Some(page.url()));
            }
        });

    let view = webview.window().add_child(builder, position, size).map_err(preview_error)?;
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
) -> Result<PreviewWindow, SshError> {
    let url = if let Some(id) = id {
        current_url(&app, &webview, &id, &url)?
    } else {
        validated(&app, &url)?
    };
    let mut location = Url::parse("http://localhost/index.html").expect("static preview route");
    location.query_pairs_mut().append_pair("web-preview", url.as_str())
        .append_pair("preview-language", if language.as_deref() == Some("en") { "en" } else { "zh-CN" });
    let route = format!("index.html?{}", location.query().unwrap_or_default());
    let label = format!("{WINDOW_PREFIX}{}", uuid::Uuid::new_v4());
    let window = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(route.into()))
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
    window.show().map_err(preview_error)?;
    window.set_focus().map_err(preview_error)?;
    Ok(PreviewWindow { label, url: url.to_string() })
}

#[derive(Serialize)]
pub struct PreviewWindow {
    label: String,
    url: String,
}

fn emit_window_event(app: &AppHandle, kind: &str, label: &str, url: Option<&Url>) -> tauri::Result<()> {
    app.emit_to(EventTarget::webview("main"), "web-preview-window",
        serde_json::json!({ "kind": kind, "label": label, "url": url.map(Url::as_str) }))
}

pub fn window_destroyed(window: &tauri::Window) {
    if window.label().starts_with(WINDOW_PREFIX) {
        let _ = emit_window_event(window.app_handle(), "closed", window.label(), None);
    }
}

fn pin_window(app: &AppHandle, webview: &Webview, pinned: bool) -> Result<(), SshError> {
    let main = app.get_window("main").ok_or("主窗口已关闭。")?;
    webview.with_webview(move |platform| {
        if let Ok(main) = main.ns_window() {
            // NSWindowOrderingMode::NSWindowAbove is 1.
            // AppKit orders the preview within its parent window's group.
            let main: &AnyObject = unsafe { &*main.cast() };
            let child: *mut AnyObject = platform.ns_window().cast();
            unsafe {
                if pinned {
                    let _: () = msg_send![main, addChildWindow: child, ordered: 1isize];
                } else {
                    let _: () = msg_send![main, removeChildWindow: child];
                }
            }
        }
    }).map_err(preview_error)
}

#[tauri::command]
pub async fn manage_web_preview_window(
    app: AppHandle, webview: Webview, label: String, action: String,
) -> Result<(), SshError> {
    if webview.label() != "main" || !label.starts_with(WINDOW_PREFIX) {
        return Err("网页预览操作无效。".into());
    }
    let Some(window) = app.get_window(&label) else {
        // The native window may have closed since it was shelved.
        return Ok(());
    };
    match action.as_str() {
        "restore" => {
            window.show().map_err(preview_error)?;
            window.set_focus().map_err(preview_error)
        }
        "close" => window.close().map_err(preview_error),
        _ => Err("网页预览操作无效。".into()),
    }
}

fn current_url(app: &AppHandle, caller: &Webview, id: &str, fallback: &str) -> Result<Url, SshError> {
    let label = content_label(caller, id)?;
    if let Some(url) = app.get_webview(&label).and_then(|view| view.url().ok()).filter(|url| permitted(app, url)) {
        return Ok(url);
    }
    validated(app, fallback)
}

#[tauri::command]
pub async fn web_preview_action(
    app: AppHandle, webview: Webview, id: String, action: String, url: Option<String>,
) -> Result<(), SshError> {
    let label = content_label(&webview, &id)?;
    let view = app.get_webview(&label);
    match action.as_str() {
        "dispose" => view.map_or(Ok(()), |view| view.close().map_err(preview_error)),
        "refresh" => view.ok_or("网页尚未就绪。")?.reload().map_err(preview_error),
        "browser" => crate::open_web_link(app.clone(), current_url(&app, &webview, &id, url.as_deref().unwrap_or_default())?.to_string()),
        "dock" if webview.label().starts_with(WINDOW_PREFIX) => {
            let url = current_url(&app, &webview, &id, url.as_deref().unwrap_or_default())?;
            let main = app.get_window("main").ok_or("主窗口已关闭。")?;
            main.show().map_err(preview_error)?;
            main.set_focus().map_err(preview_error)?;
            emit_window_event(&app, "docked", webview.label(), Some(&url)).map_err(preview_error)?;
            webview.window().close().map_err(preview_error)
        }
        "pin" | "unpin" if webview.label().starts_with(WINDOW_PREFIX) => pin_window(&app, &webview, action == "pin"),
        "minimize" if webview.label().starts_with(WINDOW_PREFIX) => {
            let url = current_url(&app, &webview, &id, url.as_deref().unwrap_or_default())?;
            if app.get_window("main").is_none() {
                return Err("主窗口已关闭。".into());
            }
            let window = webview.window();
            window.hide().map_err(preview_error)?;
            if let Err(error) = emit_window_event(&app, "minimized", window.label(), Some(&url)) {
                let _ = window.show();
                return Err(preview_error(error));
            }
            Ok(())
        }
        "close" if webview.label().starts_with(WINDOW_PREFIX) => webview.window().close().map_err(preview_error),
        _ => Err("网页预览操作无效。".into()),
    }
}

#[tauri::command]
pub async fn web_preview_picker(
    app: AppHandle,
    webview: Webview,
    id: String,
    action: String,
    capture: Option<ElementCapture>,
) -> Result<Option<ElementCapture>, SshError> {
    let label = content_label(&webview, &id)?;
    let view = app.get_webview(&label).ok_or("网页尚未就绪。")?;
    match action.as_str() {
        "start" => web_preview_element::evaluate(&view, include_str!("web-preview-picker.js")).await,
        "read" => web_preview_element::evaluate(&view, "JSON.stringify(globalThis.happiestPicker?.result ?? null)").await,
        "cancel" => web_preview_element::evaluate(&view, "(globalThis.happiestPicker?.stop(), 'null')").await,
        "insert" => {
            web_preview_element::send_to_terminal(&webview, capture.ok_or("没有选中的网页元素。")?)?;
            Ok(None)
        }
        _ => Err("网页元素选择操作无效。".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::allows_app_command;

    #[test]
    fn isolates_preview_content_from_app_commands() {
        assert!(!allows_app_command("web-preview-content-main-id", "list_sessions"));
        assert!(!allows_app_command("web-preview-content-main-id", "web_preview_picker"));
        assert!(!allows_app_command("web-preview-window-id", "list_sessions"));
        assert!(!allows_app_command("web-preview-window-id", "manage_web_preview_window"));
        assert!(allows_app_command("web-preview-window-id", "web_preview_layout"));
        assert!(allows_app_command("main", "list_sessions"));
    }
}
