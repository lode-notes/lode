<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { clamp } from '../lib/layout';
  import SettingsBackButton from './SettingsBackButton.svelte';

  let { paletteShortcut, fromSettings, onclose, opensync }: {
    paletteShortcut?: string;
    fromSettings: boolean;
    onclose: () => void;
    opensync?: () => void;
  } = $props();

  const steps = [
    { id: 'files', title: 'Find your notes', targets: ['#dock-explorer.revealed #tab-files', '#toggle-project-sidebar'] },
    { id: 'editor', title: 'Write in Markdown', targets: ['[data-lode-part="note-pane"][data-active] .editor-pane'] },
    { id: 'links', title: 'Link your notes', targets: ['#dock-details.revealed #tab-backlinks', '#toggle-note-sidebar'] },
    { id: 'commands', title: 'Find notes and commands', targets: ['[data-tour="commands"]'] },
    { id: 'sync', title: 'Lode Sync', targets: ['[data-tour="sync"]'] },
  ] as const;

  type Side = 'left' | 'right' | 'top' | 'bottom';
  const margin = 12;
  const gap = 15;
  let index = $state(0);
  const step = $derived(steps[index]);
  const last = $derived(index === steps.length - 1);
  let dialog: HTMLDialogElement;
  let card: HTMLElement;
  let heading: HTMLHeadingElement;
  let spotlight = $state<DOMRect>();
  let position = $state({ left: 0, top: 0, pointer: 0, side: undefined as Side | undefined });

  onMount(() => {
    dialog.showModal();
    heading.focus({ preventScroll: true });
  });

  $effect(() => {
    const { targets, id } = step;
    function place() {
      const width = dialog.clientWidth;
      const height = dialog.clientHeight;
      const cardWidth = card.offsetWidth;
      const cardHeight = card.offsetHeight;
      if (!width || !height) return;

      const target = targets.map((selector) => document.querySelector<HTMLElement>(selector))
        .find((element) => element && element.offsetWidth > 0 && element.offsetHeight > 0);
      const rect = target?.getBoundingClientRect();
      let left = (width - cardWidth) / 2;
      let top = (height - cardHeight) / 2;
      let side: Side | undefined;
      let pointer = 0;
      spotlight = undefined;

      if (rect) {
        const x = Math.max(0, rect.left - 3);
        const y = Math.max(0, rect.top - 3);
        const right = Math.min(width, rect.right + 3);
        const bottom = Math.min(height, rect.bottom + 3, id === 'editor' ? y + 130 : height);
        if (right > x && bottom > y) {
          spotlight = new DOMRect(x, y, right - x, bottom - y);
          const centerX = (x + right) / 2;
          const centerY = (y + bottom) / 2;
          const room = { left: x, right: width - right, top: y, bottom: height - bottom };
          const choices: Side[] = id === 'editor' ? ['bottom', 'right', 'left', 'top'] : ['right', 'left', 'bottom', 'top'];
          side = choices.find((edge) => room[edge] >= margin + gap + (edge === 'left' || edge === 'right' ? cardWidth : cardHeight));

          if (side === 'left' || side === 'right') {
            left = side === 'left' ? x - gap - cardWidth : right + gap;
            top = clamp(centerY - cardHeight / 2, margin, height - margin - cardHeight);
            pointer = clamp(centerY - top, margin, cardHeight - margin);
          } else if (side) {
            left = clamp(centerX - cardWidth / 2, margin, width - margin - cardWidth);
            top = side === 'top' ? y - gap - cardHeight : bottom + gap;
            pointer = clamp(centerX - left, margin, cardWidth - margin);
          }
        }
      }
      position = { left, top, pointer, side };
    }

    place();
    const observer = new ResizeObserver(place);
    observer.observe(dialog);
    observer.observe(card);
    window.addEventListener('scroll', place, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', place, true);
    };
  });

  async function goTo(next: number) {
    index = next;
    await tick();
    heading.focus({ preventScroll: true });
  }

  function dismiss(next = onclose) {
    dialog.close();
    next();
  }
</script>

