import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));

test('the packaged bytes and catalog entry match the manifest', async () => {
  const manifest = await readJson('manifest.json');
  const catalog = await readJson('dist/catalog-entry.json');
  const asset = `${manifest.id}-${manifest.version}.lode-plugin`;
  assert.equal(catalog.asset, asset);
  const bytes = await readFile(`dist/${asset}`);
  const bundle = JSON.parse(bytes.toString('utf8'));

  assert.equal(bundle.format, 1);
  assert.deepEqual(bundle.manifest, manifest);
  assert.equal(catalog.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(catalog.tag, `v${manifest.version}`);
  for (const key of ['id', 'name', 'author', 'description', 'apiVersion', 'version']) {
    assert.equal(catalog[key], manifest[key], `catalog ${key} differs from manifest`);
  }
});

test('the bundled default export matches the declared hooks', async () => {
  const { asset } = await readJson('dist/catalog-entry.json');
  const { manifest, code } = await readJson(`dist/${asset}`);
  const context = {};
  // This is a smoke test for our own build, not Lode's runtime or a security sandbox.
  runInNewContext(code, context, { timeout: 1000 });
  const plugin = context.LodePlugin?.default;
  assert.ok(plugin && typeof plugin === 'object', 'missing plugin default export');

  for (const [kind, ids] of [
    ['commands', (manifest.commands ?? []).map(({ id }) => id)],
    ['panels', (manifest.panels ?? []).map(({ id }) => id)],
    ['events', manifest.events ?? []],
    ['editor', manifest.editor ?? []],
    ['render', (manifest.renderers ?? []).map(({ id }) => id)],
    ['services', manifest.services ?? []],
  ]) {
    const hooks = plugin[kind] ?? {};
    assert.deepEqual(Object.keys(hooks).sort(), [...ids].sort(), `exported ${kind} must match the manifest`);
    for (const id of ids) assert.equal(typeof hooks[id], 'function', `${kind}.${id} must be a function`);
  }
  assert.equal(typeof plugin.paste, manifest.pasteTransform ? 'function' : 'undefined', 'paste hook must match pasteTransform');
  assert.equal(typeof plugin.postprocess, manifest.postprocess ? 'function' : 'undefined', 'Markdown hook must match postprocess');
});

test('v6 through v15 packages bundle the trusted entry with host CodeMirror modules', async (t) => {
  const parent = await realpath(tmpdir());
  const fixture = await mkdtemp(join(parent, 'lode-trusted-package-'));
  t.after(async () => {
    if (dirname(await realpath(fixture)) === parent) await rm(fixture, { recursive: true });
  });
  await mkdir(join(fixture, 'src'));
  const manifest = {
    id: 'example.trusted', name: 'Trusted example', author: 'Example',
    description: 'Fixture', version: '1.0.0', permissions: ['app:trusted'], platforms: ['desktop'],
  };
  await writeFile(join(fixture, 'src/index.ts'), 'export default {};');
  await writeFile(join(fixture, 'src/webview.ts'), [
    "import { EditorView } from '@codemirror/view';",
    'export function activate(api) { api.codeMirror.register(EditorView.lineWrapping); }',
  ].join('\n'));
  const packagePath = fileURLToPath(new URL('../scripts/build.mjs', import.meta.url));
  const build = () => execFileSync(process.execPath, [packagePath], { cwd: fixture, stdio: 'pipe' });
  const platformFields = {
    platforms: ['desktop', 'mobile'],
    permissions: ['app:trusted', 'jobs:os', 'secrets:device', 'folders:external', 'cli:hook', 'protocol:global'],
    backgroundTasks: ['refresh'], cliHooks: ['import'], protocolHandlers: ['open'],
  };
  for (const apiVersion of [6, 8, 9, 10, 11, 12, 13, 14, 15]) {
    const fields = apiVersion >= 9 ? { platforms: ['desktop', 'mobile'], permissions: ['app:trusted', 'editor:extensions'],
      markdownBlocks: [{ id: 'card', body: 'markdown' }] } : {};
    await writeFile(join(fixture, 'manifest.json'), JSON.stringify({ ...manifest, apiVersion, ...(apiVersion >= 11 ? platformFields : fields) }));
    build();
    const bundle = await readJson(join(fixture, 'dist/example.trusted-1.0.0.lode-plugin'));
    assert.equal(bundle.manifest.apiVersion, apiVersion);
    const extension = {};
    const vm = { lodeCodeMirror: { view: { EditorView: { lineWrapping: extension } } } };
    runInNewContext(bundle.webview, vm, { timeout: 1000 });
    vm.LodeWebviewPlugin.activate({ codeMirror: { register: (registered) => assert.equal(registered, extension) } });
  }
  const vaultEvents = { ...manifest, platforms: ['desktop', 'mobile'], permissions: ['vault:read'],
    events: ['vault-change', 'note-cache-change'] };
  await writeFile(join(fixture, 'src/index.ts'), "export default { events: { 'vault-change'() {}, 'note-cache-change'() {} } };");
  await writeFile(join(fixture, 'manifest.json'), JSON.stringify({ ...vaultEvents, apiVersion: 14 }));
  build();
  await writeFile(join(fixture, 'manifest.json'), JSON.stringify({ ...vaultEvents, apiVersion: 13 }));
  assert.throws(build, /Invalid plugin contributions/);
  await writeFile(join(fixture, 'src/index.ts'), 'export default {};');
  const inline = { ...manifest, platforms: ['desktop', 'mobile'], permissions: ['app:trusted', 'editor:extensions'],
    markdownSyntax: [{ id: 'label', style: 'muted', body: 'markdown' }] };
  await writeFile(join(fixture, 'manifest.json'), JSON.stringify({ ...inline, apiVersion: 15 }));
  build();
  await writeFile(join(fixture, 'manifest.json'), JSON.stringify({ ...inline, apiVersion: 14 }));
  assert.throws(build, /Invalid Plugin API v7 contributions/);
  await writeFile(join(fixture, 'manifest.json'), JSON.stringify({ ...manifest, apiVersion: 8, platforms: ['mobile'] }));
  assert.throws(build, /Invalid API v4 menus, queries, services, platforms, or permissions/);
  await writeFile(join(fixture, 'manifest.json'), JSON.stringify({ ...manifest, apiVersion: 9,
    markdownBlocks: [{ id: 'card', body: 'markdown' }] }));
  assert.throws(build, /Markdown blocks require Plugin API v9/);
  await writeFile(join(fixture, 'manifest.json'), JSON.stringify({ ...manifest, ...platformFields, apiVersion: 10 }));
  assert.throws(build, /Invalid manifest/);
  await writeFile(join(fixture, 'manifest.json'), JSON.stringify({ ...manifest, ...platformFields, apiVersion: 11, cliHooks: [] }));
  assert.throws(build, /matching hook declarations/);
  await writeFile(join(fixture, 'manifest.json'), JSON.stringify({ ...manifest, ...platformFields, apiVersion: 11,
    permissions: platformFields.permissions.slice(1) }));
  assert.throws(build, /require trusted access/);
});
