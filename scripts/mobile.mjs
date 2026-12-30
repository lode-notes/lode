import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareIosShare } from './ios-share.mjs';

const require = createRequire(import.meta.url);
const cli = require.resolve('@tauri-apps/cli/tauri.js');
const [platform, command, ...args] = process.argv.slice(2);
const supported = ['android', 'ios'];
if (!supported.includes(platform) || !['init', 'build', 'dev'].includes(command)) {
  throw new Error('Usage: node scripts/mobile.mjs <android|ios> <init|build|dev> [Tauri options]');
}
if (platform === 'ios' && process.platform !== 'darwin') throw new Error('iOS builds require macOS and Xcode.');

function runCli(...options) {
  const result = spawnSync(process.execPath, [cli, ...options], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Tauri ${options.slice(0, 2).join(' ')} failed (exit ${result.status ?? 1}).`);
}
const tauri = (...options) => runCli(platform, ...options);

const project = new URL(`../src-tauri/gen/${platform === 'ios' ? 'apple' : 'android'}/`, import.meta.url);
if (command === 'init') tauri('init', '--ci', ...args);
else if (!existsSync(project)) tauri('init', '--ci');

const icons = mkdtempSync(fileURLToPath(new URL('../src-tauri/gen/mobile-icons-', import.meta.url)));
try {
  runCli('icon', fileURLToPath(new URL('../src-tauri/icons/source.png', import.meta.url)), '--output', icons, '--ios-color', '#305442');
  const assets = new URL(platform === 'android' ? 'app/src/main/res/' : 'Assets.xcassets/AppIcon.appiconset/', project);
  if (!existsSync(assets)) throw new Error(`The generated ${platform} project is missing its launcher icon directory.`);
  cpSync(join(icons, platform), assets, { recursive: true });
} finally {
  rmSync(icons, { recursive: true, force: true });
}

if (platform === 'android') {
  // QuickJS generates bindings on mobile. Bindgen must parse the NDK's headers,
  // even when libclang itself comes from the host's LLVM installation.
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT
    ?? (process.platform === 'win32' && process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Android', 'Sdk') : undefined);
  let ndk = process.env.NDK_HOME ?? process.env.ANDROID_NDK_HOME;
  if (!ndk && sdk && existsSync(join(sdk, 'ndk'))) {
    const version = readdirSync(join(sdk, 'ndk')).filter((name) => existsSync(join(sdk, 'ndk', name, 'source.properties')))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0];
    if (version) ndk = join(sdk, 'ndk', version);
  }
  if (ndk) {
    const host = process.platform === 'win32' ? 'windows-x86_64' : `${process.platform}-x86_64`;
    const toolchain = join(ndk, 'toolchains', 'llvm', 'prebuilt', host);
    if (existsSync(toolchain)) {
      process.env.NDK_HOME ??= ndk;
      process.env.CLANG_PATH ??= join(toolchain, 'bin', process.platform === 'win32' ? 'clang.exe' : 'clang');
      process.env.BINDGEN_EXTRA_CLANG_ARGS ??= `--sysroot="${join(toolchain, 'sysroot')}"`;
    }
  }
  const config = JSON.parse(readFileSync(new URL('../src-tauri/tauri.android.conf.json', import.meta.url), 'utf8'));
  for (const name of ['MainActivity.kt', 'PrintPlugin.kt', 'SyncCredentialsPlugin.kt', 'SyncJob.kt', 'PluginFolders.kt', 'CaptureWidgetProvider.kt']) {
    copyFileSync(new URL(`../src-tauri/mobile/${name}`, import.meta.url),
      new URL(`app/src/main/java/${config.identifier.replaceAll('.', '/')}/${name}`, project));
  }
  cpSync(new URL('../src-tauri/mobile/res/', import.meta.url), new URL('app/src/main/res/', project), { recursive: true });
  const manifest = new URL('app/src/main/AndroidManifest.xml', project);
  const xml = readFileSync(manifest, 'utf8');
  const manifestEntries = ['RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS', 'ACCESS_NETWORK_STATE', 'RECEIVE_BOOT_COMPLETED', 'CAMERA']
    .filter((name) => !xml.includes(`android.permission.${name}"`))
    .map((name) => `\n    <uses-permission android:name="android.permission.${name}" />`);
  if (!xml.includes('android.hardware.microphone"')) {
    manifestEntries.push('\n    <uses-feature android:name="android.hardware.microphone" android:required="false" />');
  }
  if (!xml.includes('android.hardware.camera"')) {
    manifestEntries.push('\n    <uses-feature android:name="android.hardware.camera" android:required="false" />');
  }
  if (!xml.includes('android.hardware.camera.autofocus"')) {
    manifestEntries.push('\n    <uses-feature android:name="android.hardware.camera.autofocus" android:required="false" />');
  }
  let updated = xml.replace(/<manifest\b[^>]*>/, (tag) => tag + manifestEntries.join(''));
  // Wry resolves the system camera activity before launching HTML photo capture.
  if (!updated.includes('android.media.action.IMAGE_CAPTURE')) {
    const cameraQuery = '\n        <intent><action android:name="android.media.action.IMAGE_CAPTURE" /></intent>';
    updated = updated.includes('<queries>')
      ? updated.replace('<queries>', '<queries>' + cameraQuery)
      : updated.replace('</manifest>', `    <queries>${cameraQuery}\n    </queries>\n</manifest>`);
  }
  if (!updated.includes('android:name="android.intent.action.SEND"')) {
    updated = updated.replace(/(<activity\b[^>]*android:name="\.MainActivity"[^>]*>[\s\S]*?)([ \t]+<\/activity>)/, `$1            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/plain" />
            </intent-filter>
$2`);
  }
  if (!updated.includes('android:name=".SyncJob"')) {
    updated = updated.replace('    </application>', `        <service android:name=".SyncJob"
            android:permission="android.permission.BIND_JOB_SERVICE" android:exported="false" />
    </application>`);
  }
  if (!updated.includes('android:name=".CaptureWidgetProvider"')) {
    updated = updated.replace('    </application>', `        <receiver
            android:name=".CaptureWidgetProvider"
            android:label="@string/lode_capture_widget_name"
            android:exported="false">
            <intent-filter>
                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
            </intent-filter>
            <meta-data android:name="android.appwidget.provider" android:resource="@xml/lode_capture_widget" />
        </receiver>
    </application>`);
  }
  if (updated !== xml) writeFileSync(manifest, updated);
  // Pin a stable Android SDK level rather than inherit the CLI template's moving default.
  const gradle = new URL('app/build.gradle.kts', project);
  const original = readFileSync(gradle, 'utf8');
  const patched = original.replace(/\b(compileSdk|targetSdk) = \d+/g, '$1 = 36');
  if (patched !== original) writeFileSync(gradle, patched);
}
if (platform === 'ios') prepareIosShare(project, args);
if (command !== 'init') tauri(command, ...args);
