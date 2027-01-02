import AppKit

struct MenuSnapshot: Decodable {
    let enabled, numbers, zh: Bool
    let waiting, running, offline: Int
    let attention, active, rooms, limits: [Row]
    let todo: Row?
    struct Workspace: Decodable {
        let name: String
        let online, writable: Bool
    }
    let workspace: Workspace?
    struct Row: Decodable {
        let title: String
        let target: [String]?
        let agent: String?
        let since: Double?
        init(_ title: String, _ target: [String]? = nil) {
            self.title = title; self.target = target; agent = nil; since = nil
        }
    }

    func icon() -> NSImage {
        // One template keeps the glyphs and digits legible on the same wallpaper and selection.
        let font = NSFont.monospacedDigitSystemFont(ofSize: 13, weight: .semibold)
        let counts = numbers ? [running, waiting, offline] : []
        let badges = counts.enumerated().compactMap { index, count -> (Int, NSAttributedString)? in
            guard count > 0 else { return nil }
            return (index, NSAttributedString(string: String(count), attributes: [.font: font, .foregroundColor: NSColor.black]))
        }
        let width = badges.reduce(CGFloat(16)) { $0 + 22 + ceil($1.1.size().width) }
        let image = NSImage(size: NSSize(width: width, height: 16), flipped: true) { _ in
            NSColor.black.setStroke()
            let tile = NSBezierPath(roundedRect: NSRect(x: 0.75,y: 0.75,width: 14.5,height: 14.5), xRadius: 3.5,yRadius: 3.5)
            tile.lineWidth = 1.4; tile.stroke()
            let mark = NSBezierPath()
            mark.lineWidth = 1.35; mark.lineCapStyle = .round; mark.lineJoinStyle = .round
            mark.move(to: NSPoint(x: 4,y: 4.5)); mark.line(to: NSPoint(x: 6.7,y: 6.6)); mark.line(to: NSPoint(x: 4,y: 8.7))
            mark.move(to: NSPoint(x: 8.5,y: 8.6)); mark.line(to: NSPoint(x: 11.8,y: 8.6))
            mark.move(to: NSPoint(x: 5,y: 11.2)); mark.curve(to: NSPoint(x: 11,y: 11.2), controlPoint1: NSPoint(x: 7,y: 12.8), controlPoint2: NSPoint(x: 9,y: 12.8))
            mark.stroke()
            NSColor.black.setFill()
            var x: CGFloat = 16
            for (index, digits) in badges {
                x += 7
                let shape = NSBezierPath()
                shape.lineWidth = 1.4
                shape.lineCapStyle = .round
                shape.lineJoinStyle = .round
                if index == 1 {
                    shape.move(to: NSPoint(x:x+6.5,y:2))
                    shape.line(to: NSPoint(x:x+12.5,y:13))
                    shape.line(to: NSPoint(x:x+0.5,y:13))
                    shape.close()
                    shape.move(to: NSPoint(x:x+6.5,y:6))
                    shape.line(to: NSPoint(x:x+6.5,y:8.5))
                    shape.stroke()
                    NSBezierPath(ovalIn:NSRect(x:x+5.65,y:10,width:1.7,height:1.7)).fill()
                } else {
                    shape.appendOval(in:NSRect(x:x+0.75,y:2.25,width:11.5,height:11.5))
                    shape.stroke()
                    if index == 0 {
                        let play = NSBezierPath()
                        play.move(to: NSPoint(x:x+5,y:5))
                        play.line(to: NSPoint(x:x+9.5,y:8))
                        play.line(to: NSPoint(x:x+5,y:11))
                        play.close()
                        play.fill()
                    } else {
                        NSBezierPath(roundedRect:NSRect(x:x+3.5,y:7.2,width:6,height:1.6),xRadius:0.8,yRadius:0.8).fill()
                    }
                }
                digits.draw(at:NSPoint(x:x+15,y:round((16-digits.size().height)/2)))
                x += 15 + ceil(digits.size().width)
            }
            return true
        }
        image.isTemplate = true
        return image
    }

}

// Static sections use their own opaque text instead of NSMenu's dimmed disabled-item style.
// Clickable entries remain native for keyboard traversal, highlighting and VoiceOver.
final class MenuInfo: NSView {
    enum Content {
        case counts(MenuSnapshot)
        case heading(String, NSColor)
        case limit(String)
    }
    let content: Content
    override var isFlipped: Bool { true }
    init(_ info: Content, label: String) {
        content = info
        let height: CGFloat
        switch info {
        case .counts: height = 62
        case .heading: height = 24
        case .limit: height = 25
        }
        super.init(frame: NSRect(x: 0, y: 0, width: 328, height: height))
        autoresizingMask = [.width]
        setAccessibilityElement(true)
        setAccessibilityRole(.staticText)
        setAccessibilityLabel(label)
    }
    required init?(coder: NSCoder) { fatalError() }

