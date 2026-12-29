import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

const { GITHUB_REPOSITORY: repo, RELEASE_TAG: tag, LODE_UPDATER_PUBLIC_KEY: pubkey } = process.env;
const stagingDraft = process.env.STAGE_UPDATER === 'true';
const [linuxX64, linuxArm64, windows, portable, mac] = process.argv.slice(2);
if (repo !== 'lode-notes/lode' || !/^v\d+\.\d+\.\d+$/.test(tag ?? '') || !pubkey ||
    !linuxX64 || !linuxArm64 || !windows || !portable || (!stagingDraft && !mac)) {
  throw new Error('Expected a stable Lode release tag, the updater public key, and the desktop artifact directories.');
}
const publicKey = Buffer.from(pubkey.trim(), 'base64').toString('utf8').trim().split(/\r?\n/)[1];
if (!publicKey) throw new Error('Invalid LODE_UPDATER_PUBLIC_KEY.');
const version = tag.slice(1);
const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
if (gh('api', `repos/${repo}/commits/refs/tags/${tag}`, '--jq', '.sha') !== head) {
  throw new Error(`The release tag ${tag} changed during the build.`);
}

const release = JSON.parse(gh('release', 'view', tag, '--repo', repo, '--json', 'assets,isDraft,isPrerelease'));
if (release.isPrerelease || release.isDraft !== stagingDraft) {
  throw new Error(stagingDraft ? 'Expected a stable draft release.' : 'Expected a published stable release.');
}
const published = new Map(release.assets.map((asset) => [asset.name, asset.digest]));

async function publish(paths, requirePublished = false) {
  const missing = [];
  for (const path of paths) {
    const name = basename(path);
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    const digest = 'sha256:' + hash.digest('hex');
    if (!published.has(name) && !requirePublished) missing.push(path);
    else if (published.get(name) !== digest) throw new Error(`Missing or different release asset: ${name}`);
  }
  if (missing.length) gh('release', 'upload', tag, ...missing, '--repo', repo);
}

const appImageX64 = join(linuxX64, `Lode_${version}_amd64.AppImage`);
const appImageArm64 = join(linuxArm64, `Lode_${version}_aarch64.AppImage`);
const installer = join(windows, `Lode_${version}_x64-setup.exe`);
const linuxFiles = [appImageX64, appImageArm64].flatMap((path) => [path, path + '.sig', path + '.zsync']);
const portableExe = join(portable, 'Lode-portable.exe');
const desktopFiles = [installer, installer + '.sig', portableExe, portableExe + '.sig'];

async function platform(path) {
  const signature = (await readFile(path + '.sig', 'utf8')).trim();
  const decoded = Buffer.from(signature, 'base64').toString('utf8');
  const trustedComment = decoded.split(/\r?\n/)[2];
  if (!trustedComment?.startsWith('trusted comment: ') || !trustedComment.split('\t').includes(`version:${version}`)) {
    throw new Error(`Missing signed version ${version} for ${basename(path)}.`);
  }
  if (path === portableExe && !trustedComment.split('\t').includes('file:Lode-portable.exe')) {
    throw new Error('The portable update signature must identify Lode-portable.exe.');
  }
  const minisig = path + '.minisig';
  await writeFile(minisig, decoded, { flag: 'wx' });
  try {
    execFileSync('minisign', ['-Vm', path, '-P', publicKey, '-x', minisig, '-q'], { stdio: 'inherit' });
  } finally {
    await unlink(minisig);
  }
  return {
    url: `https://github.com/${repo}/releases/download/${tag}/${encodeURIComponent(basename(path))}`,
    signature,
  };
}
const platforms = {
  'linux-x86_64': await platform(appImageX64),
  'linux-aarch64': await platform(appImageArm64),
  'windows-x86_64': await platform(installer),
  'windows-x86_64-portable': await platform(portableExe),
};
if (mac) {
  const archive = join(mac, 'Lode.app.tar.gz');
  const macUpdate = await platform(archive);
  platforms['darwin-aarch64'] = macUpdate;
  platforms['darwin-x86_64'] = macUpdate;
  desktopFiles.push(join(mac, `Lode_${version}_universal.dmg`), archive, archive + '.sig', join(mac, 'SHA256SUMS-macos.txt'));
}
await writeFile('latest.json', JSON.stringify({ version, platforms }, null, 2) + '\n');
if (stagingDraft) {
  await publish([...linuxFiles, ...desktopFiles]);
} else {
  await publish(linuxFiles, true);
  await publish(desktopFiles);
}
await publish(['latest.json']);
