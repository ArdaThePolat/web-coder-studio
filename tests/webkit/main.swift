// The studio in WebKit, as in the app, given pinches and swipes like a trackpad's. run.sh puts this in
// place of the last lines of app/main.swift. Headless Chrome cannot see what goes wrong only here.
setbuf(stdout, nil)
let app = NSApplication.shared; app.setActivationPolicy(.accessory)
let delegate = AppDelegate()
let conf = WKWebViewConfiguration(); conf.websiteDataStore = .nonPersistent()
conf.setURLSchemeHandler(WebFiles(), forURLScheme: "studio")
conf.userContentController.addScriptMessageHandler(delegate, contentWorld: .page, name: "studio")
// the window stays behind the others: its first click counts all the same
final class Behind: WKWebView { override func acceptsFirstMouse(for e: NSEvent?) -> Bool { true } }
let web = Behind(frame: NSRect(x: 0, y: 0, width: 1360, height: 860), configuration: conf)
let w = NSWindow(contentRect: web.frame, styleMask: [.titled], backing: .buffered, defer: false)
w.contentView = web; w.setFrameOrigin(NSPoint(x: -20000, y: 40)); w.orderBack(nil)       // out of reach of the real mouse
delegate.web = web; delegate.window = w; web.navigationDelegate = delegate; web.uiDelegate = delegate
delegate.watchFingers()
conf.userContentController.addUserScript(WKUserScript(source: "addEventListener('message', (e) => { if (e.data?.studio === 'spot' && !e.data.none) window.__spot = e.data; })", injectionTime: .atDocumentStart, forMainFrameOnly: true))
web.load(URLRequest(url: URL(string: "studio://app/index.html")!))

var failed = 0
func ok(_ name: String, _ yes: Bool, _ more: String = "") { if !yes { failed += 1 }; print((yes ? "ok    " : "FAIL  ") + name + (yes ? "" : "  [\(more)]")) }
@MainActor func js(_ s: String) async -> String { do { return "\(try await web.callAsyncJavaScript(s, contentWorld: .page) ?? "nil")" } catch { return "ERR \(error)" } }
@MainActor func numbers(_ s: String) async -> [Double] { await js(s).split(separator: " ").compactMap { Double($0) } }
func nap(_ s: Double) async { try? await Task.sleep(nanoseconds: UInt64(s * 1e9)) }

typealias SetPlace = @convention(c) (CGEvent, CGPoint) -> Void
let setPlace = unsafeBitCast(dlsym(UnsafeMutableRawPointer(bitPattern: -2), "CGEventSetWindowLocation")!, to: SetPlace.self)
@MainActor func post(_ c: CGEvent, _ at: CGPoint) {
    c.setIntegerValueField(CGEventField(rawValue: 51)!, value: Int64(w.windowNumber))
    setPlace(c, CGPoint(x: at.x, y: w.frame.height - at.y)); app.sendEvent(NSEvent(cgEvent: c)!)
}
@MainActor func pinch(_ mag: Double, _ phase: Int64, _ at: CGPoint) {
    let c = CGEvent(source: nil)!; c.type = CGEventType(rawValue: 29)!
    for (f, v) in [(110, 8), (132, phase)] as [(UInt32, Int64)] { c.setIntegerValueField(CGEventField(rawValue: f)!, value: v) }
    c.setDoubleValueField(CGEventField(rawValue: 113)!, value: mag); post(c, at)
}
@MainActor func scroll(_ dx: Int32, _ dy: Int32, phase: Int64 = 0, glide: Int64 = 0, _ at: CGPoint) {
    let c = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2, wheel1: dy, wheel2: dx, wheel3: 0)!
    c.setIntegerValueField(.scrollWheelEventIsContinuous, value: 1)
    c.setIntegerValueField(.scrollWheelEventScrollPhase, value: phase); c.setIntegerValueField(.scrollWheelEventMomentumPhase, value: glide); post(c, at)
}
/// Fingers down, n moves of dx, dy, fingers up; then the glide.
@MainActor func swipe(_ dx: Int32, _ dy: Int32, _ n: Int, glide: Bool = true, _ p: CGPoint) async {
    scroll(0, 0, phase: 128, p); scroll(dx, dy, phase: 1, p)
    for _ in 1..<n { await nap(0.01); scroll(dx, dy, phase: 2, p) }
    scroll(0, 0, phase: 4, p); await nap(0.01)
    if glide { scroll(dx, dy, glide: 1, p); for _ in 0..<4 { await nap(0.01); scroll(dx, dy, glide: 2, p) }; scroll(0, 0, glide: 3, p) }
    await nap(0.35)
}
/// The mouse, held down from one point of the web view to another.
@MainActor func drag(_ from: CGPoint, _ to: CGPoint, clicks: Int = 1) async {
    func send(_ t: NSEvent.EventType, _ p: CGPoint) {
        app.sendEvent(NSEvent.mouseEvent(with: t, location: CGPoint(x: p.x, y: 860 - p.y), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: w.windowNumber, context: nil, eventNumber: 0, clickCount: clicks, pressure: t == .leftMouseUp ? 0 : 1)!)
    }
    send(.leftMouseDown, from); await nap(0.03)
    if from != to { for i in 1...12 { let k = CGFloat(i) / 12; send(.leftMouseDragged, CGPoint(x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k)); await nap(0.02) }; await nap(0.3) }
    send(.leftMouseUp, to); await nap(0.05)
}
// where the page is: left, top of the frame in the window; how far it can slide; how far it has
let place = "const p=document.getElementById('pan'),b=document.querySelector('#sheet iframe:not(.next)').getBoundingClientRect();return [b.left,b.top,b.width,b.height,p.scrollLeft,p.scrollTop,p.scrollWidth-p.clientWidth,p.scrollHeight-p.clientHeight].join(' ')"

