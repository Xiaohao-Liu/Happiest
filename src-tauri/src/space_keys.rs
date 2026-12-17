//! App-local routing for Space shortcuts while a separate preview WebView has the keyboard.
use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
};

use objc2::{
    class, msg_send,
    rc::Retained,
    runtime::{AnyObject, Bool},
};
use objc2_app_kit::{NSEvent, NSEventModifierFlags as Flags, NSEventType, NSWindow};
use serde::Deserialize;
use tauri::{AppHandle, Emitter, EventTarget, Manager, Webview, WebviewWindow};

use crate::{ssh::SshError, web_preview, windows::is_workbench_window};

const MODIFIERS: [(Flags, &str); 4] = [
    (Flags::Control, "Control"),
    (Flags::Command, "Meta"),
    (Flags::Option, "Alt"),
    (Flags::Shift, "Shift"),
];
const MODIFIER_MASK: Flags = Flags::Control
    .union(Flags::Command)
    .union(Flags::Option)
    .union(Flags::Shift);

#[derive(Default)]
pub struct SpaceKeys(Mutex<HashMap<String, Vec<Binding>>>);

#[derive(Deserialize)]
pub struct Binding {
    code: u16,
    chord: String,
    preview: bool,
}

fn flags_for(chord: &str) -> Flags {
    let (modifiers, _) = chord.rsplit_once('+').unwrap_or(("", ""));
    let mut flags = Flags::empty();
    for name in modifiers.split('+') {
        if let Some((flag, _)) = MODIFIERS.iter().find(|(_, modifier)| *modifier == name) {
            flags.insert(*flag);
        }
    }
    flags
}

#[tauri::command]
pub fn set_space_preview_keys(
    app: AppHandle,
    webview: Webview,
    bindings: Vec<Binding>,
) -> Result<(), SshError> {
    if !is_workbench_window(webview.label())
        || bindings.len() > 13
        || bindings.iter().any(|b| {
            b.code > 127
                || b.chord.len() > 64
                || !b
                    .chord
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'+')
        })
    {
        return Err("空间快捷键无效。".into());
    }
    app.state::<SpaceKeys>()
        .0
        .lock()
        .unwrap()
        .insert(webview.label().to_owned(), bindings);
    Ok(())
}

pub fn forget(app: &AppHandle, label: &str) {
    app.state::<SpaceKeys>().0.lock().unwrap().remove(label);
}

pub struct Held {
    owner: String,
    modifiers: Flags,
}

fn released(expected: Flags, current: Flags) -> Option<&'static str> {
    MODIFIERS.iter().find_map(|(flag, name)| {
        (expected.contains(*flag) && !current.contains(*flag)).then_some(*name)
    })
}

pub fn child_has_focus(view: &Webview) -> bool {
    let focused = Arc::new(AtomicBool::new(false));
    let found = focused.clone();
    let _ = view.with_webview(move |platform| unsafe {
        let child: &AnyObject = &*platform.inner().cast();
        let window: Option<Retained<AnyObject>> = msg_send![child, window];
        let Some(window) = window else { return };
        let active: Bool = msg_send![&*window, isKeyWindow];
        if !active.as_bool() {
            return;
        }
        let responder: Option<Retained<AnyObject>> = msg_send![&*window, firstResponder];
        let Some(responder) = responder else { return };
        let is_view: Bool = msg_send![&*responder, isKindOfClass: class!(NSView)];
        if is_view.as_bool() {
            let descendant: Bool = msg_send![&*responder, isDescendantOf: child];
            found.store(descendant.as_bool(), Ordering::Relaxed);
        }
    });
    focused.load(Ordering::Relaxed)
}

fn preview_owns_focus(app: &AppHandle, window: &WebviewWindow) -> bool {
    app.webviews().into_iter().any(|(label, view)| {
        web_preview::is_preview_child(&label)
            && view.window().label() == window.label()
            && child_has_focus(&view)
    })
}

pub fn handle(
    app: &AppHandle,
    held: &mut Option<Held>,
    window: Option<&NSWindow>,
    event: &NSEvent,
) -> bool {
    let flags = event.modifierFlags().intersection(MODIFIER_MASK);
    if event.r#type() == NSEventType::FlagsChanged {
        if let Some((owner, key)) = held.as_ref().and_then(|active| {
            released(active.modifiers, flags).map(|key| (active.owner.clone(), key))
        }) {
            held.take();
            let _ = app.emit_to(
                EventTarget::webview(owner),
                "web-preview-space-key",
                serde_json::json!({ "release": key }),
            );
        }
        return false;
    }

    let code = event.keyCode();
    if code == 53 {
        if let Some(active) = held.take() {
            return app
                .emit_to(
                    EventTarget::webview(active.owner),
                    "web-preview-space-key",
                    serde_json::json!({ "cancel": true }),
                )
                .is_ok();
        }
        return false;
    }
    if !flags.intersects(Flags::Command | Flags::Control | Flags::Option) {
        return false;
    }

    let Some(window) = window else { return false };
    let pointer = (window as *const NSWindow)
        .cast::<std::ffi::c_void>()
        .cast_mut();
    let Some(source) = app
        .webview_windows()
        .into_values()
        .find(|view| view.ns_window().ok() == Some(pointer))
    else {
        return false;
    };
    let owner = if web_preview::is_floating_preview(source.label()) {
        let Some(owner) = web_preview::focused_workbench(app) else {
            return false;
        };
        owner
    } else if is_workbench_window(source.label()) && preview_owns_focus(app, &source) {
        source
    } else {
        return false;
    };
    let state = app.state::<SpaceKeys>();
    let keys = state.0.lock().unwrap();
    let Some(binding) = keys.get(owner.label()).and_then(|bindings| {
        bindings
            .iter()
            .find(|b| b.code == code && flags_for(&b.chord) == flags)
    }) else {
        return false;
    };
    let sent = app
        .emit_to(
            EventTarget::webview(owner.label()),
            "web-preview-space-key",
            serde_json::json!({
                "chord": binding.chord, "repeat": event.isARepeat(),
            }),
        )
        .is_ok();
    if sent && binding.preview {
        *held = Some(Held {
            owner: owner.label().to_owned(),
            modifiers: flags,
        });
    }
    sent
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_modifiers_and_commits_on_first_release() {
        assert_eq!(flags_for("Alt+Shift+Tab"), Flags::Option | Flags::Shift);
        assert_eq!(flags_for("Control+Digit2"), Flags::Control);
        assert_eq!(flags_for("Tab"), Flags::empty());
        assert_eq!(
            released(Flags::Option | Flags::Shift, Flags::Option),
            Some("Shift")
        );
        assert_eq!(released(Flags::Option, Flags::Option | Flags::Shift), None);
        assert_eq!(released(Flags::Option, Flags::empty()), Some("Alt"));
    }
}
