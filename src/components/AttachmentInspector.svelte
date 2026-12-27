<script lang="ts">
  import Paperclip from '@lucide/svelte/icons/paperclip';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import type { AttachmentReport } from '../lib/attachment-inspector';
  import { attachmentCheckIntervals } from '../lib/vault-organization';
  import type { AttachmentCheckInterval } from '../lib/vault-organization';
  import { t } from '../lib/i18n.svelte';

  let { project, report, interval, scanning, busy, oninterval, oncheck, onopen, ongallery, onlargest, onconsolidate }: {
    project: string;
    report?: AttachmentReport;
    interval: AttachmentCheckInterval;
    scanning: boolean;
    busy: boolean;
    oninterval: (minutes: AttachmentCheckInterval) => void;
    oncheck: () => void;
    onopen: (path: string) => void;
    ongallery?: () => void;
    onlargest?: () => void;
    onconsolidate: (keep: string) => void;
  } = $props();

  const categories = { broken: t('Broken embeds'), duplicates: t('Duplicate attachment groups'), unused: t('Potentially unused files') };
  const empty = { broken: t('No broken embeds.'), duplicates: t('No identical attachments.'), unused: t('No unlinked attachments.') };
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const count = new Intl.NumberFormat();
  const bytes = new Intl.NumberFormat(undefined, { style: 'unit', unit: 'byte' });
  const pageSize = 50;
  let category = $state<keyof typeof categories>('broken');
  let limit = $state(pageSize);
</script>

<div class="modal-form inspector">
  <p class="muted">{t('Check attachments in {project} and how they’re linked from notes.', { project })}</p>
  <div class="controls">
    <label>{t('Scan schedule')}
      <select value={interval} disabled={busy} onchange={(event) => {
        const minutes = attachmentCheckIntervals.find((value) => String(value) === event.currentTarget.value);
        if (minutes !== undefined) oninterval(minutes);
      }}>
        {#each attachmentCheckIntervals as minutes (minutes)}
          <option value={minutes}>{minutes === 0 ? t('Manual only') : minutes === 60 ? t('Every hour') : t('Every {count} minutes', { count: minutes })}</option>
        {/each}
      </select>
    </label>
    <button class="primary" disabled={busy || scanning} onclick={oncheck}><RefreshCw size={15} /> {t('Check now')}</button>
    {#if ongallery}
      <button class="secondary" disabled={busy} onclick={ongallery}>{t('Attachment Gallery')}</button>
    {/if}
    {#if onlargest}
      <button class="secondary" disabled={busy} onclick={onlargest}>{t('Largest Attachments')}</button>
    {/if}
  </div>
  <p class="muted" role="status">
    {#if scanning}{t('Checking attachments…')}
    {:else if report}{t('Last checked {date} · {notes} notes · {attachments} attachments', { date: date.format(report.checkedAt), notes: count.format(report.notes), attachments: count.format(report.attachments) })}
    {:else}{t('No scan results yet.')}
    {/if}
  </p>

  {#if report}
    {@const skipped = report.skipped}
    {#if skipped.folders || skipped.notes || skipped.attachments}
      <p class="incomplete">{t('Partial results: could not check {items}.', { items: [
        skipped.folders && t('{count} folders', { count: skipped.folders }),
        skipped.notes && t('{count} notes', { count: skipped.notes }),
        skipped.attachments && t('{count} attachments', { count: skipped.attachments }),
      ].filter(Boolean).join(', ') })}</p>
    {/if}
    <div class="filters" role="group" aria-label={t('Attachment findings')}>
      {#each ['broken', 'duplicates', 'unused'] as key (key)}
        {@const id = key as keyof typeof categories}
        <button class="secondary" aria-pressed={id === category} onclick={() => { category = id; limit = pageSize; }}>
          {categories[id]}
          {#if id !== 'duplicates' || report.duplicatesChecked}<span class="badge">{count.format(report[id].length)}</span>{/if}
        </button>
      {/each}
    </div>
    {#if category === 'unused'}<p class="muted">{t('No scanned notes link to these files. They may be used elsewhere.')}</p>{/if}
    {#if category === 'duplicates' && !report.duplicatesChecked}
      <p class="muted">{t('Checking for identical attachments requires a local project folder.')}</p>
    {:else if !report[category].length}
      <p class="muted">{empty[category]}</p>
    {:else if category === 'broken'}
      <ul aria-label={categories.broken}>
        {#each report.broken.slice(0, limit) as item (item)}
          <li>
            <button class="backlink" disabled={busy} onclick={() => onopen(item.path)}>
              <span><strong>{item.target}</strong><small>{item.path} · {item.reason}{item.count > 1 ? ` · ${t('{count} occurrences', { count: item.count })}` : ''}</small></span>
            </button>
          </li>
        {/each}
      </ul>
    {:else if category === 'duplicates'}
      <ul aria-label={categories.duplicates}>
        {#each report.duplicates.slice(0, limit) as group (group.paths[0])}
          <li class="duplicate-group">
            <p>{t('{count} identical files · {size} each', { count: count.format(group.paths.length), size: bytes.format(group.size) })}</p>
            <ul>{#each group.paths as path (path)}<li>{@render file(path)}</li>{/each}</ul>
            {#if group.keep}
              {@const keep = group.keep}
              <button class="secondary" disabled={busy} onclick={() => onconsolidate(keep)}>{t('Review consolidation')}</button>
            {/if}
          </li>
        {/each}
      </ul>
    {:else}
      <ul aria-label={categories.unused}>
        {#each report.unused.slice(0, limit) as path (path)}<li>{@render file(path)}</li>{/each}
      </ul>
    {/if}
    {#if limit < report[category].length}
      <button class="secondary" onclick={() => { limit += pageSize; }}>{t('Show more')}</button>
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
