// The model's side of the app: finds llama-server, downloads the model, keeps one server running
// and tells the page how it is going. Nothing here talks to the network except the download.

import Cocoa

final class Engine {
    enum Phase: String { case noEngine, noModel, downloading, starting, ready, failed }

    static let quants = ["Q8_0", "Q4_K_M"]
    let models = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".cache/web-coder-studio/models")
    let key = UUID().uuidString
    var onChange: (([String: Any]) -> Void)?

    private(set) var phase: Phase = .starting { didSet { push() } }
    private var message = "", port = 0, done: Int64 = 0, total: Int64 = 0
    private var server: Process?, download: Process?, log = "", generation = 0
    private let pidFile: URL
    private let defaults = UserDefaults.standard

    var quant: String {
        get { defaults.string(forKey: "quant").flatMap { Engine.quants.contains($0) ? $0 : nil } ?? Engine.quants[0] }
        set { defaults.set(newValue, forKey: "quant") }
    }

    init(support: URL) { pidFile = support.appendingPathComponent("server.pid") }

    func file(_ q: String) -> URL { models.appendingPathComponent("ccore-web-coder-\(q).gguf") }
    func has(_ q: String) -> Bool { FileManager.default.fileExists(atPath: file(q).path) }

    static func llamaServer() -> String? {
        let own = UserDefaults.standard.string(forKey: "llamaServer")
        return ([own].compactMap { $0 } + ["/opt/homebrew/bin/llama-server", "/usr/local/bin/llama-server"])
            .first { FileManager.default.isExecutableFile(atPath: $0) }
    }

    var state: [String: Any] {
        ["phase": phase.rawValue, "message": message, "done": done, "total": total, "quant": quant, "key": key,
         "base": "http://127.0.0.1:\(port)", "models": Engine.quants.map { ["id": $0, "present": has($0)] }]
    }
    func push() { let s = state; DispatchQueue.main.async { self.onChange?(s) } }

    // MARK: the server

    func start() {
        stopServer()
        guard let bin = Engine.llamaServer() else { phase = .noEngine; return }
        guard has(quant) else { if download == nil { phase = .noModel }; return }
        clearOrphan()
        guard let p = Engine.freePort() else { fail("No free port for the model server."); return }
        port = p; log = ""; message = ""; generation += 1
        let mine = generation, proc = Process(), err = Pipe()
        proc.executableURL = URL(fileURLWithPath: bin)
        proc.arguments = ["-m", file(quant).path, "--alias", "web-coder-studio", "--host", "127.0.0.1", "--port", String(p),
                          "--cors-origins", "studio://app"] + Engine.tuning
        var env = ProcessInfo.processInfo.environment
        env["LLAMA_API_KEY"] = key                       // so that no web page can use this server
        proc.environment = env
        proc.standardOutput = FileHandle.nullDevice; proc.standardError = err
        err.fileHandleForReading.readabilityHandler = { [weak self] h in
            let d = h.availableData
            if d.isEmpty { h.readabilityHandler = nil; return }
            DispatchQueue.main.async { self?.log = String(((self?.log ?? "") + String(decoding: d, as: UTF8.self)).suffix(6000)) }
        }
        proc.terminationHandler = { [weak self] _ in
            DispatchQueue.main.async {
                guard let self, self.generation == mine, self.server != nil else { return }
                self.server = nil
                self.fail("The model server stopped.\n" + self.lastErrors())
            }
        }
        do { try proc.run() } catch { fail("llama-server did not start: \(error.localizedDescription)"); return }
        server = proc
        try? "\(proc.processIdentifier)".write(to: pidFile, atomically: true, encoding: .utf8)
        phase = .starting
        waitUntilReady(mine)
    }

    /// Flags measured on an M4 Pro (docs/benchmarks.md): scripts/serve.sh uses the same file.
    static let tuning: [String] = {
        guard let u = Bundle.main.url(forResource: "server-flags", withExtension: "txt"), let t = try? String(contentsOf: u, encoding: .utf8) else { return [] }
        return t.split(separator: "\n").filter { !$0.hasPrefix("#") }.flatMap { $0.split(separator: " ").map(String.init) }
    }()

    private func waitUntilReady(_ mine: Int, since: Date = Date()) {
        var r = URLRequest(url: URL(string: "http://127.0.0.1:\(port)/health")!); r.timeoutInterval = 2
        URLSession.shared.dataTask(with: r) { [weak self] _, res, _ in
            let ok = (res as? HTTPURLResponse)?.statusCode == 200
            DispatchQueue.main.asyncAfter(deadline: .now() + (ok ? 0 : 0.4)) {
                guard let self, self.generation == mine, self.server != nil else { return }
                if ok { self.phase = .ready } else if Date().timeIntervalSince(since) > 300 { self.stopServer(); self.fail("The model did not load within five minutes.\n" + self.lastErrors()) } else { self.waitUntilReady(mine, since: since) }
            }
        }.resume()
    }

    private func lastErrors() -> String {
        let lines = log.split(separator: "\n").map(String.init)
        let bad = lines.filter { $0.contains(" E ") || $0.localizedCaseInsensitiveContains("error") }
        let said = (bad.isEmpty ? lines.suffix(3) : bad.suffix(3)).joined(separator: "\n")
        return log.contains("failed to load model") ? said + "\nIf the model file is damaged, delete it and it is downloaded again: \(file(quant).path)" : said
    }
    private func fail(_ m: String) { message = m; phase = .failed }

    func stopServer() {
        generation += 1
        guard let s = server else { return }
        server = nil
        if s.isRunning { s.terminate() }
        try? FileManager.default.removeItem(at: pidFile)
    }

    /// A server left behind by a crash of this app holds gigabytes: stop it, if it is really ours.
    private func clearOrphan() {
        guard let t = try? String(contentsOf: pidFile, encoding: .utf8), let pid = Int32(t), pid > 1 else { return }
        try? FileManager.default.removeItem(at: pidFile)
        let ps = Process(), out = Pipe()
        ps.executableURL = URL(fileURLWithPath: "/bin/ps"); ps.arguments = ["-p", "\(pid)", "-o", "ppid=,command="]
        ps.standardOutput = out
        guard (try? ps.run()) != nil else { return }
        let cmd = String(decoding: out.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
        // a server whose app still runs belongs to a second window of this app, not to a crash
        guard cmd.trimmingCharacters(in: .whitespaces).hasPrefix("1 ") else { return }
        if cmd.contains("llama-server") && cmd.contains("--alias web-coder-studio") { kill(pid, SIGTERM) }
    }

    static func freePort() -> Int? {
        let fd = socket(AF_INET, SOCK_STREAM, 0); guard fd >= 0 else { return nil }
        defer { close(fd) }
        var a = sockaddr_in(); a.sin_family = sa_family_t(AF_INET); a.sin_addr.s_addr = inet_addr("127.0.0.1"); a.sin_port = 0
        var len = socklen_t(MemoryLayout<sockaddr_in>.size)
        let ok = withUnsafeMutablePointer(to: &a) { p in
            p.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, len) == 0 && getsockname(fd, $0, &len) == 0 }
        }
        return ok ? Int(UInt16(bigEndian: a.sin_port)) : nil
    }

    // MARK: the model file

    func getModel(_ q: String) {
        quant = q
        if has(q) { start(); return }
        guard download == nil, let script = Bundle.main.url(forResource: "download-model", withExtension: "sh") else { return }
        stopServer()
        let p = Process(), out = Pipe(), err = Pipe()
        p.executableURL = URL(fileURLWithPath: "/bin/bash"); p.arguments = [script.path, q, models.path]
        p.standardOutput = out; p.standardError = err
        out.fileHandleForReading.readabilityHandler = { [weak self] h in
            let d = h.availableData
            if d.isEmpty { h.readabilityHandler = nil; return }
            guard let line = String(decoding: d, as: UTF8.self).split(separator: "\n").last else { return }
            let n = line.split(separator: " ").compactMap { Int64($0) }
            DispatchQueue.main.async {
                guard let self, self.download != nil else { return }
                if n.count == 2 { self.done = n[0]; self.total = n[1]; self.message = "" } else if line == "checking" { self.message = "Checking the file" }
                // the other model may be running meanwhile: then the download goes on without a word
                if self.server == nil { self.phase = .downloading }
            }
        }
        p.terminationHandler = { [weak self] p in
            let e = String(decoding: err.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
            DispatchQueue.main.async {
                guard let self, self.download === p else { return }
                self.download = nil
                if self.server != nil { self.push() } else if self.has(q) { self.start() } else { self.fail(e.replacingOccurrences(of: "error: ", with: "").trimmingCharacters(in: .whitespacesAndNewlines)) }
            }
        }
        download = p; done = 0; total = 0; message = ""
        do { try p.run(); phase = .downloading } catch { download = nil; fail(error.localizedDescription) }
    }

    func cancelDownload() {
        guard let d = download else { return }
        download = nil; d.terminate()       // the script stops its own transfers; the pieces stay for next time
        if server == nil { phase = .noModel }
    }

    func quit() { cancelDownload(); stopServer() }
}
