<script lang="ts">
  import { onMount, tick } from 'svelte';
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import Compass from '@lucide/svelte/icons/compass';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import Link2 from '@lucide/svelte/icons/link-2';
  import PenLine from '@lucide/svelte/icons/pen-line';
  import X from '@lucide/svelte/icons/x';
  import { dismissOnBackdrop } from '../lib/dialog-backdrop';
  import TourIllustration from './TourIllustration.svelte';

  let { desktop, paletteShortcut, onclose }: {
    desktop: boolean;
    paletteShortcut?: string;
    onclose: () => void;
  } = $props();

  const chapters = [
    { name: 'Files', title: 'Open a sample note', scene: 'folder', icon: FolderOpen, tip: 'Browse the samples' },
    { name: 'Editing', title: 'Try Live Preview', scene: 'writing', icon: PenLine, tip: 'Insert formatting' },
    { name: 'Links', title: 'Link two notes', scene: 'links', icon: Link2, tip: 'Check backlinks' },
    { name: 'Commands', title: 'Use the Command palette', scene: 'compass', icon: Compass, tip: 'Open your own notes' },
  ] as const;

  let index = $state(0);
  const chapter = $derived(chapters[index]);
  const last = $derived(index === chapters.length - 1);
  let dialog: HTMLDialogElement;
  let heading: HTMLHeadingElement;
  let nextButton: HTMLButtonElement;

  onMount(() => {
    dialog.showModal();
    heading.focus({ preventScroll: true });
  });

  async function back() {
    if (index === 0) return;
    index--;
    if (index === 0) {
      await tick();
      nextButton.focus();
    }
  }

  function dismiss() {
    dialog.close();
    onclose();
  }

  function advance() {
    if (last) dismiss();
    else index++;
  }
</script>

