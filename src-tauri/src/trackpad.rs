use std::{cell::RefCell, ptr::NonNull};

use block2::RcBlock;
use objc2::{rc::Retained, runtime::AnyObject, MainThreadMarker};
use objc2_app_kit::{NSEvent, NSEventMask, NSEventModifierFlags, NSEventPhase, NSEventType};
use tauri::{AppHandle, Emitter, EventTarget, Manager};

thread_local! {
    static MONITOR: RefCell<Option<Retained<AnyObject>>> = const { RefCell::new(None) };
}

fn scroll_stage(
    phase: NSEventPhase,
    momentum: NSEventPhase,
    tracking: bool,
) -> Option<&'static str> {
    if tracking && phase.contains(NSEventPhase::Cancelled) {
        Some("cancel")
    } else if tracking && phase.contains(NSEventPhase::Ended) {
        Some("end")
    } else if !momentum.is_empty() {
        None
    } else if phase.contains(NSEventPhase::Began) {
        Some("begin")
    } else if phase.contains(NSEventPhase::Changed) {
        Some(if tracking { "move" } else { "begin" })
    } else if phase.is_empty() && !tracking {
        Some("wheel")
    } else {
        None
    }
}

pub fn install(app: AppHandle) {
    if MONITOR.with(|slot| slot.borrow().is_some()) {
        return;
    }
    let gesture = RefCell::new(None::<String>);
    let held = RefCell::new(None);
    let last_released = RefCell::new(None::<String>);
    let find_window = app.clone();
    let window_label = move |pointer| {
        find_window
            .webview_windows()
            .into_iter()
            .find_map(|(label, window)| {
                (crate::windows::is_workbench_window(&label)
                    && window.ns_window().ok() == Some(pointer))
                .then_some(label)
            })
    };

    let callback = RcBlock::new(move |event: NonNull<NSEvent>| {
        // AppKit provides a live event for the duration of this block.
        let current = unsafe { event.as_ref() };
        let native = || MainThreadMarker::new().and_then(|main| current.window(main));
        if matches!(
            current.r#type(),
            NSEventType::KeyDown | NSEventType::FlagsChanged
        ) {
            return if crate::space_keys::handle(
                &app,
                &mut held.borrow_mut(),
                native().as_deref(),
                current,
            ) {
                std::ptr::null_mut()
            } else {
                event.as_ptr()
            };
        }
        if current.r#type() == NSEventType::Magnify {
            if let Some(window) = native() {
                let pointer = Retained::as_ptr(&window)
                    .cast::<std::ffi::c_void>()
                    .cast_mut();
                if let (Some(label), Some(view)) = (window_label(pointer), window.contentView()) {
                    let point = view.convertPoint_fromView(current.locationInWindow(), None);
                    let bounds = view.bounds();
                    let y = if view.isFlipped() {
                        point.y - bounds.origin.y
                    } else {
                        bounds.origin.y + bounds.size.height - point.y
                    };
                    let phase = current.phase();
                    let _ = app.emit_to(
                        EventTarget::webview(&label),
                        "trackpad-pinch",
                        serde_json::json!({
                            "x": point.x - bounds.origin.x,
                            "y": y,
                            "delta": current.magnification(),
                            "start": phase.contains(NSEventPhase::Began),
                            "end": phase.intersects(NSEventPhase::Ended | NSEventPhase::Cancelled),
                        }),
                    );
                }
            }
        } else {
            let tracking = gesture.borrow().is_some();
            let momentum = current.momentumPhase();
            let Some(mut stage) = scroll_stage(current.phase(), momentum, tracking) else {
                let status = if momentum.contains(NSEventPhase::Began) {
                    Some("momentum-start")
                } else if momentum.intersects(NSEventPhase::Ended | NSEventPhase::Cancelled) {
                    Some("momentum-end")
                } else {
                    None
                };
                if let (Some(status), Some(label)) = (status, last_released.borrow().as_deref()) {
                    let _ = app.emit_to(
                        EventTarget::webview(label),
                        "trackpad-space-scroll",
                        serde_json::json!({ "stage": status }),
                    );
                }
                return event.as_ptr();
            };
            if current.modifierFlags().intersects(
                NSEventModifierFlags::Control
                    | NSEventModifierFlags::Option
                    | NSEventModifierFlags::Command,
            ) {
                if !tracking {
                    return event.as_ptr();
                }
                stage = "cancel";
            }
            // Match WebKit's DOM direction. A non-precise wheel reports line steps.
            let scale = if current.hasPreciseScrollingDeltas() {
                1.0
            } else {
                40.0
            };
            let dx = -current.scrollingDeltaX() * scale;
            let dy = -current.scrollingDeltaY() * scale;
            if stage == "wheel" && dx.abs() <= dy.abs() * 1.2 {
                return event.as_ptr();
            }
            let native_window = native();
            let coordinates = native_window
                .as_ref()
                .and_then(|window| window.contentView())
                .map(|view| {
                    let point = view.convertPoint_fromView(current.locationInWindow(), None);
                    let bounds = view.bounds();
                    let y = if view.isFlipped() {
                        point.y - bounds.origin.y
                    } else {
                        bounds.origin.y + bounds.size.height - point.y
                    };
                    (point.x - bounds.origin.x, y)
                });
            let label = match stage {
                "begin" | "wheel" => {
                    let Some(window) = native_window else {
                        return event.as_ptr();
                    };
                    let pointer = Retained::as_ptr(&window)
                        .cast::<std::ffi::c_void>()
                        .cast_mut();
                    let Some(label) = window_label(pointer) else {
                        return event.as_ptr();
                    };
                    if stage == "begin" {
                        last_released.borrow_mut().take();
                        gesture.replace(Some(label.clone()));
                    }
                    label
                }
                "move" => {
                    let Some(label) = gesture.borrow().clone() else {
                        return event.as_ptr();
                    };
                    label
                }
                _ => {
                    let Some(label) = gesture.borrow_mut().take() else {
                        return event.as_ptr();
                    };
                    last_released.replace(Some(label.clone()));
                    label
                }
            };
            let _ = app.emit_to(
                EventTarget::webview(&label),
                "trackpad-space-scroll",
                serde_json::json!({ "stage": stage, "x": coordinates.map(|p| p.0), "y": coordinates.map(|p| p.1), "dx": dx, "dy": dy }),
            );
            if stage == "end" && momentum.contains(NSEventPhase::Began) {
                let _ = app.emit_to(
                    EventTarget::webview(&label),
                    "trackpad-space-scroll",
                    serde_json::json!({ "stage": "momentum-start" }),
                );
            }
        }
        event.as_ptr()
    });
    // The local monitor observes AppKit's main-thread scroll events and forwards them unchanged.
    let monitor = unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(
            NSEventMask::ScrollWheel
                | NSEventMask::Magnify
                | NSEventMask::KeyDown
                | NSEventMask::FlagsChanged,
            &callback,
        )
    };
    MONITOR.with(|slot| *slot.borrow_mut() = monitor);
}

