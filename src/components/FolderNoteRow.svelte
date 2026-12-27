<script lang="ts">
  import { language, t } from '../lib/i18n.svelte';
  import { hoverPreviewSourceLimit, noteHoverExcerpt } from '../lib/markdown';
  import { noteTitle } from '../lib/paths';
  import type { VaultEntry } from '../lib/vault';
  import type { Workspace } from '../lib/workspace.svelte';

  let { entry, model, visible, active, disabled, onopen }: {
    entry: VaultEntry;
    model: Workspace;
    visible: boolean;
    active: boolean;
    disabled: boolean;
    onopen: (entry: VaultEntry) => void;
  } = $props();

  let preview = $state.raw<{ excerpt: string; modifiedAt?: number }>();
  let loaded: { source?: string; savedAt?: number; stamp: ReturnType<Workspace['folderPreviewStamp']> } | undefined;
  const modified = $derived(preview?.modifiedAt ? new Date(preview.modifiedAt) : undefined);

  $effect(() => {
    if (!visible) return;
    const { path, modifiedAt } = entry;
    const source = model.folderPreviewSource(path);
    const savedAt = model.documents.get(path)?.lastSavedAt ?? modifiedAt;
    const stamp = savedAt ? undefined : model.folderPreviewStamp(path);
    if (loaded && loaded.source === source && loaded.savedAt === savedAt && loaded.stamp === stamp) return;
    const vault = model.vault;
    const request = new AbortController();
    const text = source ?? vault?.readNoteWithin(path, hoverPreviewSourceLimit, request.signal).catch(() => undefined);
    void Promise.all([text, stamp]).then(([markdown, metadata]) => {
      if (request.signal.aborted) return;
      const excerpt = markdown ? noteHoverExcerpt(markdown)?.text ?? '' : '';
      loaded = { source, savedAt, stamp };
      preview = { excerpt, modifiedAt: savedAt ?? metadata?.modifiedAt };
    });
    return () => request.abort();
  });
</script>

<button type="button" class="preview-row" aria-current={active ? 'page' : undefined} {disabled} onclick={() => onopen(entry)}>
  <strong title={entry.path}>{noteTitle(entry.path)}</strong>
  <span class="excerpt">{preview ? preview.excerpt || t('No text preview') : ''}</span>
  <small>{#if modified}<time datetime={modified.toISOString()} title={t('Last modified')}>{modified.toLocaleDateString(language.current)}</time>{/if}</small>
</button>

<style>
  .preview-row { display: grid; grid-template-columns: minmax(0, 1fr); gap: 3px; width: 100%; padding: 8px; border-block-end: 1px solid var(--line); text-align: start; }
  .preview-row:is(:hover, [aria-current='page']) { background: var(--highlight); }
  .preview-row:focus-visible { outline-offset: -2px; }
  strong { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: .9rem; }
  .excerpt { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; block-size: 2.7em; line-height: 1.35; font-size: .82rem; }
  small { min-block-size: 1.2em; color: var(--muted); font-size: .74rem; }
</style>
