import Darwin
import Foundation
import Security
import Tauri
import UIKit
import UniformTypeIdentifiers

private struct FolderArgs: Decodable {
  let tree: String
  let parts: [String]
  let offset: Int?
  let limit: Int?
}

private enum FolderError: Error { case unavailable }

private struct SecretArgs: Decodable {
  let name: String
  let value: String?

  func query() throws -> [String: Any] {
    guard name.utf8.count == 64, name.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }) else {
      throw FolderError.unavailable
    }
    return [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "app.lode.plugin-secret",
            kSecAttrAccount as String: name, kSecAttrSynchronizable as String: false]
  }
}

final class PluginFolders: Plugin, UIDocumentPickerDelegate {
  private var pending: Invoke?
  private var syncTask: UIBackgroundTaskIdentifier = .invalid

  @objc func sharedCaptureDirectory(_ invoke: Invoke) {
    let directory = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.app.lode.mobile")
      ?.appendingPathComponent("QuickCapture", isDirectory: true)
    if let directory = directory {
      invoke.resolve(["directory": directory.path])
    } else {
      invoke.resolve([:])
    }
  }

  @objc func beginSyncTransfer(_ invoke: Invoke) {
    DispatchQueue.main.async {
      if self.syncTask == .invalid, UIApplication.shared.applicationState != .background {
        self.syncTask = UIApplication.shared.beginBackgroundTask(withName: "Lode Sync upload") { [weak self] in
          self?.finishSyncTransfer()
        }
      }
      invoke.resolve()
    }
  }

  @objc func endSyncTransfer(_ invoke: Invoke) {
    DispatchQueue.main.async {
      self.finishSyncTransfer()
      invoke.resolve()
    }
  }

  private func finishSyncTransfer() {
    guard syncTask != .invalid else { return }
    let task = syncTask
    syncTask = .invalid
    UIApplication.shared.endBackgroundTask(task)
  }

  @objc func syncStorage(_ invoke: Invoke) {
    DispatchQueue.main.async {
      do {
        let support = try FileManager.default.url(for: .applicationSupportDirectory,
          in: .userDomainMask, appropriateFor: nil, create: true)
        var directory = support.appendingPathComponent("lode-sync", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try directory.setResourceValues(values)
        let active = UIApplication.shared.applicationState == .active || self.syncTask != .invalid
        invoke.resolve(["directory": directory.path, "active": active])
      } catch {
        invoke.reject("Could not open private Lode Sync storage.")
      }
    }
  }

  @objc func readSecret(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(SecretArgs.self)
    var query = try args.query()
    query[kSecReturnData as String] = true
    var result: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &result)
    if status == errSecItemNotFound {
      invoke.resolve([:])
    } else if status == errSecSuccess, let data = result as? Data, let value = String(data: data, encoding: .utf8) {
      invoke.resolve(["value": value])
    } else {
      invoke.reject("Could not read the plugin secret from Keychain.")
    }
  }

