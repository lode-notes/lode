import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { transform } from 'esbuild';

test('the built package runs the manifest hooks with a mock Lode context', async () => {
  const { asset } = JSON.parse(await readFile('dist/catalog-entry.json', 'utf8'));
  const { manifest, code } = JSON.parse(await readFile(`dist/${asset}`, 'utf8'));
  const context = {};
  runInNewContext(code, context);
  const plugin = context.LodePlugin.default;
  const defaults = Object.fromEntries(manifest.settings.map((field) => [field.id, field.default]));
  let notice;
  const hello = settings => plugin.commands[manifest.commands[0].id]({ settings, notice: async (text) => { notice = text; } });
  await hello({ ...defaults, language: 'es' });
  assert.equal(notice, '¡Hola desde un complemento de la comunidad de Lode!');
  await hello({ ...defaults, language: 'unknown' });
  assert.equal(notice, 'Hello from a Lode community plugin!');
  await hello({ ...defaults, language: 'es', greeting: 'Hello, vault!' });
  assert.equal(notice, 'Hello, vault!');
  const input = { source: 'text', markdown: 'one  \ntwo \nthree\t' };
  assert.equal(await plugin.paste({ ...input, settings: defaults }), 'one  \ntwo\nthree');
  assert.equal(await plugin.paste({ ...input, settings: { ...defaults, 'trim-paste': false } }), input.markdown);
});

test('the bundled vault adapter appends and replaces Markdown with conflict checks', async () => {
  const { code } = await transform(await readFile('sdk/porting.ts', 'utf8'), { loader: 'ts', format: 'cjs' });
  const { portVault } = runInNewContext(`${code}\nmodule.exports`, { module: { exports: {} } });
  const file = { path: 'Note.md' };
  let source = 'Original';
  let reads = 0;
  let writes = 0;
  const vault = portVault({
    notes: {
      async read(path) { assert.equal(path, file.path); reads++; return source; },
      async update(path, expected, text) {
        assert.equal(path, file.path);
        if (source !== expected) throw new Error('The note changed.');
        source = text;
        writes++;
      },
    },
  });
  await vault.append(file, '\nAdded');
  assert.equal(source, 'Original\nAdded');
  await vault.modify(file, 'Replacement');
  assert.equal(source, 'Replacement');
  await vault.modify(file, 'Replacement');
  assert.equal(writes, 2);
  await assert.rejects(vault.modify(file, 'Original', 'Obsolete'), /note changed/);
  assert.equal(source, 'Replacement');
  assert.equal(reads, 3);

  const append = vault.append(file, '\nConflicting');
  source = 'Concurrent change';
  await assert.rejects(append, /note changed/);
  assert.equal(source, 'Concurrent change');
});

test('the porting adapter can replace a backwards selection', async () => {
  const { code } = await transform(await readFile('sdk/porting.ts', 'utf8'), { loader: 'ts', format: 'cjs' });
  const { portEditor } = runInNewContext(`${code}\nmodule.exports`, { module: { exports: {} } });
  let transaction;
  const editor = await portEditor({
    snapshot: async () => ({ path: 'Note.md', markdown: '😀 text', ranges: [{ anchor: 7, head: 3 }], mainIndex: 0 }),
    applyTransaction: async (changes, selection) => { transaction = { changes, selection }; },
  });
  await editor.replaceSelection('one\r\ntwo');
  assert.deepEqual(JSON.parse(JSON.stringify(transaction)), {
    changes: [{ from: 3, to: 7, insert: 'one\ntwo' }],
    selection: { ranges: [{ anchor: 10, head: 10 }], mainIndex: 0 },
  });
});
