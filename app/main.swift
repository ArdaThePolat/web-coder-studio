// Web Coder Studio: a window with a chat on the left and the page it makes on the right.
// The interface is web/ (plain HTML, CSS and JavaScript); this shell serves it, runs the model
// (Engine.swift), keeps the projects as files and writes exports (Export.swift).

import Cocoa
import WebKit
import UniformTypeIdentifiers

let info = Bundle.main.infoDictionary ?? [:]
let appName = info["CFBundleName"] as? String ?? "Web Coder Studio"
let devWeb = (info["StudioWeb"] as? String).map { URL(fileURLWithPath: $0) }     // dev app: the checkout's web/

/// studio://app/<path> → a file in web/. The preview's frame has no origin, hence the open CORS header.
final class WebFiles: NSObject, WKURLSchemeHandler {
    let root = (devWeb ?? Bundle.main.resourceURL!.appendingPathComponent("web")).standardizedFileURL
    let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "svg": "image/svg+xml", "png": "image/png", "json": "application/json", "csv": "text/csv"]
    func webView(_ w: WKWebView, start t: WKURLSchemeTask) {
        guard let url = t.request.url else { return }
        let path = url.path.isEmpty || url.path == "/" ? "index.html" : String(url.path.dropFirst())
        let f = root.appendingPathComponent(path).standardizedFileURL
        guard f.path.hasPrefix(root.path + "/"), let d = try? Data(contentsOf: f) else { t.didFailWithError(URLError(.fileDoesNotExist)); return }
        let type = types[f.pathExtension] ?? "application/octet-stream"
        t.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: [
            "Content-Type": type + (type.hasPrefix("text") ? "; charset=utf-8" : ""), "Content-Length": "\(d.count)",
            "Access-Control-Allow-Origin": "*", "Cache-Control": devWeb == nil ? "max-age=3600" : "no-store"])!)
        t.didReceive(d); t.didFinish()
    }
    func webView(_ w: WKWebView, stop t: WKURLSchemeTask) {}
}