    override func draw(_ dirtyRect: NSRect) {
        paint(bounds)
    }

    func paint(_ rect: NSRect) {
        func text(_ value: String, _ x: CGFloat, _ y: CGFloat, _ size: CGFloat, _ weight: NSFont.Weight) {
            value.draw(at: NSPoint(x: rect.minX + x, y: rect.minY + y),
                       withAttributes: [.font: NSFont.monospacedDigitSystemFont(ofSize: size, weight: weight),
                                        .foregroundColor: NSColor.labelColor])
        }
        func block(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ r: CGFloat, _ color: NSColor) {
            color.setFill()
            NSBezierPath(roundedRect: NSRect(x: rect.minX+x, y: rect.minY+y, width:w, height:h),
                         xRadius:r, yRadius:r).fill()
        }
        switch content {
        case .counts(let m):
            let labels = m.zh ? ["运行中","等你处理","离线机器"] : ["Running","Needs you","Offline"]
            let values = [m.running, m.waiting, m.offline]
            let colors: [NSColor] = [.systemGreen, .systemOrange, .systemRed]
            let stride = (rect.width-16)/3
            for i in 0..<3 {
                let x = 10 + CGFloat(i)*stride
                let tint = values[i] == 0 ? NSColor.systemGray : colors[i]
                block(x, 4, stride-4, 54, 9, tint.withAlphaComponent(0.14))
                block(x+10, 15, 7, 7, 3.5, tint)
                text(labels[i],x+22,10,12,.medium)
                text(String(values[i]),x+10,26,21,.semibold)
            }
        case .heading(let name, let tint):
            block(15,6,4,13,2,tint)
            text(name,26,4,13,.semibold)
        case .limit(let title):
            let parts = title.components(separatedBy: " · ")
            guard parts.count == 2, let n = Int(parts[1].dropLast()), (0...100).contains(n) else {
                text(title,15,4,13,.medium)
                return
            }
            text(parts[0],15,4,13,.medium)
            let width = rect.width-195
            block(130,10,width,6,3,NSColor.labelColor.withAlphaComponent(0.14))
            if n > 0 {
                block(130,10,width*CGFloat(n)/100,6,3,n < 20 ? .systemOrange : .systemTeal)
            }
            text(parts[1],rect.width-55,4,13,.semibold)
        }
    }
}

typealias MenuAction = @convention(c) (UnsafePointer<CChar>) -> Void

final class HappiestMenu: NSObject, NSMenuDelegate {
    static let shared = HappiestMenu()
    private var status: NSStatusItem?
    private var callback: MenuAction?
    private var snapshot: MenuSnapshot?
    private var tracking = false
    private var deferred: (MenuSnapshot, Bool)?
    private var timed: [(NSMenuItem, MenuSnapshot.Row)] = []
    private var logos = [String:NSImage]()

    @objc func selected(_ sender: NSMenuItem) {
        guard let target = sender.representedObject as? [String],
              let bytes = try? JSONEncoder().encode(target), let message = String(data: bytes, encoding: .utf8) else { return }
        NSApp.activate(ignoringOtherApps: true)
        message.withCString { callback?($0) }
    }

    private func style(_ item: NSMenuItem) {
        let title = NSMutableAttributedString(string: item.title, attributes: [.foregroundColor: NSColor.labelColor, .font: NSFont.menuFont(ofSize: 14)])
        let text = item.title as NSString
        let first = text.range(of: " · ")
        if first.location != NSNotFound {
            title.addAttribute(.font, value: NSFont.systemFont(ofSize: 14, weight: .semibold),
                               range: NSRange(location: 0, length: first.location))
        }
        item.attributedTitle = title
    }

    func menuWillOpen(_ menu: NSMenu) {
        tracking = true
        let now = Date().timeIntervalSince1970 * 1000
        for (item, row) in timed {
            let minutes = max(0, Int((now - (row.since ?? now)) / 60000))
            let duration = minutes == 0 ? "<1" : String(minutes)
            item.title = row.title + " " + duration + (snapshot?.zh == true ? " 分" : " min")
            style(item)
        }
    }

    func menuDidClose(_ menu: NSMenu) {
        tracking = false
        if let (model, stale) = deferred { deferred = nil; update(model, stale) }
    }

