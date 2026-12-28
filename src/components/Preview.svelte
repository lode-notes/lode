<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { onDestroy, untrack } from 'svelte';
  import type { Snippet } from 'svelte';
  import NoteTitle from './NoteTitle.svelte';
  import ReadingFind from './ReadingFind.svelte';
  import type { ProjectIcon } from '../lib/project-icons';
  import { emptyMarkdownSerializers, emptyMarkdownSyntax, withMarkdownSerializers, withMarkdownSyntax } from '../lib/plugin-markdown';
  import type { MarkdownSerializer, MarkdownSyntaxRule } from '../lib/plugin-markdown';
  import { headingId, renderMarkdown } from '../lib/markdown';
  import { renderedImageOffset } from '../lib/image-alignment';
  import { followRenderedFootnote } from '../lib/markdown-obsidian';
  import { backgroundNoteLength } from '../lib/note-analysis-client';
  import { contextLink, tagPageGesture } from '../lib/context-menu';
  import { dragTag } from '../lib/note-tags';
  import { MarkdownAttachments } from '../lib/markdown-attachments';
  import { createMarkdownHydrator } from '../lib/markdown-hydration';
  import type { MarkdownPreviewOptions } from '../lib/markdown-hydration';
  import { taskCheckboxOffset, taskMarkerChange } from '../lib/markdown-tasks';
  import type { HeadingJump } from '../lib/outline';
  import type { VaultLink } from '../lib/paths';

  let { source = '', sanitizedMarkup, title, titleIcon, cover, onrename, path, vault, resolver, readNote, saveBlockEmbed, heading, headingColors, onselection, onnavigate,
    ontoggletask, tasksDisabled = false, searchEmbeds, baseEmbeds, canvasEmbeds, pluginRenderer, postprocess, trustedMarkdown, oncontextmenu, onclosefind,
    renderInBackground, afterEditor, listPattern, children, pluginSyntax = emptyMarkdownSyntax, pluginSerializers = emptyMarkdownSerializers }: MarkdownPreviewOptions & {
    source?: string;
    pluginSyntax?: readonly MarkdownSyntaxRule[];
    pluginSerializers?: readonly MarkdownSerializer[];
    sanitizedMarkup?: string;
    title?: string;
    titleIcon?: ProjectIcon;
    cover?: Snippet;
    onrename?: (title: string) => Promise<void>;
    heading?: HeadingJump;
    headingColors?: ReadonlyMap<number, string>;
    onselection?: (text: string) => void;
    onnavigate: (link: VaultLink) => void;
    ontoggletask?: (source: string, offset: number, checked: boolean) => boolean;
    tasksDisabled?: boolean;
    oncontextmenu?: (event: MouseEvent, block?: number | string, imageOffset?: number) => void;
    onclosefind?: () => void;
    renderInBackground?: (source: string, interactiveTasks: boolean, signal: AbortSignal, pattern: MarkdownPreviewOptions['listPattern']) => Promise<string>;
    afterEditor?: Promise<unknown>;
    children?: Snippet;
  } = $props();

  let node: HTMLElement = $state()!;
  const initial = untrack(() => {
    if (sanitizedMarkup !== undefined) return { source };
    if (renderInBackground && source.length >= backgroundNoteLength) return {};
    return { source, markup: withMarkdownSyntax(pluginSyntax, () => withMarkdownSerializers(pluginSerializers,
      () => renderMarkdown(source, { interactiveTasks: Boolean(ontoggletask), listPattern }))) };
  });
  let renderedText = initial.source;
  let renderedSyntax = untrack(() => pluginSyntax);
  let renderedSerializers = untrack(() => pluginSerializers);
  let renderedPattern = untrack(() => listPattern);
  let renderedSource = $state(initial.markup);
  let renderFailed = $state(false);
  const baseHtml = $derived(sanitizedMarkup ?? renderedSource);
  let processed = $state.raw<{ path: string; base: string; hook: typeof postprocess; html: string }>();
  const html = $derived(processed && processed.path === path && processed.base === baseHtml && processed.hook === postprocess
    ? processed.html : baseHtml);
  const attachments = new MarkdownAttachments();

  $effect(() => {
    const base = baseHtml;
    const hook = postprocess;
    const origin = path;
    if (base === undefined || !hook) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void hook(origin, base, controller.signal).then((html) => {
        if (!controller.signal.aborted) processed = { path: origin, base, hook, html };
      }).catch(() => {});
    }, 90);
    return () => { clearTimeout(timer); controller.abort(); };
  });

  $effect(() => {
    if (sanitizedMarkup !== undefined) return;
    const value = source;
    const syntax = pluginSyntax;
    const serializers = pluginSerializers;
    const pattern = listPattern;
    const interactiveTasks = Boolean(ontoggletask);
    const background = value.length >= backgroundNoteLength && !serializers.some(({ name }) => value.includes(name))
      ? renderInBackground : undefined;
    const editorReady = background && afterEditor;
    if (value === renderedText && syntax === renderedSyntax && serializers === renderedSerializers && pattern === renderedPattern) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    renderFailed = false;
    async function render() {
      const markup = background ? await background(value, interactiveTasks, controller.signal, pattern)
        : withMarkdownSyntax(syntax, () => withMarkdownSerializers(serializers, () => renderMarkdown(value, { interactiveTasks, listPattern: pattern })));
      if (controller.signal.aborted) return;
      // Undo can restore the same markup string while a task input has been updated in place.
      if (interactiveTasks && markup === renderedSource) {
        for (const input of node.querySelectorAll<HTMLInputElement>('input[data-task-offset]')) {
          const offset = taskCheckboxOffset(input);
          if (offset !== undefined) input.checked = input.defaultChecked = /x/i.test(value[offset] ?? '');
        }
      }
      renderedText = value;
      renderedSyntax = syntax;
      renderedSerializers = serializers;
      renderedPattern = pattern;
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
    const controller = new AbortController();
    const mount = createMarkdownHydrator(attachments, {
      path, resolver, vault, readNote, saveBlockEmbed, searchEmbeds, baseEmbeds, canvasEmbeds, pluginRenderer, postprocess,
      trustedMarkdown, pluginSyntax, pluginSerializers, listPattern, signal: controller.signal,
    });
    mount(node, 'reading');
    return () => controller.abort();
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
      : jump.index !== undefined
      ? node.querySelectorAll<HTMLElement>(':scope > [data-heading]')[jump.index]
      : jump.text !== undefined
      ? [...node.querySelectorAll<HTMLElement>('[data-heading]')].find((element) => element.dataset.heading === headingId(jump.text!) && !element.closest('[data-embed-path]'))
      : node.querySelector<HTMLElement>(`li[data-block-offset="${jump.from}"]`);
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
    if (event.button > 1 || followRenderedFootnote(event, node)) return;
    const link = contextLink(event.target);
    if (!link) return;
    event.preventDefault();
    onnavigate(link.tag ? { ...link, tagPage: tagPageGesture(event) } : link);
  }

  function tagDragStarted(event: DragEvent) {
    const link = contextLink(event.target);
    if (link?.tag) dragTag(event, link.target);
  }

  function blockAt(event: MouseEvent) {
    const element = event.target;
    if (!(element instanceof HTMLElement) || !node.contains(element) || element.closest('[data-embed-path]')) return;
    if (sanitizedMarkup === undefined && renderedText !== source) return;
    const item = element.closest<HTMLElement>('li[data-block-offset]');
    if (item) return Number(item.dataset.blockOffset);
    const block = element.closest('p, pre, blockquote, table, ul, ol, h1, h2, h3, h4, h5, h6');
    return block?.querySelector<HTMLElement>(':scope > .block-anchor')?.dataset.block
      ?? (block?.previousElementSibling as HTMLElement | null)?.dataset.block;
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

<div class="reading-pane" data-lode-part="reading-pane" role="presentation" tabindex="-1" onclick={linkClicked} onauxclick={linkClicked} ondragstart={tagDragStarted}
  oncontextmenu={oncontextmenu ? (event) => oncontextmenu(event, blockAt(event),
    sanitizedMarkup === undefined && renderedText === source && !tasksDisabled ? renderedImageOffset(event.target) : undefined) : undefined}>
  {#if onclosefind}<ReadingFind article={node} rendered={html} onclose={onclosefind} />{/if}
  <div class="reading-content">
    {#if title}<NoteTitle {title} {titleIcon} {cover} {onrename} disabled={tasksDisabled} />{/if}
    <article class="markdown-body" data-lode-part="markdown" aria-label={t('Markdown preview')} bind:this={node} onchange={taskChanged}>
      {#if html !== undefined}
        {@html html}
        {#if !(sanitizedMarkup ?? source).trim()}<p class="muted">{t('Empty note.')}</p>{/if}
      {:else if !renderFailed}
        <p class="muted" role="status">{t('Rendering preview…')}</p>
      {/if}
      {#if renderFailed}<p class="muted" role="alert">{t('Could not render this note.')}</p>{/if}
    </article>
    {@render children?.()}
  </div>
</div>
