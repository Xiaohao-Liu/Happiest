use std::{cell::RefCell, ptr::NonNull};

use block2::RcBlock;
use objc2::{rc::Retained, runtime::AnyObject};
use objc2_app_kit::{NSEvent, NSEventMask, NSEventPhase};
use tauri::{AppHandle, Emitter};

thread_local! {
    static MONITOR: RefCell<Option<Retained<AnyObject>>> = const { RefCell::new(None) };
}

pub fn install(app: AppHandle) {
    let callback = RcBlock::new(move |event: NonNull<NSEvent>| {
        // AppKit provides a live event for the duration of this block.
        let current = unsafe { event.as_ref() };
        if current.hasPreciseScrollingDeltas() {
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
                use tauri::Manager;
                let target = app
                    .get_focused_window()
                    .map(|win| win.label().to_owned())
                    .filter(|label| crate::windows::is_workbench_window(label))
                    .unwrap_or_else(|| "main".to_owned());
                let _ = app.emit_to(target, "trackpad-scroll-phase", stage);
            }
        }
        event.as_ptr()
    });
    // The local monitor observes AppKit's main-thread scroll events and forwards them unchanged.
    let monitor = unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(NSEventMask::ScrollWheel, &callback)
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
