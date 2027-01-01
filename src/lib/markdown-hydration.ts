import { destroyCanvasEmbeds, hydrateCanvasEmbeds } from './canvas-embeds';
import type { CanvasEmbedContext } from './canvas-embeds';
import { addBlockEmbedEditor } from './block-embed-editor';
import type { SaveBlockEmbed } from './block-embed-editor';
import { destroyBaseEmbeds, hydrateBaseEmbeds } from './base-embed';
import type { BaseEmbedContext } from './base-embed';
import type { MarkdownAttachments } from './markdown-attachments';
import { hydrateRemoteMedia } from './remote-media';
import { MarkdownEmbeds } from './markdown-embeds';
import type { ReadMarkdownNote, WatchMarkdownNote } from './markdown-embeds';
import { t } from './i18n.svelte';
import { dateMention, formatLocalDate } from './local-date';
import { loadDateFormats } from './note-insertions';
import { equationTooLong } from './markdown-math';
import { hydrateMermaid } from './mermaid';
import type { LinkResolver } from './paths';
import { destroySearchEmbeds, hydrateSearchEmbeds } from './search-embed';
import type { SearchEmbedContext } from './search-embed';
import type { DesktopVault } from './vault';
import { pluginMarkdownHydrator } from './plugin-render';
import type { PluginMarkdownRenderer, TrustedMarkdownHooks } from './plugin-render';
import type { MarkdownSerializer, MarkdownSyntaxRule } from './plugin-markdown';
import type { OrderedListMarker } from './ordered-list-style';

function addCodeCopyButtons(root: HTMLElement, signal: AbortSignal) {
  for (const block of root.querySelectorAll<HTMLElement>('.markdown-code-block')) {
    const code = block.querySelector(':scope > pre > code');
    if (!code || block.querySelector(':scope > .markdown-code-copy')) continue;
    const button = document.createElement('button');
    const status = document.createElement('span');
    const label = t('Copy code');
    button.type = 'button';
    button.className = 'markdown-code-copy';
    button.textContent = label;
    button.setAttribute('aria-label', label);
    status.className = 'visually-hidden';
    status.setAttribute('role', 'status');
    block.append(button, status);

    let reset: ReturnType<typeof setTimeout> | undefined;
    button.addEventListener('click', async () => {
      let message: string;
      try {
        await navigator.clipboard.writeText(code.textContent ?? '');
        message = t('Copied');
      } catch {
        message = t('Copy failed');
      }
      if (signal.aborted) return;
      button.textContent = message;
      status.textContent = message;
      clearTimeout(reset);
      reset = setTimeout(() => {
        button.textContent = label;
        status.textContent = '';
      }, 2000);
    }, { signal });
    signal.addEventListener('abort', () => {
      clearTimeout(reset);
      button.remove();
      status.remove();
    }, { once: true });
  }
}

export interface MarkdownPreviewOptions {
  path: string;
  resolver: LinkResolver;
  vault: DesktopVault | null;
  readNote?: ReadMarkdownNote;
  saveBlockEmbed?: SaveBlockEmbed;
  listPattern?: readonly OrderedListMarker[];
  searchEmbeds?: SearchEmbedContext;
  baseEmbeds?: BaseEmbedContext;
  canvasEmbeds?: CanvasEmbedContext;
  pluginRenderer?: PluginMarkdownRenderer;
  postprocess?: (path: string, html: string, signal: AbortSignal) => Promise<string>;
  trustedMarkdown?: TrustedMarkdownHooks;
}

