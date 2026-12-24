<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { onMount, tick } from 'svelte';
  import type { Snippet } from 'svelte';
  import { clamp } from '../lib/layout';
  import SettingsBackButton from './SettingsBackButton.svelte';

  let { platform, capturePath, paletteShortcut, fromSettings, onclose, opensync }: {
    platform: 'desktop' | 'mobile' | 'browser';
    capturePath: string;
    paletteShortcut?: string;
    fromSettings: boolean;
    onclose: () => void;
    opensync?: () => void;
  } = $props();

  type Side = 'left' | 'right' | 'top' | 'bottom';
  type TourStep = {
    title: string;
    description: Snippet;
    targets: string[];
    spotlightHeight?: number;
    preferredSides?: Side[];
  };

  const steps: TourStep[] = $derived([
    { title: t('Open a project'), description: openProject, targets: ['[data-tour="open-project"]'] },
    { title: t('Find your notes'), description: findNotes, targets: ['#toggle-project-sidebar[aria-pressed="false"]', '#tab-files'] },
    {
      title: t('Write in Markdown'),
      description: writeMarkdown,
      targets: ['[data-lode-part="note-pane"][data-active] .editor-pane'],
      spotlightHeight: 130,
      preferredSides: ['bottom', 'right', 'left', 'top'],
    },
    { title: t('Rearrange headings'), description: rearrangeHeadings, targets: ['#dock-details.revealed #tab-outline', '#toggle-note-sidebar'] },
    { title: t('Link your notes'), description: linkNotes, targets: ['#dock-details.revealed #tab-backlinks', '#toggle-note-sidebar'] },
    { title: t('Save your workspace'), description: saveWorkspace, targets: ['[data-tour="workspaces"]'] },
    { title: t('Quick Capture'), description: quickCapture, targets: ['[data-tour="quick-capture"]'] },
    { title: t('Find notes and commands'), description: findCommands, targets: ['[data-tour="commands"]'] },
    { title: t('Settings'), description: openSettings, targets: ['[data-tour="settings"]'] },
    { title: t('Lode Sync'), description: sync, targets: ['[data-tour="sync"]'] },
  ]);

  const defaultSides: Side[] = ['right', 'left', 'bottom', 'top'];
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
    const { targets, spotlightHeight = Infinity, preferredSides = defaultSides } = step;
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
        const bottom = Math.min(height, rect.bottom + 3, y + spotlightHeight);
        if (right > x && bottom > y) {
          spotlight = new DOMRect(x, y, right - x, bottom - y);
          const centerX = (x + right) / 2;
          const centerY = (y + bottom) / 2;
          const room = { left: x, right: width - right, top: y, bottom: height - bottom };
          side = preferredSides.find((edge) => room[edge] >= margin + gap + (edge === 'left' || edge === 'right' ? cardWidth : cardHeight));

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

{#snippet openProject()}
  {#if platform === 'mobile'}
    {t("A project holds your Markdown notes and attachments. Open one on this device, create a new one, or import a ZIP.")}
  {:else if platform === 'desktop'}
    {t("A project is a folder of Markdown notes and attachments. Choose")} <strong>{t("Open folder…")}</strong> {t("to use an existing folder or start with an empty one.")}
  {:else}
    {t("You’re in the sample project. In Lode Desktop,")} <strong>{t("Open project")}</strong> {t("lets you choose a folder of Markdown notes and attachments.")}
  {/if}
{/snippet}

{#snippet findNotes()}
  {t('Open the project sidebar and choose a note from')} <strong>{t('Files')}</strong>.
{/snippet}

{#snippet writeMarkdown()}
  {t('Try {heading}, {bold}, or {list}.', { heading: '# ' + t('Heading'), bold: '**' + t('Bold') + '**', list: '- ' + t('List item') })}
  {t('Live Preview formats as you type. Lode saves automatically.')}
{/snippet}

{#snippet rearrangeHeadings()}
  {t('Open')} <strong>{t('Outline')}</strong> {t('in the note sidebar. Drag a heading by its level label, such as')} <strong>{t("H2")}</strong>{t(",\n  and drop it above or below a sibling heading to move the whole section.")}
{/snippet}

{#snippet linkNotes()}
  {t('Type')} <code>[[</code> {t('and pick a note.')} <strong>{t('Backlinks')}</strong> {t('shows which notes link here.')}
{/snippet}

{#snippet saveWorkspace()}
  {t('Use')} <strong>{t('Workspaces')}</strong> {t('to save your open tabs, note views, and sidebars. Restore them when you want to pick up where you left off.')}
{/snippet}

{#snippet quickCapture()}
  {t("Quick Capture")} {#if platform === 'browser'}{t("in the installed app")} {/if}{t("adds a timestamped entry to")} <code>{capturePath}</code>{t(". Jot something down and get back to your note.")}
{/snippet}

{#snippet findCommands()}
  {t("Use the command palette to open notes or run commands.")}{#if paletteShortcut} {t("Press")} <kbd>{paletteShortcut}</kbd> {t("to open it.")}{/if}
{/snippet}

{#snippet openSettings()}
  {t("Change editor preferences, switch themes, or set your own keyboard shortcuts.")}
{/snippet}

{#snippet sync()}
  {t("Sync across devices and save encrypted backups to the cloud.")}
{/snippet}

<dialog class="guided-tour" aria-label={t('Lode guided tour')} aria-describedby="tour-description" bind:this={dialog}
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
        <span class="tour-progress">{t('Quick start')} · {index + 1}/{steps.length}</span>
        {#if fromSettings}
          <SettingsBackButton onclick={() => dismiss()} />
        {:else}
          <button class="tour-quiet" type="button" onclick={() => dismiss()}>{t('Skip tour')}</button>
        {/if}
      </header>
      <h2 tabindex="-1" bind:this={heading}>{step.title}</h2>
      <p id="tour-description">{@render step.description()}</p>
      <footer>
        {#if index > 0}<button class="tour-quiet" type="button" onclick={() => goTo(index - 1)}>{t('Back')}</button>{/if}
        <div class="tour-actions">
          <button class={last && opensync ? 'secondary' : 'primary'} type="button"
            onclick={() => last ? dismiss() : goTo(index + 1)}>{last ? t('Done') : t('Next')}</button>
          {#if last && opensync}
            <button class="primary" type="button" onclick={() => dismiss(opensync)}>{t('Open Sync')}</button>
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
