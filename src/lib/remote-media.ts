import { mediaKind } from './attachments';
import { t } from './i18n.svelte';
import { networkSettings, onNetworkSettingsChange } from './network-settings.svelte';

const maxBytes = 32 * 1024 * 1024;

function remoteUrl(target: string) {
  if (!/^https:\/\//i.test(target)) return;
  try {
    const url = new URL(target);
    if (!url.username && !url.password) return url;
  } catch { /* Leave malformed embed targets as text. */ }
}

async function loadMedia(url: URL, kind: 'image' | 'audio' | 'video', signal: AbortSignal) {
  const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' });
  const type = response.headers.get('content-type')?.split(';', 1)[0] ?? '';
  const reader = response.body?.getReader();
  if (!reader) throw new Error();
  try {
    if (!response.ok || !type.toLowerCase().startsWith(kind + '/') ||
      Number(response.headers.get('content-length')) > maxBytes) throw new Error();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) throw new Error();
      chunks.push(value);
    }
    return new Blob(chunks, { type });
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export function hydrateRemoteMedia(root: HTMLElement, lifetime: AbortSignal, onLayout?: () => void) {
  for (const element of root.querySelectorAll<HTMLElement>('.inline-image[data-target]')) {
    const target = remoteUrl(element.dataset.target ?? '');
    if (!target) continue;
    const url = target;
    const kind = mediaKind(target.pathname) ?? 'image';
    const label = element.textContent ?? '';
    let request: AbortController | undefined;
    let objectUrl: string | undefined;

    function reset() {
      request?.abort();
      request = undefined;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = undefined;
      element.textContent = label;
    }

    function refresh() {
      if (networkSettings.offline || !networkSettings.remoteMedia) {
        if (request) { reset(); onLayout?.(); }
        return;
      }
      if (request) return;
      const load = new AbortController();
      request = load;
      void loadMedia(url, kind, load.signal).then((blob) => {
        if (load.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        if (kind === 'image') {
          const image = document.createElement('img');
          image.alt = label;
          image.src = objectUrl;
          image.addEventListener('load', () => onLayout?.(), { once: true });
          element.replaceChildren(image);
        } else {
          const player = document.createElement(kind);
          player.controls = true;
          player.preload = 'metadata';
          player.setAttribute('aria-label', label);
          player.src = objectUrl;
          element.replaceChildren(player);
        }
        onLayout?.();
      }).catch(() => {
        if (load.signal.aborted) return;
        element.textContent = t('Remote media unavailable');
        onLayout?.();
      });
    }

    lifetime.addEventListener('abort', reset, { once: true });
    onNetworkSettingsChange(refresh, lifetime);
    refresh();
  }
}
