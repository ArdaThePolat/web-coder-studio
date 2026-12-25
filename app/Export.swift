// PDF and picture of a page: it is loaded in a web view of its own, off screen, and drawn.
//
// Why not print it: WKWebView's print operation adds blank pages to some decks, prints others empty
// and sometimes never ends; and in a PDF that WebKit writes, gradients lose their transparency (a
// faint wash turns solid). So every PDF page is a sharp picture of the page, with the text of
// WebKit's own PDF laid over it unseen, so that it can be selected and searched.

import Cocoa
import WebKit

final class PageExport: NSObject, WKNavigationDelegate {
    private static var running: Set<PageExport> = []
    private let kind: String, url: URL, then: (String?) -> Void
    private let web: WKWebView, window: NSWindow
    private var landscape = false, margin: CGFloat = 0, ground = CGColor.white

    /// kind: "pdf" or "png"; `then` gets an error message, or nil when the file is written.
    static func run(kind: String, html: String, width: CGFloat, to url: URL, then: @escaping (String?) -> Void) {
        let e = PageExport(kind, width, url, then)
        running.insert(e)
        e.landscape = html.range(of: #"@page[^{]*\{[^}]*landscape"#, options: [.regularExpression, .caseInsensitive]) != nil
        // a page whose print styles drop its padding counts on the paper's margin
        if !e.landscape, html.range(of: "@media print") != nil {
            e.margin = pageMargin(html) ?? 28
        }
        // an address of its own (one that leads nowhere): without one, localStorage throws and some pages stay blank
        e.web.loadHTMLString(html, baseURL: URL(string: "https://page.invalid/"))
        DispatchQueue.main.asyncAfter(deadline: .now() + 60) { e.finish("The page took too long to load.") }
    }

    /// The margin an @page rule asks for, in points: "14mm" → 39.7
    private static func pageMargin(_ html: String) -> CGFloat? {
        guard let r = html.range(of: #"@page[^{]*\{[^}]*?margin:\s*[\d.]+(mm|cm|in|px)"#, options: .regularExpression) else { return nil }
        let points: [String: Double] = ["mm": 2.835, "cm": 28.35, "in": 72, "px": 0.75]
        let value = html[r].split(separator: ":").last.map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
        guard let n = Double(value.dropLast(2)), let unit = points[String(value.suffix(2))] else { return nil }
        return min(CGFloat(n * unit), 72)
    }

    private init(_ k: String, _ width: CGFloat, _ u: URL, _ t: @escaping (String?) -> Void) {
        kind = k; url = u; then = t
        let conf = WKWebViewConfiguration(); conf.websiteDataStore = .nonPersistent()
        // animations do not run off screen: charts.js draws at once when it sees this
        conf.userContentController.addUserScript(WKUserScript(source: "window.__studioStill = true", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: width, height: 900), configuration: conf)
        window = NSWindow(contentRect: web.frame, styleMask: .borderless, backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.contentView = web
        super.init()
        web.navigationDelegate = self
        window.setFrameOrigin(NSPoint(x: -20000, y: -20000)); window.orderBack(nil)
    }

    private func soon(_ s: Double, _ f: @escaping () -> Void) { DispatchQueue.main.asyncAfter(deadline: .now() + s, execute: f) }

    func webView(_ w: WKWebView, didFinish n: WKNavigation!) {
        soon(1.5) { self.kind == "pdf" ? self.pdf() : self.png() }       // entrance animations and web fonts settle first
    }
    /// The page is drawn where it was loaded: it may not go anywhere else.
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(["page.invalid", nil].contains(a.request.url?.host) ? .allow : .cancel)
    }
    func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { finish(e.localizedDescription) }

    // MARK: PDF

    private func pdf() {
        web.mediaType = "print"
        let width: CGFloat = landscape ? 1123 : 1000         // A4 landscape in CSS pixels, or a page's desktop layout
        window.setContentSize(NSSize(width: width, height: landscape ? 794 : 1414))
        web.evaluateJavaScript("dispatchEvent(new Event('beforeprint'))", completionHandler: nil)
        soon(0.7) {
            // only what is inside the view can be drawn, so the view grows to hold everything
            self.web.evaluateJavaScript("Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)") { v, _ in
                let whole = min(max((v as? CGFloat) ?? 794, 794), 30000)
                self.window.setContentSize(NSSize(width: width, height: whole))
                self.soon(0.5) {
                    self.web.evaluateJavaScript(PageExport.sheets.replacingOccurrences(of: "MARGIN", with: "\(self.margin)")) { v, _ in
                        let boxes = (v as? [[Double]] ?? []).map { CGRect(x: $0[0], y: $0[1], width: $0[2], height: $0[3]) }
                        // the page's own colour, for what is left of a sheet below a cut
                        if self.margin == 0, let last = v as? [[Double]], let c = last.first?.suffix(3), last[0].count == 7 { let k = Array(c); self.ground = CGColor(red: k[0] / 255, green: k[1] / 255, blue: k[2] / 255, alpha: 1) }
                        guard !boxes.isEmpty, let out = CGContext(self.url as CFURL, mediaBox: nil, nil) else { return self.finish("The PDF could not be written.") }
                        self.draw(boxes, on: out)
                    }
                }
            }
        }
    }

    /// The boxes to draw, one per PDF page. A deck: its slides, the outermost elements that end a
    /// page and their siblings of the same kind. Any other page: A4 sheets, cut where no line of
    /// text, picture, row or small card is in the way.
    private static let sheets = """
    (() => {
      const box = (e) => { const r = e.getBoundingClientRect(); return [r.left + scrollX, r.top + scrollY, r.width, r.height]; };
      const ends = (e) => { const s = getComputedStyle(e); return ['page', 'always', 'left', 'right'].includes(s.breakAfter) || ['page', 'always'].includes(s.breakBefore); };
      const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 300 && r.height > 200; };
      let all = [...document.querySelectorAll('body *')].filter((e) => ends(e) && seen(e));
      all = all.filter((e) => !all.some((o) => o !== e && o.contains(e)));
      if (all.length) {
        const kind = all[0].classList[0];
        if (kind) for (const e of document.getElementsByClassName(kind)) if (seen(e) && !all.some((o) => o.contains(e) || e.contains(o))) all.push(e);
        return all.map(box).sort((a, b) => a[1] - b[1]);
      }
      const W = innerWidth, M = MARGIN, H = Math.floor(W * (841.89 - 2 * M) / (595.28 - 2 * M)), end = Math.max(...[...document.querySelectorAll('body, body *')].map((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && r.left < W ? r.bottom + scrollY : 0; }));
      const whole = [...document.querySelectorAll('body *')].map((e) => [e, box(e)]).filter(([e, b]) => b[3] > 2 && b[3] < H * 0.45 && (b[2] < W * 0.95 || !e.children.length)).map(([, b]) => b);
      const out = [];
      for (let y = 0; y < end - 4;) {
        let cut = y + H;
        if (cut < end) {
          for (let again = true; again;) { again = false; for (const b of whole) if (b[1] < cut - 1 && b[1] + b[3] > cut + 1) { cut = b[1]; again = true; } }
          if (cut < y + H * 0.4) cut = y + H;
        }
        out.push([0, y, W, Math.min(cut, end) - y]); y = cut;
      }
      const paint = [document.body, document.documentElement].map((e) => getComputedStyle(e).backgroundColor.match(/[\\d.]+/g).map(Number)).find((c) => c.length === 3 || c[3] > 0.9) || [255, 255, 255];
      out[0].push(...paint.slice(0, 3));
      return out;
    })()
    """

    private func draw(_ boxes: [CGRect], on out: CGContext) {
        guard let box = boxes.first else { out.closePDF(); return finish(nil) }
        let shot = WKSnapshotConfiguration(); shot.rect = box
        shot.snapshotWidth = NSNumber(value: Double(box.width) * 2 / Double(window.backingScaleFactor))
        web.takeSnapshot(with: shot) { image, error in
            guard let picture = image?.cgImage(forProposedRect: nil, context: nil, hints: nil) else { return self.finish(error?.localizedDescription ?? "A page could not be drawn.") }
            let text = WKPDFConfiguration(); text.rect = box
            self.web.createPDF(configuration: text) { r in
                // A4, except for a slide of another shape
                var paper = CGRect(x: 0, y: 0, width: self.landscape ? 841.89 : 595.28, height: 0)
                let m = self.margin, scale = (paper.width - 2 * m) / box.width
                paper.size.height = self.landscape ? box.height * scale : 841.89
                let place = CGRect(x: m, y: paper.height - m - box.height * scale, width: box.width * scale, height: box.height * scale)
                out.beginPage(mediaBox: &paper)
                out.interpolationQuality = .high
                out.setFillColor(self.ground); out.fill(paper)
                out.draw(picture, in: place)
                if case .success(let d) = r, let p = CGDataProvider(data: d as CFData), let page = CGPDFDocument(p)?.page(at: 1) {
                    let size = page.getBoxRect(.mediaBox)
                    out.setAlpha(0)
                    out.translateBy(x: place.minX, y: place.minY); out.scaleBy(x: place.width / size.width, y: place.height / size.height)
                    out.drawPDFPage(page)
                }
                out.endPage()
                self.draw(Array(boxes.dropFirst()), on: out)
            }
        }
    }

    // MARK: picture

    private func png() {
        web.evaluateJavaScript("Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)") { v, _ in
            let h = min(max((v as? CGFloat) ?? 900, 400), 16000)
            self.window.setContentSize(NSSize(width: self.web.frame.width, height: h))
            self.soon(0.8) {
                self.web.takeSnapshot(with: nil) { image, error in
                    guard let t = image?.tiffRepresentation, let png = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]) else { return self.finish(error?.localizedDescription ?? "The picture could not be made.") }
                    do { try png.write(to: self.url); self.finish(nil) } catch { self.finish(error.localizedDescription) }
                }
            }
        }
    }

    private func finish(_ error: String?) {
        guard PageExport.running.remove(self) != nil else { return }
        window.orderOut(nil); web.navigationDelegate = nil
        then(error)
    }
}
