// Isolated check of the web preview design snapshot (scripts/test-preview-snapshot.swift): an off-screen window that is never
// ordered in, the real page script in its isolated content world, and the same WKSnapshotConfiguration settings as web_preview_design.rs.
// Run: swiftc -O scripts/test-preview-snapshot.swift -o /tmp/snap && /tmp/snap "$PWD" /tmp
import AppKit
import WebKit

let repo = CommandLine.arguments[1]
let out = CommandLine.arguments[2]
let script = try! String(contentsOfFile: repo + "/extensions/dia-browser/design-capture.js", encoding: .utf8)
  + (try! String(contentsOfFile: repo + "/src-tauri/src/web-preview-design.js", encoding: .utf8))
let html = """
<!doctype html><meta name=viewport content="width=device-width"><style>body{margin:0;font:14px system-ui}
#top{position:absolute;left:40px;top:30px;width:200px;height:100px;background:rgb(0,0,255)}
#low{position:absolute;left:300px;top:1400px;width:160px;height:90px;background:rgb(255,0,0)}
#low i{position:absolute;left:0;top:0;width:20px;height:20px;background:rgb(0,255,0)}
#wide{position:absolute;left:600px;top:60px;width:900px;height:40px;background:rgb(255,200,0)}
.spacer{height:3000px}</style><div id=top></div><div id=low><i></i></div><div id=wide></div><div class=spacer></div>
"""
NSApplication.shared.setActivationPolicy(.prohibited)
let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 800, height: 600), styleMask: [.borderless], backing: .buffered, defer: false)
let web = WKWebView(frame: NSRect(x: 0, y: 0, width: 800, height: 600))
window.contentView = web
let world = WKContentWorld.world(name: "dev.happiest.preview-design")
var failures = 0
func check(_ ok: Bool, _ message: String) { print((ok ? "ok   " : "FAIL ") + message); if !ok { failures += 1 } }

@MainActor
func runInWorld(_ source: String, retainedWorld: WKContentWorld? = nil) async -> String {
  await withCheckedContinuation { continuation in
    autoreleasepool {
      let current = retainedWorld ?? WKContentWorld.world(name: "dev.happiest.preview-design-transient")
      web.evaluateJavaScript(source, in: nil, in: current) { result in
        continuation.resume(returning: (try? result.get()) as? String ?? "?")
      }
    }
  }
}
@MainActor
func run(_ source: String) async -> String { await runInWorld(source, retainedWorld: world) }
@MainActor
func shot(_ id: Int) async -> (NSBitmapImageRep?, [String: Double]) {
  let measured = await run("globalThis.happiestPreviewDesign?.measure(\(id)) ?? 'null'")
  guard let data = measured.data(using: .utf8), let rect = try? JSONSerialization.jsonObject(with: data) as? [String: Double] else { return (nil, [:]) }
  let configuration = WKSnapshotConfiguration()
  configuration.rect = NSRect(x: rect["x"]!, y: rect["y"]!, width: rect["width"]!, height: rect["height"]!)
  configuration.snapshotWidth = NSNumber(value: min(rect["width"]!, 1200))
  configuration.afterScreenUpdates = true
  let image = try? await web.takeSnapshot(configuration: configuration)
  _ = await run("happiestPreviewDesign.finishShot()")
  guard let tiff = image?.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff) else { return (nil, rect) }
  return (bitmap, rect)
}
func color(_ bitmap: NSBitmapImageRep, _ fx: Double, _ fy: Double) -> (Int, Int, Int) {
  let c = bitmap.colorAt(x: Int(Double(bitmap.pixelsWide - 1) * fx), y: Int(Double(bitmap.pixelsHigh - 1) * fy))!.usingColorSpace(.sRGB)!
  return (Int(c.redComponent * 255), Int(c.greenComponent * 255), Int(c.blueComponent * 255))
}
func near(_ a: (Int, Int, Int), _ b: (Int, Int, Int)) -> Bool { abs(a.0 - b.0) < 64 && abs(a.1 - b.1) < 64 && abs(a.2 - b.2) < 64 }

final class Loader: NSObject, WKNavigationDelegate {
  var done: CheckedContinuation<Void, Never>?
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { done?.resume(); done = nil }
}
let loader = Loader()
web.navigationDelegate = loader

