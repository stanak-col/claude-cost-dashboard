//
//  Coût Claude — coquille macOS native du dashboard.
//
//  Le dashboard est une page web mono-fichier, servie à WKWebView par un
//  gestionnaire de schéma personnalisé : aucun serveur local, aucun port, et
//  donc aucune question de CORS. Le scanner reste l'implémentation TypeScript
//  unique, empaquetée dans le bundle et exécutée par Node à chaque lancement.
//

import AppKit
import WebKit

// MARK: - Emplacements

enum Paths {
    /// Données et configuration : le bundle est en lecture seule.
    static let dataDirectory: URL = {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let dir = base.appendingPathComponent("Coût Claude", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }()

    static var usageJSON: URL { dataDirectory.appendingPathComponent("usage.json") }
    static var configJSON: URL { dataDirectory.appendingPathComponent("config.json") }

    static var bundledPage: URL? { Bundle.main.url(forResource: "index", withExtension: "html") }
    static var bundledScanner: URL? { Bundle.main.url(forResource: "scan", withExtension: "mjs") }
}

// MARK: - Localisation de Node

/// Une app lancée depuis le Finder n'hérite pas du `PATH` du shell : un Node
/// installé par nvm ou Homebrew y est invisible. On le cherche donc
/// explicitement, du plus explicite au plus coûteux.
enum NodeLocator {
    static func find() -> URL? {
        var candidates: [String] = []

        if let explicit = ProcessInfo.processInfo.environment["DASHBOARD_CLAUDE_NODE"] {
            candidates.append(explicit)
        }
        if let recorded = Bundle.main.object(forInfoDictionaryKey: "DCNodePath") as? String,
           !recorded.isEmpty {
            candidates.append(recorded)
        }
        candidates += ["/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node"]
        candidates += nvmVersions()

        for path in candidates where FileManager.default.isExecutableFile(atPath: path) {
            return URL(fileURLWithPath: path)
        }
        return fromLoginShell()
    }

    /// Versions installées par nvm, la plus récente d'abord.
    private static func nvmVersions() -> [String] {
        let root = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent(".nvm/versions/node", isDirectory: true)
        guard let entries = try? FileManager.default.contentsOfDirectory(atPath: root.path) else {
            return []
        }
        return entries
            .sorted { compareVersions($0, $1) == .orderedDescending }
            .map { root.appendingPathComponent("\($0)/bin/node").path }
    }

    /// Compare « v20.19.6 » et « v22.3.0 » composante par composante.
    private static func compareVersions(_ lhs: String, _ rhs: String) -> ComparisonResult {
        let parse = { (s: String) -> [Int] in
            s.trimmingCharacters(in: CharacterSet(charactersIn: "v"))
                .split(separator: ".")
                .map { Int($0) ?? 0 }
        }
        let (a, b) = (parse(lhs), parse(rhs))
        for i in 0..<max(a.count, b.count) {
            let x = i < a.count ? a[i] : 0
            let y = i < b.count ? b[i] : 0
            if x != y { return x < y ? .orderedAscending : .orderedDescending }
        }
        return .orderedSame
    }

