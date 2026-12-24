<script lang="ts">
  import { tick } from 'svelte';
  import { contextLink } from '../lib/context-menu';
  import { hoverPreviewSourceLimit, noteHoverExcerpt } from '../lib/markdown';
  import { externalUrl, isMarkdown, linkFragment, noteTitle } from '../lib/paths';
  import type { VaultLink } from '../lib/paths';
  import type { Workspace } from '../lib/workspace.svelte';
  import { t } from '../lib/i18n.svelte';

  let { root, model }: { root: HTMLElement; model: Workspace } = $props();

  const hoverDelay = 400;
  const leaveDelay = 150;
  const margin = 8;
  let request: { anchor: HTMLElement; controller: AbortController; timer: ReturnType<typeof setTimeout> } | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let info = $state.raw<{ title: string; heading?: string; text: string }>();
  let position = $state.raw<{ left: number; top: number }>();
  let popup = $state<HTMLDivElement>();

  function dismiss() {
    clearTimeout(hideTimer);
    if (request) {
      clearTimeout(request.timer);
      request.controller.abort();
      request = undefined;
    }
    info = undefined;
    position = undefined;
  }

  async function show(anchor: HTMLElement, from: string, link: VaultLink, signal: AbortSignal) {
    if (signal.aborted || !anchor.isConnected) return;
    const vault = model.vault;
    const path = model.resolver.resolve(from, link);
    if (!path || !isMarkdown(path)) return;

    let source: string | undefined;
    try {
      source = model.documents.get(path)?.draft ?? (vault
        ? await vault.readNoteWithin(path, hoverPreviewSourceLimit, signal) : await model.previewNote(path, null));
    } catch { /* Unreadable notes have no preview text. */ }
    if (signal.aborted || !anchor.isConnected || vault !== model.vault) return;

    const fragment = linkFragment(link.target);
    const excerpt = source === undefined ? undefined : noteHoverExcerpt(source, fragment);
    info = { title: noteTitle(path), heading: excerpt?.heading,
      text: excerpt?.text || (excerpt ? t('No text to preview.') : t('Preview unavailable.')) };
    await tick();
    if (signal.aborted || !popup || !anchor.isConnected) return;

    const anchorRect = anchor.getBoundingClientRect();
    const { width, height } = popup.getBoundingClientRect();
    const right = anchorRect.right + 5;
    const left = anchorRect.left - width - 5;
    const side = right + width <= window.innerWidth - margin ? right : left >= margin ? left : undefined;
    const below = anchorRect.bottom + 5;
    const above = anchorRect.top - height - 5;
    const top = side !== undefined ? anchorRect.top : below + height <= window.innerHeight - margin || above < margin ? below : above;
    position = { left: side ?? Math.max(margin, Math.min(anchorRect.left, window.innerWidth - width - margin)),
      top: Math.max(margin, Math.min(top, window.innerHeight - height - margin)) };
  }

  function pointerOver(event: PointerEvent) {
    if (event.pointerType === 'touch' || event.buttons || !(event.target instanceof Element)) return;
    const anchor = event.target.closest<HTMLElement>('[data-target][data-kind="link"], [data-target][data-kind="wiki"]');
    if (!anchor) return;
    if (anchor === request?.anchor) { clearTimeout(hideTimer); return; }
    const from = anchor.closest<HTMLElement>('[data-note-path]')?.dataset.notePath;
    const link = contextLink(anchor);
    if (!from || !link || (!link.wiki && externalUrl(link.target))) return;
    dismiss();
    const controller = new AbortController();
    const timer = setTimeout(() => { void show(anchor, link.from ?? from, link, controller.signal); }, hoverDelay);
    request = { anchor, controller, timer };
  }

  function pointerOut(event: PointerEvent) {
    if (!request || !(event.target instanceof Node) || !request.anchor.contains(event.target)) return;
    const next = event.relatedTarget;
    if (next instanceof Node && (request.anchor.contains(next) || popup?.contains(next))) return;
    if (!position) dismiss();
    else hideTimer = setTimeout(dismiss, leaveDelay);
  }

  function leavePopup(event: PointerEvent) {
    if (event.relatedTarget instanceof Node && request?.anchor.contains(event.relatedTarget)) return;
    dismiss();
  }

  function scrolled(event: Event) {
    if (event.target !== popup) dismiss();
  }

  function escapePreview(event: KeyboardEvent) {
    if (event.key === 'Escape') dismiss();
  }

  $effect(() => {
    const area = root;
    area.addEventListener('pointerover', pointerOver);
    area.addEventListener('pointerout', pointerOut);
    area.addEventListener('pointerdown', dismiss);
    window.addEventListener('scroll', scrolled, { capture: true, passive: true });
    window.addEventListener('resize', dismiss);
    window.addEventListener('blur', dismiss);
    window.addEventListener('keydown', escapePreview);
    return () => {
      area.removeEventListener('pointerover', pointerOver);
      area.removeEventListener('pointerout', pointerOut);
      area.removeEventListener('pointerdown', dismiss);
      window.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('blur', dismiss);
      window.removeEventListener('keydown', escapePreview);
      dismiss();
    };
  });
</script>

{#if info}
  <div class="link-hover-preview" role="tooltip" bind:this={popup} style:left={`${position?.left ?? 0}px`}
    style:top={`${position?.top ?? 0}px`} style:visibility={position ? 'visible' : 'hidden'}
    onpointerenter={() => clearTimeout(hideTimer)} onpointerleave={leavePopup}>
    <strong title={info.title}>{info.title}</strong>
    {#if info.heading}<small title={info.heading}>{info.heading}</small>{/if}
    <p>{info.text}</p>
  </div>
{/if}
