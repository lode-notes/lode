<script lang="ts">
  import { onMount } from 'svelte';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import X from '@lucide/svelte/icons/x';
  import type { ExportSource } from '../lib/document-export';
  import { renderMarkdownSlides } from '../lib/markdown';
  import { emptyMarkdownSerializers, emptyMarkdownSyntax, withMarkdownSerializers, withMarkdownSyntax } from '../lib/plugin-markdown';
  import { externalUrl } from '../lib/paths';
  import type { VaultLink } from '../lib/paths';
  import { enterTemporaryFullscreen } from '../lib/temporary-fullscreen';
  import { t } from '../lib/i18n.svelte';
  import Preview from './Preview.svelte';

  let { source, desktop, onclose, onnavigate, onerror }: {
    source: ExportSource;
    desktop: boolean;
    onclose: () => void;
    onnavigate: (link: VaultLink) => Promise<void>;
    onerror: (error: unknown) => void;
  } = $props();

  const slides = $derived(withMarkdownSyntax(source.pluginSyntax ?? emptyMarkdownSyntax,
    () => withMarkdownSerializers(source.pluginSerializers ?? emptyMarkdownSerializers,
      () => renderMarkdownSlides(source.markdown, source.listPattern))));
  let index = $state(0);
  let closing = $state(false);
  let windowed = $state(false);
  let dialog: HTMLDialogElement;
  let frame: HTMLDivElement;
  let stage: HTMLDivElement;
  let exitButton: HTMLButtonElement;
  let fullscreen: ReturnType<typeof enterTemporaryFullscreen>;
  let restoration: Promise<void> | undefined;
  let enteredBrowserFullscreen = false;

  function restoreFullscreen() {
    return restoration ??= fullscreen.then((exit) => exit?.()).catch(onerror);
  }

  onMount(() => {
    dialog.showModal();
    exitButton.focus({ preventScroll: true });
    fullscreen = enterTemporaryFullscreen(frame, desktop ? getCurrentWindow() : undefined).catch(() => {
      windowed = true;
      return undefined;
    });
    return () => { void restoreFullscreen(); };
  });

  async function close() {
    if (closing) return;
    closing = true;
    await restoreFullscreen();
    dialog.close();
    onclose();
  }

  function fullscreenChanged() {
    if (desktop) return;
    if (document.fullscreenElement === frame) enteredBrowserFullscreen = true;
    else if (enteredBrowserFullscreen) void close();
  }

  function moveBy(offset: number) {
    const next = index + offset;
    if (closing || next < 0 || next >= slides.length) return;
    index = next;
    stage.scrollTop = 0;
  }

  function keys(event: KeyboardEvent) {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    switch (event.key) {
      case 'Escape': void close(); break;
      case 'ArrowLeft':
      case 'ArrowUp': moveBy(-1); break;
      case 'ArrowRight':
      case 'ArrowDown': moveBy(1); break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  async function navigate(link: VaultLink) {
    if (closing) return;
    if (link.wiki || !externalUrl(link.target)) await close();
    await onnavigate(link);
  }
</script>

<svelte:document onfullscreenchange={fullscreenChanged} />
<svelte:window onkeydown={keys} />

<dialog class="slide-presentation" aria-label={t('{title} presentation', { title: source.title })} bind:this={dialog}
  oncancel={(event) => { event.preventDefault(); void close(); }}>
  <div class="slide-frame" bind:this={frame}>
    <div class="slide-stage" bind:this={stage}>
      <Preview source={source.markdown} sanitizedMarkup={slides[index]} path={source.path} vault={source.vault} listPattern={source.listPattern}
        resolver={source.resolver} readNote={source.readNote} pluginSyntax={source.pluginSyntax} pluginSerializers={source.pluginSerializers} onnavigate={navigate} />
    </div>
    <footer class="slide-controls">
      <div class="slide-note">
        <span title={source.title}>{source.title}</span>
        {#if windowed}<small role="status">{t('Fullscreen unavailable')}</small>{/if}
      </div>
      <div class="slide-navigation" role="group" aria-label={t('Slide navigation')}>
        <button class="icon-button" aria-label={t('Previous slide')} title={t('Previous slide (←)')} disabled={index === 0 || closing} onclick={() => moveBy(-1)}><ChevronLeft size={20} /></button>
        <span role="status" aria-live="polite" aria-atomic="true">{t('Slide {current} of {total}', { current: index + 1, total: slides.length })}</span>
        <button class="icon-button" aria-label={t('Next slide')} title={t('Next slide (→)')} disabled={index === slides.length - 1 || closing} onclick={() => moveBy(1)}><ChevronRight size={20} /></button>
      </div>
      <button class="secondary slide-exit" aria-label={t('Exit presentation')} title={t('Exit presentation (Esc)')} disabled={closing} bind:this={exitButton} onclick={close}><X size={16} /> {t('Exit')}</button>
    </footer>
  </div>
</dialog>
