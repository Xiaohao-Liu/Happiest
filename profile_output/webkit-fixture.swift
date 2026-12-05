import AppKit
import WebKit

final class Fixture: NSObject, NSApplicationDelegate {
    let window = NSWindow(
        contentRect: NSRect(x: 100, y: 100, width: 680, height: 540),
        styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false
    )
    let view = WKWebView()
    let start = ProcessInfo.processInfo.systemUptime

    func mark(_ phase: String) {
        print(String(format: "%.3f", ProcessInfo.processInfo.systemUptime - start), phase)
        fflush(stdout)
    }

    func applicationDidFinishLaunching(_ note: Notification) {
        window.title = "Happiest WebKit performance fixture"
        window.contentView = view
        window.orderFront(nil)
        runVariant(0)
    }

    func later(_ seconds: Double, _ action: @escaping () -> Void) {
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: action)
    }

    func runVariant(_ index: Int) {
        let name = index == 0 ? "before" : "after"
        guard let css = try? String(contentsOfFile: CommandLine.arguments[index + 1], encoding: .utf8) else { exit(2) }
        let rows = (0..<80).map { n in
            "<div class='machine-item session-item'><button class='nav-row session-row' aria-current='\(n == 0)'><span class='session-status \(n % 2 == 0 ? "running" : "waiting")'></span><span class='session-title'>Agent session \(n)</span></button></div>"
        }.joined()
        view.loadHTMLString("<meta charset='utf-8'><style>\(css)</style><aside class='sidebar' style='width:250px;height:480px'><div class='sidebar-scroll'><div class='space-session-list'><div class='session-group-rows'>\(rows)</div></div></div></aside>", baseURL: nil)
        window.deminiaturize(nil)
        window.orderFrontRegardless()
        later(2) { self.mark("\(name) foreground") }
        later(12) {
            self.view.evaluateJavaScript("document.documentElement.setAttribute('data-idle', '')", completionHandler: nil)
            self.mark("\(name) background")
        }
        later(22) {
            self.window.miniaturize(nil)
            self.mark("\(name) minimized")
        }
        later(32) {
            self.mark("\(name) end")
            if index == 0 { self.runVariant(1) }
            else { NSApp.terminate(nil) }
        }
    }
}

let application = NSApplication.shared
application.setActivationPolicy(.regular)
let fixture = Fixture()
application.delegate = fixture
application.run()
