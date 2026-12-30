// Draw the real menu model offscreen. Never install a system status item or present a window.
import AppKit

@main struct Preview {
    static func main() throws {
        let app = NSApplication.shared
        app.setActivationPolicy(.prohibited)
        let dir = URL(fileURLWithPath: CommandLine.arguments[1])
        let controller = HappiestMenu.shared
        controller.loadLogos(try Dictionary(uniqueKeysWithValues: ["claude","codex","antigravity"].map { name in
            (name,try String(contentsOfFile:"public/agents/"+name+".svg",encoding:.utf8))
        }))
        for lang in ["zh","en"] {
            let data = try Data(contentsOf: dir.appendingPathComponent(lang+".json"))
            var json = try JSONSerialization.jsonObject(with:data) as! [String:Any]
            json["limits"] = [["title":"⚠ Codex · 14%"],["title":"Claude Code · 72%"]]
            let model = try JSONDecoder().decode(MenuSnapshot.self,from:JSONSerialization.data(withJSONObject:json))
            func sample(_ running: Int, _ waiting: Int, _ offline: Int, _ enabled: Bool = true) throws -> MenuSnapshot {
                var input = json
                input["running"] = running
                input["waiting"] = waiting
                input["offline"] = offline
                input["numbers"] = enabled
                return try JSONDecoder().decode(MenuSnapshot.self,from:JSONSerialization.data(withJSONObject: input))
            }
            let idle = try sample(0,0,0), off = try sample(4,3,2,false)
            precondition(idle.icon().size.width == 16 && off.icon().size.width == 16)
            let single = try [sample(4,0,0), sample(0,3,0), sample(0,0,2)]
            let pair = try sample(4,3,0)
            let triple = try sample(4,3,2)
            let wide = try sample(100,33,22)
            let width1 = single[0].icon().size.width
            precondition(width1 > 16 && single.allSatisfy { $0.icon().size.width == width1 })
            precondition(pair.icon().size.width == 2 * width1 - 16)
            precondition(triple.icon().size.width == 3 * width1 - 32)
            precondition(wide.icon().size.width > triple.icon().size.width)
            let previous = NSAttributedString(string:lang=="zh" ? " 运行 4  ·  待处理 3":" 4 running  ·  3 pending",
                attributes:[.font:NSFont.monospacedDigitSystemFont(ofSize:13,weight:.medium)])
            let oldWidth = ceil(18 + previous.size().width)
            let newWidth = pair.icon().size.width
            precondition(newWidth < oldWidth * 0.75)
            print(lang, "content @1x", oldWidth, "->", newWidth, "@2x", oldWidth*2, "->", newWidth*2)
            let closed = controller.makeMenu(model,true)
            precondition(closed.items[0].title.contains(lang == "zh" ? "可能过期" : "out of date"))
            let menu = controller.makeMenu(model,false)
            precondition(menu.items.first?.view is MenuInfo)
            precondition(menu.items.filter { !$0.isEnabled && !$0.isSeparatorItem }.allSatisfy { $0.view is MenuInfo })
            precondition(menu.items.filter { $0.action != nil }.allSatisfy { $0.view == nil && $0.isEnabled })
            precondition(menu.items.compactMap { ($0.representedObject as? [String])?.first }.allSatisfy {
                ["open","search","new","settings","quit","attention","inbox","room","todos","session","card"].contains($0)
            })
            controller.menuWillOpen(menu)
            precondition(menu.items.first?.isEnabled == false && menu.items.last?.keyEquivalent == "q")
            precondition(menu.items.contains { $0.image != nil })
            precondition(model.icon().isTemplate && model.icon().size.height == 16)
            for dark in [true,false] {
                let theme = dark ? "dark":"light"
                let appearance = NSAppearance(named: dark ? .darkAqua:.aqua)!
                let width:CGFloat = 412
                let height = menu.items.reduce(CGFloat(50)){ $0 + ($1.view?.frame.height ?? ($1.isSeparatorItem ? 11:24)) }
                let size = NSSize(width:width,height:height)
                let image = NSImage(size:size)
                let view = NSView(frame:NSRect(origin:.zero,size:size))
                view.appearance = appearance
                image.lockFocusFlipped(true)
                appearance.performAsCurrentDrawingAppearance {
                    NSColor.windowBackgroundColor.setFill()
                    NSBezierPath(roundedRect:view.bounds,xRadius:12,yRadius:12).fill()
                    let icon = model.icon()
                    let mask = NSImage(size:icon.size); mask.lockFocus(); icon.draw(at:.zero,from:.zero,operation:.sourceOver,fraction:1); NSColor.labelColor.setFill(); NSRect(origin:.zero,size:icon.size).fill(using:.sourceIn); mask.unlockFocus(); mask.draw(in:NSRect(x:width-icon.size.width-14,y:8,width:icon.size.width,height:16), from:.zero,operation:.sourceOver,fraction:1,respectFlipped:true,hints:nil)
                    var y:CGFloat=34
                    for item in menu.items {
                        if let info = item.view as? MenuInfo {
                            info.paint(NSRect(x:0,y:y,width:width,height:info.frame.height))
                            y += info.frame.height
                            continue
                        }
                        precondition(item.isEnabled || item.isSeparatorItem)
                        if item.isSeparatorItem {
                            NSColor.separatorColor.setFill()
                            NSRect(x:12,y:y+5,width:width-24,height:1).fill()
                            y += 11; continue
                        }
                        let heading = item.action == nil && !item.title.contains("·")
                        let attrs:[NSAttributedString.Key: Any] = [
                            .font: heading ? NSFont.systemFont(ofSize:11,weight:.semibold) : NSFont.menuFont(ofSize:13),
                            .foregroundColor:item.isEnabled ? NSColor.labelColor : NSColor.secondaryLabelColor]
                        item.image?.draw(in:NSRect(x:14,y:y+3,width:16,height:16),from:.zero,operation:.sourceOver,fraction:1,respectFlipped:true,hints:nil)
                        let label = NSMutableAttributedString(attributedString:item.attributedTitle!)
                        label.draw(at:NSPoint(x:item.image == nil ? 16:37,y:y+3))
                        if !item.keyEquivalent.isEmpty {
                            ("⌘"+item.keyEquivalent.uppercased() as String).draw(at:NSPoint(x:width-42,y:y+3),withAttributes:attrs)
                        }
                        y += 24
                    }
                }
                image.unlockFocus()
                let bitmap = NSBitmapImageRep(data:image.tiffRepresentation!)!
                try bitmap.representation(using:.png,properties:[:])!.write(to:dir.appendingPathComponent("menu-"+lang+"-"+theme+".png"))
            }
            controller.menuDidClose(menu)
        }
    }
}
