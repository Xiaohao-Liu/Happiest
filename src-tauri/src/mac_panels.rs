use std::ffi::{c_char, c_void, CString};
use tokio::sync::oneshot;

extern "C" {
    fn happiest_sidebar_material(window: *mut c_void, width: u32) -> bool;
    fn happiest_present(window: *mut c_void, json: *const c_char, token: *mut c_void,
        reply: extern "C" fn(*mut c_void, i32));
}

#[tauri::command]
pub async fn mac_sidebar_material(webview: tauri::Webview, width: u32) -> Result<bool, String> {
    if !crate::windows::is_workbench_window(webview.label()) {
        return Err("Invalid sidebar owner".into());
    }
    let (tx, rx) = oneshot::channel();
    let parent = webview.window();
    webview.run_on_main_thread(move || {
        let enabled = parent.ns_window().is_ok_and(|window| {
            // AppKit accesses the borrowed window synchronously on its main thread.
            unsafe { happiest_sidebar_material(window, width.min(430)) }
        });
        let _ = tx.send(enabled);
    }).map_err(|e| e.to_string())?;
    rx.await.map_err(|e| e.to_string())
}

extern "C" fn result(token: *mut c_void, selected: i32) {
    // The presenter consumes its completion once, including on cancellation.
    let reply = unsafe { Box::from_raw(token.cast::<oneshot::Sender<i32>>()) };
    let _ = reply.send(selected);
}

#[tauri::command]
pub async fn mac_panel(webview: tauri::Webview, request: serde_json::Value) -> Result<i32, String> {
    if !crate::windows::is_workbench_window(webview.label()) ||
        !matches!(request["kind"].as_str(), Some("commands" | "appearance" | "menu")) {
        return Err("Invalid panel request".into());
    }
    let text = CString::new(request.to_string()).map_err(|e| e.to_string())?;
    let (tx, rx) = oneshot::channel::<i32>();
    let parent = webview.window();
    webview.run_on_main_thread(move || {
        if let Ok(window) = parent.ns_window() {
            // Swift decodes the payload synchronously. Only the reply token outlives this call.
            unsafe { happiest_present(window, text.as_ptr(), Box::into_raw(Box::new(tx)).cast(), result); }
        }
    }).map_err(|e| e.to_string())?;
    rx.await.map_err(|e| e.to_string())
}

extern "C" {
    fn happiest_edit(
        window: *mut c_void,
        json: *const c_char,
        token: *mut c_void,
        reply: extern "C" fn(*mut c_void, *const c_char),
    );
}

extern "C" fn edited(token: *mut c_void, answer: *const c_char) {
    // Swift invokes the callback once. Copy the JSON before withCString returns.
    let tx = unsafe { Box::from_raw(token.cast::<oneshot::Sender<Option<serde_json::Value>>>()) };
    let parsed = if answer.is_null() {
        None
    } else {
        let bytes = unsafe { std::ffi::CStr::from_ptr(answer) }.to_bytes();
        serde_json::from_slice(bytes).ok()
    };
    let _ = tx.send(parsed);
}

#[tauri::command]
pub async fn mac_form(
    webview: tauri::Webview,
    request: serde_json::Value,
) -> Result<Option<serde_json::Value>, String> {
    if !crate::windows::is_workbench_window(webview.label()) {
        return Err("Invalid form owner".into());
    }
    let text = CString::new(request.to_string()).map_err(|e| e.to_string())?;
    let (tx, rx) = oneshot::channel::<Option<serde_json::Value>>();
    let parent = webview.window();
    webview.run_on_main_thread(move || {
        if let Ok(window) = parent.ns_window() {
            unsafe { happiest_edit(window, text.as_ptr(), Box::into_raw(Box::new(tx)).cast(), edited); }
        }
    }).map_err(|e| e.to_string())?;
    rx.await.map_err(|e| e.to_string())
}
