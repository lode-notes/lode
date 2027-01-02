<script lang="ts">import { t } from '../lib/i18n.svelte';

  import { onDestroy, onMount } from 'svelte';
  import RecoveryPreview from './RecoveryPreview.svelte';
  import type { RecoveryItem } from '../lib/recovery';
  import { message } from '../lib/workspace.svelte';
  import type { Workspace } from '../lib/workspace.svelte';

  let { model, active, recovery, labels }: {
    model: Workspace;
    active: string;
    recovery: boolean;
    labels: Record<RecoveryItem['kind'], string>;
  } = $props();
  const vault = $derived(model.vault);
  const paths = $derived(model.notes.map(({ path }) => path).sort((a, b) => a.localeCompare(b)));
  let left = $state('');
  let right = $state('');
  let version = $state<RecoveryItem>();
  let versions = $state.raw<RecoveryItem[]>();
  let result = $state.raw<{ left: string; right: string; firstDifference: number }>();
  let loading = $state(false);
  let error = $state('');
  let disposed = false;

  onMount(async () => {
    left = active;
    if (!recovery) return;
    const project = vault;
    try {
      const items = await model.recoveryItems();
      if (disposed || project !== model.vault) return;
      versions = items.filter(({ path }) => path === active);
      version = versions[0];
    } catch (failure) { if (!disposed) error = message(failure); }
  });
  onDestroy(() => { disposed = true; });

  function clear() { result = undefined; error = ''; }

  async function compare(event: SubmitEvent) {
    event.preventDefault();
    clear();
    const project = vault;
    loading = true;
    try {
      const [before, after] = await Promise.all([
        model.previewNote(left, project), recovery ? version?.text : model.previewNote(right, project),
      ]);
      if (disposed || project !== model.vault) return;
      if (before === undefined || after === undefined) throw new Error(t('Choose both versions to compare.'));
      const normalize = (text: string) => text.replace(/^\ufeff/u, '').replace(/\r\n?/gu, '\n');
      const from = normalize(before);
      const to = normalize(after);
      const fromLines = from.split('\n');
      const toLines = to.split('\n');
      const common = fromLines.findIndex((line, index) => line !== toLines[index]);
      const firstDifference = common >= 0 ? common + 1 : fromLines.length === toLines.length ? 0 : fromLines.length + 1;
      result = { left: from, right: to, firstDifference };
    } catch (failure) { if (!disposed) error = message(failure); }
    finally { loading = false; }
  }
</script>

<div class="modal-form">
  <form onsubmit={compare}>
    {#if recovery}
      <p>{t("Current note")} <strong>{active}</strong></p>
      {#if versions?.length}
        <label>{t("Recovery snapshot")}<select bind:value={version} onchange={clear} disabled={loading}>
          {#each versions as item (item.id)}<option value={item}>{labels[item.kind]} · {new Date(item.time).toLocaleString()}</option>{/each}
        </select></label>
      {:else if versions}<p role="status">{t("No recovery snapshots for this note.")}</p>
      {:else if !error}<p role="status">{t("Loading recovery snapshots…")}</p>{/if}
    {:else}
      <label>{t("First note")}<select bind:value={left} onchange={clear} disabled={loading} required>
        <option value="">{t('Choose a note')}</option>
        {#each paths as path (path)}<option value={path}>{path}</option>{/each}
      </select></label>
      <label>{t("Second note")}<select bind:value={right} onchange={clear} disabled={loading} required>
        <option value="">{t('Choose a note')}</option>
        {#each paths as path (path)}<option value={path}>{path}</option>{/each}
      </select></label>
    {/if}
    <button class="primary" disabled={loading || (recovery ? !version : !left || !right || left === right)}>{t("Compare")}</button>
  </form>
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if result}
    <p role="status">{result.firstDifference ? t('First difference at line {line}.', { line: result.firstDifference }) : t('The Markdown text matches.')}</p>
    <div class="recovery-compare">
      <label>{recovery ? t('Current note') : left}<textarea readonly rows="14" value={result.left}></textarea></label>
      <label>{recovery ? t('Recovery snapshot') : right}<textarea readonly rows="14" value={result.right}></textarea></label>
    </div>
    {#if recovery}<RecoveryPreview source={result.right} />{/if}
  {/if}
</div>

<style>
  form, label { display: grid; gap: 6px; min-width: 0; }
  textarea { width: 100%; font-family: var(--mono, monospace); }
  label, p { overflow-wrap: anywhere; }
</style>
