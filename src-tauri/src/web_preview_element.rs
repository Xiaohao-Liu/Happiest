use std::{
    ffi::{CStr, CString},
    sync::Mutex,
    time::Duration,
};

use block2::RcBlock;
use objc2::{
    class, msg_send,
    runtime::{AnyClass, AnyObject},
};
use serde::{Deserialize, Serialize};
use tauri::{Emitter, EventTarget, Manager, Webview};
use tokio::{sync::oneshot, time::timeout};

use crate::ssh::SshError;

#[derive(Clone, Deserialize, Serialize)]
pub struct ElementCapture {
    selector: String,
    html: String,
    styles: String,
    #[serde(default)]
    cancelled: bool,
}

fn native_error() -> SshError {
    "无法读取网页元素。请刷新网页后再试。".into()
}

pub(crate) async fn evaluate(
    view: &Webview,
    script: &'static str,
) -> Result<Option<ElementCapture>, SshError> {
    let (send, recv) = oneshot::channel();
    view.with_webview(move |platform| {
        let Some(content_world) = AnyClass::get(c"WKContentWorld") else {
            let _ = send.send(Err(native_error()));
            return;
        };
        let send = Mutex::new(Some(send));
        let callback = RcBlock::new(move |value: *mut AnyObject, error: *mut AnyObject| {
            let Some(send) = send.lock().unwrap().take() else { return };
            let result = if !error.is_null() || value.is_null() {
                Err(native_error())
            } else {
                // The isolated script returns a JSON string, or the string "null".
                let string: *const std::ffi::c_char = unsafe { msg_send![value, UTF8String] };
                if string.is_null() {
                    Err(native_error())
                } else {
                    let data = unsafe { CStr::from_ptr(string) }.to_bytes();
                    if data.len() > 24_000 { Err(native_error()) }
                    else {
                        serde_json::from_slice::<Option<ElementCapture>>(data).map_err(|_| native_error())
                    }
                }
            };
            let _ = send.send(result);
        });
        let source = CString::new(script).expect("bundled picker script");
        unsafe {
            let source: *mut AnyObject = msg_send![class!(NSString), stringWithUTF8String: source.as_ptr()];
            let name: *mut AnyObject = msg_send![class!(NSString), stringWithUTF8String: c"dev.happiest.preview-picker".as_ptr()];
            let world: *mut AnyObject = msg_send![content_world, worldWithName: name];
            let webview: &AnyObject = &*platform.inner().cast();
            let frame: *mut AnyObject = std::ptr::null_mut();
            let _: () = msg_send![webview, evaluateJavaScript: source, inFrame: frame, inContentWorld: world, completionHandler: &*callback];
        }
    }).map_err(crate::web_preview::preview_error)?;
    timeout(Duration::from_secs(3), recv)
        .await
        .map_err(|_| native_error())?
        .map_err(|_| native_error())?
}

pub(crate) fn send_to_terminal(view: &Webview, capture: ElementCapture) -> Result<(), SshError> {
    if capture.cancelled
        || capture.selector.len() > 2000
        || capture.html.len() > 18_000
        || capture.styles.len() > 9600
    {
        return Err(native_error());
    }
    view.app_handle()
        .emit_to(
            EventTarget::webview("main"),
            "web-preview-insert-element",
            capture,
        )
        .map_err(crate::web_preview::preview_error)
}
