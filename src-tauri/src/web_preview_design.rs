//! Design mode in Happiest's own web preview: the page script highlights and reads elements in an isolated
//! WKContentWorld, WKWebView takes the element screenshot, and a workbench delivers the batch through the same path
//! as Dia design mode. The list itself lives in Happiest's interface, never in the page.

use std::{
    cell::OnceCell,
    collections::HashMap,
    ffi::{CStr, CString},
    sync::Mutex,
    time::Duration,
};

use base64::Engine;
use block2::RcBlock;
use objc2::{
    class,
    encode::{Encode, Encoding},
    msg_send,
    rc::Retained,
    runtime::{AnyClass, AnyObject, Bool},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter, EventTarget, Manager, Webview};
use tokio::{sync::oneshot, time::timeout};

use crate::{ssh::SshError, windows::{is_workbench_window, SessionOwnership, WindowManager}};

const PAGE_SCRIPT: &str = concat!(
    include_str!("../../extensions/dia-browser/design-capture.js"),
    include_str!("web-preview-design.js")
);
const MAX_SHOT_WIDTH: f64 = 1200.0;
const MAX_PNG_BYTES: usize = 6 << 20;
const MAX_BATCH_BYTES: usize = 48 << 20;

struct DeliveryReply {
    owner: String,
    send: oneshot::Sender<Result<Value, String>>,
}

thread_local! {
    // WebKit keeps named worlds weakly. Each command runs on AppKit's main thread,
    // so retain one world there for the lifetime of the preview subsystem.
    static DESIGN_WORLD: OnceCell<Option<Retained<AnyObject>>> = const { OnceCell::new() };
}

fn design_world() -> Option<Retained<AnyObject>> {
    DESIGN_WORLD.with(|world| {
        world.get_or_init(|| {
            let content_world = AnyClass::get(c"WKContentWorld")?;
            unsafe {
                let name: *mut AnyObject = msg_send![class!(NSString), stringWithUTF8String: c"dev.happiest.preview-design".as_ptr()];
                let world: Option<Retained<AnyObject>> = msg_send![content_world, worldWithName: name];
                world
            }
        }).clone()
    })
}

/// Session lists published by each workbench (for the preview's target picker) and sends waiting for delivery.
#[derive(Default)]
pub struct PreviewDesign {
    targets: Mutex<HashMap<String, Value>>,
    replies: Mutex<HashMap<String, DeliveryReply>>,
}

pub fn remember_targets(app: &AppHandle, workbench: &str, targets: Value) -> Value {
    let state = app.state::<PreviewDesign>();
    let mut windows = state.targets.lock().unwrap();
    windows.insert(workbench.to_owned(), targets);
    combined_targets(&windows, workbench)
}

fn combined_targets(windows: &HashMap<String, Value>, preferred: &str) -> Value {
    let mut labels: Vec<_> = windows.keys().collect();
    labels.sort_unstable_by_key(|&label| (label.as_str() != preferred, label));
    let mut seen = std::collections::HashSet::new();
    Value::Array(labels.into_iter().filter_map(|label| windows[label].as_array()).flatten()
        .filter(|item| item["key"].as_str().is_some_and(|key| seen.insert(key)))
        .cloned().collect())
}

pub fn forget_workbench(app: &AppHandle, label: &str) {
    let state = app.state::<PreviewDesign>();
    state.targets.lock().unwrap().remove(label);
    // Drop outstanding senders immediately when their workbench closes.
    state.replies.lock().unwrap().retain(|_, reply| reply.owner != label);
}

fn native_error() -> SshError {
    "无法读取网页元素。请刷新网页后再试。".into()
}

