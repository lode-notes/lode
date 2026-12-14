import { chartHydrator } from '../plugins/offline-charts';
import { hydrateCanvasEmbeds } from '../plugins/visual-workspace/canvas-embeds';
import type { CanvasEmbedContext } from '../plugins/visual-workspace/canvas-embeds';
import { hydrateBaseEmbeds } from './base-embed';
import type { BaseEmbedContext } from './base-embed';
import type { MarkdownAttachments } from './markdown-attachments';
import { MarkdownEmbeds } from './markdown-embeds';
import type { ReadMarkdownNote } from './markdown-embeds';
import { hydrateMermaid } from './mermaid';
import type { LinkResolver } from './paths';
import { hydrateSearchEmbeds } from './search-embed';
import type { SearchEmbedContext } from './search-embed';
import type { DesktopVault } from './vault';

export interface MarkdownPreviewOptions {
  path: string;
  resolver: LinkResolver;
  vault: DesktopVault | null;
  readNote?: ReadMarkdownNote;
  offlineCharts?: boolean;
  searchEmbeds?: SearchEmbedContext;
  baseEmbeds?: BaseEmbedContext;
  canvasEmbeds?: CanvasEmbedContext;
}

export function createMarkdownHydrator(attachments: MarkdownAttachments, {
  path, resolver, vault, readNote, offlineCharts = false, searchEmbeds, baseEmbeds, canvasEmbeds, draft, signal, onLayout,
}: MarkdownPreviewOptions & { draft?: string; signal: AbortSignal; onLayout?: () => void }) {
  const loadNote = readNote ?? vault?.readNote.bind(vault);
  const charts = chartHydrator(offlineCharts, vault, signal, onLayout);
  let embeds: MarkdownEmbeds | undefined;

  function hydrate(root: HTMLElement, markdown: string) {
    attachments.hydrate(root, path, resolver, vault, onLayout);
    hydrateMermaid(root, onLayout);
    charts(root, markdown);
    hydrateSearchEmbeds(root, path, searchEmbeds, signal, onLayout);
    hydrateBaseEmbeds(root, path, resolver, baseEmbeds, signal, onLayout);
    hydrateCanvasEmbeds(root, path, resolver, canvasEmbeds, signal, onLayout);
  }

  function expand(root: HTMLElement) {
    embeds ??= new MarkdownEmbeds(path, resolver, (target) =>
      target === path && draft !== undefined ? draft : loadNote?.(target), signal);
    return embeds.expand(root, (content, markdown) => {
      hydrate(content, markdown);
      onLayout?.();
    });
  }

  return { hydrate, expand };
}
