import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
const { id, version, apiVersion, commands = [], panels = [], permissions, pasteTransform = false, settings = [],
  events = [], editor = [], renderers = [], toolbar = [], menus = [], queries = [], services = [], platforms = [],
  dependencies = [], networkOrigins = [], timers = [], postprocess = false, keybindings = [], editorMarks = [],
  settingsPages = [], baseViews = [], graphPanels = [], fileViews = [], markdownSyntax = [], markdownBlocks = [], jobs = [],
  backgroundTasks = [], cliHooks = [], protocolHandlers = [] } = manifest;
const validPermissions = ['vault:read', 'vault:write', 'ai:ask'];
if (apiVersion >= 2) validPermissions.push('vault:modify', 'editor:read', 'editor:write', 'storage:project');
if (apiVersion >= 4) validPermissions.push('vault:background-write', 'folders:write', 'attachments:read', 'attachments:write',
  'editor:quick-fix', 'plugins:call', 'sync:events');
if (apiVersion >= 5) validPermissions.push('views:html', 'editor:extensions', 'markdown:postprocess', 'workspace:layout', 'process:run', 'network:request');
if (apiVersion >= 6) validPermissions.push('app:trusted');
const platformPermissions = ['jobs:os', 'folders:external', 'secrets:device', 'cli:hook', 'protocol:global'];
if (apiVersion >= 11) validPermissions.push(...platformPermissions);
const slug = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const text = (value, limit) => typeof value === 'string' && value.trim() && !/\p{Cc}/u.test(value) && [...value].length <= limit;
const validEntry = (entry) => entry && typeof entry.id === 'string' && entry.id.length <= 48 && slug.test(entry.id) && text(entry.title, 100);
const uniqueChoices = (items, allowed) => Array.isArray(items) && items.every((item) => allowed.includes(item)) && new Set(items).size === items.length;
const knownKeys = (value, keys) => Object.keys(value).every((key) => keys.includes(key));
const validIds = (values) => Array.isArray(values) && values.length <= 16 && new Set(values).size === values.length
  && values.every((value) => typeof value === 'string' && value.length <= 48 && slug.test(value));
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
const apiVersions = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const validVersion = (value) => typeof value === 'string' && /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(value)
  && value.split('.').every((part) => Number(part) <= 4294967295);
const pluginId = (value) => typeof value === 'string' && value.length <= 96 && value.includes('.') && !value.startsWith('lode.')
  && value.split('.').every((part) => part.length <= 48 && slug.test(part));
