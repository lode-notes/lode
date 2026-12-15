// swift-tools-version: 5.7
import PackageDescription

let package = Package(
  name: "lode-plugin-folders-ios",
  platforms: [.iOS(.v16)],
  products: [.library(name: "lode-plugin-folders-ios", type: .static, targets: ["LodePluginFolders"])],
  dependencies: [.package(name: "Tauri", path: "../.tauri/tauri-api")],
  targets: [.target(name: "LodePluginFolders", dependencies: [.byName(name: "Tauri")], path: "Sources")]
)
