use std::ptr;

use objc2::{
    class, msg_send,
    runtime::{AnyClass, AnyObject, Bool, ClassBuilder, Sel},
    sel,
};
use objc2_core_foundation::{CGPoint, CGRect, CGSize};
use objc2_core_graphics::{CGMutablePath, CGPath};
use serde::Deserialize;

#[derive(Deserialize)]
pub(super) struct OverlayRect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    radius: f64,
}

impl OverlayRect {
    pub(super) fn is_valid(&self) -> bool {
        [self.x, self.y]
            .into_iter()
            .all(|n| (-32_768.0..=32_768.0).contains(&n))
            && [self.width, self.height]
                .into_iter()
                .all(|n| (1.0..=32_768.0).contains(&n))
            && (0.0..=64.0).contains(&self.radius)
    }

    fn path_rect(&self, x: f64, y: f64, size: CGSize) -> CGRect {
        CGRect::new(
            CGPoint::new(self.x - x, size.height - (self.y - y) - self.height),
            CGSize::new(self.width, self.height),
        )
    }
}

fn local_path_point(point: CGPoint, bounds: CGRect, flipped: bool) -> CGPoint {
    let y = point.y - bounds.origin.y;
    CGPoint::new(
        point.x - bounds.origin.x,
        if flipped { bounds.size.height - y } else { y },
    )
}

extern "C-unwind" fn hit_test(view: &AnyObject, _: Sel, point: CGPoint) -> *mut AnyObject {
    // AppKit supplies the point in superview coordinates. Use the same path for input and paint.
    unsafe {
        let layer: *mut AnyObject = msg_send![view, layer];
        let mask: *mut AnyObject = msg_send![layer, mask];
        let path: *const CGPath = if mask.is_null() {
            ptr::null()
        } else {
            msg_send![mask, path]
        };
        if let Some(path) = path.as_ref() {
            let parent: *mut AnyObject = msg_send![view, superview];
            let local: CGPoint = msg_send![view, convertPoint: point, fromView: parent];
            let bounds: CGRect = msg_send![view, bounds];
            let flipped: Bool = msg_send![view, isFlipped];
            if !CGPath::contains_point(
                Some(path),
                ptr::null(),
                local_path_point(local, bounds, flipped.as_bool()),
                true,
            ) {
                return ptr::null_mut();
            }
        }
        msg_send![super(view, AnyClass::get(c"HappiestPreviewOverlayWebView").and_then(AnyClass::superclass).expect("preview view subclass")), hitTest: point]
    }
}

fn install_hit_test(view: &AnyObject) -> bool {
    let base = view.class();
    let overlay = match AnyClass::get(c"HappiestPreviewOverlayWebView") {
        Some(class) if class == base => return true,
        Some(class) if class.superclass() == Some(base) => class,
        Some(_) => return false,
        None => {
            let Some(mut class) = ClassBuilder::new(c"HappiestPreviewOverlayWebView", base) else {
                return false;
            };
            unsafe {
                class.add_method(
                    sel!(hitTest:),
                    hit_test as extern "C-unwind" fn(_, _, _) -> _,
                );
            }
            class.register()
        }
    };
    // Keep the Wry view and its delegates. This subclass adds no fields and only overrides hitTest:.
    unsafe {
        AnyObject::set_class(view, overlay);
    }
    true
}

pub(super) fn apply(view: &AnyObject, x: f64, y: f64, overlays: &[OverlayRect]) {
    // Called only in Tauri's main-thread webview callback.
    unsafe {
        let layer: *mut AnyObject = msg_send![view, layer];
        let Some(layer) = layer.as_ref() else { return };
        if overlays.is_empty() {
            let mask: *mut AnyObject = msg_send![layer, mask];
            if !mask.is_null() {
                let _: () = msg_send![class!(CATransaction), begin];
                let _: () = msg_send![class!(CATransaction), setDisableActions: Bool::YES];
                let _: () = msg_send![layer, setMask: ptr::null::<AnyObject>()];
                let _: () = msg_send![class!(CATransaction), commit];
            }
            return;
        }
        if !install_hit_test(view) {
            return;
        }
        let bounds: CGRect = msg_send![layer, bounds];
        let path = CGMutablePath::new();
        CGMutablePath::add_rect(
            Some(&path),
            ptr::null(),
            CGRect::new(CGPoint::new(0.0, 0.0), bounds.size),
        );
        for overlay in overlays {
            let rect = overlay.path_rect(x, y, bounds.size);
            CGMutablePath::add_rounded_rect(
                Some(&path),
                ptr::null(),
                rect,
                overlay.radius,
                overlay.radius,
            );
        }
        let mask: *mut AnyObject = msg_send![class!(CAShapeLayer), layer];
        let rule: *mut AnyObject =
            msg_send![class!(NSString), stringWithUTF8String: c"even-odd".as_ptr()];
        let _: () = msg_send![mask, setFrame: bounds];
        let _: () = msg_send![mask, setFillRule: rule];
        let _: () = msg_send![mask, setPath: &*path as *const CGMutablePath];
        let _: () = msg_send![class!(CATransaction), begin];
        let _: () = msg_send![class!(CATransaction), setDisableActions: Bool::YES];
        let _: () = msg_send![layer, setMask: mask];
        let _: () = msg_send![class!(CATransaction), commit];
    }
}
