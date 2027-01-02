import { readFileSync, writeFileSync } from 'node:fs';

const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const [version] = process.argv.slice(2);
if (process.argv.length !== 3 || !stableVersion.test(version)) {
  throw new Error('Usage: node scripts/set-release-version.mjs <major.minor.patch>');
}

const root = new URL('../', import.meta.url);
const manifest = readFileSync(new URL('package.json', root), 'utf8');
const currentVersion = JSON.parse(manifest).version;
if (!stableVersion.test(currentVersion)) {
  throw new Error(`Expected a stable app version, got ${currentVersion}.`);
}
const currentParts = currentVersion.split('.').map(BigInt);
const nextParts = version.split('.').map(BigInt);
const firstChange = nextParts.findIndex((part, index) => part !== currentParts[index]);
if (firstChange !== -1 && nextParts[firstChange] < currentParts[firstChange]) {
  throw new Error(`Cannot lower the app version from ${currentVersion} to ${version}.`);
}

const files = [
  ['package.json', [/^(  "version": ")([^"]+)(")/m]],
  ['package-lock.json', [
    /^(  "version": ")([^"]+)(")/m,
    /(^    "": \{\r?\n      "name": "lode-desktop",\r?\n      "version": ")([^"]+)(")/m,
  ]],
  ['src-tauri/tauri.conf.json', [/^(  "version": ")([^"]+)(")/m]],
  ['src-tauri/Cargo.toml', [/(\[package\]\r?\nname = "lode"\r?\nversion = ")([^"]+)(")/]],
  ['src-tauri/Cargo.lock', [/(\[\[package\]\]\r?\nname = "lode"\r?\nversion = ")([^"]+)(")/]],
];

// Validate all declarations before writing any file, preserving existing formatting.
const updates = files.map(([file, fields]) => {
  const path = new URL(file, root);
  const before = readFileSync(path, 'utf8');
  let after = before;
  for (const field of fields) {
    if (field.exec(after)?.[2] !== currentVersion) {
      throw new Error(`${file}: expected app version ${currentVersion}.`);
    }
    after = after.replace(field, (_match, prefix, _oldVersion, suffix) => `${prefix}${version}${suffix}`);
  }
  return { path, before, after };
});

for (const { path, before, after } of updates) {
  if (before !== after) writeFileSync(path, after);
}
console.log(`App version: ${version}`);
