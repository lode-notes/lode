<script lang="ts">
  import BookmarkIcon from '@lucide/svelte/icons/bookmark';
  import Palette from '@lucide/svelte/icons/palette';
  import Scissors from '@lucide/svelte/icons/scissors';
  import { t } from '../lib/i18n.svelte';
  import type { Section } from '../lib/outline';
  import { sectionWordCounts } from '../lib/writing-metrics';

  let { sections, source, colors, readonly, updating, selected, bookmarked, contextRow, onjump, onmove, oncolor, onbookmark, onextract, oncontextmenu }: {
    sections: Section[];
    source?: string;
    colors?: ReadonlyMap<number, string>;
    readonly: boolean;
    updating?: boolean;
    selected?: number;
    bookmarked?: ReadonlySet<string>;
    contextRow?: string;
    onjump: (section: Section, index: number) => void;
    onmove?: (source: Section, target: Section, side: 'before' | 'after') => void;
    oncolor?: (section: Section) => void;
    onbookmark?: (section: Section) => void;
    onextract?: (section: Section) => void;
    oncontextmenu?: (event: MouseEvent, section: Section, index: number) => void;
  } = $props();

  let dragging = $state.raw<{ section: Section; snapshot: Section[]; pointer: number; x: number; y: number }>();
  let moved = $state(false);
  let suppressClick = false;
  let target = $state<{ from: number; indicator: number; side: 'before' | 'after' }>();
  const numberFormat = new Intl.NumberFormat();
  const counts = $derived(source !== undefined ? sectionWordCounts(source, sections) : undefined);
  const children = $derived.by(() => {
    const byParent = new Map<number | null, { section: Section; index: number }[]>();
    sections.forEach((section, index) => {
      const group = byParent.get(section.parent);
      if (group) group.push({ section, index });
      else byParent.set(section.parent, [{ section, index }]);
    });
    return byParent;
  });
  const siblings = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const { parent, level } of sections) {
      const key = `${parent}:${level}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  });

  function resetDrag(event?: PointerEvent) {
    if (event && dragging?.pointer !== event.pointerId) return;
    dragging = undefined;
    moved = false;
    target = undefined;
  }

  function begin(event: PointerEvent, section: Section, reorderable: boolean) {
    if (event.button !== 0 || dragging) return;
    suppressClick = false;
    if (!reorderable) return;
    // Leave the heading text available for scrolling the outline by touch.
    if (event.pointerType === 'touch' && !(event.target as Element).closest('.outline-level')) return;
    (event.currentTarget as HTMLButtonElement).setPointerCapture(event.pointerId);
    dragging = { section, snapshot: sections, pointer: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function position(event: PointerEvent) {
    const drag = dragging;
    if (!drag || drag.pointer !== event.pointerId) return;
    target = undefined;
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
    moved = true;
    if (readonly || drag.snapshot !== sections) return;
    const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-outline-line]');
    const section = row && sections[Number(row.dataset.outlineLine)];
    const source = drag.section;
    if (!row || !section || source.from === section.from || source.level !== section.level || source.parent !== section.parent) return;
    const rect = row.getBoundingClientRect();
    const side = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    const next = sections.findIndex(({ from }) => from >= section.to);
    const indicator = side === 'before' ? section.from : sections[(next === -1 ? sections.length : next) - 1].from;
    target = { from: section.from, indicator, side };
  }

  function drop(event: PointerEvent) {
    if (dragging?.pointer !== event.pointerId) return;
    position(event);
    const dragged = dragging.section;
    const destination = target;
    suppressClick = moved;
    resetDrag();
    const section = destination && sections.find(({ from }) => from === destination.from);
    if (section && destination) onmove?.(dragged, section, destination.side);
  }

  function jump(event: MouseEvent, section: Section, index: number) {
    if (event.detail > 0 && suppressClick) {
      suppressClick = false;
      return;
    }
    onjump(section, index);
  }

  function keyboardMove(event: KeyboardEvent, section: Section) {
    if (!onmove || readonly || !event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    const siblings = sections.filter(({ level, parent }) => level === section.level && parent === section.parent);
    const above = event.key === 'ArrowUp';
    const next = siblings[siblings.indexOf(section) + (above ? -1 : 1)];
    if (next) onmove(section, next, above ? 'before' : 'after');
  }
</script>

{#snippet headings(parent: number | null, depth: number)}
  <ul class:outline-list={parent === null} class:tree-branch={parent !== null} class:outline-branch={parent !== null}
            aria-label={parent === null ? t('Document headings') : undefined} style:--branch-depth={depth - 1}>
    {#each children.get(parent) ?? [] as { section, index } (section.id)}
      {@const words = counts?.get(section.from)}
      {@const reorderable = Boolean(onmove) && !readonly && (siblings.get(`${section.parent}:${section.level}`) ?? 0) > 1}
      <li>
        <div class="outline-row" role="group" class:drop-before={target?.indicator === section.from && target.side === 'before'}
          class:drop-after={target?.indicator === section.from && target.side === 'after'}
          class:dragging={moved && dragging?.section.from === section.from}
          data-outline-line={index} data-context-target={contextRow === section.id ? '' : undefined}
          oncontextmenu={(event) => oncontextmenu?.(event, section, index)}
          style:--indent={section.indent} style:--heading-override={colors?.get(index)}>
          <button class="outline-jump" class:reorderable aria-current={selected === index ? 'location' : undefined}
            title={section.title} onclick={(event) => jump(event, section, index)} onkeydown={(event) => keyboardMove(event, section)}
            onpointerdown={(event) => begin(event, section, reorderable)} onpointermove={position} onpointerup={drop}
            onpointercancel={resetDrag} onlostpointercapture={resetDrag}>
            <span class="outline-level heading-{section.level}" aria-label={t('Heading level {level}', { level: section.level })}>{t("H")}{section.level}</span>
            <span class="outline-title">{section.title}</span>
            {#if words !== undefined}
              {@const label = words === 1 ? t('{count} word', { count: numberFormat.format(words) }) : t('{count} words', { count: numberFormat.format(words) })}
              <span class="outline-word-count" title={label} aria-hidden="true">{numberFormat.format(words)}</span>
              <span class="visually-hidden">{label}</span>
            {/if}
          </button>
          {#if onbookmark}
            {@const saved = bookmarked?.has(section.id) ?? false}
            <button class="outline-color outline-bookmark" aria-label={t('Bookmark {heading}', { heading: section.title })} aria-pressed={saved}
              title={saved ? t('Remove heading bookmark') : t('Bookmark heading')} onclick={() => onbookmark?.(section)}>
              <BookmarkIcon size={13} fill={saved ? 'currentColor' : 'none'} />
            </button>
          {/if}
          {#if oncolor}
            <button class="outline-color" aria-label={t('Change color for {heading}', { heading: section.title })} title={t('Heading color')} onclick={() => oncolor?.(section)}>
              <Palette size={13} />
            </button>
          {/if}
          {#if onextract}
            <button class="outline-color" aria-label={t('Extract {heading}', { heading: section.title })} title={t('Extract section to a new note')} disabled={readonly} onclick={() => onextract?.(section)}>
              <Scissors size={13} />
            </button>
          {/if}
        </div>
        {#if children.has(section.from)}
          {@render headings(section.from, depth + 1)}
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

<nav class="outline" data-lode-part="outline" aria-label={t('Table of contents')}>
  {#if sections.length}
    {@render headings(null, 0)}
  {:else}
    <p class="panel-empty">{updating ? t('Updating outline…') : t('No headings.')}</p>
  {/if}
</nav>
