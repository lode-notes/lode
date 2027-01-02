# Release builds

Follow the [version-bump policy](building-and-publishing.md#production-releases). Build every app package from the same final tagged revision. The plugin SDK and standalone plugins version independently. When preparing an app release, check the [pending official plugins in the README](../README.md#releasing-lode).

Use the automated build and package checks for GitHub, website, and store releases on every platform. Follow the [release verification policy](building-and-publishing.md#keep-release-builds-efficient).

Install Node.js 22.13+ and Rust 1.93+ and run `npm ci` on each build host. See the [desktop build prerequisites](platform-compatibility.md) and [mobile build setup](mobile.md#build-and-install).

| Platform | Build from the repo root | Distribution |
| --- | --- | --- |
| Windows x64 | `npm run build:windows` | NSIS installer from `src-tauri/target/release/bundle/nsis/` and `src-tauri/target/release/Lode-portable.exe`. |
| Linux x64 | `npm run tauri -- build --bundles deb,appimage,rpm -- --locked` | `.deb`, `.AppImage`, and `.rpm` under `src-tauri/target/release/bundle/`. The Flatpak bundle uses the `.deb` from the same build. |
| Linux ARM64 | `npm run tauri -- build --bundles deb,appimage,rpm -- --locked` on an ARM64 Linux host | `.deb`, `.AppImage`, and `.rpm` under `src-tauri/target/release/bundle/`. The standalone Flatpak uses the ARM64 `.deb`. |
| macOS (Apple silicon and Intel) | Use the matching tagged commit's `macOS Sync preview` offline artifacts, or run the [macOS release workflow](#macos-release) with Apple credentials. | Non-notarized ZIPs for manual downloads, or a Developer ID-signed and notarized universal `.dmg` for distribution with Apple credentials. |
| Android | `npm run build:android -- --apk --aab --target aarch64 x86_64 --ci` | Use the release-signed APK for GitHub and the signed AAB for Play Console. Keep the release key outside the repo. With the default Tauri version-code calculation, `1.0.0` produces `1000000`; check it against any previously uploaded builds. |
| iPhone | On a Mac with Xcode: `npm run build:ios -- --target aarch64 --ci` | Archive with the App Store Connect signing team and upload through Xcode for TestFlight or App Store distribution. Advance the build number for repeated uploads of the same version. |

In PowerShell, use `npm.cmd` and quote the argument separator as `'--'` for npm commands that pass flags. Hosted sign-in requires the build-time `LODE_SYNC_URL` and `LODE_SYNC_PUBLISHABLE_KEY`. See [Sync client builds](lode-sync.md#build-and-test-the-client).

Before publishing, verify package versions, architectures, and required signatures. Attach the Android APK to the matching GitHub Release with SHA-256 checksums. Use the desktop updater workflow below to stage signed Windows and Linux updates and optional macOS updates on the draft. Update the website and the install guide to point to those assets and the available mobile distribution links.

Write release highlights and any upgrade instructions in the release description. After the Linux, Nix, and desktop updater jobs finish, the workflow adds a download table with platform logos, architecture labels, installation guidance, and direct links to the assets on that release. For an older release or a manual upload after the table was generated, open **Actions → Release download guide → Run workflow** and enter the published tag. The workflow replaces its existing table and preserves the surrounding release notes.

### Optional Project Git desktop smoke check

To investigate a Project Git change, install the candidate app and plugin together. On Windows, macOS, and Linux, use disposable HTTPS and SSH repositories to check branch discovery, clone, first publish, and opening a recovery copy. Use a test repository and normal Git credentials. The targeted native smoke test lists branches and clones the default branch. Set `LODE_TEST_GIT_CLONE_REMOTE` to the read-access test repository URL and run this command once per transport.

```sh
cargo test --locked --manifest-path src-tauri/Cargo.toml git_clone_live_remote -- --ignored
```

### Signed desktop updates

GitHub Actions signs the update bundles with Lode's Tauri updater key and generates `latest.json`. The manifest lists the version, download URL, and bundle signature for each platform. Lode uses the public key embedded in the app to verify the downloaded bundle and its signed version. Windows Authenticode and Apple Developer ID use separate credentials.

1. For one-time setup, generate a dedicated key pair with `npm run tauri -- signer generate -w <path-outside-the-repo>`. Keep a protected backup of the private key and its password. Reuse this key for future releases so installed clients can verify them.
2. Set the repository variable `LODE_UPDATER_PUBLIC_KEY` to the contents of the `.pub` file. Set the Actions secret `TAURI_SIGNING_PRIVATE_KEY` to the contents of the private key file and set `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` if the key has a password.
3. Push the stable version tag from the default branch and save a GitHub release as a draft for that existing tag. Leave the desktop updater assets off the draft.
4. In [Linux and Android packages](../.github/workflows/platform-packages.yml), run the workflow on the default branch with `draft_tag` set to the release tag. It builds the Windows x64 NSIS installer and portable executable and, for the standalone Flatpak channel, stages AppImage, Debian, RPM, and Flatpak packages for both Linux architectures from one build per architecture. Select `include_macos` only with Apple signing credentials. Select `include_android` for signing in CI, or `build_android_unsigned` to download and sign the APK with the existing key outside CI. Select `include_ios_simulator` only when shipping the simulator preview.
5. Wait for the selected package jobs and **Verify and attach the desktop packages and update manifest** to succeed. Verify the draft assets and publish. The release event skips the Linux build when both full Linux checksum files and `latest.json` are attached. Repositories configured with the signed Flatpak feed still publish that feed on the release event and reuse the staged AppImages. If attachment fails partway through, rerun the failed job to reuse the same build artifacts.

The updater reads `releases/latest/download/latest.json`. Existing users need to install the first updater-enabled release once. Keep an AppImage in a writable directory and install the macOS app into Applications. To investigate an updater issue, start with an earlier updater-enabled build. Verify that **Download and update** saves open work and restarts into the new version, automatic updates install on quit, and vaults and preferences survive. On Windows, verify that both paths reuse the existing install directory.

To investigate a portable updater issue, start from a writable folder with an existing `Lode-data` profile. Confirm that the executable is replaced in place, the settings and vaults reopen, and the previous executable is retained as `Lode-portable.exe.lode-previous`. Scoop-managed copies update through Scoop. For GitHub-sideloaded Android builds, opening the newer APK over the existing app checks the application ID, signing identity, and version. Keep using the APK's existing release signing key. Store and package-manager editions receive updates through their distribution channels.

### Android GitHub release signing

For Google Play and F-Droid, follow the [Android store runbook](android-stores.md). The store workflow produces private artifacts independently of GitHub release uploads.

Set the Actions secrets `ANDROID_RELEASE_KEYSTORE_BASE64` and `ANDROID_RELEASE_KEYSTORE_PASSWORD` from the existing release keystore. Set `ANDROID_RELEASE_KEY_PASSWORD` if the key password differs from the keystore password. Set the Actions variables `ANDROID_RELEASE_KEY_ALIAS` and `ANDROID_RELEASE_CERT_SHA256`. Use the lowercase certificate fingerprint reported by `apksigner verify --print-certs` on the previous public APK. The workflow verifies this fingerprint, the tagged version, and both supported architectures before attaching the APK and SHA-256 checksum to the draft. The Play Console uses the signed AAB distribution described above.

## macOS release

Without an Apple Developer account, use the `lode-macos-*-offline` ZIPs from the successful `macOS Sync preview` run for the exact tagged commit. Verify both ZIPs have the expected app version before attaching them as manual downloads. Keep them out of `latest.json`. Physical iPhone and App Store distribution are outside this path.

The [macOS release workflow](https://github.com/lode-notes/lode/actions/workflows/macos-release.yml) builds a universal disk image from an existing release tag. It uses Apple notarization and staples the tickets to the app and disk image. The workflow verifies the signature, Gatekeeper distribution policy, bundle version, and both architectures before making the artifact available.

1. Create a [Developer ID Application certificate](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/) and export it with its private key as a password-protected `.p12`. Use a [team API key in App Store Connect](https://appstoreconnect.apple.com/access/integrations/api) for notarization. See [Tauri’s signing guide](https://v2.tauri.app/distribute/sign/macos/).
2. Set these [GitHub Actions secrets](https://github.com/lode-notes/lode/settings/secrets/actions). Keep the original certificate and key in secure storage.

   | Secret | Value |
   | --- | --- |
   | `APPLE_CERTIFICATE` | Base64 text of the exported `.p12` |
   | `APPLE_CERTIFICATE_PASSWORD` | Password used to export the `.p12` |
   | `APPLE_API_KEY` | App Store Connect team API key ID |
   | `APPLE_API_ISSUER` | App Store Connect issuer ID |
   | `APPLE_API_PRIVATE_KEY` | Entire contents of the API key’s `.p8` file |

3. Push `main` and the release tag. Open **Run workflow** in the [macOS release workflow](https://github.com/lode-notes/lode/actions/workflows/macos-release.yml), select `main`, and enter the tag, such as `v1.4.2`. For a build-only run, leave **Publish** unchecked and download `lode-macos-universal` when the run passes.
4. For a macOS-only release, check **Publish** when running the workflow. It uploads the verified DMG and `SHA256SUMS-macos.txt` to the matching release. A new release is created without marking it as GitHub’s latest release. For an existing draft, review the attached files and finish publishing the draft yourself. A release created using the workflow token leaves the Linux and Microsoft Store release workflows idle. [GitHub Actions token behavior](https://docs.github.com/en/actions/concepts/security/github_token#when-github_token-triggers-workflow-runs)

For optional troubleshooting, open the app from a browser-downloaded disk image on a Mac with a fresh profile. [Apple’s distribution testing guide](https://developer.apple.com/documentation/xcode/packaging-mac-software-for-distribution)

## Linux packages

The [Linux and Android packages workflow](../.github/workflows/platform-packages.yml) builds the packages on standard x64 and ARM64 Ubuntu runners. It launches the `.deb`, AppImage, and Flatpak and checks the RPM version, architecture, and file list. Preview builds also check that the RPM installs and resolves its libraries on Fedora. The workflow uploads `lode-linux-amd64` and `lode-linux-arm64` Actions artifacts and attaches the release packages with `SHA256SUMS-linux.txt` for x64 and `SHA256SUMS-linux-arm64.txt` for ARM64.

The workflow embeds the app version and update source in each AppImage and publishes a matching `.AppImage.zsync` file for delta updates from the latest stable GitHub release.

Leave the Linux assets off the draft for automated builds. To use prebuilt packages when desktop update signing is disabled, attach both complete, verified artifact sets, including their `.AppImage.zsync` and checksum files, before publishing the draft. After the AppImages are available, the workflow locks Nixpkgs, checks both Nix package definitions, builds the x64 package, and attaches `lode-nix-flake.tar.gz` to the same release.

- **Debian and Ubuntu** use `sudo apt install ./Lode_VERSION_amd64.deb` on x64. On ARM64, choose the ARM64 `.deb` from the same release.
- **AppImage** runs on x64 and ARM64. Download the file ending in `_amd64.AppImage` or `_aarch64.AppImage` for your system, then make it executable with `chmod +x`. If FUSE is unavailable, pass `--appimage-extract-and-run` when launching it. AppManager and AppImageUpdate can use the embedded update information on both architectures.
- **Fedora** uses `sudo dnf install ./Lode-VERSION-1.x86_64.rpm` on x64 or `sudo dnf install ./Lode-VERSION-1.aarch64.rpm` on ARM64. Download the new RPM to upgrade.
- **Nix (x64 and ARM64)** uses `nix profile add tarball+https://github.com/lode-notes/lode/releases/download/vVERSION/lode-nix-flake.tar.gz`. For a one-time launch, use `nix run` with the same URL.
- **Flatpak (x86-64):** `flatpak install --user ./lode.flatpakref`, then `flatpak run app.lode.desktop`. The signed `.flatpak` bundle also sets up the update remote for new installs. Lode uses the GNOME runtime from Flathub and can access project folders in your home directory.
- **Flatpak (ARM64)** uses `flatpak install --user ./Lode_VERSION_aarch64.flatpak`, then `flatpak run app.lode.desktop`. Download the new bundle from GitHub Releases to upgrade.

Replace `VERSION` with the version you're installing or packaging. To create the Flatpak locally after building the `.deb`, install `flatpak` and `desktop-file-utils`, then run:

```sh
bash scripts/package-flatpak.sh src-tauri/target/release/bundle/deb/Lode_VERSION_amd64.deb .local/linux-packages/
```

On ARM64, pass the ARM64 `.deb` from the same build.

### Signed Flatpak update feed

Use a dedicated [Cloudflare R2 public bucket](https://developers.cloudflare.com/r2/buckets/public-buckets/) with an HTTPS custom domain such as `flatpak.lodenotes.com`. Give the release workflow an [R2 S3 key](https://developers.cloudflare.com/r2/get-started/s3/) with read and write access scoped to that bucket. The bucket stores the OSTree history across releases. Serve the files at their original paths and allow Flatpak clients to revalidate mutable metadata.

Set these repository variables in GitHub Actions:

| Variable | Value |
| --- | --- |
| `LODE_FLATPAK_REPO_URL` | Public HTTPS URL of the bucket root. Setting it enables signed publishing for stable releases. |
| `LODE_FLATPAK_BUCKET` | Bucket name. |
| `LODE_FLATPAK_S3_ENDPOINT` | R2 S3 API endpoint for the account. |
| `LODE_FLATPAK_GPG_KEY` | Fingerprint of the dedicated Flatpak release signing key. |

Store the bucket credentials as `LODE_FLATPAK_ACCESS_KEY_ID` and `LODE_FLATPAK_SECRET_ACCESS_KEY`. Store the armored private signing key for unattended use as `LODE_FLATPAK_GPG_PRIVATE_KEY`. The job imports it into a temporary GPG keyring. Keep a secure backup of the key and reuse it across releases so existing clients continue to trust updates.

For local signed packaging, import the signing key into your GPG keyring and set `FLATPAK_REPO_DIR` to a persistent OSTree directory, `FLATPAK_REPO_URL` to its public HTTPS URL, and `FLATPAK_GPG_KEY` to the signing key fingerprint before running `package-flatpak.sh`. The script adds the signed commit to that directory and writes the bundle and `lode.flatpakref` to the output directory.

## Windows installer artwork

The direct-download Windows setup uses Tauri's NSIS wizard. Set its artwork in `bundle.windows.nsis` in [tauri.conf.json](../src-tauri/tauri.conf.json). Keep the native wizard controls and localized text, and reuse [Lode's icon](../src-tauri/icons/icon.ico) for the setup executable.

To refresh the artwork, crop the transparent margins from [the source icon](../src-tauri/icons/source.png) and center it on a solid graphite (`#262624`) background. Export 24-bit RGB BMPs in `src-tauri/windows/`. Use a 34 px mark in `installer-header.bmp` (150 × 57 px) and a 76 px mark in `installer-sidebar.bmp` (164 × 314 px). Keep the artwork text-free so it can be shared across installer languages. The bitmaps are checked in and used automatically by the existing Windows build.

To check an artwork change on Windows with an existing release executable, run `npm run tauri -- bundle --bundles nsis --ci --no-sign --no-binary-patching`. Open the local setup and check the welcome panel and the header on the destination page. Check the finish panel in a disposable Windows environment.

### Windows installer upgrades

The downloaded NSIS setup upgrades an existing NSIS installation in its registered folder and keeps app data, like the in-app updater. The [installer template](../src-tauri/windows/installer.nsi) is based on the version of Tauri CLI noted in its header. Review its changes against upstream when updating the CLI.

## Windows package managers

For stable releases with desktop updater signing enabled, the release workflow attaches the Windows installer and portable executable and then generates the Windows package manifests. For other releases, attach `Lode_<version>_x64-setup.exe` and `Lode-portable.exe` to the draft before publishing. The **Windows package manifests** workflow uploads a `windows-package-manifests-v<version>` Actions artifact using the published URLs and SHA-256 digests from GitHub. If the assets were added afterward, run the workflow manually with the published tag.

You can also generate and validate the manifests locally with the release version in both commands.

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

The script uses the release version with a fourth component of `0` (`1.1.1` → `1.1.1.0`). Store packages are built unsigned and Microsoft signs them after certification. For optional installation troubleshooting, use a development-signed copy on a test machine. Check launch, opening and editing a local project, and updating from the previous MSIX, including the Quick Capture shortcut if used.

### Connect Partner Center

1. Verify the Company developer account and reserve **Lode** as an MSIX app in Partner Center. Copy **Package/Identity/Name**, **Package/Identity/Publisher** (including `CN=`), and **Package/Properties/PublisherDisplayName** from [the app identity page](https://learn.microsoft.com/en-us/windows/apps/publish/view-app-identity-details) to the GitHub repository variables `MS_STORE_PACKAGE_NAME`, `MS_STORE_PUBLISHER`, and `MS_STORE_PUBLISHER_DISPLAY_NAME`. Copy the Store ID to `MS_STORE_PRODUCT_ID`.
2. Manually run the workflow for the first release version and download the artifact built with that identity. Submit it through Partner Center as a free app, explain the `runFullTrust` capability for the Win32 desktop app, and choose to publish as soon as it passes certification. Wait for the listing to go live.
3. [Associate a Microsoft Entra tenant and register a publishing app](https://learn.microsoft.com/en-us/windows/apps/publish/msstore-dev-cli/github-actions). Add the Entra application to Partner Center with the **Manager** role. In the GitHub `microsoft-store` environment, add `MS_STORE_TENANT_ID`, `MS_STORE_SELLER_ID`, `MS_STORE_CLIENT_ID`, and `MS_STORE_CLIENT_SECRET` as secrets. Set the repository variable `MS_STORE_PUBLISH_ENABLED` to `true` after the listing is live. Allow release tags through any environment deployment restrictions.

Publish stable releases through GitHub's UI or an authenticated CLI. If another GitHub Actions workflow creates the release with `GITHUB_TOKEN`, GitHub suppresses the `release` event for downstream workflows. Store updates go live after certification. If Partner Center already has a draft or an update under review, the submission job stops without replacing it. Resolve the pending submission in Partner Center, then rerun the failed job; versions already live or superseded are skipped.
