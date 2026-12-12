import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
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

  for (const kind of ['commands', 'panels']) {
    const ids = (manifest[kind] ?? []).map(({ id }) => id).sort();
    const hooks = plugin[kind] ?? {};
    assert.deepEqual(Object.keys(hooks).sort(), ids, `exported ${kind} must match the manifest IDs`);
    for (const id of ids) assert.equal(typeof hooks[id], 'function', `${kind}.${id} must be a function`);
  }
  assert.equal(typeof plugin.paste, manifest.pasteTransform ? 'function' : 'undefined', 'paste hook must match pasteTransform');
});
