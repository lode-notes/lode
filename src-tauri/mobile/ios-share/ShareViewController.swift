import UIKit
import UniformTypeIdentifiers

private func t(_ text: String) -> String {
  NSLocalizedString(text, comment: "Lode Quick Capture share extension")
}

final class ShareViewController: UIViewController {
  private let preview = UITextView()
  private let status = UILabel()
  private let add = UIButton(type: .system)
  private let limit = 256 * 1024

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground

    let title = UILabel()
    title.text = t("Quick capture")
    title.font = .preferredFont(forTextStyle: .headline)
    title.accessibilityTraits = .header
    status.text = t("Open Lode to review and save this draft.")
    status.font = .preferredFont(forTextStyle: .subheadline)
    status.numberOfLines = 0
    preview.font = .preferredFont(forTextStyle: .body)
    preview.isEditable = false
    preview.accessibilityLabel = t("Capture text")
    preview.backgroundColor = .secondarySystemBackground

    let cancel = UIButton(type: .system)
    cancel.setTitle(t("Cancel"), for: .normal)
    cancel.addTarget(self, action: #selector(close), for: .touchUpInside)
    add.setTitle(t("Add draft"), for: .normal)
    add.addTarget(self, action: #selector(saveDraft), for: .touchUpInside)
    add.isEnabled = false

    let actions = UIStackView(arrangedSubviews: [cancel, add])
    actions.distribution = .fillEqually
    let layout = UIStackView(arrangedSubviews: [title, status, preview, actions])
    layout.axis = .vertical
    layout.spacing = 12
    layout.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(layout)
    let safe = view.safeAreaLayoutGuide
    NSLayoutConstraint.activate([
      layout.topAnchor.constraint(equalTo: safe.topAnchor, constant: 20),
      layout.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 20),
      layout.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -20),
      layout.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -12),
      actions.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
    ])

    let items = extensionContext?.inputItems.compactMap { $0 as? NSExtensionItem } ?? []
    let providers = items.flatMap { $0.attachments ?? [] }
    let types = [UTType.url.identifier, UTType.plainText.identifier, UTType.text.identifier]
    let candidates = types.flatMap { type in
      providers.filter { $0.hasItemConformingToTypeIdentifier(type) }.map { ($0, type) }
    }
    load(candidates[...])
  }

  private func load(_ candidates: ArraySlice<(NSItemProvider, String)>) {
    guard let (provider, type) = candidates.first else {
      status.text = t("No text or link was shared.")
      return
    }
    provider.loadItem(forTypeIdentifier: type, options: nil) { [weak self] item, _ in
      let text: String?
      switch item {
      case let url as URL where !url.isFileURL: text = url.absoluteString
      case let string as String: text = string
      case let data as Data: text = String(data: data, encoding: .utf8)
      default: text = nil
      }
      DispatchQueue.main.async {
        guard let self else { return }
        guard let text, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
          self.load(candidates.dropFirst())
          return
        }
        guard text.utf8.count <= self.limit else {
          self.status.text = t("This share is too large for Quick Capture.")
          return
        }
        self.preview.text = text
        self.add.isEnabled = true
      }
    }
  }

  @objc private func saveDraft() {
    guard let text = preview.text, let data = text.data(using: .utf8), data.count <= limit,
          let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.app.lode.mobile") else {
      status.text = t("Could not save the shared draft.")
      return
    }
    add.isEnabled = false
    let directory = container.appendingPathComponent("QuickCapture", isDirectory: true)
    do {
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      let file = directory.appendingPathComponent(UUID().uuidString.lowercased() + ".txt")
      try data.write(to: file, options: [.atomic, .completeFileProtection])
      extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
    } catch {
      add.isEnabled = true
      status.text = t("Could not save the shared draft.")
    }
  }

  @objc private func close() {
    extensionContext?.cancelRequest(withError: NSError(domain: NSCocoaErrorDomain, code: NSUserCancelledError))
  }
}
