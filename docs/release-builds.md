# Release builds

Use one version for the app on all platforms. The first planned production release is `v1.0.0`. Before preparing a later production release, follow the [version-bump policy](../AGENTS.md#production-releases). Build from the same source revision for all platforms; rebuild from the final revision if there are changes after a local test build. The plugin SDK and standalone plugins have independent versions.

Install Node.js 22.13+ and Rust 1.93+ and run `npm ci` on each build host. See the [platform prerequisites and desktop checks](platform-compatibility.md) and [mobile prerequisites and device checklist](mobile.md#build-and-install).

| Platform | Build from the repo root | Distribution |
| --- | --- | --- |
| Windows x64 | `npm run build:windows` | NSIS installer from `src-tauri/target/release/bundle/nsis/` and `src-tauri/target/release/Lode-portable.exe`. |
| Linux x64 | `npm run tauri -- build --bundles deb -- --locked` | `.deb` for Debian and Ubuntu from `src-tauri/target/release/bundle/deb/`; the Flatpak bundle uses the same build. See below for automated release packaging. |
| macOS (Apple silicon and Intel) | On a Mac: `rustup target add aarch64-apple-darwin x86_64-apple-darwin`, then `npm run tauri -- build --target universal-apple-darwin --bundles dmg -- --locked` | `.dmg` from `src-tauri/target/universal-apple-darwin/release/bundle/dmg/`. Use Developer ID signing and notarization for public downloads. |
| Android | `npm run build:android -- --apk --aab --target aarch64 x86_64 --ci` | Use the release-signed APK for GitHub and the signed AAB for Play Console. Keep the release key outside the repo. With the default Tauri version-code calculation, `1.0.0` produces `1000000`; check it against any previously uploaded builds. |
| iPhone | On a Mac with Xcode: `npm run build:ios -- --target aarch64 --ci` | Archive with the App Store Connect signing team and upload through Xcode for TestFlight or App Store distribution. Advance the build number for repeated uploads of the same version. |

In PowerShell, use `npm.cmd` and quote the argument separator as `'--'` for npm commands that pass flags. Windows and macOS builds include the Sync client. To enable hosted sign-in, set `LODE_SYNC_URL` and `LODE_SYNC_PUBLISHABLE_KEY` for the intended service in the build environment. The Windows workflow reads these from the corresponding GitHub repository variables.

Before publishing, check versions, architectures, signatures where applicable, and installation on the target OS or device. Attach the Windows and macOS desktop packages and Android APK to the matching GitHub Release with SHA-256 checksums. Linux assets are attached automatically. Update the website and the install guide to point to those assets and the available mobile distribution links.

## Linux packages

The [Linux and Android packages workflow](../.github/workflows/platform-packages.yml) builds and smoke-tests both Linux packages and saves them in the `lode-linux-amd64` Actions artifact. You can run it on the matching `v<version>` tag before publishing, verify its checksums, and attach `Lode_<version>_amd64.deb`, `Lode_<version>_x86_64.flatpak`, and `SHA256SUMS-linux.txt` to the draft together. If the published release already includes that checksum file, the workflow skips rebuilding Linux. Otherwise, publishing runs the Linux build from the tag and attaches those files.

- **Debian and Ubuntu (x86-64):** `sudo apt install ./Lode_VERSION_amd64.deb`.
- **Flatpak (x86-64):** `flatpak install --user ./Lode_VERSION_x86_64.flatpak`, then `flatpak run app.lode.desktop`. The bundle uses the GNOME runtime from Flathub and has access to project folders in your home directory. To update Lode, install the new bundle from GitHub Releases.

Replace `VERSION` with the version you're installing or packaging. To create the Flatpak locally after building the `.deb`, install `flatpak` and `desktop-file-utils`, then run:

```sh
bash scripts/package-flatpak.sh src-tauri/target/release/bundle/deb/Lode_VERSION_amd64.deb .local/linux-packages/
```

## Windows package managers

Attach `Lode_<version>_x64-setup.exe` and `Lode-portable.exe` to the draft release before publishing it. The **Windows package manifests** workflow runs when a release or prerelease is published and uploads a `windows-package-manifests-v<version>` Actions artifact. It uses the published asset URLs and SHA-256 digests from GitHub. If the assets were added afterward, run the workflow manually with the published tag.

You can also generate and validate the manifests locally (replace `1.1.1` with the release version):

```powershell
node scripts/package-windows-manifests.mjs v1.1.1
winget validate --manifest .local/windows-packages/1.1.1/manifests/l/LodeNotes/Lode/1.1.1
```

- **WinGet:** `LodeNotes.Lode` uses the per-user x64 NSIS installer. Submit the generated `manifests/` tree to [microsoft/winget-pkgs](https://learn.microsoft.com/windows/package-manager/package/repository). After Microsoft accepts the submission, users can run `winget install --id LodeNotes.Lode --exact`.
- **Scoop:** `scoop/lode.json` uses the x64 portable executable and preserves `Lode-data` between installs. Install from the extracted file with `scoop install .\scoop\lode.json`, or place the manifest in a Scoop bucket to distribute updates. The portable build requires WebView2.

## Microsoft Store

The [Microsoft Store workflow](../.github/workflows/windows-store.yml) builds an x64 MSIX from each published stable tag and saves it as the `lode-windows-store-x64` Actions artifact. Once the workflow is on the default branch, a manual **Run workflow** builds a package without submitting it. With no Partner Center settings, the artifact uses a test identity. The MSIX is for the Store; use the existing installer or portable executable for direct downloads.

To check packaging locally on x64 Windows with PowerShell 7 and the Windows SDK:

```powershell
npm.cmd run tauri -- build --no-bundle '--' --locked
./scripts/package-windows-store.ps1 -Executable src-tauri/target/release/lode.exe -OutputDirectory .local/windows-store
```

The script uses the release version with a fourth component of `0` (`1.1.1` → `1.1.1.0`). Store packages are built unsigned; Microsoft signs them after certification. To test installation before submission, use a development-signed copy on a test machine. Smoke-test launch, opening and editing a local project, and updating from the previous MSIX, including the Quick Capture shortcut if used.

### Connect Partner Center

1. Verify the Company developer account and reserve **Lode** as an MSIX app in Partner Center. Copy **Package/Identity/Name**, **Package/Identity/Publisher** (including `CN=`), and **Package/Properties/PublisherDisplayName** from [the app identity page](https://learn.microsoft.com/en-us/windows/apps/publish/view-app-identity-details) to the GitHub repository variables `MS_STORE_PACKAGE_NAME`, `MS_STORE_PUBLISHER`, and `MS_STORE_PUBLISHER_DISPLAY_NAME`. Copy the Store ID to `MS_STORE_PRODUCT_ID`.
2. Manually run the workflow for the first release version and download the artifact built with that identity. Submit it through Partner Center as a free app, explain the `runFullTrust` capability for the Win32 desktop app, and choose to publish as soon as it passes certification. Wait for the listing to go live.
3. [Associate a Microsoft Entra tenant and register a publishing app](https://learn.microsoft.com/en-us/windows/apps/publish/msstore-dev-cli/github-actions). Add the Entra application to Partner Center with the **Manager** role. In the GitHub `microsoft-store` environment, add `MS_STORE_TENANT_ID`, `MS_STORE_SELLER_ID`, `MS_STORE_CLIENT_ID`, and `MS_STORE_CLIENT_SECRET` as secrets. Set the repository variable `MS_STORE_PUBLISH_ENABLED` to `true` after the listing is live. Allow release tags through any environment deployment restrictions.

Publish stable releases through GitHub's UI or an authenticated CLI. If another GitHub Actions workflow creates the release with `GITHUB_TOKEN`, GitHub suppresses the `release` event for downstream workflows. Store updates go live after certification. If Partner Center already has a draft or an update under review, the submission job stops without replacing it. Resolve the pending submission in Partner Center, then rerun the failed job; versions already live or superseded are skipped.
