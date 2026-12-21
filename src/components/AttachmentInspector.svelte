<script lang="ts">
  import Paperclip from '@lucide/svelte/icons/paperclip';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import type { AttachmentReport } from '../lib/attachment-inspector';
  import { attachmentCheckIntervals } from '../lib/vault-organization';
  import type { AttachmentCheckInterval } from '../lib/vault-organization';

  let { project, report, interval, scanning, busy, oninterval, oncheck, onopen }: {
    project: string;
    report?: AttachmentReport;
    interval: AttachmentCheckInterval;
    scanning: boolean;
    busy: boolean;
    oninterval: (minutes: AttachmentCheckInterval) => void;
    oncheck: () => void;
    onopen: (path: string) => void;
  } = $props();

  const categories = { broken: 'Broken embeds', duplicates: 'Duplicate image groups', unused: 'Potentially unused files' };
  const empty = { broken: 'No broken embeds.', duplicates: 'No identical images.', unused: 'No unlinked attachments.' };
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const count = new Intl.NumberFormat();
  const bytes = new Intl.NumberFormat(undefined, { style: 'unit', unit: 'byte' });
  const pageSize = 50;
  let category = $state<keyof typeof categories>('broken');
  let limit = $state(pageSize);
</script>

<div class="modal-form inspector">
  <p class="muted">Check attachments in <strong>{project}</strong> and how they’re linked from notes.</p>
  <div class="controls">
    <label>Scan schedule
      <select value={interval} disabled={busy} onchange={(event) => {
        const minutes = attachmentCheckIntervals.find((value) => String(value) === event.currentTarget.value);
        if (minutes !== undefined) oninterval(minutes);
      }}>
        {#each attachmentCheckIntervals as minutes (minutes)}
          <option value={minutes}>{minutes === 0 ? 'Manual only' : minutes === 60 ? 'Every hour' : `Every ${minutes} minute${minutes === 1 ? '' : 's'}`}</option>
        {/each}
      </select>
    </label>
    <button class="primary" disabled={busy || scanning} onclick={oncheck}><RefreshCw size={15} /> Check now</button>
  </div>
  <p class="muted" role="status">
    {#if scanning}Checking attachments…
    {:else if report}Last checked {date.format(report.checkedAt)} · {count.format(report.notes)} notes · {count.format(report.attachments)} attachments
    {:else}No scan results yet.
    {/if}
  </p>

  {#if report}
    {@const skipped = report.skipped}
    {#if skipped.folders || skipped.notes || skipped.images}
      <p class="incomplete">Partial results: could not check {[
        skipped.folders && `${skipped.folders} folder${skipped.folders === 1 ? '' : 's'}`,
        skipped.notes && `${skipped.notes} note${skipped.notes === 1 ? '' : 's'}`,
        skipped.images && `${skipped.images} image${skipped.images === 1 ? '' : 's'}`,
      ].filter(Boolean).join(', ')}.</p>
    {/if}
    <div class="filters" role="group" aria-label="Attachment findings">
      {#each ['broken', 'duplicates', 'unused'] as key (key)}
        {@const id = key as keyof typeof categories}
        <button class="secondary" aria-pressed={id === category} onclick={() => { category = id; limit = pageSize; }}>
          {categories[id]}
          {#if id !== 'duplicates' || report.duplicatesChecked}<span class="badge">{count.format(report[id].length)}</span>{/if}
        </button>
      {/each}
    </div>
    {#if category === 'unused'}<p class="muted">No scanned notes link to these files. They may be used elsewhere.</p>{/if}
    {#if category === 'duplicates' && !report.duplicatesChecked}
      <p class="muted">Checking for identical images requires a local project folder.</p>
    {:else if !report[category].length}
      <p class="muted">{empty[category]}</p>
    {:else if category === 'broken'}
      <ul aria-label={categories.broken}>
        {#each report.broken.slice(0, limit) as item (item)}
          <li>
            <button class="backlink" disabled={busy} onclick={() => onopen(item.path)}>
              <span><strong>{item.target}</strong><small>{item.path} · {item.reason}{item.count > 1 ? ` · ${item.count} occurrences` : ''}</small></span>
            </button>
          </li>
        {/each}
      </ul>
    {:else if category === 'duplicates'}
      <ul aria-label={categories.duplicates}>
        {#each report.duplicates.slice(0, limit) as group (group.paths[0])}
          <li class="duplicate-group">
            <p>{count.format(group.paths.length)} identical files · {bytes.format(group.size)} each</p>
            <ul>{#each group.paths as path (path)}<li>{@render file(path)}</li>{/each}</ul>
          </li>
        {/each}
      </ul>
    {:else}
      <ul aria-label={categories.unused}>
        {#each report.unused.slice(0, limit) as path (path)}<li>{@render file(path)}</li>{/each}
      </ul>
    {/if}
    {#if limit < report[category].length}
      <button class="secondary" onclick={() => { limit += pageSize; }}>Show more</button>
    {/if}
  {/if}
</div>

{#snippet file(path: string)}
  <button class="backlink file" disabled={busy} onclick={() => onopen(path)}><Paperclip size={15} /><span><strong>{path}</strong></span></button>
{/snippet}

<style>
  .inspector { min-width: 0; }
  .controls, .filters { display: flex; flex-wrap: wrap; gap: 8px; }
  .controls { align-items: end; }
  label { display: grid; gap: 4px; }
  .filters button[aria-pressed='true'] { border-color: var(--accent); background: var(--highlight); }
  .badge { font-variant-numeric: tabular-nums; }
  .incomplete { color: var(--warning); }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 5px; min-width: 0; }
  .backlink { min-height: 0; }
  .backlink :is(strong, small) { white-space: normal; overflow-wrap: anywhere; }
  .duplicate-group { display: grid; gap: 6px; padding: 8px; border: 1px solid var(--line); border-radius: 7px; }
</style>
