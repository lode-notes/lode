import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  plugins: [svelte({ prebundleSvelteLibraries: false }), {
    name: 'skip-client-prebundling',
    config: {
      order: 'post',
      handler(config) {
        config.optimizeDeps = { noDiscovery: true, include: [] };
      },
    },
  }],
  server: { middlewareMode: true, ws: false, watch: null },
});
after(() => server.close());

const preferences = await server.ssrLoadModule('/src/lib/network-settings.svelte.ts');
const { hydrateRemoteMedia } = await server.ssrLoadModule('/src/lib/remote-media.ts');

test('remote embeds follow both switches and cancel pending downloads', { timeout: 5000 }, async (t) => {
  const storage = new Map();
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (_url, { signal }) => {
    requests.push(signal);
    if (requests.length === 2) {
      await new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    }
    return new Response('image', { headers: { 'content-type': 'image/png' } });
  });
  globalThis.window = new EventTarget();
  globalThis.localStorage = { setItem: (key, value) => storage.set(key, value), getItem: (key) => storage.get(key) };
  globalThis.document = { createElement: () => new EventTarget() };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.localStorage;
    delete globalThis.document;
  });

  const local = { dataset: { target: 'local.png' }, textContent: 'Local image' };
  const remote = {
    dataset: { target: 'https://media.example/remote.png' },
    textContent: 'Remote image',
    replaceChildren(image) { this.textContent = image.src; },
  };
  const lifetime = new AbortController();
  t.after(() => lifetime.abort());

  await preferences.initializeNetworkSettings();
  assert.equal(preferences.networkSettings.offline, true);
  assert.throws(preferences.onlineSignal, /Offline mode/);
  const rendered = Promise.withResolvers();
  hydrateRemoteMedia({ querySelectorAll: () => [local, remote] }, lifetime.signal, rendered.resolve);
  preferences.setRemoteMedia(true);
  assert.equal(requests.length, 0);
  await preferences.setOfflineMode(false);
  const online = preferences.onlineSignal();
  await rendered.promise;
  assert.match(remote.textContent, /^blob:/);

  await preferences.setOfflineMode(true);
  assert.equal(online.aborted, true);
  assert.equal(remote.textContent, 'Remote image');
  assert.equal(preferences.networkSettings.remoteMedia, true);
  assert.equal(local.textContent, 'Local image');

  await preferences.setOfflineMode(false);
  assert.equal(requests.length, 2);
  preferences.setRemoteMedia(false);
  assert.equal(requests[1].aborted, true);
  assert.equal(remote.textContent, 'Remote image');
  assert.equal(storage.get('lode.remote-media'), 'false');
});
