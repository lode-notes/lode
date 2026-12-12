<script lang="ts">
  import type { NoteFootnote } from '../lib/markdown';

  let { footnotes, disabled, onjump }: {
    footnotes: NoteFootnote[];
    disabled: boolean;
    onjump: (range: { from: number; to: number }) => void;
  } = $props();
</script>

{#if footnotes.length}
  <ul class="bookmark-list" aria-label="Note footnotes">
    {#each footnotes as footnote, index (footnote.id)}
      {@const title = footnote.label ? `[^${footnote.label}]` : `Inline footnote ${index + 1}`}
      <li>
        <strong>{title}</strong>
        {#if footnote.text !== undefined}<p>{footnote.text}</p>
        {:else}<p class="muted">Missing definition</p>{/if}
        <div class="footnote-actions">
          {#if footnote.definition}
            {@const definition = footnote.definition}
            <button class="secondary" {disabled} onclick={() => onjump(definition)} aria-label={`Jump to definition of ${title}`}>Definition</button>
          {/if}
          {#each footnote.references as reference, number (reference.from)}
            <button class="secondary" {disabled} onclick={() => onjump(reference)} aria-label={`Jump to reference ${number + 1} for ${title}`}>
              {footnote.references.length === 1 ? 'Reference' : `Reference ${number + 1}`}
            </button>
          {:else}<small class="muted">No references</small>{/each}
        </div>
      </li>
    {/each}
  </ul>
{:else}
  <p class="panel-empty">No footnotes.</p>
{/if}

<style>
  li { padding: 8px; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
  p { margin: 4px 0 8px; white-space: pre-wrap; }
  .footnote-actions { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
</style>
