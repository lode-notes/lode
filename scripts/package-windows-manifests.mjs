import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const repository = 'lode-notes/lode';
const projectUrl = `https://github.com/${repository}`;
const homepage = 'https://lodenotes.com/';
const description = 'An offline Markdown workspace';
const license = 'AGPL-3.0-only';
const packageId = 'LodeNotes.Lode';
const manifestVersion = '1.10.0';
const portableName = 'Lode-portable.exe';

const tag = process.argv[2] ?? '';
const version = /^v(\d+\.\d+\.\d+)$/.exec(tag)?.[1];
if (!version) {
  console.error('Usage: node scripts/package-windows-manifests.mjs v<major>.<minor>.<patch>');
  process.exit(1);
}

const releaseUrl = `${projectUrl}/releases/tag/${tag}`;
const headers = { Accept: 'application/vnd.github+json' };
if (process.env.GITHUB_TOKEN) {
  headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
}
const response = await fetch(`https://api.github.com/repos/${repository}/releases/tags/${tag}`, {
  headers,
  signal: AbortSignal.timeout(30_000),
});
if (!response.ok) {
  throw new Error(`Could not read the release at ${releaseUrl} (HTTP ${response.status}).`);
}
const release = await response.json();
if (release.tag_name !== tag || release.draft || !release.published_at) {
  throw new Error(`Expected a published release at ${releaseUrl}.`);
}

function releaseAsset(name) {
  const asset = release.assets.find((entry) => entry.name === name);
  const url = `${projectUrl}/releases/download/${tag}/${name}`;
  const sha256 = /^sha256:([a-f0-9]{64})$/i.exec(asset?.digest ?? '')?.[1];
  if (asset?.state !== 'uploaded' || asset.browser_download_url !== url || !sha256) {
    throw new Error(`Missing uploaded asset or SHA-256 digest for ${name} at ${releaseUrl}.`);
  }
  return { url, sha256 };
}

const installer = releaseAsset(`Lode_${version}_x64-setup.exe`);
const portable = releaseAsset(portableName);
const output = new URL(`../.local/windows-packages/${version}/`, import.meta.url);
const winget = new URL(`manifests/l/LodeNotes/Lode/${version}/`, output);
const scoop = new URL('scoop/', output);

function writeWingetManifest(type, fields, suffix = '') {
  return writeFile(new URL(`${packageId}${suffix}.yaml`, winget), `\
# yaml-language-server: $schema=https://aka.ms/winget-manifest.${type}.${manifestVersion}.schema.json
PackageIdentifier: ${packageId}
PackageVersion: "${version}"
${fields}
ManifestType: ${type}
ManifestVersion: ${manifestVersion}
`);
}

const scoopManifest = {
  version,
  description,
  homepage,
  license,
  architecture: {
    '64bit': {
      url: portable.url,
      hash: portable.sha256.toLowerCase(),
    },
  },
  bin: [[portableName, 'lode']],
  shortcuts: [[portableName, 'Lode']],
  persist: 'Lode-data',
  notes: 'Lode requires the Microsoft Edge WebView2 Runtime: https://developer.microsoft.com/microsoft-edge/webview2/#download-section',
};

await Promise.all([mkdir(winget, { recursive: true }), mkdir(scoop, { recursive: true })]);
await Promise.all([
  writeWingetManifest('version', 'DefaultLocale: en-US'),
  writeWingetManifest('installer', `\
InstallerType: nullsoft
Scope: user
InstallerSwitches:
  Silent: /S
  SilentWithProgress: /P
UpgradeBehavior: install
AppsAndFeaturesEntries:
- Publisher: lode
  ProductCode: Lode
Installers:
- Architecture: x64
  InstallerUrl: ${installer.url}
  InstallerSha256: ${installer.sha256.toUpperCase()}`, '.installer'),
  writeWingetManifest('defaultLocale', `\
PackageLocale: en-US
Publisher: Lode Notes
PublisherUrl: ${homepage}
PublisherSupportUrl: ${projectUrl}/issues
PackageName: Lode
PackageUrl: ${homepage}
License: ${license}
LicenseUrl: ${projectUrl}/blob/${tag}/LICENSE
ShortDescription: ${description}
ReleaseNotesUrl: ${releaseUrl}
Tags:
- markdown
- notes
- offline`, '.locale.en-US'),
  writeFile(new URL('lode.json', scoop), `${JSON.stringify(scoopManifest, null, 2)}\n`),
]);
console.log(`Generated WinGet and Scoop manifests in ${fileURLToPath(output)}`);
