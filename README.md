# Lode

Lode is an offline editor for Markdown notes. Open a folder on desktop or create or import a project on your phone. Notes and attachments stay in the project. Editing, search, and export work without an account.

- Edit in Live Preview, Markdown source, or split view.
- Link notes with `[[wiki links]]`, find backlinks, and search notes and attachments locally.
- Import PDFs, paste rich text as Markdown, and export notes to PDF or HTML.
- Save articles, selections, links, and highlights with [Lode Web Clipper](docs/user-guide.md#lode-web-clipper). It is awaiting submission to the browser extension stores; [install it from GitHub Releases](https://github.com/lode-notes/lode-web-clipper/releases/latest) in the meantime.

[Project Terminal](https://docs.lodenotes.com/settings/plugins/#project-terminal) is an upcoming official plugin that opens a shell in your project folder.

[User guide](docs/user-guide.md) · [Platform compatibility](docs/platform-compatibility.md) · [Optional Lode Sync beta](docs/lode-sync.md)

## Run on Windows

Download and run the `.exe` installer from the [latest Lode release](https://github.com/lode-notes/lode/releases/tag/v1.1.0).

## Build from source

Install Node.js 22.13+ and Rust 1.93+, then clone the [v1.1.0 release source](https://github.com/lode-notes/lode/tree/v1.1.0), which includes all five platforms.

```sh
git clone --branch v1.1.0 https://github.com/lode-notes/lode.git
cd lode
npm ci
```

### Windows

Use the MSVC Rust toolchain and install Visual Studio C++ Build Tools with the Windows SDK and Edge WebView2. See the [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/#windows).

```powershell
npm run build:windows
```

The installer is in `src-tauri/target/release/bundle/nsis/`. The build also writes `src-tauri/target/release/Lode-portable.exe`. Use `npm run build:portable` to build just the portable executable.

Run `Lode-portable.exe` from a writable folder. It keeps its app settings in `Lode-data` beside the executable. Close Lode before moving either. If you rename the executable, use `--portable` to keep using that folder.

### Linux

Build on Debian or Ubuntu with the [Tauri Linux prerequisites](https://v2.tauri.app/start/prerequisites/#linux) and the `libssl-dev` package.

```sh
npm run tauri -- build --bundles deb -- --locked
```

The `.deb` is in `src-tauri/target/release/bundle/deb/`. A prebuilt [x64 `.deb`](https://github.com/lode-notes/lode/releases/download/v1.1.0/Lode_1.1.0_amd64.deb) is also available.

### macOS

Build on macOS 13.3 or later with the [Xcode command-line tools](https://v2.tauri.app/start/prerequisites/#macos) and the Rust toolchain for your Mac.

```sh
npm run tauri -- build --bundles app -- --locked
```

Open `src-tauri/target/release/bundle/macos/Lode.app` on your Mac.

### Android

Install Android Studio, JDK 21, Android SDK Platform 36, Build Tools 36, platform-tools, and a side-by-side NDK r28 or newer. Follow the [Android setup guide](https://github.com/lode-notes/lode/blob/v1.1.0/docs/mobile.md#android) to configure the SDK and install the APK on a device or emulator.

```sh
rustup target add aarch64-linux-android x86_64-linux-android
npm run build:android -- --debug --apk --target aarch64 x86_64 --ci
```

In PowerShell, use `npm.cmd run build:android '--' --debug --apk --target aarch64 x86_64 --ci`. Android 8.0 or later can also use the published [beta APK](https://github.com/lode-notes/lode/releases/download/v1.1.0/Lode-android-universal.apk).

### iPhone

Use a Mac with Xcode. To build for the iOS simulator on Apple silicon, install an iOS simulator runtime in Xcode and run the following commands.

```sh
rustup target add aarch64-apple-ios-sim
npm run build:ios -- --debug --target aarch64-sim --ci
```

For a physical iPhone running iOS 16.4 or later, configure a development team using the [iPhone setup guide](https://github.com/lode-notes/lode/blob/v1.1.0/docs/mobile.md#iphone), then run `npm run build:ios -- --target aarch64`.

On desktop, `npm run tauri -- dev` starts the native app for development, and `npm run dev` opens the browser sample. See [release builds](https://github.com/lode-notes/lode/blob/v1.1.0/docs/release-builds.md) for signing and distribution.

## Contributing

Run `npm run check` for TypeScript and Svelte checks. See the [repository guide](AGENTS.md), [plugin starter](templates/github-plugin), and [theme authoring guide](docs/theme-authoring.md).

### Windows smoke check

Use a disposable folder and follow the [desktop smoke tests](docs/user-guide.md#windows-smoke-check).

## License

Lode is [AGPL-3.0-only](LICENSE). The [Plugin SDK](packages/plugin-sdk/LICENSE) is MIT-licensed.
