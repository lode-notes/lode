<script lang="ts">
  import type { InboxDraft } from './model';
  import type { InboxItem, InboxSession } from './session.svelte';

  let { session, item, oncommit }: { session: InboxSession; item: InboxItem; oncommit: () => void } = $props();
  const metadataFields = [
    { key: 'title', label: 'Document title' }, { key: 'author', label: 'Author' },
    { key: 'subject', label: 'Subject or description' }, { key: 'keywords', label: 'Keywords' },
    { key: 'created', label: 'Original date' },
  ];
  function change(patch: Partial<InboxDraft>) { session.review(item, patch); }
</script>

{#if item.draft}
  {@const draft = item.draft}
  <form class="inbox-review" onsubmit={(event) => { event.preventDefault(); oncommit(); }}>
    <div class="destination">
      <label>Note name <input value={draft.title} maxlength="160" required disabled={session.busy} oninput={(event) => change({ title: event.currentTarget.value })} /></label>
      <label>Destination folder <input value={draft.destination} placeholder="Project root" disabled={session.busy}
        oninput={(event) => change({ destination: event.currentTarget.value })} /></label>
    </div>
    {#each draft.notices as notice}<p class="muted notice">{notice}</p>{/each}
    <label>Review Markdown <textarea rows="12" maxlength={12 * 1024 * 1024} value={draft.markdown} spellcheck="false" disabled={session.busy}
      oninput={(event) => change({ markdown: event.currentTarget.value })}></textarea></label>
    <details>
      <summary>Extracted metadata</summary>
      <div class="destination">
        {#each metadataFields as field (field.key)}
          <label>{field.label} <input value={String(draft.metadata[field.key] ?? '')} maxlength="1200" disabled={session.busy}
            oninput={(event) => change({ metadata: { ...draft.metadata, [field.key]: event.currentTarget.value } })} /></label>
        {/each}
      </div>
      <dl>
        {#each Object.entries(draft.metadata).filter(([key]) => !metadataFields.some((field) => field.key === key)) as [key, value] (key)}
          <div><dt>{key.replace(/[A-Z]/gu, (letter) => ' ' + letter.toLowerCase())}</dt><dd>{value}</dd></div>
        {/each}
      </dl>
    </details>
    <div class="review-actions">
      <label><input type="checkbox" checked={draft.includeMetadata} disabled={session.busy}
        onchange={(event) => change({ includeMetadata: event.currentTarget.checked })} /> Save metadata</label>
      <label><input type="checkbox" checked={draft.linkOriginal} disabled={session.busy}
        onchange={(event) => change({ linkOriginal: event.currentTarget.checked })} /> Link original</label>
      <button class="primary" type="submit" disabled={session.busy || Boolean(session.activePath)}>{session.busy ? 'Saving…' : 'Import as note'}</button>
    </div>
  </form>
{/if}

<style>
  .inbox-review { display: grid; gap: 8px; }
  .destination { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(170px, 100%), 1fr)); gap: 6px; }
  label { display: grid; gap: 3px; min-width: 0; }
  input, textarea { min-width: 0; }
  textarea { width: 100%; resize: vertical; font-family: var(--lode-mono-font, monospace); }
  .notice, dl { margin: 0; font-size: .82em; }
  dl div { display: flex; flex-wrap: wrap; gap: 6px; overflow-wrap: anywhere; }
  dt { color: var(--muted); text-transform: capitalize; }
  dd { margin: 0; }
  .review-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .review-actions label { display: flex; align-items: center; }
</style>
