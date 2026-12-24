<script lang="ts">
  import { onMount } from 'svelte';
  import { repairTargetKey } from '../lib/vault-change-links';
  import type { AttachmentCopies } from '../lib/vault-change-attachments';
  import type { MaintenanceChange, MaintenanceRequest, Workspace } from '../lib/workspace.svelte';
  import { message } from '../lib/workspace.svelte';
  import VaultChangeReview from './VaultChangeReview.svelte';
  import { t } from '../lib/i18n.svelte';

  let { model, mode, initial, onapply }: { model: Workspace; mode: MaintenanceRequest['kind']; initial?: string; onapply: (change: MaintenanceChange) => void } = $props();
  let links = $state.raw<Awaited<ReturnType<Workspace['findBrokenVaultLinks']>>>();
  let groups = $state.raw<AttachmentCopies[]>();
  let sourceKey = $state('');
  let destination = $state('');
  let fragment = $state('');
  let keep = $state('');
  let plan = $state.raw<MaintenanceChange>();
  let error = $state('');
  let loading = $state(false);
  let task: AbortController | undefined;

  const selectedLink = $derived(links?.targets.find((link) => repairTargetKey(link) === sourceKey));
  const selectedGroup = $derived(groups?.find(({ paths }) => paths.includes(keep)));

  function invalidate() { plan = undefined; error = ''; }

  async function scan() {
    if (loading || model.busy) return;
    const controller = task = new AbortController();
    loading = true;
    invalidate();
    try {
      if (mode === 'repair') {
        const report = await model.findBrokenVaultLinks(controller.signal);
        if (!controller.signal.aborted) links = report;
      } else {
        const report = await model.findVaultAttachmentCopies(controller.signal);
        if (!controller.signal.aborted) groups = report;
      }
    } catch (failure) {
      if (!controller.signal.aborted) error = message(failure);
    } finally { loading = false; }
  }

  onMount(() => {
    if (mode === 'repair') sourceKey = initial ?? '';
    else keep = initial ?? '';
    void scan();
    return () => task?.abort();
  });

  async function preview(event: SubmitEvent) {
    event.preventDefault();
    if (loading || model.busy) return;
    const request: MaintenanceRequest | undefined = mode === 'repair'
      ? selectedLink && destination ? { kind: 'repair', source: selectedLink, destination, fragment } : undefined
      : selectedGroup ? { kind: 'consolidate', keep, copies: selectedGroup.paths.filter((path) => path !== keep) } : undefined;
    if (!request) return;
    const controller = task = new AbortController();
    loading = true;
    invalidate();
    try {
      const result = await model.previewMaintenance(request, controller.signal);
      if (!controller.signal.aborted) plan = result;
    } catch (failure) {
      if (!controller.signal.aborted) error = message(failure);
    } finally { loading = false; }
  }

  async function apply() {
    if (!plan || model.busy || loading) return;
    const reviewed = plan;
    try {
      await model.applyMaintenance(reviewed);
      onapply(reviewed);
    } catch (failure) {
      plan = undefined;
      error = message(failure);
    }
  }
</script>

<div class="modal-form">
  {#if loading}<p class="muted" role="status">{t('Checking project files…')}</p>{/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  <form onsubmit={preview}>
    {#if mode === 'repair' && links}
      {#if links.targets.length}
        <label>{t('Broken link')} <select bind:value={sourceKey} onchange={invalidate} disabled={loading || model.busy} required>
          <option value="">{t('Choose a broken link')}</option>
          {#each links.targets as link (repairTargetKey(link))}
            <option value={repairTargetKey(link)}>{link.wiki ? `[[${link.target}]]` : link.target} ({link.count + ' ' + link.count === 1 ? t('file') : t('files')})</option>
          {/each}
        </select></label>
        <label>{t('Replacement file')} <select bind:value={destination} onchange={invalidate} disabled={loading || model.busy} required>
          <option value="">{t('Choose a project file')}</option>
          {#each links.files as path (path)}<option value={path}>{path}</option>{/each}
        </select></label>
        <label>{t('Replacement heading or block (optional)')} <input bind:value={fragment} oninput={invalidate} disabled={loading || model.busy} /></label>
      {:else if !loading}<p role="status">{t('No broken project links.')}</p>{/if}
    {:else if mode === 'consolidate' && groups}
      {#if groups.length}
        <label>{t('Attachment to keep')} <select bind:value={keep} onchange={invalidate} disabled={loading || model.busy} required>
          <option value="">{t('Choose the copy to keep')}</option>
          {#each groups as { paths } (paths[0])}
            <optgroup label={t('{path} ({count} identical copies)', { path: paths[0], count: paths.length })}>
              {#each paths as path (path)}<option value={path}>{path}</option>{/each}
            </optgroup>
          {/each}
        </select></label>
      {:else if !loading}<p role="status">{t('No duplicates eligible for consolidation.')}</p>{/if}
    {/if}
    <div class="recovery-actions">
      <button class="secondary" type="button" disabled={loading || model.busy} onclick={scan}>{t('Scan project')}</button>
      <button class="secondary" type="submit" disabled={loading || model.busy || !(mode === 'repair' ? selectedLink && destination : selectedGroup)}>
        {t('Preview changes')}
      </button>
    </div>
  </form>
  {#if plan}
    {#if plan.updates.length || plan.archives?.length}
      <VaultChangeReview change={plan} />
      <button class="primary" disabled={loading || model.busy} onclick={apply}>{t('Apply project change')}</button>
    {:else}<p role="status">{t('No files would change.')}</p>{/if}
  {/if}
</div>

<style>
  form, label { display: grid; gap: 6px; min-width: 0; }
  select, input { min-width: 0; width: 100%; }
</style>