@MainActor func run() async {
    for _ in 0..<60 { await nap(0.25); if await js("return !!document.querySelector('#sheet iframe:not(.next)')") == "1" { break } }
    await nap(1); let p = CGPoint(x: 1000, y: 500), a = await numbers(place)
    pinch(0, 1, p); for _ in 0..<40 { pinch(0.015, 2, p); await nap(0.006) }; pinch(0, 4, p); await nap(0.4)
    let z = await numbers(place), k = z[2] / a[2]
    ok("a pinch zooms in", k > 1.7, "\(k)")
    ok("the page can be slid as far as it reaches", z[6] > a[2] * (k - 1) - 2 && z[7] > a[3] * (k - 1) - 2, "\(z)")
    ok("the point under the fingers stays", abs((p.x - z[0]) / k - (p.x - a[0])) < 2 && abs((860 - p.y - z[1]) / k - (860 - p.y - a[1])) < 2, "\(a) \(z)")
    await swipe(-10, 0, 10, glide: false, p); var b = await numbers(place); ok("fingers to the left show what is on the right", abs(b[4] - z[4] - 100) < 2 && b[5] == z[5], "\(z) \(b)")
    await swipe(-10, -10, 10, p); let c = await numbers(place); ok("it glides on after the fingers have left", abs(c[4] - b[4] - 150) < 2 && abs(c[5] - b[5] - 150) < 2, "\(b) \(c)")
    await swipe(-40, 0, 40, p); b = await numbers(place); ok("to the right edge", abs(b[4] - b[6]) < 2, "\(b)")
    await swipe(40, 40, 50, p); b = await numbers(place); ok("to the top left corner", b[4] < 1 && b[5] < 1, "\(b)")
    await swipe(0, -40, 40, p); b = await numbers(place); ok("to the bottom edge", abs(b[5] - b[7]) < 2, "\(b)")
    _ = await js("document.getElementById('zoom-now').click()"); await nap(0.3); b = await numbers(place); ok("fitted again, there is nothing to slide", b[2] == a[2] && b[6] == 0 && b[7] == 0, "\(b)")
    // carrying and sizing with the mouse. The page is the fixture's: words are where they are drawn
    guard ProcessInfo.processInfo.environment["PAGE"] == nil else { return }
    _ = await js("document.getElementById('pick').click()"); await nap(0.5)
    let top = await numbers("const b=document.querySelector('#sheet iframe:not(.next)').getBoundingClientRect();return b.left+' '+b.top"), at = { (x: CGFloat, y: CGFloat) in CGPoint(x: CGFloat(top[0]) + x, y: CGFloat(top[1]) + y) }
    let code = "return document.getElementById('code-text').value"
    await drag(at(100, 109), at(120, 40)); await nap(1.2); var s = await js(code)
    ok("words are carried above the heading", s.range(of: "Coffee rose")!.lowerBound < s.range(of: "<h1")!.lowerBound, String(s.suffix(900).prefix(300)))
    await drag(at(60, 100), at(60, 100)); await nap(0.4)
    let shown = await js("const n=document.getElementById('note');return (n.hidden?'hidden ':'')+getComputedStyle(n).visibility+' '+document.getElementById('note-what').textContent"); ok("a click opens the panel beside the part", shown.hasPrefix("visible Hero heading"), shown)
    let spot = await numbers("const b=document.querySelector('#sheet iframe:not(.next)').getBoundingClientRect(),p=window.__spot;return p?[b.left+p.x+p.w,b.top+p.y+p.h].join(' '):''")
    if spot.count == 2 { await drag(CGPoint(x: spot[0] + 1, y: spot[1] + 1), CGPoint(x: spot[0] - 20, y: spot[1] + 160)); await nap(1.2); s = await js(code); ok("its corner makes it larger", s.contains("fontSize: \""), String(s.suffix(900).prefix(300))) } else { ok("the part says where it is", false, "\(spot)") }
    // more than five seconds later, when WebKit has forgotten the click: keys, and Undo from the menu
    func key(_ code: UInt16, _ chars: String, _ flags: NSEvent.ModifierFlags = []) { for t in [NSEvent.EventType.keyDown, .keyUp] { w.sendEvent(NSEvent.keyEvent(with: t, location: .zero, modifierFlags: flags, timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: w.windowNumber, context: nil, characters: chars, charactersIgnoringModifiers: chars, isARepeat: false, keyCode: code)!) } }
    w.makeFirstResponder(web); _ = await js("document.querySelector('#sheet iframe:not(.next)').focus()"); await nap(6)
    for _ in 0..<3 { key(124, "\u{F703}"); await nap(0.08) }; await nap(1.4); s = await js(code)
    ok("the arrow keys nudge it, long after the click", s.contains("translate: \"3px 0px\""), String(s.suffix(900).prefix(300)))
    await nap(5.5); delegate.call("menu", "undo"); await nap(1.2); s = await js(code)
    ok("Undo from the menu takes that back", !s.contains("translate:"), String(s.suffix(900).prefix(300)))
}
Task { @MainActor in await run(); print(failed == 0 ? "\nall passed" : "\n\(failed) failed"); exit(failed == 0 ? 0 : 1) }
app.run()