const v7Keys = ['settingsPages', 'baseViews', 'graphPanels', 'fileViews', 'markdownSyntax', 'jobs'];
const v5Keys = ['dependencies', 'networkOrigins', 'timers', 'postprocess', 'keybindings', 'editorMarks'];
if (!pluginId(id) || !validVersion(version)
  || !apiVersions.includes(apiVersion) || !text(manifest.name, 80) || !text(manifest.author, 80) || !text(manifest.description, 360)
  || !Array.isArray(permissions) || new Set(permissions).size !== permissions.length
  || !permissions.every((permission) => validPermissions.includes(permission))
  || typeof pasteTransform !== 'boolean' || !Array.isArray(commands) || commands.length > 32
  || !Array.isArray(panels) || panels.length > 16
  || !commands.every(validEntry) || !panels.every(validEntry)
  || new Set(commands.map((command) => command.id)).size !== commands.length
  || new Set(panels.map((panel) => panel.id)).size !== panels.length
  || panels.some((panel) => !knownKeys(panel, apiVersion >= 5 ? ['id', 'title', 'dock', 'html', 'persistent'] : ['id', 'title', 'dock'])
    || (panel.dock !== undefined && !['left', 'right', 'tab'].includes(panel.dock))
    || (panel.html !== undefined && typeof panel.html !== 'boolean') || (panel.html && !permissions.includes('views:html'))
    || (panel.persistent !== undefined && typeof panel.persistent !== 'boolean') || (panel.persistent && panel.dock !== 'tab'))
  || !knownKeys(manifest, ['id', 'name', 'author', 'description', 'version', 'apiVersion', 'permissions', 'commands', 'panels',
    'pasteTransform', 'settings', 'events', 'editor', 'renderers', 'toolbar', 'menus', 'queries', 'services', 'platforms',
    ...(apiVersion >= 5 ? v5Keys : []), ...(apiVersion >= 7 ? v7Keys : []), ...(apiVersion >= 9 ? ['markdownBlocks'] : []),
    ...(apiVersion >= 11 ? ['backgroundTasks', 'cliHooks', 'protocolHandlers'] : [])])
  || commands.some((command) => (command.noteMenu !== undefined && (typeof command.noteMenu !== 'boolean' || (apiVersion === 1 && command.noteMenu && !permissions.includes('ai:ask'))))
    || Object.keys(command).some((key) => !['id', 'title', 'noteMenu'].includes(key)))) {
  throw new Error('Invalid manifest. See DEVELOPMENT.md for the plugin ID, API version, and entry-point rules.');
}
if ((permissions.some((permission) => platformPermissions.includes(permission)) && !permissions.includes('app:trusted'))
  || [[backgroundTasks, 'jobs:os'], [cliHooks, 'cli:hook'], [protocolHandlers, 'protocol:global']]
    .some(([hooks, permission]) => !validIds(hooks) || Boolean(hooks.length) !== permissions.includes(permission))) {
  throw new Error('Plugin API v11 platform capabilities require trusted access and matching hook declarations.');
}
if (!Array.isArray(markdownBlocks) || !markdownBlocks.every((item) => item && knownKeys(item, ['id', 'body'])
  && ['markdown', 'literal'].includes(item.body)) || !validIds(markdownBlocks.map((item) => item.id))
  || (markdownBlocks.length && !permissions.includes('editor:extensions'))) {
  throw new Error('Markdown blocks require Plugin API v9, editor extensions access, and unique block IDs.');
}
const eventNames = ['project-open', 'note-open', 'note-save', 'note-rename', 'note-trash'];
if (apiVersion >= 4) eventNames.push('project-close', 'file-create', 'file-restore', 'metadata-change', 'link-change', 'external-edit', 'sync', 'query-change');
if (apiVersion >= 5) eventNames.push('files-changed', 'timer');
if (apiVersion >= 7) eventNames.push('workspace-change', 'index-ready', 'job');
if (apiVersion >= 14) eventNames.push('vault-change', 'note-cache-change');
if (![settingsPages, baseViews, graphPanels].every((list) => validIds(list) && list.every((id) => panels.some((panel) => panel.id === id)))
  || ((baseViews.length || graphPanels.length) && !permissions.includes('vault:read'))
  || !Array.isArray(fileViews) || fileViews.length > 16
  || !fileViews.every((view) => view && knownKeys(view, ['extension', 'panel'])
    && typeof view.extension === 'string' && view.extension.length <= 24 && slug.test(view.extension)
    && !['md', 'markdown', 'base', 'canvas'].includes(view.extension) && panels.some((panel) => panel.id === view.panel))
  || new Set(fileViews.map(({ extension }) => extension)).size !== fileViews.length
  || (fileViews.length && !['vault:read', 'attachments:read'].every((permission) => permissions.includes(permission)))
  || !Array.isArray(markdownSyntax) || !markdownSyntax.every((item) => item && knownKeys(item, ['id', 'style', ...(apiVersion >= 15 ? ['body'] : [])])
    && ['highlight', 'underline', 'muted'].includes(item.style) && (item.body === undefined || ['markdown', 'literal'].includes(item.body)))
  || !validIds(markdownSyntax.map((item) => item.id))
  || (markdownSyntax.length && !permissions.includes('editor:extensions'))
  || !validIds(jobs) || Boolean(jobs.length) !== events.includes('job') || (jobs.length && !permissions.includes('process:run'))) {
  throw new Error('Invalid Plugin API v7 contributions or permissions. See DEVELOPMENT.md.');
}
if (!uniqueChoices(events, eventNames)
  || !uniqueChoices(editor, ['analyze', 'complete'])
  || !Array.isArray(renderers) || renderers.length > 16
  || !renderers.every((entry) => entry && knownKeys(entry, ['id', 'kind']) && typeof entry.id === 'string'
    && entry.id.length <= 48 && slug.test(entry.id) && ['block', 'embed'].includes(entry.kind))
  || new Set(renderers.map(({ id }) => id)).size !== renderers.length
  || !Array.isArray(toolbar) || toolbar.length > 8
  || !toolbar.every((entry) => entry && knownKeys(entry, apiVersion >= 5 ? ['id', 'kind', 'location'] : ['id', 'kind'])
    && ['command', 'panel'].includes(entry.kind)
    && (entry.location === undefined || ['workspace', 'note', 'status'].includes(entry.location))
    && (entry.kind === 'command' ? commands : panels).some(({ id }) => id === entry.id))
  || new Set(toolbar.map(({ kind, id, location = 'workspace' }) => `${kind}:${id}:${location}`)).size !== toolbar.length
  || ((events.some((event) => !['timer', 'job'].includes(event)) || renderers.length) && !permissions.includes('vault:read'))
  || (editor.length && !permissions.includes('editor:read'))
  || (apiVersion < 3 && (events.length || editor.length || renderers.length || toolbar.length || panels.some(({ dock }) => dock)))
  || (!commands.length && !panels.length && !events.length && !editor.length && !renderers.length && !services.length && !markdownSyntax.length && !markdownBlocks.length && !postprocess
    && !permissions.includes('app:trusted') && (!pasteTransform || permissions.length))) {
  throw new Error('Invalid plugin contributions, entry points, or read permissions. See DEVELOPMENT.md.');
}
const compareVersions = (left, right) => {
  const [a, b, c] = left.split('.').map(Number);
  const [x, y, z] = right.split('.').map(Number);
  return a - x || b - y || c - z;
};
const httpsOrigin = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value;
  } catch { return false; }
};
const validKey = (value) => typeof value === 'string' && value.length <= 48
  && /^(?:(?:Mod|Ctrl|Alt|Meta|Shift)-)+[a-z0-9]+$/i.test(value)
  && /(?:Mod|Ctrl|Alt|Meta)-/.test(value)
  && value.split('-').slice(0, -1).every((key) => ['Mod', 'Ctrl', 'Alt', 'Meta', 'Shift'].includes(key));