    func makeMenu(_ model: MenuSnapshot, _ stale: Bool) -> NSMenu {
        snapshot = model
        timed.removeAll()
        let menu = NSMenu()
        menu.autoenablesItems = false
        menu.delegate = self
        let zh = model.zh
        func add(_ row: MenuSnapshot.Row, key: String = "", info: MenuInfo.Content? = nil) {
            let item = NSMenuItem(title: row.title, action: row.target == nil ? nil : #selector(selected(_:)), keyEquivalent: key)
            item.target = self; item.representedObject = row.target; item.isEnabled = row.target != nil
            if let info = info {
                item.view = MenuInfo(info, label: row.title)
            } else {
                style(item)
            }
            if let agent = row.agent { item.image = logos[agent] }
            if row.since != nil { timed.append((item, row)) }
            menu.addItem(item)
        }
        func section(_ name: String, _ rows: [MenuSnapshot.Row], _ color: NSColor) {
            if rows.isEmpty { return }
            menu.addItem(.separator())
            add(.init(name), info: .heading(name, color))
            for row in rows.prefix(8) { add(row, info: row.target == nil ? .limit(row.title) : nil) }
        }
        if stale {
            let warning = zh ? "窗口已关闭，状态可能过期" : "Window closed. Status may be out of date."
            add(.init(warning), info: .heading(warning, .systemOrange))
        }
        if let host = model.workspace {
            let label = host.online
                ? (host.writable ? (zh ? "远程工作区" : "Remote workspace") : (zh ? "只读工作区" : "View only"))
                : (zh ? "主机已断开" : "Host disconnected")
            add(.init("\(label) · \(host.name.prefix(36))", ["settings", "workspace"]))
            menu.addItem(.separator())
        }
        if model.workspace?.online != false {
            add(.init(zh ? "运行中 \(model.running) · 等你处理 \(model.waiting) · 离线机器 \(model.offline)"
                         : "Running \(model.running) · Needs you \(model.waiting) · Offline machines \(model.offline)"), info: .counts(model))
            section(zh ? "等你处理" : "Needs you", model.attention, .systemOrange)
            let more = model.waiting - model.attention.count
            if more > 0 { add(.init(zh ? "还有 \(more) 项…" : "\(more) more…", ["attention"])) }
            section(zh ? "运行中" : "Running", model.active, .systemGreen)
            section("Rooms", model.rooms, .systemIndigo)
            if let todo = model.todo { section("Todos", [todo], .systemBlue) }
            section(zh ? "余量" : "Remaining", model.limits, .systemTeal)
            menu.addItem(.separator())
        }
        add(.init(zh ? "打开 Happiest" : "Open Happiest", ["open"]), key: "o")
        if model.workspace?.writable != false {
            add(.init(zh ? "新建会话…" : "New session…", ["new"]))
        }
        add(.init(zh ? "搜索…" : "Search…", ["search"]), key: "t")
        add(.init(zh ? "设置…" : "Settings…", ["settings"]))
        menu.addItem(.separator())
        add(.init(zh ? "退出 Happiest" : "Quit Happiest", ["quit"]), key: "q")
        return menu
    }

    func loadLogos(_ data: [String:String]) {
        guard logos.isEmpty else { return }
        for (name, svg) in data {
            if let image = NSImage(data: Data(svg.utf8)) {
                image.size = NSSize(width: 16, height: 16)
                logos[name] = image
            }
        }
    }
    func receive(_ model: MenuSnapshot, _ stale: Bool, _ action: @escaping MenuAction) {
        callback = action
        if tracking { deferred = (model, stale); return }
        update(model, stale)
    }
    private func update(_ model: MenuSnapshot, _ stale: Bool) {
        guard model.enabled else {
            if let status = status { NSStatusBar.system.removeStatusItem(status) }
            status = nil; snapshot = nil; timed.removeAll(); return
        }
        let item = status ?? NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        status = item
        item.button?.image = model.icon()
        item.button?.imagePosition = .imageOnly
        item.menu = makeMenu(model, stale)
        let description = "Happiest · " + (item.menu?.items.first?.title ?? "")
        item.button?.setAccessibilityLabel(description)
        item.button?.toolTip = description
    }
}

@_cdecl("happiest_menu_render")
public func happiestMenuRender(_ json: UnsafePointer<CChar>, _ stale: Bool,
    _ activate: @escaping @convention(c) (UnsafePointer<CChar>) -> Void) {
    struct Input: Decodable { let model: MenuSnapshot; let logos: [String:String]? }
    guard let value = try? JSONDecoder().decode(Input.self, from: Data(String(cString: json).utf8)) else { return }
    if let logos = value.logos { HappiestMenu.shared.loadLogos(logos) }
    HappiestMenu.shared.receive(value.model, stale, activate)
}
