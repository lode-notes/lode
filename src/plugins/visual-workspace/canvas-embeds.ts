import { mount, unmount } from 'svelte';
import { isCanvas, linkFragment } from '../../lib/paths';
import type { LinkResolver, VaultLink } from '../../lib/paths';
import type { Workspace } from '../../lib/workspace.svelte';
import { loadCanvasPreview } from '../visual-workspace';

export interface CanvasEmbedContext {
  model: Workspace;
  open: (path: string, fragment?: string) => void;
  navigate: (link: VaultLink) => void;
}

const selector = '[data-kind="wiki-embed"][data-target], [data-kind="image"][data-target]';
const destroyers = new WeakMap<HTMLElement, () => void>();
const activeEmbeds = new WeakMap<AbortSignal, Set<HTMLElement>>();
const maxPreviews = 12;

export function hydrateCanvasEmbeds(root: HTMLElement, path: string, resolver: LinkResolver, context: CanvasEmbedContext | undefined,
  signal: AbortSignal, onLayout?: () => void) {
  const vault = context?.model.vault;
  if (!context || !vault || signal.aborted) return;
  let active = activeEmbeds.get(signal);
  if (!active) activeEmbeds.set(signal, active = new Set());

  for (const fallback of root.querySelectorAll<HTMLElement>(selector)) {
    if (active.size >= maxPreviews) return;
    if (destroyers.has(fallback) || fallback.closest('.lode-canvas-embed')) continue;
    const origin = fallback.closest<HTMLElement>('[data-embed-path]')?.dataset.embedPath ?? path;
    const file = resolver.resolve(origin, { target: fallback.dataset.target ?? '', wiki: fallback.dataset.kind === 'wiki-embed' });
    if (!file || !isCanvas(file)) continue;

    const output = document.createElement('div');
    output.className = 'lode-canvas-embed';
    output.dataset.embedPath = file;
    fallback.after(output);
    let mounted: Record<string, never> | undefined;
    let disposed = false;
    const previews = active;
    const destroy = () => {
      if (disposed) return;
      disposed = true;
      previews.delete(fallback);
      destroyers.delete(fallback);
      signal.removeEventListener('abort', destroy);
      if (mounted) void unmount(mounted);
      output.remove();
      fallback.hidden = false;
    };
    active.add(fallback);
    destroyers.set(fallback, destroy);
    signal.addEventListener('abort', destroy, { once: true });
    void loadCanvasPreview().then(({ default: CanvasPreview }) => {
      if (disposed || !fallback.isConnected) { destroy(); return; }
      mounted = mount(CanvasPreview, { target: output, props: {
        path: file, vault, embedded: true,
        get entries() { return context.model.entries; },
        get fileRevision() { return context.model.canvasChange; },
        onopen: (target, subpath) => context.open(target, linkFragment(subpath ?? '')),
        onnavigate: context.navigate, onLayout,
      } });
      fallback.hidden = true;
      onLayout?.();
    }).catch(() => {
      if (!disposed) {
        output.textContent = 'Could not load this canvas preview.';
        onLayout?.();
      }
    });
  }
}

export function destroyCanvasEmbeds(root: HTMLElement) {
  for (const element of root.querySelectorAll<HTMLElement>(selector)) destroyers.get(element)?.();
}
