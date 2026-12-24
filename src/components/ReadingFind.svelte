<script lang="ts">
  import { onMount } from 'svelte';
  import { t } from '../lib/i18n.svelte';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import X from '@lucide/svelte/icons/x';
  import { textMatches } from '../lib/find-replace';

  let { article, rendered, onclose }: { article?: HTMLElement; rendered?: string; onclose: () => void } = $props();
  let field: HTMLInputElement;
  let query = $state('');
  let matches = $state.raw<Range[]>([]);
  let current = $state(0);

  onMount(() => field.focus());

  // Search rendered text across inline formatting, keeping separate paragraphs and cells apart.
  function findRanges(root: HTMLElement, text: string) {
    const ranges: Range[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node instanceof Element && node.matches('[data-embed-path], [hidden], [aria-hidden="true"], script, style')) {
          return NodeFilter.FILTER_REJECT;
        }
        if (node instanceof HTMLBRElement || (node instanceof Text && node.length)) return NodeFilter.FILTER_ACCEPT;
        return NodeFilter.FILTER_SKIP;
      },
    });
    let block: Element | null = null;
    let source = '';
    let pieces: { node: Text; start: number; end: number }[] = [];

    function searchBlock() {
      let part = 0;
      for (const { from, to } of textMatches(source, { text, matchCase: false, wholeWord: false })) {
        while (pieces[part].end <= from) part++;
        const start = pieces[part];
        while (pieces[part].end < to) part++;
        const end = pieces[part];
        const range = document.createRange();
        range.setStart(start.node, from - start.start);
        range.setEnd(end.node, to - end.start);
        ranges.push(range);
      }
      pieces = [];
      source = '';
    }

    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!(node instanceof Text)) { searchBlock(); continue; }
      const section = node.parentElement?.closest('p, li, h1, h2, h3, h4, h5, h6, td, th, pre, div') ?? root;
      if (section !== block) searchBlock();
      block = section;
      pieces.push({ node, start: source.length, end: source.length + node.length });
      source += node.data;
    }
    searchBlock();
    return ranges;
  }

  $effect(() => {
    matches = query && rendered !== undefined && article ? findRanges(article, query) : [];
    current = 0;
  });

  $effect(() => {
    if (!matches.length || typeof Highlight === 'undefined') return;
    const highlight = new Highlight();
    for (const match of matches) highlight.add(match);
    CSS.highlights.set('lode-note-find', highlight);
    return () => {
      if (CSS.highlights.get('lode-note-find') === highlight) CSS.highlights.delete('lode-note-find');
    };
  });

  $effect(() => {
    const range = matches[current];
    const pane = article?.closest('.reading-pane');
    if (!range || !pane) return;
    const { top, bottom, height } = range.getBoundingClientRect();
    const bounds = pane.getBoundingClientRect();
    if (top < bounds.top + field.offsetHeight + 10 || bottom > bounds.bottom) {
      pane.scrollBy({ top: top - bounds.top + (height - bounds.height) / 2 });
    }
    if (typeof Highlight !== 'undefined') {
      const highlight = new Highlight(range);
      highlight.priority = 1;
      CSS.highlights.set('lode-note-find-current', highlight);
      return () => {
        if (CSS.highlights.get('lode-note-find-current') === highlight) CSS.highlights.delete('lode-note-find-current');
      };
    }
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return () => {
      if (selection?.rangeCount && selection.getRangeAt(0) === range) selection.removeAllRanges();
    };
  });

  function step(direction: number) {
    if (matches.length) current = (current + direction + matches.length) % matches.length;
  }
</script>

<form class="reading-find" role="search" aria-label={t('Find in note')}
  onsubmit={(event) => { event.preventDefault(); step(1); }}>
  <input type="search" aria-label={t('Find in note')} placeholder={t('Find in note')} autocomplete="off"
    bind:this={field} bind:value={query} onkeydown={(event) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onclose(); }
      if (event.key === 'Enter' && event.shiftKey) { event.preventDefault(); step(-1); }
    }} />
  <span role="status">{query ? matches.length ? t('{current} of {total}', { current: current + 1, total: matches.length }) : t('No matches') : ''}</span>
  <button type="button" class="icon-button small" aria-label={t('Previous match')} disabled={!matches.length} onclick={() => step(-1)}><ChevronDown size={16} style="transform: rotate(180deg)" /></button>
  <button type="submit" class="icon-button small" aria-label={t('Next match')} disabled={!matches.length}><ChevronDown size={16} /></button>
  <button type="button" class="icon-button small" aria-label={t('Close find')} onclick={onclose}><X size={16} /></button>
</form>

<style>
  .reading-find { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; gap: 4px; padding: 4px 8px; background: var(--chrome); border-bottom: 1px solid var(--line); }
  input { flex: 0 1 22ch; min-width: 0; }
  [role="status"] { color: var(--muted); white-space: nowrap; font-size: .85em; }
</style>
