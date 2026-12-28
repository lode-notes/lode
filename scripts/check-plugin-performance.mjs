import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
});
after(() => server.close());
const { PluginPerformance } = await server.ssrLoadModule('/src/plugins/performance.ts');

const plugin = { id: 'example.slow', name: 'Slow plugin' };
const project = '/project';

function fixture() {
  let time = 0;
  const logs = [];
  const alerts = [];
  const monitor = new PluginPerformance((id, level, message) => logs.push({ id, level, message }),
    (alert) => alerts.push(alert), () => time);
  const advance = (duration) => { time += duration; };
  const callback = (duration, owner = plugin) =>
    monitor.callback(owner, project, 'Command', () => advance(duration));
  return { monitor, logs, alerts, advance, callback };
}

test('three stalls over 100 ms from the same plugin within one minute alert with measured impact', async () => {
  const { alerts, logs, advance, callback } = fixture();
  callback(140);
  advance(60_001);
  callback(120);
  callback(109, { id: 'example.other', name: 'Other plugin' });
  callback(100);
  callback(175);
  await Promise.resolve();
  assert.deepEqual(alerts, []);
  callback(132);
  await Promise.resolve();
  assert.deepEqual(alerts, [{ ...plugin, project, count: 3, longestMs: 175 }]);
  assert.equal(logs.filter(({ level }) => level === 'warn').length, 5);
});

test('dismissal and later stalls cannot alert for the same plugin again in the session', async () => {
  const { alerts, logs, advance, callback } = fixture();
  for (let count = 0; count < 3; count++) callback(120);
  await Promise.resolve();
  assert.equal(alerts.length, 1);
  alerts.pop();
  advance(60_001);
  for (let count = 0; count < 3; count++) callback(125);
  await Promise.resolve();
  assert.deepEqual(alerts, []);
  assert.equal(logs.length, 6);
});

test('async waits leave the caller free and are logged as elapsed time, without a stall alert', async () => {
  const { monitor, alerts, logs, advance } = fixture();
  for (let count = 0; count < 3; count++) {
    let finish;
    const pending = new Promise((resolve) => { finish = resolve; });
    const result = monitor.callback(plugin, project, 'Command', () => {
      advance(5);
      return pending;
    }, true);
    assert.equal(result, pending);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(logs.length, count);
    advance(200);
    finish('done');
    assert.equal(await result, 'done');
  }
  assert.deepEqual(alerts, []);
  assert.equal(logs.length, 3);
  assert.ok(logs.every(({ level, message }) => level === 'info' && /205 ms elapsed.*200 ms/.test(message)));
});
