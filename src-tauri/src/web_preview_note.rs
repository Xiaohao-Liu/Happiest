//! The note editor is a trusted local WebView above the webpage. Its contents never enter the page's process.
use std::{collections::HashMap, sync::Mutex};

use serde::{Deserialize, Serialize};
use tauri::{
    webview::WebviewBuilder, AppHandle, Emitter, EventTarget, Manager, Rect, Webview, WebviewUrl,
};

use crate::{
    ssh::SshError,
    web_preview::{content_label, preview_error, round_preview_note, PreviewBounds},
};

const PREFIX: &str = "web-preview-note-";

#[derive(Default)]
pub struct PreviewNotes(Mutex<HashMap<String, Note>>);

#[derive(Clone, Deserialize, Serialize)]
pub struct Input {
    pub key: String,
    pub number: u8,
    pub selector: String,
    pub note: String,
    pub dark: bool,
    pub language: String,
    // Only the owning app WebView supplies this model. It is never sent to the webpage.
    pub controls: Option<serde_json::Value>,
}

struct Note {
    owner: String,
    preview: String,
    input: Input,
}

fn label(owner: &str, id: &str) -> Result<String, SshError> {
    Ok(format!("{PREFIX}{}", content_label(owner, id)?))
}

pub fn is_editor(label: &str) -> bool {
    label.starts_with(PREFIX)
}

pub fn has_focus(app: &AppHandle, owner: &str, id: &str) -> bool {
    label(owner, id)
        .ok()
        .and_then(|label| app.get_webview(&label))
        .as_ref()
        .is_some_and(crate::space_keys::child_has_focus)
}

pub fn forget_owner(app: &AppHandle, owner: &str) {
    app.state::<PreviewNotes>()
        .0
        .lock()
        .unwrap()
        .retain(|_, note| note.owner != owner);
}

pub fn hide(app: &AppHandle, owner: &str, id: &str, close: bool) {
    let Ok(label) = label(owner, id) else { return };
    app.state::<PreviewNotes>().0.lock().unwrap().remove(&label);
    if let Some(view) = app.get_webview(&label) {
        let _ = if close { view.close() } else { view.hide() };
    }
}

pub fn layout(
    app: &AppHandle,
    caller: &Webview,
    id: &str,
    bounds: PreviewBounds,
    input: Input,
) -> Result<(), SshError> {
    let owner = caller.label();
    let preview = content_label(owner, id)?;
    if app.get_webview(&preview).is_none()
        || input.key.len() > 64
        || input.selector.len() > 8192
        || input.note.chars().count() > 600
        || !matches!(input.language.as_str(), "en" | "zh")
    {
        return Err("批注预览无效。".into());
    }
    let label = label(owner, id)?;
    let mut input = input;
    let (position, size) = bounds.logical()?;
    let state = app.state::<PreviewNotes>();
    let (changed, focus) = {
        let mut notes = state.0.lock().unwrap();
        let focus = input.number > 0 && notes.get(&label).is_none_or(|old| old.input.key != input.key);
        let changed = notes.get(&label).is_none_or(|old| {
            old.input.key != input.key
                || old.input.dark != input.dark
                || old.input.number != input.number
                || old.input.language != input.language
                || old.input.controls != input.controls
        });
        if let Some(old) = notes.get(&label).filter(|old| old.input.key == input.key) {
            input.note.clone_from(&old.input.note);
        }
        notes.insert(
            label.clone(),
            Note {
                owner: owner.to_owned(),
                preview: id.to_owned(),
                input: input.clone(),
            },
        );
        (changed, focus)
    };
    if let Some(view) = app.get_webview(&label) {
        view.set_bounds(Rect {
            position: position.into(),
            size: size.into(),
        })
        .map_err(preview_error)?;
        view.show().map_err(preview_error)?;
        if focus {
            view.set_focus().map_err(preview_error)?;
        }
        if changed {
            let _ = view.emit_to(EventTarget::webview(&label), "preview-note-state", input);
        }
        return Ok(());
    }
    let origin = caller.url().map_err(preview_error)?;
    let builder = WebviewBuilder::new(label, WebviewUrl::App("index.html?preview-note=1".into()))
        .transparent(true)
        .devtools(false)
        .disable_drag_drop_handler()
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .on_navigation(move |url| {
            url.scheme() == origin.scheme()
                && url.host_str() == origin.host_str()
                && url.port() == origin.port()
                && url.path() == "/index.html"
                && url.query() == Some("preview-note=1")
        });
    let view = caller
        .window()
        .add_child(builder, position, size)
        .map_err(preview_error)?;
    round_preview_note(&view)?;
    if focus {
        view.set_focus().map_err(preview_error)?;
    }
    Ok(())
}

pub fn editor_action(
    app: &AppHandle,
    view: &Webview,
    action: &str,
    key: Option<&str>,
    text: Option<&str>,
) -> Result<serde_json::Value, SshError> {
    let state = app.state::<PreviewNotes>();
    let mut notes = state.0.lock().unwrap();
    let Some(note) = notes.get_mut(view.label()) else {
        return Ok(serde_json::Value::Null);
    };
    if action == "note_state" {
        return serde_json::to_value(&note.input).map_err(|_| "无法读取批注。".into());
    }
    if key != Some(&note.input.key) || !accepts_action(&note.input, action) {
        return Err("批注操作无效。".into());
    }
    if action == "note_edit" {
        note.input.note = text.unwrap_or_default().chars().take(600).collect();
    }
    let owner = note.owner.clone();
    let payload = serde_json::json!({
        "id": note.preview, "key": note.input.key, "action": action,
        "note": note.input.note, "value": text,
    });
    drop(notes);
    app.emit_to(EventTarget::webview(&owner), "preview-note-change", payload)
        .map_err(preview_error)?;
    Ok(serde_json::Value::Null)
}

fn accepts_action(input: &Input, action: &str) -> bool {
    match action {
        "note_close" | "note_delete" | "note_edit" => input.number > 0,
        "note_size" | "note_move" => true,
        "note_pick" | "note_missing" | "note_overview" | "note_target" | "note_retain" | "note_keep"
        | "note_clear" | "note_send" | "note_copy" | "note_reload" => input.controls.is_some(),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn toolbar_only_forwards_known_intents_to_its_owner() {
        let mut input = Input {
            key: "toolbar".into(),
            number: 0,
            selector: String::new(),
            note: String::new(),
            dark: false,
            language: "en".into(),
            controls: Some(serde_json::json!({})),
        };
        assert!(accepts_action(&input, "note_send"));
        assert!(accepts_action(&input, "note_copy"));
        for action in ["send", "copy", "targets", "done", "note_edit", "note_delete"] {
            assert!(!accepts_action(&input, action));
        }
        input.number = 1;
        input.controls = None;
        assert!(accepts_action(&input, "note_edit"));
        assert!(!accepts_action(&input, "note_send"));
    }
}
