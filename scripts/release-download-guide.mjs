import { readFileSync } from 'node:fs';

const release = JSON.parse(readFileSync(0, 'utf8'));
const repository = process.argv[2];
if (!/^[\w.-]+\/[\w.-]+$/.test(repository ?? '') || !release.tagName || release.isDraft) {
  throw new Error('Expected an owner/repository and a published GitHub release.');
}

const assets = release.assets.filter(({ state }) => state === 'uploaded').map(({ name }) => name).sort();
const download = `https://github.com/${repository}/releases/download/${encodeURIComponent(release.tagName)}`;
const link = (label, name) => `[${label}](<${download}/${encodeURIComponent(name)}>)`;
const pick = (label, pattern) => {
  const name = assets.find(asset => pattern.test(asset));
  return name ? link(label, name) : '';
};

const rows = [];
const previewRows = [];
const icons = 'https://raw.githubusercontent.com/devicons/devicon/v2.17.0/icons';
function row(icon, platform, downloads, description, destination = rows) {
  const links = downloads.filter(Boolean);
  if (!links.length) return;
  destination.push(`| <img src="${icons}/${icon}/${icon}-original.svg" width="18" alt=""> **${platform}** | ${links.join(' · ')} | ${description} |`);
}

row('windows8', 'Windows x64', [
  pick('Installer (.exe)', /_x64-setup\.exe$/i),
  pick('Portable (.exe)', /^Lode-portable\.exe$/i),
], 'Choose the installer for regular use or the portable app to run without installing.');

row('apple', 'macOS', [pick('Universal (.dmg)', /_universal\.dmg$/i)],
  'For Apple silicon and Intel Macs running macOS 13.3 or later.');
row('apple', 'macOS previews', [
  pick('Apple silicon (.zip)', /(?:macos|darwin).*?(?:aarch64|arm64|silicon).*\.zip$/i),
  pick('Intel (.zip)', /(?:macos|darwin).*?(?:x64|x86[_-]64|intel).*\.zip$/i),
], 'Development builds. macOS may block them on first launch.', previewRows);

row('ubuntu', 'Debian / Ubuntu', [
  pick('x64 (.deb)', /_amd64\.deb$/i),
  pick('ARM64 (.deb)', /_(?:arm64|aarch64)\.deb$/i),
], 'Also suitable for compatible Ubuntu-based distributions, such as Linux Mint and Pop!_OS.');

row('fedora', 'Fedora', [
  pick('x64 (.rpm)', /[._-]x86_64\.rpm$/i),
  pick('ARM64 (.rpm)', /[._-]aarch64\.rpm$/i),
], 'Install with `sudo dnf install ./<filename>.rpm`.');

row('linux', 'Linux AppImage', [
  pick('x64 (.AppImage)', /_amd64\.AppImage$/i),
  pick('ARM64 (.AppImage)', /_(?:arm64|aarch64)\.AppImage$/i),
], 'For other Linux desktops, including Arch and openSUSE. Make the file executable before opening it.');

row('linux', 'Flatpak', [
  pick('x64 update feed (.flatpakref)', /^lode\.flatpakref$/i),
  pick('x64 bundle (.flatpak)', /[._-](?:x86_64|amd64)\.flatpak$/i),
  pick('ARM64 bundle (.flatpak)', /[._-]aarch64\.flatpak$/i),
], 'On x64, choose the update feed when available. On ARM64, download the bundle from each release.');

row('nixos', 'Nix / NixOS', [pick('Flake (.tar.gz)', /^lode-nix-flake\.tar\.gz$/i)],
  'For x64 and ARM64. Pass the download URL, prefixed with `tarball+`, to `nix profile add`.');

row('android', 'Android', assets.filter(name => /\.apk$/i.test(name)).map(name => {
  const arch = name.match(/arm64|aarch64|x86[_-]64/i)?.[0];
  return link(arch ? `${arch} (.apk)` : 'Download APK', name);
}), 'For sideloading on Android 8.0 or later.');
row('apple', 'iOS Simulator preview', [pick('Simulator (.zip)', /^Lode-iOS-simulator\.zip$/i)],
  'For Xcode Simulator on an Apple silicon Mac.', previewRows);

const source = pick('Source archive', /^Lode-.*-source\.tar\.gz$/i);

const checksumLabels = {
  'SHA256SUMS-linux.txt': 'Linux x64',
  'SHA256SUMS-linux-arm64.txt': 'Linux ARM64',
  'SHA256SUMS-macos.txt': 'macOS',
  'SHA256SUMS-macos-preview.txt': 'macOS previews',
  'SHA256SUMS-android.txt': 'Android',
};
const checksums = assets.filter(name => /^SHA256SUMS[\w.-]*(?:\.txt)?$/i.test(name))
  .map(name => link(checksumLabels[name] ?? name, name));

const start = '<!-- lode-download-guide:start -->';
const end = '<!-- lode-download-guide:end -->';
const tableHeader = [
  '| Platform | Download | Which one to choose |',
  '| --- | --- | --- |',
];
const guide = rows.length || previewRows.length ? [
  start,
  '[Lode documentation](https://docs.lodenotes.com/)',
  '',
  ...(previewRows.length ? ['## Preview downloads', '', ...tableHeader, ...previewRows, ''] : []),
  ...(rows.length ? [
    '## Download Lode',
    '',
    'Choose the package for your device. On Linux, `x86_64` means **x64**, and `aarch64` means **ARM64**.',
    '',
    ...tableHeader,
    ...rows,
    '',
  ] : []),
  '[Installation guide](https://docs.lodenotes.com/start/install/)' +
    (source ? ` · ${source}` : '') +
    (checksums.length ? ` · SHA-256 checksums: ${checksums.join(' · ')}` : ''),
  end,
].join('\n') : '';

const body = release.body ?? '';
const existing = /^<!-- lode-download-guide:start -->\r?\n[\s\S]*?^<!-- lode-download-guide:end -->\r?$/m;
if (body.includes(start) !== body.includes(end) || (body.includes(start) && !existing.test(body))) {
  throw new Error('The download guide markers are malformed. Repair them before refreshing the guide.');
}
process.stdout.write(existing.test(body) ? body.replace(existing, () => guide) :
  [guide, body].filter(Boolean).join('\n\n'));
