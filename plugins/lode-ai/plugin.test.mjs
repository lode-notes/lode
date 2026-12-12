import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

test('all advertised commands open the scoped host UI without requiring project read access', async () => {
  const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest.permissions, ['ai:ask']);
  const sandbox = {};
  runInNewContext(await readFile(new URL('./plugin.js', import.meta.url), 'utf8'), sandbox);
  const commands = sandbox.LodePlugin.default.commands;
  assert.deepEqual(Object.keys(commands), manifest.commands.map(({ id }) => id));
  const scopes = { ask: 'auto', 'ask-selection': 'selection', 'ask-note': 'note', 'ask-project': 'project-search' };
  for (const [id, scope] of Object.entries(scopes)) {
    const calls = [];
    await commands[id]({ ai: { open: async (...args) => { calls.push(args); } } });
    assert.deepEqual(calls, [[scope]]);
  }
});
