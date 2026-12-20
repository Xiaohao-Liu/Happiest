import AppKit

// Compile together with src-tauri/src/mac_panels.swift. Never show the window.
@main
enum SidebarMaterialTest {
    @MainActor
    static func main() {
        NSApplication.shared.setActivationPolicy(.prohibited)
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1280, height: 900),
            styleMask: [.titled, .resizable, .fullSizeContentView],
            backing: .buffered, defer: false)
        window.titlebarAppearsTransparent = true
        window.isOpaque = false
        window.backgroundColor = .clear
        let content = window.contentView!
        content.addSubview(NSView(frame: content.bounds))
        let reduced = NSWorkspace.shared.accessibilityDisplayShouldReduceTransparency
        var previous: NSVisualEffectView?

        func check(_ width: UInt32) {
            let active = sidebarMaterial(Unmanaged.passUnretained(window).toOpaque(), width)
            content.layoutSubtreeIfNeeded()
            let effects = content.subviews.compactMap { $0 as? NSVisualEffectView }
            precondition(!window.isVisible)
            if width == 0 || reduced {
                precondition(effects.isEmpty && window.isOpaque && !active)
                previous = nil
                return
            }
            precondition(active && !window.isOpaque && effects.count == 1)
            let effect = effects[0]
            precondition(effect.frame == NSRect(x: 0, y: 0, width: CGFloat(width), height: content.bounds.height))
            precondition(effect.hitTest(NSPoint(x: 1, y: 1)) == nil && content.subviews.first === effect)
            if let previous { precondition(previous === effect) }
            previous = effect
        }

        check(0)
        check(252)
        check(252)
        window.setContentSize(NSSize(width: 1440, height: 920))
        if !reduced { precondition(previous?.frame.size == NSSize(width: 252, height: 920)) }
        check(108)
        check(0)
        check(232)
        check(0)
        print("PASS sidebar material, reduced transparency = \(reduced)")
    }
}
