import type { ManagedOcr, OcrLanguage } from './ocr-settings';
import { onlineSignal } from './network-settings.svelte';

type Asset = { url: string; bytes: number; sha256: string };
const cacheName = 'lode-pdf-ocr';
const legacyFastPrefix = 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/';
// Pin executable code and data independently of transport and of the local cache.
export const ocrCore: Asset = {
  url: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0/tesseract-core-lstm.wasm.js',
  bytes: 3896484, sha256: '7vX4svjiDhUGgLIK2uxKYLq6/uOtvoqUWDyB/uRuhoA=',
};

const models: Record<OcrLanguage, [number, string]> = {
  eng: [15400601, 'goCu0Hgv4nJXpo6hD+fvMkyg+Nhb0v0UXRwrVgvLZro='],
  spa: [13570187, '4sH/2tizDybEXUAXqRg9On+app5ZkYvk+IsSb6yZqyw='],
  fra: [3972885, 'kHdD2YkVyRo5Bt+/bki5dZg0Zpj+U6qnl+GgZP/KyRM='],
  deu: [8628461, 'hAczHWqgIp3JJ2hcAaeTj8WmQdGpUk90g4zaxZnw0G4='],
  ita: [8863635, 'jfnIkXb7k/Vr9LLU7eBMAcHzHUt2l/vXbMM233APPzg='],
  por: [8159939, 'cR3p27gFIGe9QvFrkRmWfzC62oDVfi7yT2XQn1Ma2wQ='],
  jpn: [14330109, 'Nr35rII/WRHmJMMNBVPokLirx8MaZbPvFNqUNljEC3k='],
  chi_sim: [13077423, 'T+8tEwbI6HYW1NPkxsZ/r11EvjNCKQz48vD246p+c1s='],
};

export function ocrModel(language: OcrLanguage): Asset {
  const [bytes, sha256] = models[language];
  return { url: `https://raw.githubusercontent.com/tesseract-ocr/tessdata_best/4.1.0/${language}.traineddata`, bytes, sha256 };
}

async function verified(asset: Asset, data: ArrayBuffer) {
  if (data.byteLength !== asset.bytes) return false;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return btoa(String.fromCharCode(...digest)) === asset.sha256;
}

async function readCached(cache: Cache, asset: Asset) {
  const data = await (await cache.match(asset.url))?.arrayBuffer();
  return data && await verified(asset, data) ? data : undefined;
}

export async function installOcr(language: OcrLanguage, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const cache = await caches.open(cacheName);
  for (const asset of [ocrCore, ocrModel(language)]) {
    signal?.throwIfAborted();
    if (await readCached(cache, asset)) continue;
    signal?.throwIfAborted();
    const network = onlineSignal();
    const download = new AbortController();
    const abort = () => download.abort(signal?.reason);
    const pause = () => download.abort(network.reason);
    signal?.addEventListener('abort', abort, { once: true });
    network.addEventListener('abort', pause, { once: true });
    const timer = setTimeout(() => download.abort(new Error('The OCR download timed out.')), 90_000);
    try {
      const response = await fetch(asset.url, {
        credentials: 'omit', redirect: 'error', cache: 'no-store',
        integrity: `sha256-${asset.sha256}`, signal: download.signal,
      });
      if (!response.ok) throw new Error(`Download failed (HTTP ${response.status}).`);
      const data = await response.arrayBuffer();
      if (!await verified(asset, data)) throw new Error('The download did not match the expected OCR file.');
      download.signal.throwIfAborted();
      await cache.put(asset.url, new Response(data));
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      network.removeEventListener('abort', pause);
    }
  }
}

export async function readInstalledOcr({ language }: ManagedOcr) {
  const cache = await caches.open(cacheName);
  const [core, model] = await Promise.all([readCached(cache, ocrCore), readCached(cache, ocrModel(language))]);
  if (!core || !model) throw new Error('OCR files are missing. Turn off OCR in Paste Lab and enable it again.');
  return { core, model };
}

export async function removeOcrDownloads() {
  await caches.delete(cacheName);
}

export async function removeLegacyFastOcr() {
  if (!await caches.has(cacheName)) return;
  const cache = await caches.open(cacheName);
  const requests = await cache.keys();
  await Promise.all(requests.filter(({ url }) => url.startsWith(legacyFastPrefix)).map((request) => cache.delete(request)));
}