/// Runs a script in the isolated design world and returns the JSON string it produced, parsed.
async fn evaluate(view: &Webview, script: String, limit: usize) -> Result<Value, SshError> {
    let (send, recv) = oneshot::channel();
    view.with_webview(move |platform| {
        let Some(world) = design_world() else {
            let _ = send.send(Err(native_error()));
            return;
        };
        let Ok(source) = CString::new(script) else {
            let _ = send.send(Err(native_error()));
            return;
        };
        let send = Mutex::new(Some(send));
        let callback = RcBlock::new(move |value: *mut AnyObject, error: *mut AnyObject| {
            let Some(send) = send.lock().unwrap().take() else { return };
            let result = if !error.is_null() || value.is_null() {
                Err(native_error())
            } else {
                let string: *const std::ffi::c_char = unsafe { msg_send![value, UTF8String] };
                if string.is_null() {
                    Err(native_error())
                } else {
                    let data = unsafe { CStr::from_ptr(string) }.to_bytes();
                    if data.len() > limit { Err(native_error()) } else { serde_json::from_slice(data).map_err(|_| native_error()) }
                }
            };
            let _ = send.send(result);
        });
        // The platform handle is a live WKWebView on the main thread.
        unsafe {
            let source: *mut AnyObject = msg_send![class!(NSString), stringWithUTF8String: source.as_ptr()];
            let webview: &AnyObject = &*platform.inner().cast();
            let frame: *mut AnyObject = std::ptr::null_mut();
            let _: () = msg_send![webview, evaluateJavaScript: source, inFrame: frame, inContentWorld: &*world, completionHandler: &*callback];
        }
    }).map_err(crate::web_preview::preview_error)?;
    timeout(Duration::from_secs(3), recv).await.map_err(|_| native_error())?.map_err(|_| native_error())?
}

#[repr(C)]
#[derive(Clone, Copy)]
struct Point { x: f64, y: f64 }
#[repr(C)]
#[derive(Clone, Copy)]
struct Size { width: f64, height: f64 }
#[repr(C)]
#[derive(Clone, Copy)]
struct Rect { origin: Point, size: Size }
unsafe impl Encode for Point { const ENCODING: Encoding = Encoding::Struct("CGPoint", &[f64::ENCODING, f64::ENCODING]); }
unsafe impl Encode for Size { const ENCODING: Encoding = Encoding::Struct("CGSize", &[f64::ENCODING, f64::ENCODING]); }
unsafe impl Encode for Rect { const ENCODING: Encoding = Encoding::Struct("CGRect", &[Point::ENCODING, Size::ENCODING]); }

/// An element's rect in the WKWebView's own coordinates (points, origin at the top left), as the page script reports it.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
pub struct ViewRect { x: f64, y: f64, width: f64, height: f64 }

impl ViewRect {
    /// Rejects anything that is not a plausible on-screen rect, and clips it to the view's bounds.
    fn within(self, bounds: (f64, f64)) -> Option<ViewRect> {
        let values = [self.x, self.y, self.width, self.height];
        if !values.iter().all(|n| n.is_finite() && (0.0..=32_768.0).contains(n)) { return None; }
        let width = self.width.min(bounds.0 - self.x);
        let height = self.height.min(bounds.1 - self.y);
        (width >= 1.0 && height >= 1.0).then_some(ViewRect { width, height, ..self })
    }
}

fn png_data_url(image: *mut AnyObject) -> Option<String> {
    // Called on the main thread from WebKit's completion handler with a live NSImage.
    unsafe {
        let tiff: *mut AnyObject = msg_send![image, TIFFRepresentation];
        if tiff.is_null() { return None; }
        let rep: *mut AnyObject = msg_send![class!(NSBitmapImageRep), imageRepWithData: tiff];
        if rep.is_null() { return None; }
        let properties: *mut AnyObject = msg_send![class!(NSDictionary), dictionary];
        // NSBitmapImageFileTypePNG
        let png: *mut AnyObject = msg_send![rep, representationUsingType: 4usize, properties: properties];
        if png.is_null() { return None; }
        let length: usize = msg_send![png, length];
        let bytes: *const u8 = msg_send![png, bytes];
        if bytes.is_null() || length == 0 || length > MAX_PNG_BYTES { return None; }
        let data = std::slice::from_raw_parts(bytes, length);
        Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(data)))
    }
}