  @objc func writeSecret(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(SecretArgs.self)
    let query = try args.query()
    let status: OSStatus
    if let value = args.value {
      let attributes = [kSecValueData as String: Data(value.utf8)]
      let update = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
      if update == errSecItemNotFound {
        var add = query
        add[kSecValueData as String] = Data(value.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        let inserted = SecItemAdd(add as CFDictionary, nil)
        status = inserted == errSecDuplicateItem ? SecItemUpdate(query as CFDictionary, attributes as CFDictionary) : inserted
      } else {
        status = update
      }
    } else {
      let deleted = SecItemDelete(query as CFDictionary)
      status = deleted == errSecItemNotFound ? errSecSuccess : deleted
    }
    if status == errSecSuccess { invoke.resolve() }
    else { invoke.reject("Could not update the plugin secret in Keychain.") }
  }

  @objc func pick(_ invoke: Invoke) {
    DispatchQueue.main.async {
      guard self.pending == nil, let controller = self.manager.viewController else {
        invoke.reject("An external folder picker is already open or unavailable.")
        return
      }
      self.pending = invoke
      let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder], asCopy: false)
      picker.delegate = self
      picker.allowsMultipleSelection = false
      picker.modalPresentationStyle = .fullScreen
      controller.present(picker, animated: true)
    }
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    pending?.resolve([:])
    pending = nil
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    guard let invoke = pending else { return }
    pending = nil
    guard let url = urls.first, url.startAccessingSecurityScopedResource() else {
      invoke.reject("iOS did not grant access to the selected folder.")
      return
    }
    defer { url.stopAccessingSecurityScopedResource() }
    do {
      let bookmark = try url.bookmarkData(options: .minimalBookmark)
      invoke.resolve(["uri": bookmark.base64EncodedString(), "name": url.lastPathComponent])
    } catch {
      invoke.reject("Could not open the selected folder.")
    }
  }

  @objc func entries(_ invoke: Invoke) {
    respond(invoke) { args, url in
      try withDirectory(url, args.parts) { descriptor in
        let copy = dup(descriptor)
        guard copy >= 0 else { throw FolderError.unavailable }
        guard let directory = fdopendir(copy) else { close(copy); throw FolderError.unavailable }
        defer { closedir(directory) }
        var entries: [(name: String, kind: String)] = []
        var count = 0
        while true {
          errno = 0
          guard let entry = readdir(directory) else {
            if errno != 0 { throw FolderError.unavailable }
            break
          }
          count += 1
          if count > 20_000 { throw FolderError.unavailable }
          let name = withUnsafePointer(to: &entry.pointee.d_name) { pointer in
            pointer.withMemoryRebound(to: CChar.self, capacity: Int(entry.pointee.d_namlen) + 1) {
              String(validatingUTF8: $0)
            }
          }
          guard let name, visible(name) else { continue }
          var metadata = stat()
          guard fstatat(descriptor, name, &metadata, AT_SYMLINK_NOFOLLOW) == 0 else { continue }
          switch Int32(metadata.st_mode) & Int32(S_IFMT) {
          case Int32(S_IFDIR): entries.append((name, "folder"))
          case Int32(S_IFREG): entries.append((name, "file"))
          default: continue
          }
        }
        let page = entries.sorted { $0.name < $1.name }.dropFirst(args.offset ?? 0).prefix(args.limit ?? 100)
        return ["entries": page.map { ["name": $0.name, "kind": $0.kind] }]
      }
    }
  }

  @objc func read(_ invoke: Invoke) {
    respond(invoke) { args, url in
      guard let name = args.parts.last else { throw FolderError.unavailable }
      return try withDirectory(url, Array(args.parts.dropLast())) { directory in
        let descriptor = openat(directory, name, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
        guard descriptor >= 0 else { throw FolderError.unavailable }
        let file = FileHandle(fileDescriptor: descriptor, closeOnDealloc: true)
        defer { try? file.close() }
        var metadata = stat()
        guard fstat(descriptor, &metadata) == 0, Int32(metadata.st_mode) & Int32(S_IFMT) == Int32(S_IFREG) else {
          throw FolderError.unavailable
        }
        var data = Data()
        let limit = 16 * 1024 * 1024
        while let chunk = try file.read(upToCount: min(64 * 1024, limit + 1 - data.count)), !chunk.isEmpty {
          data.append(chunk)
          if data.count > limit { throw FolderError.unavailable }
        }
        return ["data": data.base64EncodedString()]
      }
    }
  }

  private func respond(_ invoke: Invoke, run: @escaping (FolderArgs, URL) throws -> JsonObject) {
    do {
      let args = try invoke.parseArgs(FolderArgs.self)
      guard args.parts.count <= 32, args.parts.allSatisfy(visible),
        (0...20_000).contains(args.offset ?? 0), (1...200).contains(args.limit ?? 100),
        let bookmark = Data(base64Encoded: args.tree) else { throw FolderError.unavailable }
      var stale = false
      let url = try URL(resolvingBookmarkData: bookmark, options: .withoutUI, bookmarkDataIsStale: &stale)
      guard !stale, url.startAccessingSecurityScopedResource() else { throw FolderError.unavailable }
      defer { url.stopAccessingSecurityScopedResource() }
      var coordinationError: NSError?
      var result: Result<JsonObject, Error>?
      NSFileCoordinator(filePresenter: nil).coordinate(readingItemAt: url, options: [], error: &coordinationError) { coordinated in
        result = Result { try run(args, coordinated) }
      }
      if let coordinationError { throw coordinationError }
      guard let result else { throw FolderError.unavailable }
      invoke.resolve(try result.get())
    } catch {
      invoke.reject("Could not access this entry in the selected external folder.")
    }
  }
}

private func visible(_ name: String) -> Bool {
  !name.isEmpty && !name.hasPrefix(".") && !name.contains("/") && !name.contains("\\") && !name.contains(":")
    && name.rangeOfCharacter(from: .controlCharacters) == nil
}

private func withDirectory<T>(_ root: URL, _ path: [String], _ run: (Int32) throws -> T) throws -> T {
  let flags = O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC
  var descriptor = root.withUnsafeFileSystemRepresentation { path in
    path.map { open($0, flags) } ?? -1
  }
  guard descriptor >= 0 else { throw FolderError.unavailable }
  defer { close(descriptor) }
  for part in path {
    let next = openat(descriptor, part, flags)
    guard next >= 0 else { throw FolderError.unavailable }
    close(descriptor)
    descriptor = next
  }
  return try run(descriptor)
}

@_cdecl("init_lode_plugin_folders")
func initPluginFolders() -> Plugin { PluginFolders() }