    /// Dernier recours : demander son `PATH` au shell de connexion.
    private static func fromLoginShell() -> URL? {
        let shell = ProcessInfo.processInfo.environment["SHELL"] ?? "/bin/zsh"
        let process = Process()
        process.executableURL = URL(fileURLWithPath: shell)
        process.arguments = ["-lic", "command -v node"]
        let pipe = Pipe()
        process.standardOutput = pipe
        process.standardError = FileHandle.nullDevice
        do {
            try process.run()
        } catch {
            return nil
        }
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        let path = String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !path.isEmpty, FileManager.default.isExecutableFile(atPath: path) else { return nil }
        return URL(fileURLWithPath: path)
    }
}

// MARK: - Service des ressources

/// Sert la page depuis le bundle et les agrégats depuis Application Support.
/// Le schéma personnalisé évite d'ouvrir un port et garde l'origine unique, donc
/// `fetch('/usage.json')` fonctionne sans en-têtes CORS particuliers.
final class ResourceSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "coutclaude"
    static let pageURL = URL(string: "\(scheme)://dashboard/index.html")!

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else {
            task.didFailWithError(URLError(.badURL))
            return
        }

        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }

        let resolved: (URL, String)?
        switch path {
        case "/usage.json":
            resolved = (Paths.usageJSON, "application/json; charset=utf-8")
        case "/index.html":
            resolved = Paths.bundledPage.map { ($0, "text/html; charset=utf-8") }
        default:
            resolved = nil
        }

        guard let (fileURL, mimeType) = resolved,
              let data = try? Data(contentsOf: fileURL) else {
            // 404 explicite : le dashboard sait afficher « analyse en cours »
            // quand les agrégats n'existent pas encore.
            let response = HTTPURLResponse(
                url: url, statusCode: 404, httpVersion: "HTTP/1.1",
                headerFields: ["Content-Length": "0"],
            )!
            task.didReceive(response)
            task.didFinish()
            return
        }

        let response = HTTPURLResponse(
            url: url, statusCode: 200, httpVersion: "HTTP/1.1",
            headerFields: [
                "Content-Type": mimeType,
                "Content-Length": String(data.count),
                "Cache-Control": "no-store",
            ],
        )!
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

// MARK: - Exécution du scanner

final class Scanner {
    private var running = false

    /// Lance un scan si aucun n'est en cours. `completion` est appelé sur la
    /// file principale, avec un message d'erreur ou `nil` en cas de succès.
    func run(completion: @escaping (String?) -> Void) {
        guard !running else { return }

        guard let scanner = Paths.bundledScanner else {
            completion("Scanner absent du bundle.")
            return
        }
        guard let node = NodeLocator.find() else {
            completion("Node introuvable. Installer Node 20+, ou définir DASHBOARD_CLAUDE_NODE.")
            return
        }

        running = true
        let process = Process()
        process.executableURL = node
        process.arguments = [scanner.path, "scan"]
        var environment = ProcessInfo.processInfo.environment
        environment["DASHBOARD_CLAUDE_DATA_DIR"] = Paths.dataDirectory.path
        environment["DASHBOARD_CLAUDE_CONFIG"] = Paths.configJSON.path
        process.environment = environment

        let errorPipe = Pipe()
        process.standardOutput = FileHandle.nullDevice
        process.standardError = errorPipe

        process.terminationHandler = { [weak self] finished in
            let stderr = String(
                decoding: errorPipe.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self,
            ).trimmingCharacters(in: .whitespacesAndNewlines)
            DispatchQueue.main.async {
                self?.running = false
                if finished.terminationStatus == 0 {
                    completion(nil)
                } else {
                    completion(stderr.isEmpty ? "Le scan a échoué." : String(stderr.suffix(400)))
                }
            }
        }

        do {
            try process.run()
        } catch {
            running = false
            completion("Impossible d’exécuter le scanner : \(error.localizedDescription)")
        }
    }
}

// MARK: - Auto-test

/// Sonde de fumée : quand `DASHBOARD_CLAUDE_SELFTEST` désigne un fichier, l'app
/// attend la fin du scan, interroge la page rendue, écrit le résultat dans ce
/// fichier et quitte. C'est ce qui permet de vérifier qu'une reconstruction
/// affiche bien quelque chose, sans capture d'écran.
enum SelfTest {
    static var outputPath: String? {
        ProcessInfo.processInfo.environment["DASHBOARD_CLAUDE_SELFTEST"]
    }

    /// Ce qu'on veut savoir : la page a-t-elle rendu des cartes, des onglets et
    /// un total non nul ?
    static let probe = """
        (() => JSON.stringify({
          onglets: document.querySelectorAll('nav.tabs button').length,
          cartes: document.querySelectorAll('.card > h2').length,
          tuiles: [...document.querySelectorAll('.tile .value')].map(e => e.textContent),
          marques: document.querySelectorAll('.recharts-bar-rectangle path').length,
          titre: document.querySelector('header.masthead h1')?.textContent ?? null,
          erreurVisible: document.body.innerText.includes('Impossible de charger'),
        }))()
        """

