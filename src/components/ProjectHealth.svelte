<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { onMount } from 'svelte';
  import { repairTargetKey } from '../lib/vault-change-links';
  import { message } from '../lib/workspace.svelte';
  import type { Workspace } from '../lib/workspace.svelte';

  let { model, onopen, onrepair, onconsolidate, onarchive }: {
    model: Workspace;
    onopen: (path: string) => void;
    onrepair: (target: string) => void;
    onconsolidate: (keep: string) => void;
    onarchive: (path: string) => void;
  } = $props();

  const sections = { broken: t('Broken links'), duplicates: t('Duplicate attachments'), unused: t('Potentially unused attachments') };
  const empty = { broken: t('No broken links found.'), duplicates: t('No byte-identical attachments found.'), unused: t('No unreferenced attachments found.') };
  const pageSize = 30;
  let category = $state<keyof typeof sections>('broken');
  let limit = $state(pageSize);
  let report = $state.raw<Awaited<ReturnType<Workspace['checkProjectHealth']>>>();
  let loading = $state(false);
  let error = $state('');
  let task: AbortController | undefined;

  onMount(() => {
    void scan();
    return () => task?.abort();
  });

  async function scan() {
    if (loading || model.busy) return;
    const controller = task = new AbortController();
    loading = true;
    report = undefined;
    error = '';
    limit = pageSize;
    try {
      const result = await model.checkProjectHealth(controller.signal);
      if (!controller.signal.aborted) report = result;
    } catch (failure) {
      if (!controller.signal.aborted) error = message(failure);
    } finally { loading = false; }
  }
</script>

<div class="modal-form">
  <button class="secondary rescan" disabled={loading || model.busy} onclick={scan}>{t('Scan project')}</button>
  {#if loading}<p role="status">{t('Checking project links and attachments…')}</p>{/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if report}
    {#if report.missingLinks.length || report.unreadableAttachments.length}
      <details>
        <summary>{t('Partial results · {links} link sources or folders skipped · {attachments} attachments skipped', { links: report.missingLinks.length, attachments: report.unreadableAttachments.length })}</summary>
        <ul>
          {#each [...new Set([...report.missingLinks, ...report.unreadableAttachments])] as path (path)}<li>{path}</li>{/each}
        </ul>
      </details>
    {/if}
    <div class="recovery-actions" role="group" aria-label={t('Project health findings')}>
      {#each ['broken', 'duplicates', 'unused'] as key (key)}
        {@const id = key as keyof typeof sections}
        <button class="secondary" aria-pressed={category === id} onclick={() => { category = id; limit = pageSize; }}>
          {sections[id]}{#if id !== 'duplicates' || report.duplicatesChecked} · {report[id].length}{/if}
        </button>
      {/each}
    </div>
    {#if category === 'duplicates' && !report.duplicatesChecked}
      <p role="status">{t('Checking for identical attachments requires a local project folder.')}</p>
    {:else if !report[category].length}
      <p role="status">{empty[category]}</p>
    {:else if category === 'broken'}
      <ul class="findings" aria-label={sections.broken}>
        {#each report.broken.slice(0, limit) as link (repairTargetKey(link))}
          <li>
            <strong>{link.wiki ? `[[${link.target}]]` : link.target}</strong>
            <ul>{#each link.paths as path (path)}<li>{@render file(path)}</li>{/each}</ul>
            <button class="secondary" disabled={model.busy} onclick={() => onrepair(repairTargetKey(link))}>{t('Repair link')}</button>
          </li>
        {/each}
      </ul>
    {:else if category === 'duplicates'}
      <ul class="findings" aria-label={sections.duplicates}>
        {#each report.duplicates.slice(0, limit) as group (group.paths[0])}
          <li>
            <strong>{group.paths.length} {t("identical files")}</strong>
            <ul>{#each group.paths as path (path)}<li>{@render file(path)}</li>{/each}</ul>
            {#if group.keep}
              {@const keep = group.keep}
              <button class="secondary" disabled={model.busy} onclick={() => onconsolidate(keep)}>{t('Review consolidation')}</button>
            {/if}
          </li>
        {/each}
      </ul>
    {:else}
      <p class="muted">{t('These files have no references in scanned Markdown and Canvas files. Check how each file is used before archiving it.')}</p>
      <ul class="findings" aria-label={sections.unused}>
        {#each report.unused.slice(0, limit) as path (path)}
          <li>
            {@render file(path)}
            {#if !report.missingLinks.length}<button class="secondary" disabled={model.busy} onclick={() => onarchive(path)}>{t('Preview archive')}</button>{/if}
          </li>
        {/each}
      </ul>
    {/if}
    {#if limit < report[category].length}<button class="secondary" onclick={() => limit += pageSize}>{t('Show more')}</button>{/if}
  {/if}
</div>

{#snippet file(path: string)}
  <button class="backlink" disabled={model.busy} onclick={() => onopen(path)}><span><strong>{path}</strong></span></button>
{/snippet}

<style>
  .rescan { justify-self: start; }
  .findings, .findings ul { display: grid; gap: 5px; list-style: none; margin: 0; padding: 0; }
  .findings > li { display: grid; gap: 5px; justify-items: start; padding: 8px; border: 1px solid var(--line); border-radius: 7px; }
  .findings ul { width: 100%; }
  .findings strong, details { white-space: normal; overflow-wrap: anywhere; }
  button[aria-pressed='true'] { border-color: var(--accent); background: var(--highlight); }
</style>
