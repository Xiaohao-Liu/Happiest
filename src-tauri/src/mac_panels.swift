import AppKit
import SwiftUI

// Only the visible sidebar samples the desktop. Keep the terminal and any
// docked views out of AppKit's behind-window filter, even during live resize.
private final class SidebarMaterial: NSVisualEffectView {
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
}

@_cdecl("happiest_sidebar_material")
func sidebarMaterial(_ parent: UnsafeMutableRawPointer, _ width: UInt32) -> Bool {
    let window = Unmanaged<NSWindow>.fromOpaque(parent).takeUnretainedValue()
    guard let content = window.contentView else { return false }
    let existing = content.subviews.first { $0 is SidebarMaterial }
    guard width > 0, !NSWorkspace.shared.accessibilityDisplayShouldReduceTransparency else {
        existing?.removeFromSuperview()
        window.backgroundColor = .windowBackgroundColor
        window.isOpaque = true
        return false
    }

    var frame = content.bounds
    frame.size.width = min(CGFloat(width), frame.width)
    if let existing {
        if existing.frame != frame { existing.frame = frame }
    } else {
        let material = SidebarMaterial(frame: frame)
        material.material = .sidebar
        material.blendingMode = .behindWindow
        material.state = .followsWindowActiveState
        material.autoresizingMask = [.height]
        window.isOpaque = false
        window.backgroundColor = .clear
        content.addSubview(material, positioned: .below, relativeTo: nil)
    }
    return true
}

private struct Entry: Decodable {
    let title: String
    let detail: String
    let symbol: String
    let search: String
    let selected: Bool
}

private struct Request: Decodable {
    let kind: String
    let title: String
    let dark: Bool
    let entries: [Entry]
}

private final class Panel: NSPanel {
    override var canBecomeKey: Bool { true }
}

private final class Results: ObservableObject {
    let rows: [Entry]
    @Published var indices: [Int]
    @Published var cursor = 0
    @Published var query = "" {
        didSet {
            let words = query.lowercased().split(whereSeparator: { $0.isWhitespace })
            indices = rows.indices.filter { i in
                let row = rows[i]
                let haystack = (row.title + " " + row.detail + " " + row.search).lowercased()
                return words.allSatisfy { haystack.contains($0) }
            }
            cursor = 0
        }
    }
    init(_ rows: [Entry]) {
        self.rows = rows
        indices = Array(rows.indices)
    }
    var current: Int? { indices.indices.contains(cursor) ? indices[cursor] : nil }
}

@available(macOS 12.0, *)
private struct PickerView: View {
    let request: Request
    @ObservedObject var results: Results
    let choose: (Int) -> Void
    @FocusState private var focused: Bool
    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Image(systemName: "magnifyingglass").foregroundColor(.secondary)
                TextField(request.title, text: $results.query)
                    .textFieldStyle(.plain).focused($focused).font(.system(size: 18))
                    .onSubmit { if let i = results.current { choose(i) } }
                Text("esc").font(.caption).foregroundColor(.secondary)
            }.padding(18)
            Divider()
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(spacing: 2) {
                        ForEach(results.indices, id: \.self) { i in
                            let item = results.rows[i]
                            Button { choose(i) } label: {
                                HStack(spacing: 10) {
                                    Image(systemName: item.symbol).frame(width: 23)
                                    Text(item.title).lineLimit(1)
                                    Spacer()
                                    Text(item.detail).lineLimit(1).truncationMode(.middle)
                                        .font(.caption).foregroundColor(.secondary)
                                    if results.current == i { Image(systemName: "return") }
                                }.padding(.horizontal, 10).frame(height: 36)
                                    .background(RoundedRectangle(cornerRadius: 8)
                                        .fill(results.current == i ? Color.accentColor.opacity(0.17) : .clear))
                                    .contentShape(Rectangle())
                            }.buttonStyle(.plain).id(i)
                        }
                        if results.indices.isEmpty { Text("—").foregroundColor(.secondary).padding() }
                    }.padding(8)
                }.onChange(of: results.current) { value in
                    if let value = value { proxy.scrollTo(value) }
                }
            }
        }.onAppear { focused = true }
    }
}

private struct PreferencesView: View {
    let request: Request
    let choose: (Int) -> Void
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text(request.title).font(.headline)
                Spacer()
                Button(action: { choose(-1) }) { Image(systemName: "xmark.circle.fill") }
                    .buttonStyle(.plain).foregroundColor(.secondary).accessibilityLabel(Text("Close"))
            }
            Divider()
            ForEach(request.entries.indices.filter { request.entries[$0].selected }, id: \.self) { selected in
                let group = request.entries[selected].detail
                HStack(spacing: 12) {
                    Text(group).frame(width: 112, alignment: .leading)
                    Picker(group, selection: Binding(get: { selected }, set: choose)) {
                        ForEach(request.entries.indices.filter { request.entries[$0].detail == group }, id: \.self) { i in
                            Text(request.entries[i].title).tag(i)
                        }
                    }.labelsHidden().pickerStyle(.segmented)
                }
            }
            Divider()
            if let i = request.entries.firstIndex(where: { $0.symbol == "gearshape" }) {
                Button(action: { choose(i) }) {
                    Label(request.entries[i].title, systemImage: "gearshape")
                }.buttonStyle(.plain).foregroundColor(.secondary)
            }
        }.padding(22).frame(width: 454)
    }
}

