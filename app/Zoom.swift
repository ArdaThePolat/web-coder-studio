// Pinching with two fingers on the trackpad zooms the page in the viewer. The pinch is taken before
// the web view sees it: WebKit would hand it to whichever frame is under the fingers, and that is
// the generated page.

import Cocoa

/// Report every pinch over `view`: how much it grows (1.05 = 5% larger) and where, from the view's top left.
/// Keep the returned monitor for as long as it should run.
func watchPinches(over view: NSView, then: @escaping (_ by: CGFloat, _ at: CGPoint) -> Void) -> Any? {
    NSEvent.addLocalMonitorForEvents(matching: .magnify) { [weak view] e in
        guard let view, e.window === view.window else { return e }
        var p = view.convert(e.locationInWindow, from: nil)
        if !view.isFlipped { p.y = view.bounds.height - p.y }
        guard view.bounds.contains(p) else { return e }
        then(max(0.5, 1 + e.magnification), p)
        return nil
    }
}
