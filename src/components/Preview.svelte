<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { headingId, renderMarkdown } from '../lib/markdown';
  import { backgroundNoteLength } from '../lib/note-analysis-client';
  import { contextLink } from '../lib/context-menu';
  import { MarkdownEmbeds } from '../lib/markdown-embeds';
  import type { ReadMarkdownNote } from '../lib/markdown-embeds';
  import { MarkdownAttachments } from '../lib/markdown-attachments';
  import { hydrateMermaid } from '../lib/mermaid';
  import { hydrateSearchEmbeds } from '../lib/search-embed';
  import type { SearchEmbedContext } from '../lib/search-embed';
  import { hydrateBaseEmbeds } from '../lib/base-embed';
  import type { BaseEmbedContext } from '../lib/base-embed';
  import { hydrateCanvasEmbeds } from '../plugins/visual-workspace/canvas-embeds';
  import type { CanvasEmbedContext } from '../plugins/visual-workspace/canvas-embeds';
  import { chartHydrator } from '../plugins/offline-charts';
  import { taskCheckboxOffset, taskMarkerChange } from '../lib/markdown-tasks';
  import type { HeadingJump } from '../lib/outline';
  import type { LinkResolver, VaultLink } from '../lib/paths';
  import type { DesktopVault } from '../lib/vault';

  let { source = '', sanitizedMarkup, title, path, vault, resolver, readNote, heading, headingColors, onselection, onnavigate,
    ontoggletask, tasksDisabled = false, offlineCharts = false, searchEmbeds, baseEmbeds, canvasEmbeds, oncontextmenu,
    renderInBackground, afterEditor }: {
    source?: string;
    sanitizedMarkup?: string;
    title?: string;
    path: string;
    vault: DesktopVault | null;
    resolver: LinkResolver;
    readNote?: ReadMarkdownNote;
    heading?: HeadingJump;
    headingColors?: ReadonlyMap<number, string>;
    onselection?: (text: string) => void;
    onnavigate: (link: VaultLink) => void;
    ontoggletask?: (source: string, offset: number, checked: boolean) => boolean;
    tasksDisabled?: boolean;
    offlineCharts?: boolean;
    searchEmbeds?: SearchEmbedContext;
    baseEmbeds?: BaseEmbedContext;
    canvasEmbeds?: CanvasEmbedContext;
    oncontextmenu?: (event: MouseEvent) => void;
    renderInBackground?: (source: string, interactiveTasks: boolean, signal: AbortSignal) => Promise<string>;
    afterEditor?: Promise<unknown>;
  } = $props();

  let node: HTMLElement;
  const initial = untrack(() => {
    if (sanitizedMarkup !== undefined) return { source };
    if (renderInBackground && source.length >= backgroundNoteLength) return {};
    return { source, markup: renderMarkdown(source, { interactiveTasks: Boolean(ontoggletask) }) };
  });
  let renderedText = initial.source;
  let renderedSource = $state(initial.markup);
  let renderFailed = $state(false);
  const html = $derived(sanitizedMarkup ?? renderedSource);
  const attachments = new MarkdownAttachments();

  $effect(() => {
    if (sanitizedMarkup !== undefined) return;
    const value = source;
    const interactiveTasks = Boolean(ontoggletask);
    const background = value.length >= backgroundNoteLength ? renderInBackground : undefined;
    const editorReady = background && afterEditor;
    if (value === renderedText) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    renderFailed = false;
    async function render() {
      const markup = background ? await background(value, interactiveTasks, controller.signal) : renderMarkdown(value, { interactiveTasks });
      if (controller.signal.aborted) return;
      // Undo can restore the same markup string while a task input has been updated in place.
      if (interactiveTasks && markup === renderedSource) {
        for (const input of node.querySelectorAll<HTMLInputElement>('input[data-task-offset]')) {
          const offset = taskCheckboxOffset(input);
          if (offset !== undefined) input.checked = input.defaultChecked = /x/i.test(value[offset] ?? '');
        }
      }
      renderedText = value;
      renderedSource = markup;
    }
    function schedule() {
      if (controller.signal.aborted) return;
      timer = setTimeout(() => {
        void render().catch(() => { if (!controller.signal.aborted) renderFailed = true; });
      }, 90);
    }
    if (editorReady) void editorReady.then(schedule, schedule);
    else schedule();
    return () => { clearTimeout(timer); controller.abort(); };
  });

  $effect(() => {
    if (html === undefined) return;
    const disabled = tasksDisabled;
    for (const input of node.querySelectorAll<HTMLInputElement>('input[data-task-offset]')) input.disabled = disabled;
  });

  $effect(() => {
    if (html === undefined) return;
    const origin = path;
    const links = resolver;
    const currentVault = vault;
    const queries = searchEmbeds;
    const bases = baseEmbeds;
    const canvases = canvasEmbeds;
    const loadNote = readNote ?? vault?.readNote.bind(vault);
    const controller = new AbortController();
    const charts = chartHydrator(offlineCharts, currentVault, controller.signal);
    const hydrate = (root: HTMLElement, markdown: string) => {
      attachments.hydrate(root, origin, links, currentVault);
      hydrateMermaid(root);
      charts(root, markdown);
      hydrateSearchEmbeds(root, origin, queries, controller.signal);
      hydrateBaseEmbeds(root, origin, links, bases, controller.signal);
      hydrateCanvasEmbeds(root, origin, links, canvases, controller.signal);
    };
    hydrate(node, renderedText ?? '');
    const timer = setTimeout(() => { void new MarkdownEmbeds(origin, links, loadNote, controller.signal).expand(node, hydrate); }, 90);
    return () => { clearTimeout(timer); controller.abort(); };
  });

  $effect(() => {
    html;
    const items = node.querySelectorAll<HTMLElement>(':scope > [data-heading]');
    const custom = headingColors;
    for (const [index, element] of items.entries()) {
      const value = custom?.get(index);
      if (value) element.style.setProperty('--heading-override', value);
      else element.style.removeProperty('--heading-override');
    }
  });

  $effect(() => {
    const jump = heading;
    html;
    if (!jump) return;
    const target = jump.block !== undefined
      ? [...node.querySelectorAll<HTMLElement>('[data-block]')].find((element) => element.dataset.block === jump.block && !element.closest('[data-embed-path]'))
      : jump.index === undefined
      ? [...node.querySelectorAll<HTMLElement>('[data-heading]')].find((element) => element.dataset.heading === headingId(jump.text ?? '') && !element.closest('[data-embed-path]'))
      : node.querySelectorAll<HTMLElement>(':scope > [data-heading]')[jump.index];
    target?.scrollIntoView({ block: 'start' });
  });

  $effect(() => {
    if (!onselection) return;
    const report = onselection;
    function reportSelection() {
      const selection = window.getSelection();
      report(selection && !selection.isCollapsed && node.contains(selection.anchorNode) && node.contains(selection.focusNode)
        ? selection.toString() : '');
    }
    document.addEventListener('selectionchange', reportSelection);
    return () => {
      document.removeEventListener('selectionchange', reportSelection);
      report('');
    };
  });

  onDestroy(() => attachments.destroy());

  function linkClicked(event: MouseEvent) {
    if (event.button > 1) return;
    const link = contextLink(event.target);
    if (!link) return;
    event.preventDefault();
    onnavigate(link);
  }

  function taskChanged(event: Event) {
    const input = event.target;
    const offset = taskCheckboxOffset(input);
    if (offset === undefined || renderedText === undefined || !(input instanceof HTMLInputElement)) return;
    const checked = input.checked;
    const change = taskMarkerChange(renderedText.slice(offset - 1, offset + 2), offset, checked);
    if (change && !tasksDisabled && source === renderedText && ontoggletask?.(renderedText, offset, checked)) {
      renderedText = renderedText.slice(0, change.from) + change.insert + renderedText.slice(change.to);
      input.defaultChecked = checked;
    } else {
      input.checked = input.defaultChecked;
    }
  }
</script>

<div class="reading-pane" data-lode-part="reading-pane" role="presentation" tabindex="-1" onclick={linkClicked} onauxclick={linkClicked} {oncontextmenu}>
  <div class="reading-content">
    {#if title}<h1 class="note-title" data-lode-part="note-title" dir="auto">{title}</h1>{/if}
    <article class="markdown-body" data-lode-part="markdown" aria-label="Markdown preview" bind:this={node} onchange={taskChanged}>
      {#if html !== undefined}
        {@html html}
        {#if !(sanitizedMarkup ?? source).trim()}<p class="muted">Empty note.</p>{/if}
      {:else if !renderFailed}
        <p class="muted" role="status">Rendering preview…</p>
      {/if}
      {#if renderFailed}<p class="muted" role="alert">Could not render this note.</p>{/if}
    </article>
  </div>
</div>