/// A page read for the Web switch may move to another address on the internet, not to one on this network.
final class Redirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ s: URLSession, task: URLSessionTask, willPerformHTTPRedirection r: HTTPURLResponse, newRequest q: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        let h = (q.url?.host ?? "").lowercased()
        let near = !h.contains(".") || h.contains(":") || h.range(of: #"^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|0\.)|\.(local|internal|localhost|lan|home|corp|arpa)\.?$|^localhost\.$"#, options: .regularExpression) != nil
        completionHandler(near && h != task.originalRequest?.url?.host ? nil : q)
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandlerWithReply, WKUIDelegate, WKNavigationDelegate, NSWindowDelegate {
    let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent(appName)
    lazy var projects = support.appendingPathComponent("projects")
    lazy var engine = Engine(support: support)
    var window: NSWindow!, web: WKWebView!, activity: NSObjectProtocol?, pinches: Any?, glides: Any?, zoomed = false, ended: DispatchSourceSignal?

    func applicationDidFinishLaunching(_ n: Notification) {
        try? FileManager.default.createDirectory(at: projects, withIntermediateDirectories: true)
        let conf = WKWebViewConfiguration()
        conf.setURLSchemeHandler(WebFiles(), forURLScheme: "studio")
        conf.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "studio")
        conf.preferences.isElementFullscreenEnabled = true
        web = WKWebView(frame: .zero, configuration: conf)
        web.uiDelegate = self; web.navigationDelegate = self
        web.underPageBackgroundColor = .windowBackgroundColor
        if #available(macOS 13.3, *) { web.isInspectable = devWeb != nil }
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1360, height: 860), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = appName; window.minSize = NSSize(width: 820, height: 560)
        window.contentView = web; window.delegate = self; window.isReleasedWhenClosed = false
        window.center(); window.setFrameAutosaveName("main")
        menu()
        watchFingers()
        engine.onChange = { [weak self] s in self?.call("engine", s) }
        web.load(URLRequest(url: URL(string: "studio://app/index.html")!))
        window.makeKeyAndOrderFront(nil)
        engine.start()
        // asked to stop from outside: end as usual, or the model server would stay behind
        signal(SIGTERM, SIG_IGN)
        ended = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
        // from the run loop, not from this queue: the time limit in applicationShouldTerminate needs the queue
        ended?.setEventHandler { [weak self] in self?.told = true; RunLoop.main.perform { NSApp.terminate(nil) } }
        ended?.resume()
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ a: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ n: Notification) { engine.quit() }
    var told = false
    /// Closing in the middle of a page is asked about; what the interface has not saved yet is saved first.
    func applicationShouldTerminate(_ a: NSApplication) -> NSApplication.TerminateReply {
        if activity != nil && !told {
            window.makeKeyAndOrderFront(nil)
            let q = NSAlert(); q.messageText = "The model is still writing."
            q.informativeText = "If you quit now, finished sections of a new page are kept, and requests that wait are lost."
            q.addButton(withTitle: "Keep Writing"); q.addButton(withTitle: "Quit")
            if q.runModal() == .alertFirstButtonReturn { return .terminateCancel }
        }
        var done = false
        let quit = { if !done { done = true; a.reply(toApplicationShouldTerminate: true) } }
        web.callAsyncJavaScript("await window.studio?.flush()", arguments: [:], in: nil, in: .page) { _ in quit() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5, execute: quit)       // a page that hangs must not keep the app open
        return .terminateLater
    }
    func windowShouldClose(_ w: NSWindow) -> Bool { NSApp.terminate(nil); return false }

    /// Two fingers on the trackpad: pinches, and the glide after a slide.
    func watchFingers() {
        pinches = watchPinches(over: web) { [weak self] by, at in self?.call("pinch", ["by": by, "x": at.x, "y": at.y]) }
        glides = watchGlides(over: web) { [weak self] by, first in if self?.zoomed == true { self?.call("glide", ["x": by.x, "y": by.y, "first": first]) } }
    }

    /// window.studio.<name>(value) in the page
    func call(_ name: String, _ value: Any) {
        guard let d = try? JSONSerialization.data(withJSONObject: [value]), let s = String(data: d, encoding: .utf8) else { return }
        web.evaluateJavaScript("window.studio && window.studio.\(name) && window.studio.\(name)(\(s)[0])", completionHandler: nil)
    }

    // MARK: messages from the page

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage, replyHandler reply: @escaping (Any?, String?) -> Void) {
        // the generated page runs in a frame of this same view: only the studio's own page may ask for things
        guard m.frameInfo.isMainFrame, m.frameInfo.securityOrigin.protocol == "studio", let b = m.body as? [String: Any], let cmd = b["cmd"] as? String else { return reply(nil, "not allowed") }
        let text = b["text"] as? String ?? "", name = b["name"] as? String ?? ""
        switch cmd {
        case "engine": reply(engine.state, nil)
        case "start": engine.start(); reply(true, nil)
        case "model": if Engine.quants.contains(name) { engine.getModel(name) }; reply(true, nil)
        case "cancel": engine.cancelDownload(); reply(true, nil)
        case "busy":
            if b["on"] as? Bool == true { if activity == nil { activity = ProcessInfo.processInfo.beginActivity(options: .userInitiated, reason: "Writing a page") } }
            else if let a = activity { ProcessInfo.processInfo.endActivity(a); activity = nil; if !NSApp.isActive { NSApp.requestUserAttention(.informationalRequest) } }
            reply(true, nil)
        case "list":
            let files = (try? FileManager.default.contentsOfDirectory(at: projects, includingPropertiesForKeys: nil)) ?? []
            reply(files.filter { $0.pathExtension == "json" }.compactMap { try? String(contentsOf: $0, encoding: .utf8) }, nil)
        case "put":
            guard let f = project(name) else { return reply(nil, "bad name") }
            do { try text.write(to: f, atomically: true, encoding: .utf8); reply(true, nil) } catch { reply(nil, error.localizedDescription) }
        case "delete":
            guard let f = project(name) else { return reply(nil, "bad name") }
            do { try FileManager.default.trashItem(at: f, resultingItemURL: nil); reply(true, nil) } catch { reply(nil, error.localizedDescription) }
        case "save": save(name, reply) { url, done in do { try text.write(to: url, atomically: true, encoding: .utf8); done(nil) } catch { done(error.localizedDescription) } }
        case "pdf", "png":
            save(name, reply) { url, done in PageExport.run(kind: cmd, html: text, width: CGFloat(b["width"] as? Double ?? 1280), to: url, then: done) }
        case "browser":
            let f = FileManager.default.temporaryDirectory.appendingPathComponent("\(appName) preview.html")
            do { try text.write(to: f, atomically: true, encoding: .utf8); NSWorkspace.shared.open(f); reply(true, nil) } catch { reply(nil, error.localizedDescription) }
        case "zoomed": zoomed = b["on"] as? Bool == true; reply(true, nil)
        case "copy": NSPasteboard.general.clearContents(); NSPasteboard.general.setString(text, forType: .string); reply(true, nil)
        case "link": if let u = URL(string: text), ["http", "https"].contains(u.scheme ?? "") { NSWorkspace.shared.open(u) }; reply(true, nil)
        case "fetch": fetch(text, reply)
        case "title": window.title = name.isEmpty ? appName : "\(name) – \(appName)"; reply(true, nil)
        default: reply(nil, "unknown: \(cmd)")
        }
    }
    /// For the Web switch: one address, read without cookies or anything that says who asks.
    lazy var reader: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.httpCookieStorage = nil; c.urlCache = nil; c.timeoutIntervalForRequest = 12; c.timeoutIntervalForResource = 20
        c.httpAdditionalHeaders = ["User-Agent": "WebCoderStudio/0.1 (desktop app; reads pages its user asks for)", "Accept-Language": "en"]
        return URLSession(configuration: c, delegate: Redirects(), delegateQueue: nil)
    }()
    func fetch(_ address: String, _ reply: @escaping (Any?, String?) -> Void) {
        guard let u = URL(string: address), ["http", "https"].contains(u.scheme ?? "") else { return reply(nil, "not a web address") }
        reader.dataTask(with: u) { data, res, error in
            let type = (res?.mimeType ?? "").lowercased(), readable = type.hasPrefix("text/") || type.contains("json") || type.contains("xml")
            DispatchQueue.main.async {
                if let error { return reply(nil, error.localizedDescription) }
                guard readable, let data, data.count < 6_000_000 else { return reply(nil, "not a readable page (\(type))") }
                let text = String(data: data, encoding: .utf8) ?? String(data: data, encoding: .isoLatin1) ?? ""
                reply(["status": (res as? HTTPURLResponse)?.statusCode ?? 0, "text": text], nil)
            }
        }.resume()
    }
    func project(_ id: String) -> URL? { id.range(of: "^[a-z0-9-]{4,64}$", options: .regularExpression) == nil ? nil : projects.appendingPathComponent(id + ".json") }

    func save(_ name: String, _ reply: @escaping (Any?, String?) -> Void, write: @escaping (URL, @escaping (String?) -> Void) -> Void) {
        let p = NSSavePanel()
        p.nameFieldStringValue = name
        if let t = UTType(filenameExtension: (name as NSString).pathExtension) { p.allowedContentTypes = [t] }
        p.beginSheetModal(for: window) { r in
            guard r == .OK, let url = p.url else { return reply("", nil) }
            write(url) { error in error == nil ? reply(url.lastPathComponent, nil) : reply(nil, error) }
        }
    }

    // MARK: what a web view leaves to its app

    func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let o = NSOpenPanel(); o.allowsMultipleSelection = p.allowsMultipleSelection
        o.beginSheetModal(for: window) { completionHandler($0 == .OK ? o.urls : nil) }
    }
    func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = NSAlert(); a.messageText = "The page says"; a.informativeText = m; a.beginSheetModal(for: window) { _ in completionHandler() }
    }
    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert(); a.messageText = "The page asks"; a.informativeText = m; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        a.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn) }
    }
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let scheme = a.request.url?.scheme ?? ""
        // the studio stays where it is; the preview only ever shows the page it was given
        if a.targetFrame?.isMainFrame == true { return decisionHandler(scheme == "studio" ? .allow : .cancel) }
        decisionHandler(["blob", "about"].contains(scheme) ? .allow : .cancel)
    }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { w.reload() }

    // MARK: menus

    @objc func pick(_ i: NSMenuItem) { call("menu", i.representedObject as? String ?? "") }
    @objc func reloadApp() { web.reloadFromOrigin(); engine.push() }
    @objc func showFiles() { NSWorkspace.shared.open(projects) }
    func menu() {
        let bar = NSMenu()
        func add(_ title: String, _ items: [NSMenuItem]) { let m = NSMenu(title: title); m.items = items; let i = NSMenuItem(); i.submenu = m; bar.addItem(i); if title == "Window" { NSApp.windowsMenu = m } }
        func sys(_ t: String, _ s: Selector, _ k: String = "", _ mask: NSEvent.ModifierFlags = .command) -> NSMenuItem { let i = NSMenuItem(title: t, action: s, keyEquivalent: k); i.keyEquivalentModifierMask = mask; return i }
        func own(_ t: String, _ id: String, _ k: String = "", _ mask: NSEvent.ModifierFlags = .command) -> NSMenuItem { let i = sys(t, #selector(pick), k, mask); i.target = self; i.representedObject = id; return i }
        add(appName, [sys("About \(appName)", #selector(NSApplication.orderFrontStandardAboutPanel(_:))), .separator(), own("Settings…", "settings", ","), .separator(),
                      sys("Hide \(appName)", #selector(NSApplication.hide(_:)), "h"), .separator(), sys("Quit \(appName)", #selector(NSApplication.terminate(_:)), "q")])
        add("File", [own("New Page", "new", "n"), own("Attach Data…", "attach", "o"), .separator(),
                     own("Save Standalone Page…", "standalone", "s"), own("Save Source HTML…", "source", "s", [.command, .shift]), own("Export PDF…", "pdf", "e"), own("Export Picture…", "png", "e", [.command, .shift]),
                     .separator(), own("Open in Browser", "browser", "b"), sys("Show Project Files", #selector(showFiles)), .separator(), sys("Close", #selector(NSWindow.performClose(_:)), "w")])
        add("Edit", [own("Undo", "undo", "z"), own("Redo", "redo", "z", [.command, .shift])       /* the page knows whether typing or an edit is undone */, .separator(), sys("Cut", #selector(NSText.cut(_:)), "x"),
                     sys("Copy", #selector(NSText.copy(_:)), "c"), sys("Paste", #selector(NSText.paste(_:)), "v"), sys("Select All", #selector(NSText.selectAll(_:)), "a")])
        var view = [own("Preview", "preview", "1"), own("Code", "code", "2"), own("Data", "data", "3"), .separator(), own("Zoom In", "zoomIn", "+"), own("Zoom Out", "zoomOut", "-"), own("Fit to Window", "zoomFit", "0"), .separator(), own("Reload Page", "reload", "r"), own("Edit by Hand", "pick", "p", [.command, .shift]), own("Present Full Screen", "present", "f", [.command, .shift])]
        let plus = own("Zoom In", "zoomIn", "="); plus.isHidden = true; plus.allowsKeyEquivalentWhenHidden = true; view.append(plus)      // ⌘+ without shift
        if devWeb != nil { let r = sys("Reload Interface (dev)", #selector(reloadApp), "r", [.command, .option]); r.target = self; view += [.separator(), r] }
        add("View", view)
        add("Window", [sys("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"), sys("Zoom", #selector(NSWindow.performZoom(_:)))])
        NSApp.mainMenu = bar
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.activate(ignoringOtherApps: true)
app.run()