<dialog class="guided-tour" aria-label="Lode guided tour" aria-describedby="tour-description" bind:this={dialog}
  oncancel={(event) => { event.preventDefault(); dismiss(); }}>
  {#if spotlight}
    <div class="tour-spotlight" aria-hidden="true"
      style:left={`${spotlight.x}px`} style:top={`${spotlight.y}px`}
      style:width={`${spotlight.width}px`} style:height={`${spotlight.height}px`}></div>
  {:else}
    <div class="tour-scrim" aria-hidden="true"></div>
  {/if}

  <div class="tour-card" bind:this={card} data-side={position.side}
    style:left={`${position.left}px`} style:top={`${position.top}px`} style:--pointer={`${position.pointer}px`}>
    <div class="tour-content">
      <header>
        <span class="tour-progress">Quick start · {index + 1}/{steps.length}</span>
        {#if fromSettings}
          <SettingsBackButton onclick={() => dismiss()} />
        {:else}
          <button class="tour-quiet" type="button" onclick={() => dismiss()}>Skip tour</button>
        {/if}
      </header>
      <h2 tabindex="-1" bind:this={heading}>{step.title}</h2>
      <p id="tour-description">
        {#if step.id === 'files'}
          Open a note from <strong>Files</strong>. Each project is a folder of notes on your device.
        {:else if step.id === 'editor'}
          Try <code># Heading</code>, <code>**bold**</code>, or <code>- List item</code>.
          Live Preview formats as you type. Lode saves automatically.
        {:else if step.id === 'links'}
          Type <code>[[</code> and pick a note. <strong>Backlinks</strong> shows which notes link here.
        {:else if step.id === 'commands'}
          Use the command palette to open notes or run commands.{#if paletteShortcut} Press <kbd>{paletteShortcut}</kbd> to open it.{/if}
        {:else}
          Sync across devices and save encrypted backups to the cloud.
        {/if}
      </p>
      <footer>
        {#if index > 0}<button class="tour-quiet" type="button" onclick={() => goTo(index - 1)}>Back</button>{/if}
        <div class="tour-actions">
          <button class={last && opensync ? 'secondary' : 'primary'} type="button"
            onclick={() => last ? dismiss() : goTo(index + 1)}>{last ? 'Done' : 'Next'}</button>
          {#if last && opensync}
            <button class="primary" type="button" onclick={() => dismiss(opensync)}>Open Sync</button>
          {/if}
        </div>
      </footer>
    </div>
  </div>
</dialog>

<style>
  .guided-tour {
    position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none;
    margin: 0; padding: 0; border: 0; color: var(--text); background: transparent; overflow: hidden;
    --tour-scrim: color-mix(in srgb, #101514 54%, transparent);
  }
  .guided-tour::backdrop { background: transparent; backdrop-filter: none; }
  .tour-scrim { position: absolute; inset: 0; background: var(--tour-scrim); }
  .tour-spotlight {
    position: absolute; border-radius: var(--lode-control-radius); outline: 2px solid var(--accent);
    box-shadow: 0 0 0 200vmax var(--tour-scrim);
  }
  .tour-card {
    position: absolute; width: min(350px, calc(100% - 24px)); border: 1px solid var(--line);
    border-radius: var(--lode-panel-radius); background: var(--surface);
  }
  .tour-card[data-side]::before {
    position: absolute; width: 10px; height: 10px; content: ''; background: inherit;
    transform: translate(-50%, -50%) rotate(45deg);
  }
  .tour-card[data-side='right']::before { left: 0; top: var(--pointer); }
  .tour-card[data-side='left']::before { left: 100%; top: var(--pointer); }
  .tour-card[data-side='bottom']::before { left: var(--pointer); top: 0; }
  .tour-card[data-side='top']::before { left: var(--pointer); top: 100%; }
  .tour-content { max-height: calc(100dvh - 24px); overflow: auto; padding: 12px 16px 16px; }
  header, footer, .tour-actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .tour-progress { color: var(--muted); font-size: .78rem; font-weight: 650; }
  .tour-quiet { min-height: 36px; border-radius: 6px; padding: 4px 8px; color: var(--muted); font-size: .88rem; }
  .tour-quiet:hover { color: var(--text); background: var(--highlight); }
  h2 { margin: 4px 0 8px; font-size: 1.22rem; outline: none; }
  p { margin: 0; line-height: 1.5; }
  code { padding: .1em .3em; border-radius: 4px; background: var(--highlight); font: .88em var(--mono); white-space: nowrap; }
  footer { flex-wrap: wrap; margin-top: 14px; }
  .tour-actions { margin-inline-start: auto; }
  .tour-actions button { min-height: 38px; white-space: nowrap; }
</style>
