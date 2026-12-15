fn main() {
    println!("cargo:rerun-if-changed=ios/Sources");
    println!("cargo:rerun-if-changed=ios/Package.swift");
    tauri_plugin::Builder::new(&[]).ios_path("ios").build();
}
