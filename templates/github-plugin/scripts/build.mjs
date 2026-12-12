import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
const { id, version, commands = [], panels = [], permissions, pasteTransform = false, settings = [] } = manifest;
const slug = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const text = (value, limit) => typeof value === 'string' && value.trim() && !/\p{Cc}/u.test(value) && [...value].length <= limit;
const validEntry = (entry) => entry && typeof entry.id === 'string' && entry.id.length <= 48 && slug.test(entry.id) && text(entry.title, 100);
const validSetting = (field) => {
  if (!field || typeof field.id !== 'string' || field.id.length > 48 || !slug.test(field.id) || !text(field.label, 80)
    || (field.description !== undefined && !text(field.description, 240))
    || Object.keys(field).some((key) => !['id', 'label', 'description', 'type', 'default', 'options'].includes(key))) return false;
  if (field.type === 'select') return Array.isArray(field.options) && field.options.length <= 16
    && field.options.every((option) => text(option, 80)) && new Set(field.options).size === field.options.length
    && field.options.includes(field.default);
  if (field.options !== undefined) return false;
  if (field.type === 'toggle') return typeof field.default === 'boolean';
  return field.type === 'text' && typeof field.default === 'string' && field.default.length <= 256 && !/\p{Cc}/u.test(field.default);
};
const validVersion = typeof version === 'string' && /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(version)
  && version.split('.').every((part) => Number(part) <= 4294967295);
if (typeof id !== 'string' || id.length > 96 || !id.includes('.') || id.startsWith('lode.')
  || !id.split('.').every((part) => part.length <= 48 && slug.test(part)) || !validVersion
  || manifest.apiVersion !== 1 || !text(manifest.name, 80) || !text(manifest.author, 80) || !text(manifest.description, 360)
  || !Array.isArray(permissions) || new Set(permissions).size !== permissions.length
  || !permissions.every((permission) => ['vault:read', 'vault:write', 'ai:ask'].includes(permission))
  || typeof pasteTransform !== 'boolean' || !Array.isArray(commands) || commands.length > 32
  || !Array.isArray(panels) || panels.length > 16
  || (!commands.length && !panels.length && (!pasteTransform || permissions.length))
  || !commands.every(validEntry) || !panels.every(validEntry)
  || new Set(commands.map((command) => command.id)).size !== commands.length
  || new Set(panels.map((panel) => panel.id)).size !== panels.length
  || panels.some((panel) => Object.keys(panel).some((key) => !['id', 'title'].includes(key)))
  || Object.keys(manifest).some((key) => !['id', 'name', 'author', 'description', 'version', 'apiVersion', 'permissions', 'commands', 'panels', 'pasteTransform', 'settings'].includes(key))
  || commands.some((command) => (command.noteMenu !== undefined && (typeof command.noteMenu !== 'boolean' || (command.noteMenu && !permissions.includes('ai:ask'))))
    || Object.keys(command).some((key) => !['id', 'title', 'noteMenu'].includes(key)))) {
  throw new Error('Invalid manifest. See .github/skills/build-lode-plugin/SKILL.md for the plugin ID, version, and entry-point rules.');
}
if (!Array.isArray(settings) || settings.length > 16 || !settings.every(validSetting)
  || new Set(settings.map((field) => field.id)).size !== settings.length) {
  throw new Error('Invalid plugin settings. See .github/skills/build-lode-plugin/SKILL.md for valid types, defaults, and IDs.');
}

const tag = `v${version}`;
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) throw new Error(`The release tag must be ${tag}.`);
let image;
for (const filename of ['gallery.png', 'gallery.jpg', 'gallery.jpeg', 'gallery.webp']) {
  const file = await stat(filename).catch((error) => { if (error.code !== 'ENOENT') throw error; });
  if (!file) continue;
  if (image || !file.isFile() || file.size === 0 || file.size > 1024 * 1024) {
    throw new Error('Use at most one gallery image, no larger than 1 MiB.');
  }
  image = filename;
}
const { outputFiles } = await build({
  entryPoints: ['src/index.ts'], bundle: true, format: 'iife', globalName: 'LodePlugin', platform: 'neutral',
  target: 'es2020', write: false, legalComments: 'inline',
});
const bundle = `${JSON.stringify({ format: 1, manifest, code: outputFiles[0].text })}\n`;
if (Buffer.byteLength(bundle) > 2 * 1024 * 1024) throw new Error('Keep the .lode-plugin package under 2 MiB.');
const asset = `${id}-${version}.lode-plugin`;
const sha256 = createHash('sha256').update(bundle).digest('hex');
await mkdir('dist', { recursive: true });
await writeFile(`dist/${asset}`, bundle);
await writeFile('dist/catalog-entry.json', `${JSON.stringify({
  id, name: manifest.name, author: manifest.author, description: manifest.description, apiVersion: manifest.apiVersion,
  repository: process.env.GITHUB_REPOSITORY ?? 'owner/repo', version, tag, asset, sha256, image,
}, null, 2)}\n`);
process.stdout.write(`${asset}\nSHA-256: ${sha256}\n`);
