import Tauri
import UIKit
import WebKit

private struct PrintDocument: Decodable {
  let name: String
  let html: String
  let slides: Bool
}

final class PrintPlugin: Plugin, WKNavigationDelegate {
  private var renderer: WKWebView?
  private var pending: Invoke?
  private var info: UIPrintInfo?

  @objc func printDocument(_ invoke: Invoke) throws {
    let document = try invoke.parseArgs(PrintDocument.self)
    DispatchQueue.main.async {
      guard self.pending == nil, UIPrintInteractionController.isPrintingAvailable,
            let view = self.manager.viewController?.view, view.window != nil else {
        invoke.reject("print-unavailable")
        return
      }
      let info = UIPrintInfo(dictionary: nil)
      info.jobName = document.name
      info.outputType = .general
      info.orientation = document.slides ? .landscape : .portrait
      self.info = info
      self.pending = invoke

      // Keep the document separate from the app WebView, its scripts and its IPC.
      let config = WKWebViewConfiguration()
      config.websiteDataStore = .nonPersistent()
      config.defaultWebpagePreferences.allowsContentJavaScript = false
      let renderer = WKWebView(frame: view.bounds, configuration: config)
      self.renderer = renderer
      renderer.navigationDelegate = self
      renderer.loadHTMLString(document.html, baseURL: nil)
      DispatchQueue.main.asyncAfter(deadline: .now() + 30) { [weak renderer] in
        if let renderer, self.renderer === renderer, renderer.navigationDelegate != nil {
          self.finish(false)
        }
      }
    }
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard renderer === webView else { return }
    webView.navigationDelegate = nil
    guard let view = manager.viewController?.view, view.window != nil else {
      finish(false)
      return
    }
    let sheet = UIPrintInteractionController.shared
    sheet.printInfo = info
    sheet.printFormatter = webView.viewPrintFormatter()
    let done: UIPrintInteractionController.CompletionHandler = { controller, _, error in
      controller.printFormatter = nil
      self.finish(error == nil) // Dismissing the sheet is not a print failure.
    }
    let shown: Bool
    if view.traitCollection.userInterfaceIdiom == .pad {
      let anchor = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
      shown = sheet.present(from: anchor, in: view, animated: true, completionHandler: done)
    } else {
      shown = sheet.present(animated: true, completionHandler: done)
    }
    if !shown {
      sheet.printFormatter = nil
      finish(false)
    }
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    if renderer === webView { finish(false) }
  }

  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    if renderer === webView { finish(false) }
  }

  private func finish(_ success: Bool) {
    renderer?.navigationDelegate = nil
    renderer?.stopLoading()
    renderer = nil
    info = nil
    let invoke = pending
    pending = nil
    if success { invoke?.resolve() } else { invoke?.reject("print-failed") }
  }
}

@_cdecl("init_lode_print")
func initLodePrint() -> Plugin { PrintPlugin() }
