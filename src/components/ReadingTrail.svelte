<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import type { ComponentProps, Snippet } from 'svelte';
  import Preview from './Preview.svelte';
  import { t } from '../lib/i18n.svelte';
  import { noteFragment } from '../lib/markdown';
  import type { HeadingJump } from '../lib/outline';
  import { isMarkdown, linkFragment, noteTitle } from '../lib/paths';
  import type { VaultLink } from '../lib/paths';

  type Navigate = (link: VaultLink) => void;
  type Panel = { path: string; source: string; fragment: string; heading?: HeadingJump };

  let { options, rtl, disabled, onnavigate, onopen, onerror, children }: {
    options: Omit<ComponentProps<typeof Preview>, 'onnavigate'>;
    rtl: boolean;
    disabled: boolean;
    onnavigate: Navigate;
    onopen: (path: string, fragment: string) => void;
    onerror: (message: string) => void;
    children: Snippet<[Navigate]>;
  } = $props();

  let strip: HTMLDivElement;
  let panels = $state.raw<Panel[]>([]);
  let request = 0;
  onDestroy(() => { request++; });

  function reveal(index: number) {
    const panel = strip.children[index + 1];
    panel?.querySelector<HTMLElement>(':scope > .reading-pane')?.focus({ preventScroll: true });
    panel?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function jump(source: string, fragment: string) {
    if (!fragment) return;
    const heading = noteFragment(source, fragment);
    if (heading) return heading;
    if (!fragment.startsWith('^')) return { text: fragment, from: 0 };
    onerror(t('Block not found: {id}', { id: fragment.slice(1) }));
  }

  async function follow(link: VaultLink, index: number) {
    if (disabled) return;
    const pending = ++request;
    const origin = panels[index]?.path ?? options.path;
    const from = link.from ?? origin;
    const path = options.resolver.resolve(from, link);
    const fragment = linkFragment(link.target);
    if (!path || !isMarkdown(path) || (path === origin && index === -1)) {
      return onnavigate({ ...link, from });
    }
    if (path === origin) {
      panels = panels.map((panel, position) => position === index
        ? { ...panel, heading: jump(panel.source, fragment) } : panel);
      if (!fragment) strip.children[index + 1]?.querySelector('.reading-pane')?.scrollTo({ top: 0 });
      return;
    }

    const next = panels[index + 1];
    if (next?.path === path && next.fragment === fragment) {
      reveal(index + 1);
      return;
    }
    let source: string | undefined;
    try { source = await options.readNote?.(path); } catch { /* Report the failed read below. */ }
    if (pending !== request || disabled) return;
    if (source === undefined) {
      onerror(t('Could not open linked note: {path}', { path }));
      return;
    }
    panels = [...panels.slice(0, index + 1), { path, source, fragment, heading: jump(source, fragment) }];
    await tick();
    if (pending === request) reveal(index + 1);
  }
</script>

<div class="trail" role="group" aria-label={t('Sliding note panels')} dir="ltr" bind:this={strip}>
  <section class="panel" dir={rtl ? 'rtl' : 'ltr'} aria-label={noteTitle(options.path)}>
    {@render children((link) => follow(link, -1))}
  </section>
  {#each panels as panel, index (JSON.stringify([index, panel.path, panel.fragment]))}
    {@const title = noteTitle(panel.path)}
    <section class="panel" dir={rtl ? 'rtl' : 'ltr'} aria-label={title}>
      <div class="panel-actions">
        <button class="secondary" type="button" onclick={() => reveal(index - 1)}>{t('Previous panel')}</button>
        <button class="secondary" type="button" {disabled} onclick={() => onopen(panel.path, panel.fragment)}>{t('Open in tab')}</button>
      </div>
      <Preview {...options} path={panel.path} source={panel.source} {title} heading={panel.heading}
        saveBlockEmbed={undefined} onnavigate={(link) => follow(link, index)} />
    </section>
  {/each}
</div>

<style>
  .trail {
    display: flex;
    flex: 1;
    min-width: 0;
    overflow-x: auto;
    overscroll-behavior-inline: contain;
  }
  @media (prefers-reduced-motion: no-preference) {
    :global([data-smooth-scrolling]) .trail { scroll-behavior: smooth; }
  }
  .panel {
    display: flex;
    flex: 0 0 min(100%, max(18rem, 64%));
    flex-direction: column;
    min-width: 0;
  }
  .panel:only-child { flex-basis: 100%; }
  .panel + .panel { border-left: 1px solid var(--line); }
  .panel-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 6px;
    border-bottom: 1px solid var(--line);
  }
</style>
