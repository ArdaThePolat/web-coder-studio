// make-icon.swift <out.png> [app|dev]: a page with one part marked in red pencil.
import Cocoa
let S: CGFloat = 1024, dev = CommandLine.arguments.count > 2 && CommandLine.arguments[2] == "dev"
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(S), pixelsHigh: Int(S), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
func rgb(_ h: Int) -> NSColor { NSColor(red: CGFloat(h >> 16 & 255) / 255, green: CGFloat(h >> 8 & 255) / 255, blue: CGFloat(h & 255) / 255, alpha: 1) }
func box(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ r: CGFloat, _ c: Int) { rgb(c).setFill(); NSBezierPath(roundedRect: NSRect(x: x, y: S - y - h, width: w, height: h), xRadius: r, yRadius: r).fill() }
let tile = NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 186, yRadius: 186)
NSGradient(starting: rgb(0x3A424B), ending: rgb(0x1C1F23))!.draw(in: tile, angle: -90)
box(280, 232, 464, 560, 30, 0xFFFFFF)
box(330, 286, 250, 40, 12, 0x1C1F23)
box(330, 350, 364, 20, 10, 0xC9CED4); box(330, 386, 300, 20, 10, 0xC9CED4)
for (i, h) in [70, 120, 96, 168].enumerated() { box(350 + CGFloat(i) * 86, 700 - CGFloat(h), 58, CGFloat(h), 8, i == 3 ? 0xE5482D : 0x9AA3AD) }
let ring = NSBezierPath(ovalIn: NSRect(x: 560, y: S - 734, width: 184, height: 246))
rgb(0xE5482D).setStroke(); ring.lineWidth = 22; ring.stroke()
if dev { tile.addClip(); rgb(0xF59E0B).setFill(); NSRect(x: 100, y: 100, width: 824, height: 74).fill() }
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
