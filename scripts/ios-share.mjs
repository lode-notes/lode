import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { shareInterfaceMessages } from './native-interface-messages.mjs';

function writeIfChanged(file, text) {
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return false;
  writeFileSync(file, text);
  return true;
}

export function prepareIosShare(project, args) {
  const spec = new URL('project.yml', project);
  const original = readFileSync(spec, 'utf8');
  const appTarget = original.match(/^  (\S+_iOS):\s*$/m)?.[1];
  const projectName = original.match(/^name:\s*(.+)$/m)?.[1].trim();
  if (!appTarget || !projectName) throw new Error('Could not find the iOS app target in the generated Xcode project.');

  const config = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
  const ios = JSON.parse(readFileSync(new URL('../src-tauri/tauri.ios.conf.json', import.meta.url), 'utf8'));
  const version = config.version.split(/[+-]/)[0];
  const buildNumber = args.find((arg) => arg.startsWith('--build-number='))?.split('=')[1]
    ?? (args.includes('--build-number') ? args[args.indexOf('--build-number') + 1] : undefined);
  const bundleVersion = ios.bundle.iOS.bundleVersion ?? version;
  const extensionVersion = buildNumber ? `${bundleVersion}.${buildNumber}` : bundleVersion;
  const share = new URL('CaptureShare/', project);
  mkdirSync(share, { recursive: true });
  for (const name of ['ShareViewController.swift', 'Info.plist', 'CaptureShare.entitlements']) {
    copyFileSync(new URL(`../src-tauri/mobile/ios-share/${name}`, import.meta.url), new URL(name, share));
  }

  // The generated app spec owns the target, so extend its dependency and entitlement
  // lists before regenerating the project. Keep statically built Rust libraries out of Copy Resources.
  let updated = original.replace(/\n  CaptureShare:\n[\s\S]*?(?=\n\S|\n  \S|$)/, '');
  if (!updated.includes('      - target: CaptureShare\n')) {
    const dependency = '    dependencies:\n';
    const entitlements = `      path: ${appTarget}/${appTarget}.entitlements\n`;
    if (!updated.includes(dependency) || !updated.includes(entitlements)) {
      throw new Error('The generated iOS target is missing dependencies or entitlements.');
    }
    updated = updated.replace(dependency, `${dependency}      - target: CaptureShare\n        embed: true\n`);
    updated = updated.replace(entitlements, `${entitlements}      properties:\n        com.apple.security.application-groups: [group.app.lode.mobile]\n`);
    updated = updated.replace('      - path: Externals\n      - path:', '      - path: Externals\n        excludes: ["**/*.a"]\n      - path:');
  }
  updated = updated.trimEnd() + `
  CaptureShare:
    type: app-extension
    platform: iOS
    sources:
      - path: CaptureShare
        excludes: [Info.plist, CaptureShare.entitlements]
    settings:
      groups: [app]
      base:
        PRODUCT_NAME: CaptureShare
        PRODUCT_BUNDLE_IDENTIFIER: ${ios.identifier}.capture-share
        INFOPLIST_FILE: CaptureShare/Info.plist
        CODE_SIGN_ENTITLEMENTS: CaptureShare/CaptureShare.entitlements
        APPLICATION_EXTENSION_API_ONLY: true
        SKIP_INSTALL: true
        SWIFT_VERSION: "5.0"
        MARKETING_VERSION: ${JSON.stringify(version)}
        CURRENT_PROJECT_VERSION: ${JSON.stringify(extensionVersion)}
`;

  const catalogDir = new URL('../src/lib/locales/', import.meta.url);
  const messages = shareInterfaceMessages();
  let resourcesChanged = false;
  for (const name of readdirSync(catalogDir).filter((entry) => entry.endsWith('.json'))) {
    const catalog = JSON.parse(readFileSync(new URL(name, catalogDir), 'utf8'));
    const strings = messages.filter((message) => catalog[message])
      .map((message) => `${JSON.stringify(message)} = ${JSON.stringify(catalog[message])};`);
    if (!strings.length) continue;
    const localized = new URL(`${name.slice(0, -5)}.lproj/`, share);
    mkdirSync(localized, { recursive: true });
    resourcesChanged = writeIfChanged(new URL('Localizable.strings', localized), strings.join('\n') + '\n') || resourcesChanged;
  }
  const changed = writeIfChanged(spec, updated);
  const pbxproj = new URL(`${projectName}.xcodeproj/project.pbxproj`, project);
  if (changed || resourcesChanged || !existsSync(pbxproj) || !readFileSync(pbxproj, 'utf8').includes('CaptureShare.appex')) {
    const result = spawnSync('xcodegen', ['generate'], { cwd: fileURLToPath(project), stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error('XcodeGen could not configure the Lode share extension.');
  }
}
