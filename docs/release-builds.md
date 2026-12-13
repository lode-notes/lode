# Release builds

Use one version for the app on all platforms. The first planned production release is `v1.0.0`. Before preparing a later production release, follow the [version-bump policy](../AGENTS.md#production-releases). Build from the same source revision for all platforms; rebuild from the final revision if there are changes after a local test build. The plugin SDK and standalone plugins have independent versions.

Install Node.js 22.13+ and Rust 1.93+ and run `npm ci` on each build host. See the [platform prerequisites and desktop checks](platform-compatibility.md) and [mobile prerequisites and device checklist](mobile.md#build-and-install).

| Platform | Build from the repo root | Distribution |
| --- | --- | --- |
| Windows x64 | `npm run build:windows` | NSIS installer from `src-tauri/target/release/bundle/nsis/` and `src-tauri/target/release/Lode-portable.exe`. |
| Linux x64 | `npm run tauri -- build --bundles deb -- --locked` | `.deb` from `src-tauri/target/release/bundle/deb/`. Build on the oldest distribution you plan to support and test on the target desktops. |
| macOS (Apple silicon and Intel) | On a Mac: `rustup target add aarch64-apple-darwin x86_64-apple-darwin`, then `npm run tauri -- build --target universal-apple-darwin --bundles dmg -- --locked` | `.dmg` from `src-tauri/target/universal-apple-darwin/release/bundle/dmg/`. Use Developer ID signing and notarization for public downloads. |
| Android | `npm run build:android -- --apk --aab --target aarch64 x86_64 --ci` | Use the release-signed APK for GitHub and the signed AAB for Play Console. Keep the release key outside the repo. With the default Tauri version-code calculation, `1.0.0` produces `1000000`; check it against any previously uploaded builds. |
| iPhone | On a Mac with Xcode: `npm run build:ios -- --target aarch64 --ci` | Archive with the App Store Connect signing team and upload through Xcode for TestFlight or App Store distribution. Advance the build number for repeated uploads of the same version. |

In PowerShell, use `npm.cmd` and quote the argument separator as `'--'` for npm commands that pass flags. Windows, macOS, and Linux builds include the Sync client. To enable hosted sign-in, set `LODE_SYNC_URL` and `LODE_SYNC_PUBLISHABLE_KEY` for the intended service in the build environment. The Windows workflow reads these from the corresponding GitHub repository variables. For Linux beta requirements and the staging check, see [Linux Sync](lode-sync.md#linux-beta-preview).

Before publishing, check versions, architectures, signatures where applicable, and installation on the target OS or device. Attach the desktop packages and Android APK to the matching GitHub Release with SHA-256 checksums. Update the website and the install guide to point to those assets and the available mobile distribution links.