export function createMarkdownHydrator(attachments: MarkdownAttachments, {
  path, resolver, vault, readNote, saveBlockEmbed, searchEmbeds, baseEmbeds, canvasEmbeds, pluginRenderer, postprocess,
  trustedMarkdown, pluginSyntax, pluginSerializers, listPattern, watchNote, signal, onLayout,
}: MarkdownPreviewOptions & { pluginSyntax: readonly MarkdownSyntaxRule[]; pluginSerializers: readonly MarkdownSerializer[];
  watchNote?: WatchMarkdownNote; signal: AbortSignal; onLayout?: () => void }) {
  const loadNote = readNote ?? vault?.readNote.bind(vault);
  const plugins = pluginMarkdownHydrator(pluginRenderer, onLayout);
  let embeds: MarkdownEmbeds | undefined;

  function hydrate(root: HTMLElement, origin: string, lifetime: AbortSignal) {
    if (!root.hasAttribute('dir')) root.dir = 'ltr';
    for (const block of root.querySelectorAll<HTMLElement>('p, h1, h2, h3, h4, h5, h6, li, dt, dd, th, td, figcaption, summary, pre')) {
      if (!block.hasAttribute('dir')) {
        if (block.matches('pre')) block.dir = 'ltr';
        else if (!block.closest('pre')) block.dir = 'auto';
      }
    }
    addCodeCopyButtons(root, lifetime);
    const dates = root.querySelectorAll<HTMLTimeElement>('time.date-mention');
    if (dates.length) {
      const refresh = () => {
        const now = new Date();
        const pattern = loadDateFormats().date;
        for (const element of dates) {
          const parsed = dateMention(element.title, '', now);
          if (!parsed) continue;
          element.dateTime = formatLocalDate(parsed.date, 'YYYY-MM-DD');
          element.textContent = formatLocalDate(parsed.date, pattern);
        }
        return setTimeout(() => { timer = refresh(); }, now.setHours(24, 0, 0, 0) - Date.now() + 100);
      };
      let timer = refresh();
      lifetime.addEventListener('abort', () => clearTimeout(timer), { once: true });
    }
    const branches = root.querySelectorAll('li > ul, li > ol, li > p + p');
    for (const item of new Set(Array.from(branches, child => child.parentElement!))) {
      const button = root.ownerDocument.createElement('button');
      button.type = 'button';
      button.className = 'list-toggle';
      const update = (open: boolean) => {
        button.setAttribute('aria-expanded', String(open));
        button.setAttribute('aria-label', open ? t('Collapse') : t('Expand'));
        button.textContent = open ? '▾' : '▸';
        item.classList.toggle('list-collapsed', !open);
      };
      update(true);
      button.onclick = () => update(item.classList.contains('list-collapsed'));
      const title = item.querySelector(':scope > p:first-child');
      (title ?? item).prepend(button);
      lifetime.addEventListener('abort', () => { button.remove(); item.classList.remove('list-collapsed'); }, { once: true });
    }
    for (const equation of root.querySelectorAll<HTMLElement>('.math-error[title]')) {
      if (equation.title === `Error: ${equationTooLong}`) equation.title = t('This equation is too long to render.');
    }
    attachments.hydrate(root, origin, resolver, vault, onLayout);
    hydrateRemoteMedia(root, lifetime, onLayout);
    hydrateMermaid(root, onLayout);
    hydrateSearchEmbeds(root, origin, searchEmbeds, signal, onLayout);
    hydrateBaseEmbeds(root, origin, resolver, baseEmbeds, signal, onLayout);
    hydrateCanvasEmbeds(root, origin, resolver, canvasEmbeds, signal, onLayout);
    plugins(root, origin, lifetime);
  }

  function destroy(root: HTMLElement) {
    destroySearchEmbeds(root);
    destroyBaseEmbeds(root);
    destroyCanvasEmbeds(root);
  }

  return (root: HTMLElement, surface: 'reading' | 'live-preview') => {
    const mounted = new AbortController();
    const expansion = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const close = () => {
      if (mounted.signal.aborted) return;
      signal.removeEventListener('abort', close);
      clearTimeout(timer);
      expansion.abort();
      mounted.abort();
      destroy(root);
    };
    if (signal.aborted) return close;
    signal.addEventListener('abort', close, { once: true });
    hydrate(root, path, mounted.signal);
    trustedMarkdown?.legacy?.(surface, root, path, mounted.signal);
    trustedMarkdown?.scoped?.(root, { surface, path, hostPath: path, scope: surface === 'reading' ? 'note' : 'widget',
      depth: 0, fragment: '', signal: mounted.signal });
    const expand = () => {
      embeds ??= new MarkdownEmbeds(path, resolver, loadNote, signal, postprocess, pluginSyntax, pluginSerializers, listPattern, watchNote);
      void embeds.expand(root, (content, _source, location, title, blockSource) => {
        const child = new AbortController();
        if (saveBlockEmbed && blockSource !== undefined) {
          const id = location.fragment.slice(1);
          addBlockEmbedEditor(title, content, blockSource, (markdown) => saveBlockEmbed(location.path, id, blockSource, markdown), onLayout);
        }
        hydrate(content, location.path, child.signal);
        trustedMarkdown?.scoped?.(content, { ...location, surface, hostPath: path, scope: 'embed', signal: child.signal });
        onLayout?.();
        return () => { child.abort(); destroy(content); };
      }, expansion.signal);
    };
    if (surface === 'reading') timer = setTimeout(expand, 90);
    else expand();
    return close;
  };
}
