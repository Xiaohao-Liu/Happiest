use std::{cell::RefCell, ptr::NonNull};

use block2::RcBlock;
use objc2::{rc::Retained, runtime::AnyObject, MainThreadMarker};
use objc2_app_kit::{NSEvent, NSEventMask, NSEventPhase, NSEventType};
use tauri::{AppHandle, Emitter, EventTarget, Manager};

thread_local! {
    static MONITOR: RefCell<Option<Retained<AnyObject>>> = const { RefCell::new(None) };
}

pub fn install(app: AppHandle) {
    if MONITOR.with(|slot| slot.borrow().is_some()) {
        return;
    }
    let gesture = RefCell::new(None::<String>);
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
        } else if current.hasPreciseScrollingDeltas() {
            let phase = current.phase();
            let stage = if phase.contains(NSEventPhase::Cancelled) {
                Some("cancel")
            } else if phase.contains(NSEventPhase::Ended) {
                Some("end")
            } else if phase.contains(NSEventPhase::Began) && current.momentumPhase().is_empty() {
                Some("begin")
            } else {
                None
            };
            if let Some(stage) = stage {
                let workbench_under_event = || {
                    let window = native()?;
                    let pointer = Retained::as_ptr(&window)
                        .cast::<std::ffi::c_void>()
                        .cast_mut();
                    window_label(pointer)
                };
                let label = if stage == "begin" {
                    let label = workbench_under_event();
                    *gesture.borrow_mut() = label.clone();
                    label
                } else {
                    gesture.borrow_mut().take().or_else(workbench_under_event)
                };
                if let Some(label) = label {
                    let _ =
                        app.emit_to(EventTarget::webview(&label), "trackpad-scroll-phase", stage);
                }
            }
        }
        event.as_ptr()
    });
    // The local monitor observes AppKit's main-thread scroll events and forwards them unchanged.
    let monitor = unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(
            NSEventMask::ScrollWheel | NSEventMask::Magnify,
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
