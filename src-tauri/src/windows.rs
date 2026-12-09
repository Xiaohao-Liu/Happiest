use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, EventTarget, Manager, State, Webview};

use crate::ssh::SshError;

pub const WORKBENCH_PREFIX: &str = "workbench-";

pub fn is_workbench_window(label: &str) -> bool {
    label == "main" || label.starts_with(WORKBENCH_PREFIX)
}

#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaneRef {
    pub window: String,
    pub slot: u8,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnerChange {
    pub session_key: String,
    pub owner: Option<PaneRef>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusPaneEvent {
    pub slot: u8,
    pub session_key: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedSyncEvent {
    pub source: String,
    pub key: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowSeed {
    pub space: Option<String>,
    pub layout: Option<serde_json::Value>,
    pub inherited_from: Option<String>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedWindow {
    pub label: String,
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub space: Option<String>,
    pub layout: Option<serde_json::Value>,
    pub focus_rank: u64,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedWindowsFile {
    windows: Vec<SavedWindow>,
}

#[derive(Default)]
pub struct SessionOwnership {
    owners: HashMap<String, PaneRef>,
    waiters: HashMap<String, Vec<PaneRef>>,
    focus_order: Vec<String>,
}

impl SessionOwnership {
    pub fn focus_window(&mut self, window: &str) {
        self.focus_order.retain(|label| label != window);
        self.focus_order.push(window.to_owned());
    }

    pub fn snapshot(&self) -> HashMap<String, PaneRef> {
        self.owners.clone()
    }

    pub fn owner_of(&self, session_key: &str) -> Option<PaneRef> {
        self.owners.get(session_key).cloned()
    }

    fn focus_rank(&self, window: &str) -> usize {
        self.focus_order
            .iter()
            .position(|label| label == window)
            .map(|pos| pos + 1)
            .unwrap_or(0)
    }

    fn add_waiter(&mut self, session_key: &str, pane: PaneRef) {
        let list = self.waiters.entry(session_key.to_owned()).or_default();
        list.retain(|entry| entry != &pane);
        list.push(pane);
    }

    fn remove_waiter(&mut self, session_key: &str, pane: &PaneRef) {
        if let Some(list) = self.waiters.get_mut(session_key) {
            list.retain(|entry| entry != pane);
            if list.is_empty() {
                self.waiters.remove(session_key);
            }
        }
    }

    fn pick_next_owner(&mut self, session_key: &str) -> Option<PaneRef> {
        let list = self.waiters.get(session_key)?;
        if list.is_empty() {
            self.waiters.remove(session_key);
            return None;
        }
        // Choose the waiter in the most recently focused window; tie-break by most recently added.
        let best_idx = list
            .iter()
            .enumerate()
            .max_by_key(|(idx, pane)| (self.focus_rank(&pane.window), *idx))
            .map(|(idx, _)| idx)?;
        let list = self.waiters.get_mut(session_key)?;
        let next = list.remove(best_idx);
        if list.is_empty() {
            self.waiters.remove(session_key);
        }
        Some(next)
    }

    pub fn claim(&mut self, session_key: &str, pane: PaneRef, force: bool) -> (PaneRef, Vec<OwnerChange>) {
        if let Some(existing) = self.owners.get(session_key).cloned() {
            if existing == pane {
                self.remove_waiter(session_key, &pane);
                return (existing, Vec::new());
            }
            if !force {
                self.add_waiter(session_key, pane);
                return (existing, Vec::new());
            }
            // Explicit user takeover: previous owner becomes a waiter (overlay), new pane becomes owner.
            self.remove_waiter(session_key, &pane);
            self.add_waiter(session_key, existing);
            self.owners.insert(session_key.to_owned(), pane.clone());
            return (
                pane.clone(),
                vec![OwnerChange {
                    session_key: session_key.to_owned(),
                    owner: Some(pane),
                }],
            );
        }
        self.remove_waiter(session_key, &pane);
        self.owners.insert(session_key.to_owned(), pane.clone());
        (
            pane.clone(),
            vec![OwnerChange {
                session_key: session_key.to_owned(),
                owner: Some(pane),
            }],
        )
    }

    pub fn release(&mut self, session_key: &str, pane: &PaneRef) -> Vec<OwnerChange> {
        self.remove_waiter(session_key, pane);
        if self.owners.get(session_key) != Some(pane) {
            return Vec::new();
        }
        self.owners.remove(session_key);
        let next = self.pick_next_owner(session_key);
        if let Some(ref owner) = next {
            self.owners.insert(session_key.to_owned(), owner.clone());
        }
        vec![OwnerChange {
            session_key: session_key.to_owned(),
            owner: next,
        }]
    }

    pub fn release_pane(&mut self, pane: &PaneRef) -> Vec<OwnerChange> {
        let mut keys: Vec<String> = self
            .owners
            .iter()
            .filter_map(|(k, v)| (v == pane).then(|| k.clone()))
            .collect();
        for (k, list) in &self.waiters {
            if list.contains(pane) && !keys.contains(k) {
                keys.push(k.clone());
            }
        }
        let mut changes = Vec::new();
        for key in keys {
            changes.extend(self.release(&key, pane));
        }
        changes
    }

    pub fn release_window(&mut self, window: &str) -> Vec<OwnerChange> {
        self.focus_order.retain(|label| label != window);
        let empty_waiters: Vec<String> = self
            .waiters
            .iter_mut()
            .filter_map(|(k, list)| {
                list.retain(|pane| pane.window != window);
                list.is_empty().then(|| k.clone())
            })
            .collect();
        for key in empty_waiters {
            self.waiters.remove(&key);
        }
        let owned_keys: Vec<(String, PaneRef)> = self
            .owners
            .iter()
            .filter(|(_, pane)| pane.window == window)
            .map(|(k, pane)| (k.clone(), pane.clone()))
            .collect();
        let mut changes = Vec::new();
        for (key, pane) in owned_keys {
            changes.extend(self.release(&key, &pane));
        }
        changes
    }

    /// Restores saved `(window, slot, session_key, focus_rank)` entries.
    /// When multiple windows reference the same session, the highest `focus_rank` wins ownership
    /// and the rest become waiters.
    pub fn restore_windows(&mut self, mut entries: Vec<(String, u8, String, u64)>) -> Vec<OwnerChange> {
        entries.sort_by_key(|(_, _, _, rank)| *rank);
        let mut changes = Vec::new();
        for (window, slot, session_key, _) in entries {
            self.focus_window(&window);
            let pane = PaneRef { window, slot };
            let (_, emitted) = self.claim(&session_key, pane, true);
            changes.extend(emitted);
        }
        changes
    }
}

#[derive(Default)]
pub struct WindowManager {
    pub ownership: Mutex<SessionOwnership>,
    seeds: Mutex<HashMap<String, WindowSeed>>,
    saved: Mutex<HashMap<String, SavedWindow>>,
    focus_counter: Mutex<u64>,
    storage_path: Mutex<Option<PathBuf>>,
}

impl WindowManager {
    pub fn set_storage_dir(&self, dir: &Path) {
        let path = dir.join("windows.json");
        *self.storage_path.lock().unwrap() = Some(path.clone());
        if let Ok(bytes) = std::fs::read(&path) {
            if let Ok(file) = serde_json::from_slice::<SavedWindowsFile>(&bytes) {
                let mut saved = self.saved.lock().unwrap();
                let mut max_rank = 0u64;
                for win in file.windows {
                    max_rank = max_rank.max(win.focus_rank);
                    saved.insert(win.label.clone(), win);
                }
                *self.focus_counter.lock().unwrap() = max_rank;
            }
        }
    }

    fn persist_saved(&self) {
        let Some(path) = self.storage_path.lock().unwrap().clone() else {
            return;
        };
        let mut windows: Vec<SavedWindow> = self.saved.lock().unwrap().values().cloned().collect();
        windows.sort_by_key(|w| w.focus_rank);
        let payload = SavedWindowsFile { windows };
        if let Ok(json) = serde_json::to_vec_pretty(&payload) {
            let tmp = path.with_extension("json.tmp");
            if std::fs::write(&tmp, json).is_ok() {
                let _ = std::fs::rename(&tmp, &path);
            }
        }
    }

    pub fn saved_windows(&self) -> Vec<SavedWindow> {
        let mut list: Vec<SavedWindow> = self.saved.lock().unwrap().values().cloned().collect();
        list.sort_by_key(|w| w.focus_rank);
        list
    }

    pub fn set_seed(&self, label: String, seed: WindowSeed) {
        self.seeds.lock().unwrap().insert(label, seed);
    }

    pub fn take_seed(&self, label: &str) -> Option<WindowSeed> {
        self.seeds.lock().unwrap().remove(label)
    }

    pub fn note_focus(&self, label: &str) {
        if !is_workbench_window(label) {
            return;
        }
        self.ownership.lock().unwrap().focus_window(label);
        let rank = {
            let mut counter = self.focus_counter.lock().unwrap();
            *counter += 1;
            *counter
        };
        if let Some(entry) = self.saved.lock().unwrap().get_mut(label) {
            entry.focus_rank = rank;
        }
        self.persist_saved();
    }

    pub fn update_bounds(&self, label: &str, x: i32, y: i32, width: u32, height: u32) {
        if !is_workbench_window(label) || width < 320 || height < 240 {
            return;
        }
        {
            let mut saved = self.saved.lock().unwrap();
            let entry = saved.entry(label.to_owned()).or_insert_with(|| SavedWindow {
                label: label.to_owned(),
                ..SavedWindow::default()
            });
            entry.x = Some(x);
            entry.y = Some(y);
            entry.width = Some(width);
            entry.height = Some(height);
        }
        self.persist_saved();
    }

    pub fn update_window_state(&self, label: &str, space: Option<String>, layout: Option<serde_json::Value>) {
        if !is_workbench_window(label) {
            return;
        }
        {
            let mut saved = self.saved.lock().unwrap();
            let entry = saved.entry(label.to_owned()).or_insert_with(|| SavedWindow {
                label: label.to_owned(),
                ..SavedWindow::default()
            });
            if space.is_some() {
                entry.space = space;
            }
            if layout.is_some() {
                entry.layout = layout;
            }
        }
        self.persist_saved();
    }

    pub fn remove_closed_window(&self, label: &str, remaining_workbench_windows: usize) {
        // When closing a non-last window, drop it from saved windows so it isn't resurrected.
        // When closing the last window (app quitting), keep its entry so next launch restores it.
        if remaining_workbench_windows > 0 {
            self.saved.lock().unwrap().remove(label);
            self.persist_saved();
        }
        self.seeds.lock().unwrap().remove(label);
    }
}

pub fn broadcast_owner_changes(app: &AppHandle, changes: &[OwnerChange]) {
    if changes.is_empty() {
        return;
    }
    for (label, _) in app.webview_windows() {
        if is_workbench_window(&label) {
            let _ = app.emit_to(EventTarget::webview(&label), "owner-changed", changes);
        }
    }
}

pub fn handle_window_destroyed(app: &AppHandle, label: &str) -> usize {
    let remaining = app
        .webview_windows()
        .keys()
        .filter(|other| other.as_str() != label && is_workbench_window(other))
        .count();
    let mgr = app.state::<WindowManager>();
    let changes = mgr.ownership.lock().unwrap().release_window(label);
    broadcast_owner_changes(app, &changes);
    mgr.remove_closed_window(label, remaining);
    remaining
}

#[cfg(target_os = "macos")]
pub fn restore_saved_windows(app: &AppHandle) {
    let mgr = app.state::<WindowManager>();
    let saved = mgr.saved_windows();
    if saved.is_empty() {
        return;
    }
    for win in saved {
        if win.label == "main" {
            if let Some(main) = app.get_webview_window("main") {
                if let (Some(w), Some(h)) = (win.width, win.height) {
                    let _ = main.set_size(tauri::LogicalSize::new(w as f64, h as f64));
                }
                if let (Some(x), Some(y)) = (win.x, win.y) {
                    let _ = main.set_position(tauri::LogicalPosition::new(x as f64, y as f64));
                }
            }
            if win.space.is_some() || win.layout.is_some() {
                mgr.set_seed(
                    "main".to_owned(),
                    WindowSeed {
                        space: win.space,
                        layout: win.layout,
                        inherited_from: None,
                    },
                );
            }
            continue;
        }
        if !win.label.starts_with(WORKBENCH_PREFIX) {
            continue;
        }
        mgr.set_seed(
            win.label.clone(),
            WindowSeed {
                space: win.space,
                layout: win.layout,
                inherited_from: None,
            },
        );
        let mut builder = tauri::WebviewWindowBuilder::new(
            app,
            win.label.clone(),
            tauri::WebviewUrl::App("index.html".into()),
        )
        .title("Happiest")
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(tauri::LogicalPosition::new(16.0, 19.0))
        .inner_size(
            win.width.unwrap_or(1100) as f64,
            win.height.unwrap_or(720) as f64,
        );
        if let (Some(x), Some(y)) = (win.x, win.y) {
            builder = builder.position(x as f64, y as f64);
        }
        let _ = builder.build();
    }
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub fn create_workbench_window(
    app: AppHandle,
    state: State<'_, WindowManager>,
    webview: Webview,
    space: Option<String>,
    layout: Option<serde_json::Value>,
) -> Result<String, SshError> {
    let source_label = webview.label().to_owned();
    let label = format!(
        "{WORKBENCH_PREFIX}{}",
        &uuid::Uuid::new_v4().simple().to_string()[..8]
    );
    state.set_seed(
        label.clone(),
        WindowSeed {
            space: space.clone(),
            layout: layout.clone(),
            inherited_from: Some(source_label.clone()),
        },
    );
    state.update_window_state(&label, space, layout);

    let (mut width, mut height, mut pos) = (1100.0, 720.0, None);
    if let Some(src) = app.get_webview_window(&source_label) {
        let scale = src.scale_factor().unwrap_or(1.0);
        if let Ok(size) = src.inner_size() {
            width = (size.width as f64 / scale).clamp(640.0, 2800.0);
            height = (size.height as f64 / scale).clamp(420.0, 1800.0);
        }
        if let Ok(p) = src.outer_position() {
            pos = Some((p.x as f64 / scale + 28.0, p.y as f64 / scale + 28.0));
        }
    }

    let mut builder = tauri::WebviewWindowBuilder::new(
        &app,
        label.clone(),
        tauri::WebviewUrl::App("index.html".into()),
    )
    .title("Happiest")
    .title_bar_style(tauri::TitleBarStyle::Overlay)
    .hidden_title(true)
    .traffic_light_position(tauri::LogicalPosition::new(16.0, 19.0))
    .inner_size(width, height);
    if let Some((x, y)) = pos {
        builder = builder.position(x, y);
    }
    builder
        .build()
        .map_err(|error| format!("无法创建新窗口：{error}"))?;
    Ok(label)
}

#[tauri::command]
pub fn window_seed(state: State<'_, WindowManager>, webview: Webview) -> Option<WindowSeed> {
    state.take_seed(webview.label())
}

#[tauri::command]
pub fn save_window_state(
    state: State<'_, WindowManager>,
    webview: Webview,
    space: Option<String>,
    layout: Option<serde_json::Value>,
) {
    state.update_window_state(webview.label(), space, layout);
}

#[tauri::command]
pub fn ownership_snapshot(state: State<'_, WindowManager>) -> HashMap<String, PaneRef> {
    state.ownership.lock().unwrap().snapshot()
}

#[tauri::command]
pub fn claim_session(
    app: AppHandle,
    state: State<'_, WindowManager>,
    webview: Webview,
    session_key: String,
    slot: u8,
    force: bool,
) -> PaneRef {
    let pane = PaneRef {
        window: webview.label().to_owned(),
        slot: slot.min(1),
    };
    let (owner, changes) = state
        .ownership
        .lock()
        .unwrap()
        .claim(&session_key, pane, force);
    broadcast_owner_changes(&app, &changes);
    owner
}

#[tauri::command]
pub fn release_session(
    app: AppHandle,
    state: State<'_, WindowManager>,
    webview: Webview,
    slot: u8,
    session_key: Option<String>,
) {
    let pane = PaneRef {
        window: webview.label().to_owned(),
        slot: slot.min(1),
    };
    let changes = {
        let mut ownership = state.ownership.lock().unwrap();
        match session_key {
            Some(key) => ownership.release(&key, &pane),
            None => ownership.release_pane(&pane),
        }
    };
    broadcast_owner_changes(&app, &changes);
}

#[tauri::command]
pub fn focus_owner_window(
    app: AppHandle,
    state: State<'_, WindowManager>,
    session_key: String,
) -> Result<(), SshError> {
    let owner = state
        .ownership
        .lock()
        .unwrap()
        .owner_of(&session_key)
        .ok_or("该会话当前没有打开的窗口。")?;
    if let Some(win) = app.get_webview_window(&owner.window) {
        #[cfg(desktop)]
        {
            let _ = win.unminimize();
            let _ = win.show();
            let _ = win.set_focus();
        }
        #[cfg(not(desktop))]
        let _ = win;
        let _ = app.emit_to(
            EventTarget::webview(&owner.window),
            "focus-pane",
            FocusPaneEvent {
                slot: owner.slot,
                session_key,
            },
        );
    }
    Ok(())
}

#[tauri::command]
pub fn broadcast_shared_sync(app: AppHandle, webview: Webview, key: String) {
    let source = webview.label().to_owned();
    let payload = SharedSyncEvent {
        source: source.clone(),
        key,
    };
    for (label, _) in app.webview_windows() {
        if label != source && is_workbench_window(&label) {
            let _ = app.emit_to(EventTarget::webview(&label), "shared-state-changed", &payload);
        }
    }
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub fn set_new_window_accelerator(
    app: AppHandle,
    accelerator: Option<String>,
) -> Result<(), SshError> {
    if accelerator
        .as_ref()
        .is_some_and(|value| value.len() > 64 || !value.chars().all(|c| c.is_ascii_alphanumeric() || c == '+'))
    {
        return Err("新建窗口快捷键无效。".into());
    }
    if let Some(menu) = app.menu() {
        for entry in menu.items().map_err(|error| error.to_string())? {
            if let Some(item) = entry.as_submenu().and_then(|submenu| submenu.get("new-window")) {
                if let Some(item) = item.as_menuitem() {
                    return item
                        .set_accelerator(accelerator.as_deref())
                        .map_err(|error| error.to_string().into());
                }
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pane(window: &str, slot: u8) -> PaneRef {
        PaneRef {
            window: window.to_owned(),
            slot,
        }
    }

    #[test]
    fn claim_and_preempt_transfers_ownership_and_keeps_previous_as_waiter() {
        let mut reg = SessionOwnership::default();
        let key = "local:claude-1";

        // First claim succeeds.
        let (owner, changes) = reg.claim(key, pane("main", 0), false);
        assert_eq!(owner, pane("main", 0));
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0].owner, Some(pane("main", 0)));

        // Passive claim from second window does NOT steal ownership.
        let (owner, changes) = reg.claim(key, pane("workbench-a", 0), false);
        assert_eq!(owner, pane("main", 0));
        assert!(changes.is_empty());

        // Explicit force claim transfers ownership; previous owner becomes waiter.
        let (owner, changes) = reg.claim(key, pane("workbench-a", 0), true);
        assert_eq!(owner, pane("workbench-a", 0));
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0].owner, Some(pane("workbench-a", 0)));

        // Releasing workbench-a auto-hands back to main (which was moved to waiters).
        let changes = reg.release(key, &pane("workbench-a", 0));
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0].owner, Some(pane("main", 0)));
    }

    #[test]
    fn release_auto_hands_off_to_most_recently_focused_waiter() {
        let mut reg = SessionOwnership::default();
        let key = "local:codex-1";

        reg.focus_window("main");
        reg.claim(key, pane("main", 0), false);

        // Two waiting windows: workbench-a focused earlier, workbench-b focused more recently.
        reg.claim(key, pane("workbench-a", 0), false);
        reg.claim(key, pane("workbench-b", 1), false);
        reg.focus_window("workbench-a");
        reg.focus_window("workbench-b");

        let changes = reg.release(key, &pane("main", 0));
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0].owner, Some(pane("workbench-b", 1)));
        assert_eq!(reg.owner_of(key), Some(pane("workbench-b", 1)));

        // Releasing workbench-b hands off to remaining waiter workbench-a.
        let changes = reg.release(key, &pane("workbench-b", 1));
        assert_eq!(changes[0].owner, Some(pane("workbench-a", 0)));

        // Releasing workbench-a leaves no owner.
        let changes = reg.release(key, &pane("workbench-a", 0));
        assert_eq!(changes[0].owner, None);
    }

    #[test]
    fn release_window_cleans_up_owners_and_waiters_and_hands_off() {
        let mut reg = SessionOwnership::default();
        reg.focus_window("main");
        reg.focus_window("workbench-a");
        reg.claim("s1", pane("main", 0), false);
        reg.claim("s2", pane("main", 1), false);
        reg.claim("s1", pane("workbench-a", 0), false);
        reg.claim("s3", pane("workbench-a", 1), false);
        reg.claim("s3", pane("main", 0), false); // main is a waiter on s3

        let changes = reg.release_window("main");
        assert_eq!(reg.owner_of("s1"), Some(pane("workbench-a", 0)));
        assert_eq!(reg.owner_of("s2"), None);
        assert_eq!(reg.owner_of("s3"), Some(pane("workbench-a", 1)));
        assert_eq!(changes.len(), 2);

        // When workbench-a later releases s3, closed main is NOT handed ownership.
        let changes = reg.release("s3", &pane("workbench-a", 1));
        assert_eq!(changes[0].owner, None);
    }

    #[test]
    fn restore_windows_resolves_conflicts_by_last_focused_window() {
        let mut reg = SessionOwnership::default();
        let changes = reg.restore_windows(vec![
            ("workbench-old".to_owned(), 0, "local:s1".to_owned(), 2),
            ("main".to_owned(), 1, "local:s1".to_owned(), 9),
            ("workbench-mid".to_owned(), 0, "local:s1".to_owned(), 5),
        ]);
        assert!(!changes.is_empty());
        // Highest focus_rank (main, rank 9) owns local:s1.
        assert_eq!(reg.owner_of("local:s1"), Some(pane("main", 1)));

        // If main closes, next highest focus_rank (workbench-mid, rank 5) takes over.
        let handoff = reg.release_window("main");
        assert_eq!(handoff[0].owner, Some(pane("workbench-mid", 0)));
    }
}
