import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

test('the built package runs the manifest hooks with a mock Lode context', async () => {
  const { asset } = JSON.parse(await readFile('dist/catalog-entry.json', 'utf8'));
  const { manifest, code } = JSON.parse(await readFile(`dist/${asset}`, 'utf8'));
  const context = {};
  runInNewContext(code, context);
  const plugin = context.LodePlugin.default;
  const defaults = Object.fromEntries(manifest.settings.map((field) => [field.id, field.default]));
  let notice;
  await plugin.commands[manifest.commands[0].id]({ settings: { ...defaults, greeting: 'Hello, vault!' }, notice: async (text) => { notice = text; } });
  assert.equal(notice, 'Hello, vault!');
  const input = { source: 'text', markdown: 'one  \ntwo \nthree\t' };
  assert.equal(await plugin.paste({ ...input, settings: defaults }), 'one  \ntwo\nthree');
  assert.equal(await plugin.paste({ ...input, settings: { ...defaults, 'trim-paste': false } }), input.markdown);
});
