import { chartHydrator } from '../plugins/offline-charts';
import { destroyCanvasEmbeds, hydrateCanvasEmbeds } from '../plugins/visual-workspace/canvas-embeds';
import type { CanvasEmbedContext } from '../plugins/visual-workspace/canvas-embeds';
import { addBlockEmbedEditor } from './block-embed-editor';
import type { SaveBlockEmbed } from './block-embed-editor';
import { destroyBaseEmbeds, hydrateBaseEmbeds } from './base-embed';
import type { BaseEmbedContext } from './base-embed';
import type { MarkdownAttachments } from './markdown-attachments';
import { MarkdownEmbeds } from './markdown-embeds';
import type { ReadMarkdownNote } from './markdown-embeds';
import { hydrateMermaid } from './mermaid';
import type { LinkResolver } from './paths';
import { destroySearchEmbeds, hydrateSearchEmbeds } from './search-embed';
import type { SearchEmbedContext } from './search-embed';
import { hydrateTaskQueries } from './task-query-embed';
import type { TaskQueryContext } from './task-query-embed';
import type { DesktopVault } from './vault';
import { pluginMarkdownHydrator } from './plugin-render';
import type { PluginMarkdownRenderer, TrustedMarkdownHooks } from './plugin-render';
import type { MarkdownSerializer, MarkdownSyntaxRule } from './plugin-markdown';
import type { OrderedListMarker } from './ordered-list-style';

export interface MarkdownPreviewOptions {
  path: string;
  resolver: LinkResolver;
  vault: DesktopVault | null;
  readNote?: ReadMarkdownNote;
  saveBlockEmbed?: SaveBlockEmbed;
  listPattern?: readonly OrderedListMarker[];
  searchEmbeds?: SearchEmbedContext;
  baseEmbeds?: BaseEmbedContext;
  taskQueries?: TaskQueryContext;
  canvasEmbeds?: CanvasEmbedContext;
  pluginRenderer?: PluginMarkdownRenderer;
  postprocess?: (path: string, html: string, signal: AbortSignal) => Promise<string>;
  trustedMarkdown?: TrustedMarkdownHooks;
}

export function createMarkdownHydrator(attachments: MarkdownAttachments, {
  path, resolver, vault, readNote, saveBlockEmbed, searchEmbeds, baseEmbeds, taskQueries, canvasEmbeds, pluginRenderer, postprocess,
  trustedMarkdown, pluginSyntax, pluginSerializers, listPattern, draft, signal, onLayout,
}: MarkdownPreviewOptions & { pluginSyntax: readonly MarkdownSyntaxRule[]; pluginSerializers: readonly MarkdownSerializer[];
  draft?: string; signal: AbortSignal; onLayout?: () => void }) {
  const loadNote = readNote ?? vault?.readNote.bind(vault);
  const charts = chartHydrator(vault, signal, onLayout);
  const plugins = pluginMarkdownHydrator(pluginRenderer, onLayout);
  let embeds: MarkdownEmbeds | undefined;

  function hydrate(root: HTMLElement, markdown: string, origin: string, lifetime: AbortSignal) {
    attachments.hydrate(root, origin, resolver, vault, onLayout);
    hydrateMermaid(root, onLayout);
    charts(root, markdown);
    hydrateSearchEmbeds(root, origin, searchEmbeds, signal, onLayout);
    hydrateBaseEmbeds(root, origin, resolver, baseEmbeds, signal, onLayout);
    if (taskQueries) hydrateTaskQueries(root, origin, taskQueries, lifetime, onLayout);
    hydrateCanvasEmbeds(root, origin, resolver, canvasEmbeds, signal, onLayout);
    plugins(root, origin, lifetime);
  }

  function destroy(root: HTMLElement) {
    destroySearchEmbeds(root);
    destroyBaseEmbeds(root);
    destroyCanvasEmbeds(root);
  }

  return (root: HTMLElement, markdown: string, surface: 'reading' | 'live-preview') => {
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
    hydrate(root, markdown, path, mounted.signal);
    trustedMarkdown?.legacy?.(surface, root, path, mounted.signal);
    trustedMarkdown?.scoped?.(root, { surface, path, hostPath: path, scope: surface === 'reading' ? 'note' : 'widget',
      depth: 0, fragment: '', signal: mounted.signal });
    const expand = () => {
      embeds ??= new MarkdownEmbeds(path, resolver, (target) =>
        target === path && draft !== undefined ? draft : loadNote?.(target), signal, postprocess, pluginSyntax, pluginSerializers, listPattern);
      void embeds.expand(root, (content, source, location, title, blockSource) => {
        const child = new AbortController();
        if (saveBlockEmbed && blockSource !== undefined) {
          const id = location.fragment.slice(1);
          addBlockEmbedEditor(title, content, blockSource, (markdown) => saveBlockEmbed(location.path, id, blockSource, markdown), onLayout);
        }
        hydrate(content, source, location.path, child.signal);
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
