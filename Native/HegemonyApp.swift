import SwiftUI
import WebKit

@main
struct HegemonyApp: App {
    var body: some Scene {
        WindowGroup {
            BoardView()
                .ignoresSafeArea(.container)
                .statusBarHidden()
                .persistentSystemOverlays(.hidden)
        }
    }
}

@MainActor
private struct BoardView: UIViewRepresentable {
    func makeCoordinator() -> Controller { Controller() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        let controller = context.coordinator
        for name in ["strategy", "save"] {
            config.userContentController.addScriptMessageHandler(controller, contentWorld: .page, name: name)
        }
        let view = WKWebView(frame: .zero, configuration: config)
        view.isOpaque = false
        view.backgroundColor = UIColor(red: 0.035, green: 0.098, blue: 0.114, alpha: 1)
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.scrollView.bounces = false
        view.navigationDelegate = controller
        controller.load(view)
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    @MainActor
    final class Controller: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
        private let store = GameStore(folder: FileManager.default.urls(
            for: .applicationSupportDirectory, in: .userDomainMask
        )[0].appendingPathComponent("Saves", isDirectory: true))

        func load(_ view: WKWebView) {
            let url = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "Game")!
            let scripts = view.configuration.userContentController
            scripts.removeAllUserScripts()
            var initial = store.read()
            if initial["lang"] == nil {
                initial["lang"] = Bundle.main.preferredLocalizations.first
            }
            let value = (try? JSONEncoder().encode(initial)) ?? Data("{}".utf8)
            let json = String(decoding: value, as: UTF8.self)
            scripts.addUserScript(WKUserScript(
                source: "window.initialStore = " + json + ";",
                injectionTime: .atDocumentStart, forMainFrameOnly: true
            ))
            view.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            load(webView)
        }

        func userContentController(_ userContentController: WKUserContentController,
                                   didReceive message: WKScriptMessage) async -> (Any?, String?) {
            guard message.frameInfo.isMainFrame, message.webView?.url?.isFileURL == true,
                  let body = message.body as? [String: Any] else {
                return (nil, "Invalid message")
            }
            do {
                switch message.name {
                case "save":
                    guard let key = body["key"] as? String, let value = body["value"] as? String else {
                        throw StrategyBridge.Failure.invalidRequest
                    }
                    try store.write(key, value: value)
                    return (true, nil)
                case "strategy":
                    guard let action = body["action"] as? String, let payload = body["payload"] else {
                        throw StrategyBridge.Failure.invalidRequest
                    }
                    return (try StrategyBridge.run(action: action, payload: payload), nil)
                default:
                    throw StrategyBridge.Failure.invalidRequest
                }
            } catch {
                return (nil, error.localizedDescription)
            }
        }
    }
}
