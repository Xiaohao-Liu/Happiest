// Single process-wide AppKit status item. Each workbench subscribes once, only the owner publishes.
use crate::windows::{self, WindowManager};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    ffi::{c_char, CStr, CString},
    sync::{Mutex, OnceLock},
};
use tauri::{ipc::Channel, AppHandle, Manager};

static APP: OnceLock<AppHandle> = OnceLock::new();
extern "C" {
    fn happiest_menu_render(
        json: *const c_char,
        stale: bool,
        activate: extern "C" fn(*const c_char),
    );
}

#[derive(Default)]
pub struct MenuBar(Mutex<Registry>);
#[derive(Default)]
struct Registry {
    clients: BTreeMap<String, Channel<Value>>,
    owner: Option<String>,
    last: Option<CString>,
    stale: bool,
    pending: BTreeMap<String, Value>,
}
impl Registry {
    fn elect(&mut self) {
        if self.owner.is_none() {
            self.owner = self.clients.keys().next().cloned();
            if let Some(ch) = self.owner.as_ref().and_then(|k| self.clients.get(k)) {
                let _ = ch.send(json!(["publish"]));
            }
        }
    }
    fn change(&mut self, window: &str, next: CString) -> bool {
        if self.owner.as_deref() != Some(window)
            || (!self.stale && self.last.as_ref() == Some(&next))
        {
            return false;
        }
        self.last = Some(next);
        self.stale = false;
        true
    }
}

fn render(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let (value, stale) = {
            let state = handle.state::<MenuBar>();
            let r = state.0.lock().unwrap();
            (r.last.clone(), r.stale)
        };
        if let Some(value) = value {
            // Swift copies the string synchronously and stores only the static callback.
            unsafe {
                happiest_menu_render(value.as_ptr(), stale, activate);
            }
        }
    });
}

#[tauri::command]
pub fn menu_subscribe(
    webview: tauri::Webview,
    events: Channel<Value>,
    state: tauri::State<'_, MenuBar>,
) {
    let label = webview.label();
    if !windows::is_workbench_window(label) {
        return;
    }
    APP.get_or_init(|| webview.app_handle().clone());
    let mut r = state.0.lock().unwrap();
    r.clients.insert(label.into(), events.clone());
    if r.owner.as_deref() == Some(label) {
        r.owner = None;
    }
    r.elect();
    if let Some(value) = r.pending.remove(label) {
        let _ = events.send(value);
    }
}

#[tauri::command]
pub fn menu_update(
    webview: tauri::Webview,
    snapshot: Value,
    state: tauri::State<'_, MenuBar>,
) -> Result<(), String> {
    let data = json!({"model":snapshot,"logos":{
        "claude":include_str!("../../public/agents/claude.svg"),
        "codex":include_str!("../../public/agents/codex.svg"),
        "antigravity":include_str!("../../public/agents/antigravity.svg")
    }})
    .to_string();
    if data.len() > 65536 {
        return Err("Menu too large".into());
    }
    let changed = state.0.lock().unwrap().change(
        webview.label(),
        CString::new(data).map_err(|e| e.to_string())?,
    );
    if changed {
        render(webview.app_handle());
    }
    Ok(())
}

pub fn closed(app: &AppHandle, label: &str, remaining: usize) {
    let state = app.state::<MenuBar>();
    let mut r = state.0.lock().unwrap();
    r.clients.remove(label);
    r.pending.remove(label);
    if r.owner.as_deref() == Some(label) {
        r.owner = None;
    }
    r.elect();
    if remaining == 0 && r.last.is_some() {
        r.stale = true;
        drop(r);
        render(app);
    }
}

extern "C" fn activate(raw: *const c_char) {
    let Some(app) = APP.get() else { return };
    let Ok(action) = serde_json::from_slice::<Value>(unsafe { CStr::from_ptr(raw) }.to_bytes())
    else {
        return;
    };
    if action[0] == "quit" {
        app.exit(0);
        return;
    }
    // Avoid creating a WebView synchronously inside an AppKit menu action.
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let label = if let Some(win) = app
            .state::<WindowManager>()
            .focused_workbench(&app.windows())
        {
            let _ = win.show();
            let _ = win.unminimize();
            let _ = win.set_focus();
            win.label().to_string()
        } else {
            let Ok(label) = windows::open_workbench_window(&app, "", None, None, "index.html")
            else {
                return;
            };
            label
        };
        if action[0] == "open" {
            return;
        }
        let state = app.state::<MenuBar>();
        let mut r = state.0.lock().unwrap();
        if let Some(ch) = r.clients.get(&label) {
            let _ = ch.send(action);
        } else {
            r.pending.insert(label, action);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    };

    #[test]
    fn one_publisher_then_handoff_and_only_changed_menus_render() {
        let mut registry = Registry::default();
        let count = Arc::new(AtomicUsize::new(0));
        for name in ["main", "workbench-b"] {
            let messages = count.clone();
            registry.clients.insert(
                name.into(),
                Channel::new(move |_| {
                    messages.fetch_add(1, Ordering::Relaxed);
                    Ok(())
                }),
            );
            registry.elect();
        }
        assert_eq!(count.load(Ordering::Relaxed), 1);
        let mut renders = 0;
        for n in 0..100 {
            let data = CString::new(format!("menu-{}", n / 4)).unwrap();
            assert!(!registry.change("workbench-b", data.clone()));
            renders += usize::from(registry.change("main", data));
        }
        assert_eq!(renders, 25);
        registry.clients.remove("main");
        registry.owner = None;
        registry.elect();
        assert_eq!(count.load(Ordering::Relaxed), 2);
        assert!(!registry.change("main", CString::new("ignored").unwrap()));
        assert!(registry.change("workbench-b", CString::new("replacement").unwrap()));
    }
}