private func panelSurface(_ view: NSView, panel: NSPanel) -> NSView {
    #if HAPPIEST_GLASS
    if #available(macOS 26.0, *) {
        // Let the system handle contrast and Reduce Transparency. Only the
        // panel gets a material, avoiding overlapping glass in the result list.
        let glass = NSGlassEffectView(frame: view.frame)
        glass.style = .regular
        glass.cornerRadius = 24
        glass.contentView = view
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        return glass
    }
    #endif
    let background = NSVisualEffectView(frame: view.frame)
    background.material = .popover
    background.state = .active
    background.addSubview(view)
    return background
}

// Keep the presenter alive until one result (including dismissal) reaches Rust.
private final class Presenter: NSObject, NSWindowDelegate {
    static var active: [ObjectIdentifier: Presenter] = [:]
    let panel = Panel()
    var completion: ((Int32) -> Void)?
    var monitor: Any?
    weak var owner: NSWindow?
    var closeToken: NSObjectProtocol?

    func finish(_ index: Int) {
        guard let callback = completion else { return }
        completion = nil
        if let monitor = monitor { NSEvent.removeMonitor(monitor) }
        if let token = closeToken { NotificationCenter.default.removeObserver(token) }
        if panel.parent != nil { owner?.removeChildWindow(panel) }
        panel.orderOut(nil)
        panel.contentView = nil
        Presenter.active.removeValue(forKey: ObjectIdentifier(panel))
        callback(Int32(index))
    }
    func windowDidResignKey(_ notification: Notification) { finish(-1) }
    func windowWillClose(_ notification: Notification) { finish(-1) }

    @objc func menuAction(_ item: NSMenuItem) { finish(item.tag) }

    @available(macOS 12.0, *)
    func show(_ request: Request, in window: NSWindow) {
        owner = window
        if request.kind == "menu" {
            let menu = NSMenu()
            for (index, row) in request.entries.enumerated() {
                let item = NSMenuItem(title: row.title, action: #selector(menuAction(_:)), keyEquivalent: "")
                item.image = NSImage(systemSymbolName: row.symbol, accessibilityDescription: nil)
                item.tag = index
                item.target = self
                menu.addItem(item)
            }
            menu.popUp(positioning: nil, at: NSEvent.mouseLocation, in: nil)
            finish(-1)
            return
        }
        let settings = request.kind == "appearance"
        let results = Results(request.entries)
        let choose: (Int) -> Void = { [weak self] i in
            DispatchQueue.main.async { self?.finish(i) }
        }
        panel.isReleasedWhenClosed = false
        panel.styleMask = [.titled, .fullSizeContentView]
        panel.titlebarAppearsTransparent = true
        panel.titleVisibility = .hidden
        panel.isMovableByWindowBackground = true
        panel.appearance = NSAppearance(named: request.dark ? .darkAqua : .aqua)
        panel.delegate = self
        let view: NSView = settings
            ? NSHostingView(rootView: PreferencesView(request: request, choose: choose))
            : NSHostingView(rootView: PickerView(request: request, results: results, choose: choose))
        let size = settings ? view.fittingSize : NSSize(width: min(610, window.frame.width - 20), height: min(410, window.frame.height - 20))
        view.frame = NSRect(origin: .zero, size: size)
        view.autoresizingMask = [.width, .height]
        panel.contentView = panelSurface(view, panel: panel)
        panel.setContentSize(size)
        panel.setFrameOrigin(NSPoint(x: window.frame.midX - size.width/2, y: window.frame.midY - size.height/2 + 16))
        Presenter.active[ObjectIdentifier(panel)] = self
        closeToken = NotificationCenter.default.addObserver(forName: NSWindow.willCloseNotification, object: window, queue: .main) { [weak self] _ in self?.finish(-1) }
        monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            guard let self = self, event.window === self.panel else { return event }
            if event.keyCode == 53 { self.finish(-1); return nil }
            if settings || self.panel.firstResponder.flatMap({ $0 as? NSTextView })?.hasMarkedText() == true { return event }
            if (event.keyCode == 125 || event.keyCode == 126) && !results.indices.isEmpty {
                let n = results.indices.count
                results.cursor = (results.cursor + (event.keyCode == 125 ? 1 : n-1)) % n
                return nil
            }
            return event
        }
        window.addChildWindow(panel, ordered: .above)
        panel.makeKeyAndOrderFront(nil)
    }
}