pub fn remove() {
    MONITOR.with(|slot| {
        if let Some(monitor) = slot.borrow_mut().take() {
            // The token came from the local monitor registration above.
            unsafe { NSEvent::removeMonitor(&monitor) };
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sends_release_before_momentum_and_accepts_the_next_gesture_immediately() {
        let empty = NSEventPhase::empty();
        assert_eq!(
            scroll_stage(NSEventPhase::Began, empty, false),
            Some("begin")
        );
        assert_eq!(
            scroll_stage(NSEventPhase::Changed, empty, true),
            Some("move")
        );
        assert_eq!(
            scroll_stage(NSEventPhase::Ended, NSEventPhase::Began, true),
            Some("end")
        );
        for phase in [
            NSEventPhase::Began,
            NSEventPhase::Changed,
            NSEventPhase::Ended,
        ] {
            assert_eq!(scroll_stage(empty, phase, false), None);
            assert_eq!(scroll_stage(empty, phase, true), None);
        }
        assert_eq!(
            scroll_stage(NSEventPhase::Began, empty, false),
            Some("begin")
        );
        assert_eq!(
            scroll_stage(NSEventPhase::Cancelled, empty, true),
            Some("cancel")
        );
        assert_eq!(scroll_stage(empty, empty, false), Some("wheel"));
    }
}