if (!Array.isArray(dependencies) || dependencies.length > 16
  || !dependencies.every((item) => item && knownKeys(item, ['id', 'minVersion', 'maxVersion', 'minApiVersion'])
    && pluginId(item.id) && item.id !== id && validVersion(item.minVersion)
    && (item.maxVersion === undefined || (validVersion(item.maxVersion) && compareVersions(item.maxVersion, item.minVersion) > 0))
    && (item.minApiVersion === undefined || apiVersions.includes(item.minApiVersion)))
  || new Set(dependencies.map((item) => item.id)).size !== dependencies.length
  || !Array.isArray(networkOrigins) || networkOrigins.length > 16 || new Set(networkOrigins).size !== networkOrigins.length
  || !networkOrigins.every(httpsOrigin) || (networkOrigins.length && !permissions.includes('network:request'))
  || !validIds(timers) || Boolean(timers.length) !== events.includes('timer') || (timers.length && !permissions.includes('process:run'))
  || typeof postprocess !== 'boolean' || (postprocess && !permissions.includes('markdown:postprocess'))
  || !Array.isArray(keybindings) || keybindings.length > 16 || !Array.isArray(editorMarks) || editorMarks.length > 16
  || ((keybindings.length || editorMarks.length) && !permissions.includes('editor:extensions'))
  || !keybindings.every((item) => item && knownKeys(item, ['key', 'command']) && validKey(item.key)
    && commands.some(({ id }) => id === item.command))
  || new Set(keybindings.map((item) => item.key)).size !== keybindings.length
  || !editorMarks.every((item) => item && knownKeys(item, ['text', 'style', 'caseSensitive']) && text(item.text, 64)
    && ['highlight', 'underline', 'muted'].includes(item.style)
    && (item.caseSensitive === undefined || typeof item.caseSensitive === 'boolean'))) {
  throw new Error('Invalid API v5 contributions, dependencies, origins, or permissions. See DEVELOPMENT.md.');
}
if (!Array.isArray(menus) || menus.length > 32 || !menus.every((menu) => menu && knownKeys(menu, ['command', 'surface'])
    && commands.some(({ id }) => id === menu.command) && ['note', 'editor', 'preview', 'folder', 'attachment', ...(apiVersion >= 7 ? ['file-tree', 'file-tree-root'] : [])].includes(menu.surface))
  || new Set(menus.map(({ command, surface }) => `${command}:${surface}`)).size !== menus.length
  || !validIds(queries) || !validIds(services) || !uniqueChoices(platforms, ['desktop', 'mobile'])
  || (apiVersion < 4 && (menus.length || queries.length || services.length || platforms.length || panels.some(({ dock }) => dock === 'tab')))
  || (queries.length && !events.includes('query-change'))
  || (events.includes('sync') && !permissions.includes('sync:events'))
  || (platforms.includes('mobile') && (permissions.includes('ai:ask') || (apiVersion < 9 && permissions.includes('app:trusted'))))) {
  throw new Error('Invalid API v4 menus, queries, services, platforms, or permissions. See DEVELOPMENT.md.');
}
if (!Array.isArray(settings) || settings.length > 16 || !settings.every(validSetting)
  || new Set(settings.map((field) => field.id)).size !== settings.length) {
  throw new Error('Invalid plugin settings. See DEVELOPMENT.md for valid types, defaults, and IDs.');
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
const webview = permissions.includes('app:trusted') ? (await build({
  entryPoints: ['src/webview.ts'], bundle: true, format: 'iife', globalName: 'LodeWebviewPlugin',
  platform: 'browser', target: 'es2022', write: false,
  plugins: [{
    name: 'lode-codemirror',
    setup(builder) {
      builder.onResolve({ filter: /^@codemirror\/(state|view|language)$/ }, ({ path }) => ({ path, namespace: 'lode-codemirror' }));
      builder.onLoad({ filter: /.*/, namespace: 'lode-codemirror' }, ({ path }) => ({
        contents: `module.exports = lodeCodeMirror.${path.split('/')[1]};`,
      }));
    },
  }],
})).outputFiles[0].text : undefined;
const bundle = `${JSON.stringify({ format: 1, manifest, code: outputFiles[0].text, webview })}\n`;
if (Buffer.byteLength(bundle) > 2 * 1024 * 1024) throw new Error('Keep the .lode-plugin package under 2 MiB.');
const asset = `${id}-${version}.lode-plugin`;
const sha256 = createHash('sha256').update(bundle).digest('hex');
await mkdir('dist', { recursive: true });
const temporary = `dist/.${asset}.${process.pid}.tmp`;
await writeFile(temporary, bundle);
await rename(temporary, `dist/${asset}`);
await writeFile('dist/catalog-entry.json', `${JSON.stringify({
  id, name: manifest.name, author: manifest.author, description: manifest.description, apiVersion: manifest.apiVersion,
  repository: process.env.GITHUB_REPOSITORY ?? 'owner/repo', version, tag, asset, sha256, image,
}, null, 2)}\n`);
process.stdout.write(`${asset}\nSHA-256: ${sha256}\n`);
