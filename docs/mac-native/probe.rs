use objc2::{rc::autoreleasepool, MainThreadMarker};
use objc2_app_kit::{NSFont, NSTextField};
use objc2_foundation::NSString;

fn main() {
    let main = MainThreadMarker::new().expect("AppKit main thread");
    autoreleasepool(|_| {
        let label = NSTextField::labelWithString(&NSString::from_str(""), main);
        assert!(!label.isEditable());
        assert!(label.window().is_none());
        for pt in [11., 13.] {
            label.setFont(Some(&NSFont::systemFontOfSize(pt)));
            for title in ["Dev · 修复审批", "Audit · 待你决定", "Claude Code / Codex", "实验组 👩‍💻 · 编译结果与回归检查"] {
                label.setStringValue(&NSString::from_str(title));
                label.sizeToFit();
                assert_eq!(label.stringValue().to_string(), title);
                let size = label.frame().size;
                assert!(size.width > 0. && size.height > 0.);
                println!("{pt}pt  {:.1} × {:.1}pt  {title}", size.width, size.height);
            }
        }
        assert!(label.window().is_none());
    });
}