    static func write(_ report: String, to path: String) {
        try? report.write(to: URL(fileURLWithPath: path), atomically: true, encoding: .utf8)
    }
}

// MARK: - Application

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private let scanner = Scanner()

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()
        buildWindow()
        webView.load(URLRequest(url: ResourceSchemeHandler.pageURL))
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    // MARK: Fenêtre

    private func buildWindow() {
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(ResourceSchemeHandler(), forURLScheme: ResourceSchemeHandler.scheme)

        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        webView.allowsBackForwardNavigationGestures = false

        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1280, height: 860),
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false,
        )
        window.title = "Coût Claude"
        window.titlebarAppearsTransparent = true
        window.minSize = NSSize(width: 900, height: 600)
        window.contentView = webView
        window.setFrameAutosaveName("DashboardWindow")
        window.center()
        window.makeKeyAndOrderFront(nil)
    }

    // MARK: Scan

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        rescan()
    }

    @objc func rescan() {
        setScanState("running")
        scanner.run { [weak self] error in
            guard let self else { return }
            if let error {
                self.setScanState("error", message: error)
            } else {
                self.setScanState("idle")
                self.webView.evaluateJavaScript("window.__dashboardReload?.()")
            }
            if let path = SelfTest.outputPath {
                self.runSelfTest(writingTo: path, scanError: error)
            }
        }
    }

    /// Laisse à React le temps de recevoir les agrégats, puis interroge le DOM.
    private func runSelfTest(writingTo path: String, scanError: String?) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { [weak self] in
            guard let self else { return }
            self.webView.evaluateJavaScript(SelfTest.probe) { value, error in
                let dom = (value as? String) ?? "null"
                let scan = scanError.map { "\"\($0.replacingOccurrences(of: "\"", with: "'"))\"" } ?? "null"
                let js = error.map { "\"\($0.localizedDescription)\"" } ?? "null"
                SelfTest.write("{\"dom\":\(dom),\"erreurScan\":\(scan),\"erreurJS\":\(js)}", to: path)
                NSApplication.shared.terminate(nil)
            }
        }
    }

    private func setScanState(_ state: String, message: String? = nil) {
        let encoded = message.flatMap { text -> String? in
            guard let data = try? JSONEncoder().encode(text) else { return nil }
            return String(decoding: data, as: UTF8.self)
        } ?? "undefined"
        webView.evaluateJavaScript("window.__dashboardScan?.('\(state)', \(encoded))")
    }

    @objc func reloadPage() {
        webView.load(URLRequest(url: ResourceSchemeHandler.pageURL))
    }

    @objc func revealDataFolder() {
        NSWorkspace.shared.selectFile(
            Paths.usageJSON.path, inFileViewerRootedAtPath: Paths.dataDirectory.path,
        )
    }

    // MARK: Menu

    private func buildMenu() {
        let mainMenu = NSMenu()

        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "À propos de Coût Claude", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Rafraîchir les données", action: #selector(rescan), keyEquivalent: "r")
        appMenu.addItem(withTitle: "Recharger la page", action: #selector(reloadPage), keyEquivalent: "R")
        appMenu.addItem(withTitle: "Ouvrir le dossier de données", action: #selector(revealDataFolder), keyEquivalent: "d")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Masquer", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(withTitle: "Quitter", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        mainMenu.addItem(appItem)

        // Le menu Édition est nécessaire pour que copier/coller fonctionne dans la vue web.
        let editItem = NSMenuItem()
        let editMenu = NSMenu(title: "Édition")
        editMenu.addItem(withTitle: "Copier", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Tout sélectionner", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = editMenu
        mainMenu.addItem(editItem)

        NSApplication.shared.mainMenu = mainMenu
    }
}

let application = NSApplication.shared
let delegate = AppDelegate()
application.delegate = delegate
application.setActivationPolicy(.regular)
application.activate(ignoringOtherApps: true)
application.run()