/// Takes a WKWebView snapshot of one rect. No extension API is needed: WebKit renders the visible page itself.
async fn snapshot(view: &Webview, rect: ViewRect) -> Result<Option<String>, SshError> {
    let (send, recv) = oneshot::channel();
    view.with_webview(move |platform| {
        let send = Mutex::new(Some(send));
        let finish = move |result: Option<String>| { if let Some(send) = send.lock().unwrap().take() { let _ = send.send(result); } };
        let Some(configuration_class) = AnyClass::get(c"WKSnapshotConfiguration") else { finish(None); return };
        unsafe {
            let webview: &AnyObject = &*platform.inner().cast();
            let bounds: Rect = msg_send![webview, bounds];
            let Some(rect) = rect.within((bounds.size.width, bounds.size.height)) else { finish(None); return };
            let callback = RcBlock::new(move |image: *mut AnyObject, error: *mut AnyObject| {
                finish(if image.is_null() || !error.is_null() { None } else { png_data_url(image) });
            });
            let configuration: Retained<AnyObject> = msg_send![configuration_class, new];
            let area = Rect { origin: Point { x: rect.x, y: rect.y }, size: Size { width: rect.width, height: rect.height } };
            let _: () = msg_send![&*configuration, setRect: area];
            let width: *mut AnyObject = msg_send![class!(NSNumber), numberWithDouble: rect.width.min(MAX_SHOT_WIDTH)];
            let _: () = msg_send![&*configuration, setSnapshotWidth: width];
            let _: () = msg_send![&*configuration, setAfterScreenUpdates: Bool::YES];
            let _: () = msg_send![webview, takeSnapshotWithConfiguration: &*configuration, completionHandler: &*callback];
        }
    }).map_err(crate::web_preview::preview_error)?;
    Ok(timeout(Duration::from_secs(5), recv).await.ok().and_then(Result::ok).flatten())
}