<dialog class="guided-tour" aria-label="Lode guided tour" aria-describedby="tour-description" bind:this={dialog}
  use:dismissOnBackdrop oncancel={(event) => { event.preventDefault(); dismiss(); }}>
  <div class="tour-layout">
    <header class="tour-header">
      <span class="tour-eyebrow">Quick start <span class="tour-duration">· 1 min</span></span>
      <button class="tour-quiet tour-skip" type="button" onclick={dismiss} title="Skip tour (Esc)">Skip tour <X size={15} /></button>
    </header>

    <div class="tour-cover" aria-hidden="true">
      <div class="cover-brand"><span class="cover-mark"><Compass size={19} strokeWidth={1.5} /></span> Lode <span class="cover-edition">01 / GUIDE</span></div>
      {#key chapter.scene}<div class="cover-art"><TourIllustration scene={chapter.scene} /></div>{/key}
      <div class="cover-caption">First steps</div>
    </div>

    <section class="tour-story" aria-labelledby="tour-heading">
      <p class="tour-eyebrow tour-chapter">Chapter {String(index + 1).padStart(2, '0')} <span></span> {chapter.name}</p>
      <h2 id="tour-heading" tabindex="-1" bind:this={heading}>{chapter.title}</h2>
      <p id="tour-description">
        {#if chapter.scene === 'folder'}
          <strong>Start here</strong> is a sample note you can edit.
        {:else if chapter.scene === 'writing'}
          Write a line in a sample note. <strong>Live Preview</strong> formats Markdown as you type. Changes save automatically.
        {:else if chapter.scene === 'links'}
          Type <code>[[</code>, then pick a note to link to.
        {:else}
          {#if paletteShortcut}Press <kbd>{paletteShortcut}</kbd>.{:else}Open it from the tool rail.{/if}
          Find a note, jump to a heading, or run a command.
        {/if}
      </p>

      <div class="tour-tip">
        <span class="tip-icon"><chapter.icon size={18} strokeWidth={1.7} /></span>
        <div>
          <strong>{chapter.tip}</strong>
          <p>
            {#if chapter.scene === 'folder'}
              Look in <strong>Files</strong> in the project sidebar.
            {:else if chapter.scene === 'writing'}
              Start a line with <code>/</code> to insert a heading, list, or table.
            {:else if chapter.scene === 'links'}
              <strong>Backlinks</strong> in the note sidebar shows which notes link here.
            {:else if desktop}
              Choose <strong>Open project</strong> to use a local folder.
            {:else}
              Use <strong>Open project</strong> in the desktop app to open a local folder.
            {/if}
          </p>
        </div>
      </div>
    </section>

    <footer class="tour-footer">
      <div class="tour-progress">
        <span class="progress-marks" aria-hidden="true">
          {#each chapters as { scene }, step (scene)}<i class:visited={step <= index} class:current={step === index}></i>{/each}
        </span>
        <span aria-hidden="true">{index + 1} / {chapters.length}</span>
        <span class="tour-status" role="status">Chapter {index + 1} of {chapters.length}: {chapter.title}. {chapter.tip}.</span>
      </div>
      <div class="tour-actions">
        {#if index > 0}<button class="tour-quiet tour-back" type="button" onclick={back}><ArrowLeft size={15} /> Back</button>{/if}
        <button class="primary tour-next" type="button" bind:this={nextButton} onclick={advance}>
          {last ? 'Done' : 'Next'} <ArrowRight size={16} />
        </button>
      </div>
    </footer>
  </div>
</dialog>

<style>
  .guided-tour {
    width: min(830px, calc(100% - 32px)); max-height: calc(100% - 32px); margin: auto; padding: 0;
    border-radius: 18px; background: var(--surface); box-shadow: 0 28px 100px #0007, 0 2px 12px #0004;
  }
  .guided-tour::backdrop { background: color-mix(in srgb, var(--popup-scrim) 75%, #10151465); }
  .tour-layout {
    --tour-inset: clamp(20px, 3.7vw, 37px);
    display: grid; min-height: 440px;
    grid-template: 'cover header' auto 'cover story' 1fr 'cover footer' auto / minmax(0, 39%) minmax(0, 1fr);
  }
  .tour-header, .tour-story, .tour-footer { padding-inline: var(--tour-inset); }
  .tour-header { grid-area: header; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-block: 19px; }
  .tour-eyebrow { color: var(--muted); font-weight: 700; font-size: .74rem; letter-spacing: .13em; text-transform: uppercase; }
  .tour-duration { font-weight: 500; letter-spacing: .08em; white-space: nowrap; }
  .tour-quiet {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    min-height: 34px; padding: 4px 8px; border-radius: 6px; font-size: .88rem; color: var(--muted);
  }
  .tour-quiet:hover { color: var(--text); background: var(--highlight); }
  .tour-skip { margin-inline-end: -8px; }
  .tour-cover {
    grid-area: cover; display: grid; grid-template-rows: auto 1fr auto; gap: 14px; padding: 23px;
    min-width: 0; overflow: hidden; border-inline-end: 1px solid #89bd9d40; color: #dcf0dd;
    background:
      radial-gradient(ellipse at 50% 45%, #2b4e3e 0%, transparent 71%),
      radial-gradient(circle, #b6e5c222 1px, transparent 1.3px) 0 0 / 16px 16px,
      linear-gradient(145deg, #1b352a, #11241f 85%);
  }
  .cover-brand { display: flex; align-items: center; gap: 9px; font-size: 1rem; font-weight: 700; letter-spacing: .02em; }
  .cover-mark { display: grid; place-items: center; width: 30px; height: 30px; border: 1px solid #a8d8b45c; border-radius: 8px; color: #c0e5c5; }
  .cover-edition { margin-inline-start: auto; color: #c0daca; font: .65rem var(--mono); letter-spacing: .1em; white-space: nowrap; }
  .cover-art { align-self: center; display: grid; place-items: center; }
  .cover-art :global(svg) { display: block; width: 100%; max-width: 304px; }
  .cover-caption { display: grid; gap: 6px; padding-block-start: 13px; border-top: 1px solid #a8d8b44f; font: 1.1rem Georgia, serif; }
  .tour-story { grid-area: story; align-self: center; padding-block: 13px 24px; min-width: 0; }
  .tour-chapter { display: flex; align-items: center; gap: 8px; color: var(--accent); margin: 0 0 11px; }
  .tour-chapter span { width: 14px; height: 1px; background: currentColor; opacity: .6; }
  .tour-story h2 {
    max-width: 13ch; margin: 0 0 12px; color: var(--text); outline: none;
    font: 500 clamp(2rem, 4.7vw, 3.15rem)/1.02 Georgia, serif; letter-spacing: -.045em;
  }
  .tour-story p:not(.tour-chapter) { margin: 0; color: var(--muted); line-height: 1.55; }
  .tour-story strong { color: var(--text); font-weight: 650; }
  .tour-story code { padding: .1em .3em; border-radius: 4px; background: var(--highlight); color: var(--text); font: .88em var(--mono); }
  .tour-tip {
    display: flex; align-items: flex-start; gap: 11px; margin-block-start: 19px; padding: 11px 12px;
    background: var(--panel); border: 1px solid var(--line); border-radius: 9px; font-size: .88rem;
  }
  .tip-icon { display: grid; place-items: center; flex: none; width: 31px; height: 31px; border-radius: 7px; background: var(--highlight); color: var(--accent); }
  .tour-story .tour-tip p { margin-block-start: 2px; }
  .tour-footer {
    grid-area: footer; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
    border-top: 1px solid var(--line); padding-block: 15px;
  }
  .tour-progress { display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: .74rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .progress-marks { display: flex; align-items: center; gap: 3px; }
  .progress-marks i { width: 9px; height: 4px; border-radius: 3px; background: var(--line); }
  .progress-marks .visited { background: var(--accent); opacity: .5; }
  .progress-marks .current { width: 18px; opacity: 1; }
  .tour-status { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .tour-actions { display: flex; gap: 6px; margin-inline-start: auto; }
  .tour-next { min-height: 38px; padding-inline: 12px; white-space: nowrap; }

  @media (max-width: 650px) {
    .guided-tour { width: min(440px, calc(100% - 20px)); max-height: calc(100% - 20px); }
    .tour-layout { grid-template: 'header' 'cover' 'story' 'footer' / minmax(0, 1fr); min-height: 0; }
    .tour-header { padding-block: 7px; }
    .tour-cover { grid-template: 'brand art' 1fr 'caption art' 1fr / minmax(0, 1fr) minmax(0, 1.1fr); gap: 8px; padding: 8px var(--tour-inset); border-inline-end: 0; }
    .cover-brand { grid-area: brand; align-self: end; }
    .cover-edition { display: none; }
    .cover-art { grid-area: art; }
    .cover-art :global(svg) { max-height: 123px; }
    .cover-caption { grid-area: caption; align-self: start; margin-block-start: 3px; padding-block-start: 8px; }
    .tour-story { padding-block: 20px; }
    .tour-story h2 { max-width: none; }
    .tour-footer { padding-block: 11px; }
  }
  @media (prefers-reduced-motion: no-preference) {
    :global(:root:not([data-no-animations])) .cover-art { animation: art-reveal 180ms ease-out; }
    @keyframes art-reveal { from { opacity: .45; transform: translateY(3px); } to { opacity: 1; transform: none; } }
  }
</style>