Task { @MainActor in
  await withCheckedContinuation { loader.done = $0; web.loadHTMLString(html, baseURL: nil) }
  let start = script + "\n;happiestPreviewDesign.resume(); 'null'"
  _ = await runInWorld(start)
  check(await runInWorld("typeof globalThis.happiestPreviewDesign") == "undefined", "reproduces lost picker state when a named world is not retained across native calls")
  let hostCount = "String(document.querySelectorAll('happiest-preview-design').length)"
  check(await run(hostCount) == "1", "the discarded world left an outline host in the document")
  _ = await run(start)
  _ = await run(start)
  check(await run(hostCount) == "1", "starting repeatedly recovers from orphan hosts without stacking outlines")
  check(await run("globalThis.happiestPreviewDesign?.read()") == "{\"items\":[],\"picking\":true}", "page script armed in the isolated world")
  let press = NSEvent.mouseEvent(with: .leftMouseDown, location: NSPoint(x: 100, y: 540), modifierFlags: [],
    timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
  web.mouseDown(with: press)
  var selectedId: Int?
  for _ in 0..<15 {
    let reading = Data((await run("happiestPreviewDesign.read()")).utf8)
    let state = (try? JSONSerialization.jsonObject(with: reading)) as? [String: Any]
    if let item = (state?["items"] as? [[String: Any]])?.first(where: { $0["selector"] as? String == "#top" }),
       let id = item["id"] as? Int {
      selectedId = id
      break
    }
    try? await Task.sleep(for: .milliseconds(35))
  }
  check(selectedId != nil, "trusted native mouse press selects without waiting for release")
  let release = NSEvent.mouseEvent(with: .leftMouseUp, location: NSPoint(x: 100, y: 540), modifierFlags: [],
    timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, eventNumber: 2, clickCount: 1, pressure: 0)!
  web.mouseUp(with: release)
  try? await Task.sleep(for: .milliseconds(100))
  check(await run("happiestPreviewDesign.read()") == "{\"items\":[],\"picking\":false}", "one pick stops selection and releasing the mouse does not select twice")
  // Register fixed elements in the isolated world for the snapshot geometry tests.
  _ = await run("const s = globalThis.happiestPreviewDesign; s.elements.set(2, document.querySelector('#low')); s.elements.set(3, document.querySelector('#wide')); 'null'")
  let marks = "{marks:[{key:'top',selector:'#top',number:1},{key:'low',selector:'#low',number:2}],selected:'top',dark:true}"
  let positions = await run("happiestPreviewDesign.annotations(\(marks))")
  check(positions.contains("\"key\":\"top\",\"found\":true,\"x\":40,\"y\":30") && positions.contains("\"key\":\"low\",\"found\":true,\"x\":null,\"y\":null"),
    "annotations identify visible and offscreen elements independently")
  let pinDown = NSEvent.mouseEvent(with: .leftMouseDown, location: NSPoint(x: 254, y: 560), modifierFlags: [],
    timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, eventNumber: 3, clickCount: 1, pressure: 1)!
  let pinUp = NSEvent.mouseEvent(with: .leftMouseUp, location: NSPoint(x: 254, y: 560), modifierFlags: [],
    timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, eventNumber: 4, clickCount: 1, pressure: 0)!
  web.mouseDown(with: pinDown)
  web.mouseUp(with: pinUp)
  var pinClicked = false
  for _ in 0..<15 {
    if (await run("happiestPreviewDesign.anchors()")).contains("\"clicked\":\"top\"") { pinClicked = true; break }
    try? await Task.sleep(for: .milliseconds(35))
  }
  check(pinClicked, "trusted mouse click on a numbered pin requests its floating editor")
  let (top, topRect) = await shot(selectedId ?? -1)
  check(topRect == ["x": 40, "y": 30, "width": 200, "height": 100], "visible element measured in view points: \(topRect)")
  if let top {
    top.size = NSSize(width: top.pixelsWide, height: top.pixelsHigh)
    check(near(color(top, 0.5, 0.5), (0, 0, 255)) && near(color(top, 0.02, 0.02), (0, 0, 255)) && near(color(top, 0.98, 0.98), (0, 0, 255)),
      "snapshot is exactly the blue element (\(top.pixelsWide)×\(top.pixelsHigh) px, centre \(color(top, 0.5, 0.5)))")
    try? top.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: out + "/top.png"))
  } else { check(false, "snapshot of visible element") }
  let (low, lowRect) = await shot(2)
  check(lowRect["width"] == 160 && lowRect["height"] == 90, "element below the fold is scrolled into view: \(lowRect)")
  check(await run("String(scrollY > 0)") == "true", "page scrolled for the off-screen element")
  if let low {
    check(near(color(low, 0.03, 0.03), (0, 255, 0)) && near(color(low, 0.6, 0.6), (255, 0, 0)), "snapshot orientation: green marker top-left, red body")
    check(low.pixelsWide >= 160, "output at backing scale (\(low.pixelsWide) px wide)")
    try? low.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: out + "/low.png"))
  } else { check(false, "snapshot of scrolled element") }
  let (_, wideRect) = await shot(3)
  check((wideRect["x"] ?? 0) + (wideRect["width"] ?? 0) <= 800, "wider-than-view element is clipped to the view: \(wideRect)")
  let jumped = await run("happiestPreviewDesign.annotations({...\(marks),jump:'low'})")
  check(jumped.contains("\"key\":\"low\",\"found\":true,\"x\":") && !jumped.contains("\"key\":\"low\",\"found\":true,\"x\":null"),
    "jump from the overview scrolls the matching element back into view")
  _ = await run("globalThis.happiestPreviewDesign.stop()")
  check(await run("globalThis.happiestPreviewDesign.read()") == "{\"items\":[],\"picking\":false}", "stop ends picking")
  check(await run(hostCount) == "1", "stopping selection leaves saved annotation outlines visible")
  _ = await run("happiestPreviewDesign.clear()")
  check(await run(hostCount) == "0", "closing design mode removes every outline")
  _ = await run("scrollTo(0, 0); globalThis.pagePresses = 0; document.body.addEventListener('pointerdown', () => pagePresses++); 'null'")
  web.mouseDown(with: press)
  web.mouseUp(with: release)
  for _ in 0..<15 {
    if await run("String(pagePresses)") == "1" { break }
    try? await Task.sleep(for: .milliseconds(35))
  }
  check(await run("String(pagePresses)") == "1", "a native mouse press reaches the page again after stop, even after an orphaned picker")
  check((try? await web.evaluateJavaScript("typeof globalThis.happiestPreviewDesign")) as? String == "undefined", "page world cannot see the design script")
  check(!window.isVisible, "test window was never shown")
  exit(failures == 0 ? 0 : 1)
}
NSApplication.shared.run()