@_cdecl("happiest_present")
public func present(_ parent: UnsafeMutableRawPointer, _ text: UnsafePointer<CChar>, _ token: UnsafeMutableRawPointer,
                    _ reply: @escaping @convention(c) (UnsafeMutableRawPointer, Int32) -> Void) {
    guard #available(macOS 12.0, *),
          let request = try? JSONDecoder().decode(Request.self, from: Data(String(cString: text).utf8)) else { reply(token, -2); return }
    let presenter = Presenter()
    presenter.completion = { result in reply(token, result) }
    presenter.show(request, in: Unmanaged<NSWindow>.fromOpaque(parent).takeUnretainedValue())
}

// Short edits are attached to the window that requested them. The webview
// keeps the domain model and only applies the result after explicit submission.
private struct FormRequest: Decodable {
    struct Field: Decodable {
        let label: String
        let value: String
        let placeholder: String
        let limit: Int
    }
    let title: String
    let hint: String
    let submit: String
    let cancel: String
    let fields: [Field]
    let web: Bool
    let dark: Bool
}

private final class FormDraft: ObservableObject {
    @Published var values: [String]
    init(_ fields: [FormRequest.Field]) { values = fields.map(\.value) }
}

@available(macOS 12.0, *)
private struct EditorView: View {
    let request: FormRequest
    @ObservedObject var draft: FormDraft
    private var values: [String] { draft.values }
    let finish: ([String]?) -> Void
    @FocusState private var focused: Int?

    private var valid: Bool {
        guard zip(request.fields, values).allSatisfy({ $0.1.utf16.count <= $0.0.limit }) else { return false }
        guard request.web else { return true }
        guard let url = URLComponents(string: values[0].trimmingCharacters(in: .whitespacesAndNewlines)),
              let scheme = url.scheme?.lowercased(), ["http", "https"].contains(scheme),
              let host = url.host, !host.isEmpty else { return false }
        return url.user == nil && url.password == nil
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 8) {
                Image(systemName: request.web ? "globe" : "pencil").foregroundColor(.secondary)
                Text(request.title).font(.headline)
            }
            ForEach(request.fields.indices, id: \.self) { i in
                let field = request.fields[i]
                VStack(alignment: .leading, spacing: 5) {
                    HStack {
                        Text(field.label)
                        Spacer()
                        if values[i].utf16.count > field.limit {
                            Text("\(values[i].utf16.count) / \(field.limit)").foregroundColor(.red)
                        }
                    }
                    TextField(field.placeholder, text: $draft.values[i])
                        .textFieldStyle(.roundedBorder).focused($focused, equals: i)
                        .accessibilityLabel(Text(field.label))
                }
            }
            Text(request.hint).font(.callout).foregroundColor(.secondary).fixedSize(horizontal: false, vertical: true)
            HStack {
                Spacer()
                let cancel = Button(request.cancel) { finish(nil) }.keyboardShortcut(.cancelAction)
                let save = Button(request.submit) { if valid { finish(values) } }
                    .keyboardShortcut(.defaultAction).disabled(!valid)
                #if HAPPIEST_GLASS
                if #available(macOS 26.0, *) {
                    cancel.buttonStyle(.glass)
                    save.buttonStyle(.glassProminent)
                } else {
                    cancel
                    save
                }
                #else
                cancel
                save
                #endif
            }
        }.padding(22).frame(width: 410).onAppear { focused = 0 }
    }
}

@_cdecl("happiest_edit")
public func edit(_ parent: UnsafeMutableRawPointer, _ text: UnsafePointer<CChar>, _ token: UnsafeMutableRawPointer,
                 _ reply: @escaping @convention(c) (UnsafeMutableRawPointer, UnsafePointer<CChar>?) -> Void) {
    let window = Unmanaged<NSWindow>.fromOpaque(parent).takeUnretainedValue()
    guard #available(macOS 12.0, *), window.attachedSheet == nil,
          let request = try? JSONDecoder().decode(FormRequest.self, from: Data(String(cString: text).utf8)),
          (1...2).contains(request.fields.count) else { reply(token, nil); return }
    let sheet = NSPanel(contentRect: .zero, styleMask: [.titled], backing: .buffered, defer: false)
    sheet.isReleasedWhenClosed = false
    sheet.appearance = NSAppearance(named: request.dark ? .darkAqua : .aqua)
    var response = "{\"cancelled\":true}"
    let editor = EditorView(request: request, draft: FormDraft(request.fields)) { [weak sheet, weak window] values in
        guard let window = window, let sheet = sheet, sheet.sheetParent === window else { return }
        if let values = values, let data = try? JSONEncoder().encode(["values": values]) {
            response = String(decoding: data, as: UTF8.self)
        }
        window.endSheet(sheet)
    }
    let view = NSHostingView(rootView: editor)
    sheet.contentView = view
    sheet.setContentSize(view.fittingSize)
    let close = NotificationCenter.default.addObserver(forName: NSWindow.willCloseNotification, object: window, queue: .main) { [weak sheet, weak window] _ in
        if let sheet = sheet { window?.endSheet(sheet) }
    }
    window.beginSheet(sheet) { _ in
        NotificationCenter.default.removeObserver(close)
        response.withCString { reply(token, $0) }
    }
}
