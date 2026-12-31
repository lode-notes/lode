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
  private var loading: Task<Void, Never>?
  private var staging: URL?
  private var text = ""
  private var files: [String] = []

  deinit {
    if let staging { try? FileManager.default.removeItem(at: staging) }
  }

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
    loading = Task { await load(items) }
  }

  private func load(_ items: [NSExtensionItem]) async {
    do {
      let providers = items.flatMap { $0.attachments ?? [] }
      guard providers.count <= 16 else { throw ShareError.tooLarge }
      var remaining = 32 * 1024 * 1024
      var snippets: [String] = []
      for provider in providers {
        try Task.checkCancellation()
        let types = provider.registeredTypeIdentifiers.compactMap { UTType($0) }
        let image = types.first { $0.conforms(to: .image) }
        let document = types.first { $0.conforms(to: .data) && !$0.conforms(to: .text) }
        let fileType = image ?? (types.contains(.fileURL) ? .fileURL : nil)
        if fileType == nil {
          var found = false
          for type in [UTType.url, .plainText, .text] {
            if let value = await sharedText(provider, type: type),
               !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
              if !snippets.contains(value) { snippets.append(value) }
              found = true
              break
            }
          }
          if found { continue }
        }
        guard let type = fileType ?? document else { continue }
        guard files.count < 8 else { throw ShareError.tooLarge }
        if staging == nil {
          let folder = try shareDirectory().appendingPathComponent("." + UUID().uuidString, isDirectory: true)
          try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false,
            attributes: [.protectionKey: FileProtectionType.complete])
          staging = folder
        }
        guard let folder = staging else { throw ShareError.unsupported }
        let (name, size) = try await sharedFile(provider, type: type,
          to: folder.appendingPathComponent(String(files.count)), remaining: remaining)
        remaining -= size
        files.append(name)
      }
      try Task.checkCancellation()
      if snippets.isEmpty { snippets = items.compactMap { $0.attributedContentText?.string } }
      text = snippets.joined(separator: "\n\n")
      guard text.utf8.count <= limit else { throw ShareError.tooLarge }
      guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !files.isEmpty
      else { throw ShareError.unsupported }
      preview.text = ([text] + files).filter { !$0.isEmpty }.joined(separator: "\n\n")
      add.isEnabled = true
    } catch {
      if let staging { try? FileManager.default.removeItem(at: staging) }
      staging = nil
      status.text = error as? ShareError == .tooLarge
        ? t("This share is too large for Quick Capture.")
        : t("Could not open shared captures.")
    }
  }

  @objc private func saveDraft() {
    add.isEnabled = false
    do {
      let directory = try shareDirectory()
      let id = UUID().uuidString.lowercased()
      let options: Data.WritingOptions = [.atomic, .completeFileProtection]
      if let staging {
        let manifest = try JSONSerialization.data(withJSONObject: ["text": text, "files": files])
        try manifest.write(to: staging.appendingPathComponent("draft.json"), options: options)
        try FileManager.default.moveItem(at: staging, to: directory.appendingPathComponent(id + ".capture"))
        self.staging = nil
      } else {
        try Data(text.utf8).write(to: directory.appendingPathComponent(id + ".txt"), options: options)
      }
      extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
    } catch {
      add.isEnabled = true
      status.text = t("Could not save the shared draft.")
    }
  }

  @objc private func close() {
    loading?.cancel()
    extensionContext?.cancelRequest(withError: NSError(domain: NSCocoaErrorDomain, code: NSUserCancelledError))
  }
}

private enum ShareError: Error { case unsupported, tooLarge }

private func shareDirectory() throws -> URL {
  guard let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.app.lode.mobile")
  else { throw ShareError.unsupported }
  let directory = container.appendingPathComponent("QuickCapture", isDirectory: true)
  try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true,
    attributes: [.protectionKey: FileProtectionType.complete])
  return directory
}

private func sharedText(_ provider: NSItemProvider, type: UTType) async -> String? {
  guard provider.hasItemConformingToTypeIdentifier(type.identifier) else { return nil }
  return await withCheckedContinuation { continuation in
    provider.loadItem(forTypeIdentifier: type.identifier, options: nil) { item, _ in
      let text: String?
      switch item {
      case let url as URL where !url.isFileURL: text = url.absoluteString
      case let string as String: text = string
      case let data as Data: text = String(data: data, encoding: .utf8)
      default: text = nil
      }
      continuation.resume(returning: text)
    }
  }
}

private func sharedFile(_ provider: NSItemProvider, type: UTType, to destination: URL,
                        remaining: Int) async throws -> (String, Int) {
  // The provider deletes its temporary file when the completion handler returns.
  func copy(_ source: URL?) throws -> (String, Int) {
    guard let source, source.isFileURL else { throw ShareError.unsupported }
    let scoped = source.startAccessingSecurityScopedResource()
    defer { if scoped { source.stopAccessingSecurityScopedResource() } }
    let info = try source.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey])
    guard info.isRegularFile == true, info.isSymbolicLink != true, let size = info.fileSize
    else { throw ShareError.unsupported }
    guard size <= min(16 * 1024 * 1024, remaining) else { throw ShareError.tooLarge }
    try FileManager.default.copyItem(at: source, to: destination)
    try FileManager.default.setAttributes([.protectionKey: FileProtectionType.complete], ofItemAtPath: destination.path)
    let supplied = provider.suggestedName.flatMap { $0.isEmpty ? nil : $0 } ?? source.lastPathComponent
    let ext = type.preferredFilenameExtension ?? (source.pathExtension.isEmpty ? nil : source.pathExtension)
    let name = (supplied as NSString).pathExtension.isEmpty ? ext.map { "\(supplied).\($0)" } ?? supplied : supplied
    return (name, size)
  }

  return try await withCheckedThrowingContinuation { continuation in
    if type == .fileURL {
      provider.loadItem(forTypeIdentifier: type.identifier, options: nil) { item, _ in
        continuation.resume(with: Result { try copy(item as? URL) })
      }
    } else {
      _ = provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, _ in
        continuation.resume(with: Result { try copy(url) })
      }
    }
  }
}