// Window focus can change after the picker opens. Route to the live terminal
// owner when possible, otherwise to a workbench that actually lists this key.
fn delivery_owner(
    targets: &HashMap<String, Value>,
    ownership: &SessionOwnership,
    target: &str,
    live: impl Fn(&str) -> bool,
) -> Option<String> {
    let eligible = |label: &str| is_workbench_window(label) && live(label) &&
        targets.get(label).and_then(Value::as_array).is_some_and(|items|
            items.iter().any(|item| item["key"].as_str() == Some(target)));
    if let Some(pane) = ownership.owner_of(target).filter(|pane| eligible(&pane.window)) {
        return Some(pane.window);
    }
    ownership.last_focused_workbench(targets.keys().map(String::as_str).filter(|label| eligible(label)))
        .map(str::to_owned)
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AnnotationMarker {
    key: String,
    selector: String,
    number: u8,
    picked_id: Option<u32>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct AnnotationLayout {
    marks: Vec<AnnotationMarker>,
    selected: Option<String>,
    editing: Option<String>,
    jump: Option<String>,
    dark: bool,
}

#[tauri::command]
pub async fn web_preview_design(
    app: AppHandle,
    webview: Webview,
    id: String,
    action: String,
    item: Option<u32>,
    batch: Option<Value>,
    request: Option<String>,
    error: Option<String>,
    annotations: Option<AnnotationLayout>,
    note_bounds: Option<crate::web_preview::PreviewBounds>,
    note_input: Option<crate::web_preview_note::Input>,
    note_key: Option<String>,
    note_text: Option<String>,
) -> Result<Value, SshError> {
    if crate::web_preview_note::is_editor(webview.label()) {
        return crate::web_preview_note::editor_action(&app, &webview, &action, note_key.as_deref(), note_text.as_deref());
    }
    let state = app.state::<PreviewDesign>();
    match action.as_str() {
        "note_layout" => {
            if let (Some(bounds), Some(input)) = (note_bounds, note_input) {
                crate::web_preview_note::layout(&app, &webview, &id, bounds, input)?;
            } else {
                crate::web_preview_note::hide(&app, webview.label(), &id, false);
            }
            Ok(Value::Null)
        }
        "source" => Ok(crate::web_preview::preview_source(&app, webview.label()).map(Value::String).unwrap_or_default()),
        "targets" => {
            if is_workbench_window(webview.label()) {
                return Ok(state.targets.lock().unwrap().get(webview.label()).cloned().unwrap_or_else(|| Value::Array(vec![])));
            }
            let preferred = crate::web_preview::focused_workbench(&app);
            Ok(combined_targets(&state.targets.lock().unwrap(), preferred.as_ref().map_or("", |window| window.label())))
        }
        "send" | "copy" | "compose" => {
            let batch = batch.ok_or("没有要发送的设计要求。")?;
            if serde_json::to_vec(&batch).map_or(true, |data| data.len() > MAX_BATCH_BYTES) { return Err("设计要求太大。".into()); }
            let owner = if is_workbench_window(webview.label()) {
                webview.label().to_owned()
            } else {
                let target = batch["target"].as_str().ok_or("请选择目标会话。")?;
                let views = app.webviews();
                if !views.keys().any(|label| is_workbench_window(label)) {
                    return Err(crate::web_preview::workbench_unavailable());
                }
                let manager = app.state::<WindowManager>();
                let ownership = manager.ownership.lock().unwrap();
                let targets = state.targets.lock().unwrap();
                delivery_owner(&targets, &ownership, target, |label| views.contains_key(label))
                    .ok_or("目标会话已不可用，请重新选择会话。")?
            };
            let request = uuid::Uuid::new_v4().to_string();
            let (send, recv) = oneshot::channel();
            state.replies.lock().unwrap().insert(request.clone(), DeliveryReply { owner: owner.clone(), send });
            let sent = app.emit_to(
                EventTarget::webview(&owner),
                "web-preview-design",
                serde_json::json!({ "request": request, "batch": batch, "copyOnly": action != "send", "compose": action == "compose" }),
            );
            let reply = match sent {
                Ok(()) => timeout(Duration::from_secs(120), recv).await.ok().and_then(Result::ok),
                Err(error) => Some(Err(error.to_string())),
            };
            state.replies.lock().unwrap().remove(&request);
            match reply {
                Some(Ok(result)) => Ok(result),
                Some(Err(error)) => Err(error.into()),
                None => Err("工作台没有回应。请确认 Happiest 工作台已打开。".into()),
            }
        }
        "done" => {
            if !is_workbench_window(webview.label()) { return Err("网页预览操作无效。".into()); }
            let request = request.unwrap_or_default();
            let mut replies = state.replies.lock().unwrap();
            if replies.get(&request).is_some_and(|reply| reply.owner == webview.label()) {
                if let Some(reply) = replies.remove(&request) {
                    let result = match error {
                        Some(error) => Err(error),
                        None => batch.ok_or_else(|| "工作台未返回设计要求。".to_owned()),
                    };
                    let _ = reply.send.send(result);
                }
            }
            Ok(Value::Null)
        }
        _ => {
            let label = crate::web_preview::content_label(webview.label(), &id)?;
            let view = app.get_webview(&label).ok_or("网页尚未就绪。")?;
            match action.as_str() {
                "start" => evaluate(&view, format!("{PAGE_SCRIPT}\n;globalThis.happiestPreviewDesign.resume(); 'null'"), 64).await,
                "stop" => evaluate(&view, concat!(
                    "if (globalThis.happiestPreviewDesign) globalThis.happiestPreviewDesign.stop(); ",
                    "else document.querySelectorAll('happiest-preview-design').forEach((host) => host.remove()); 'null'"
                ).into(), 64).await,
                "clear" => evaluate(&view, "globalThis.happiestPreviewDesign?.clear(); 'null'".into(), 64).await,
                "anchors" => evaluate(&view, "globalThis.happiestPreviewDesign?.anchors() ?? 'null'".into(), 8192).await,
                "annotations" => {
                    let layout = annotations.ok_or("缺少批注位置。")?;
                    if layout.marks.len() > 20 || layout.marks.iter().any(|mark| mark.key.len() > 64 || mark.selector.len() > 8192)
                        || [&layout.selected, &layout.editing, &layout.jump].into_iter().flatten().any(|key| key.len() > 64)
                    {
                        return Err("批注位置无效。".into());
                    }
                    let layout = serde_json::to_string(&layout).map_err(|_| native_error())?;
                    evaluate(&view, format!("if (!globalThis.happiestPreviewDesign) {{ {PAGE_SCRIPT}\n; }} globalThis.happiestPreviewDesign.annotations({layout})"), 8192).await
                }
                // null when the page navigated and the script is gone.
                "read" => evaluate(&view, "globalThis.happiestPreviewDesign?.read() ?? 'null'".into(), 400_000).await,
                "shot" => {
                    let item = match item {
                        Some(id) => id.to_string(),
                        None => serde_json::to_string(batch.as_ref().and_then(Value::as_str)
                            .filter(|key| key.len() <= 80).ok_or("没有选中的网页元素。")?)
                            .map_err(|_| native_error())?,
                    };
                    let measured = evaluate(&view, format!("globalThis.happiestPreviewDesign?.measure({item}) ?? 'null'"), 512).await?;
                    let shot = match serde_json::from_value::<ViewRect>(measured) {
                        Ok(rect) => snapshot(&view, rect).await,
                        Err(_) => Ok(None),
                    };
                    let _ = evaluate(&view, "globalThis.happiestPreviewDesign?.finishShot() ?? 'null'".into(), 64).await;
                    Ok(shot?.map_or(Value::Null, Value::String))
                }
                _ => Err("网页设计模式操作无效。".into()),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn floating_notes_follow_the_selected_terminal_across_workbench_focus_changes() {
        let mut ownership = SessionOwnership::default();
        ownership.claim("shared", crate::windows::PaneRef { window: "main".into(), slot: 0 }, false);
        ownership.focus_window("workbench-b");
        let targets = HashMap::from([
            ("main".to_owned(), json!([{"key":"shared"}, {"key":"only-main"}])),
            ("workbench-b".to_owned(), json!([{"key":"shared","focused":true}, {"key":"only-b"}])),
        ]);
        assert_eq!(combined_targets(&targets, "workbench-b"), json!([
            {"key":"shared","focused":true}, {"key":"only-b"}, {"key":"only-main"}
        ]));
        // A webview with child content remains live even if absent from webview_windows().
        let live = ["main", "web-preview-content-main-id", "workbench-b", "web-preview-window-id"];
        let route = |key| delivery_owner(&targets, &ownership, key, |label| live.contains(&label));
        assert_eq!(route("shared").as_deref(), Some("main"));
        assert_eq!(route("only-main").as_deref(), Some("main"));
        assert_eq!(route("only-b").as_deref(), Some("workbench-b"));
        assert_eq!(route("gone"), None);
        assert_eq!(delivery_owner(&targets, &ownership, "only-main", |label| label != "main"), None);
    }

    #[test]
    fn snapshot_rects_are_validated_and_clipped_to_the_view() {
        let rect = |x, y, width, height| ViewRect { x, y, width, height };
        assert_eq!(rect(10.0, 20.0, 100.0, 50.0).within((800.0, 600.0)), Some(rect(10.0, 20.0, 100.0, 50.0)));
        assert_eq!(rect(700.0, 580.0, 300.0, 300.0).within((800.0, 600.0)), Some(rect(700.0, 580.0, 100.0, 20.0)));
        assert_eq!(rect(799.5, 0.0, 10.0, 10.0).within((800.0, 600.0)), None, "less than a point left on screen");
        assert_eq!(rect(-1.0, 0.0, 10.0, 10.0).within((800.0, 600.0)), None);
        assert_eq!(rect(f64::NAN, 0.0, 10.0, 10.0).within((800.0, 600.0)), None);
        assert_eq!(rect(0.0, 0.0, 1e9, 10.0).within((800.0, 600.0)), None);
    }
}
