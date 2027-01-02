<script lang="ts" module>
  export type ProjectBackup = { id: string; createdAt: string; expiresAt?: string; notes: number; attachments: number; folders: number };
</script>

<script lang="ts">import { t } from '../lib/i18n.svelte';

  import SettingsBackButton from './SettingsBackButton.svelte';
  import LodeSyncCloudExport from './LodeSyncCloudExport.svelte';
  import SyncQueuedEdits from './SyncQueuedEdits.svelte';
  import { recoverProjectFromDate } from '../lib/sync-recovery';

  let { projectId, name, mobile, showExport = true, disabled, list, chooseParent, recover, onbusy, queuedEdits }: {
    projectId: string;
    name: string;
    mobile?: boolean;
    showExport?: boolean;
    disabled: boolean;
    list: () => Promise<ProjectBackup[]>;
    chooseParent?: () => Promise<string | undefined>;
    recover: (backupId: string, name: string, parent?: string) => Promise<void>;
    onbusy: (busy: boolean) => void;
    queuedEdits: () => Promise<string[] | null>;
  } = $props();

  let backups = $state.raw<ProjectBackup[]>();
  let selected = $state('');
  let folder = $state('');
  let parent = $state<string>();
  let working = $state('');
  let error = $state('');
  let backup = $derived(backups?.find(({ id }) => id === selected));

  const date = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

  async function run(status: string, task: () => Promise<void>) {
    if (disabled || working) return;
    working = status;
    error = '';
    onbusy(true);
    try { await task(); }
    catch (failure) { error = typeof failure === 'string' ? failure : 'Lode Sync could not complete this action.'; }
    finally {
      working = '';
      onbusy(false);
    }
  }

  function select(id: string, entries = backups) {
    selected = id;
    const entry = entries?.find((backup) => backup.id === id);
    folder = '';
    if (entry) {
      const local = new Date(entry.createdAt);
      const day = [local.getFullYear(), local.getMonth() + 1, local.getDate()]
        .map((part) => String(part).padStart(2, '0')).join('-');
      folder = `Recovered project ${day}`;
    }
  }

  function refresh() {
    return run('Looking for backups…', async () => {
      const entries = await list();
      backups = entries;
      select(entries[0]?.id ?? '', entries);
    });
  }

  function open() {
    if (!backup || !folder.trim() || (!mobile && !parent)) return;
    const { id } = backup;
    const name = folder.trim();
    return run('Recovering the project…', () => recover(id, name, parent));
  }

  function chooseLocation() {
    return run('Choosing the recovery location…', async () => {
      const chosen = await chooseParent?.();
      if (chosen) parent = chosen;
    });
  }
</script>

<div class="modal-form">
  {#if showExport}<LodeSyncCloudExport {projectId} {name} {mobile} disabled={disabled || !!working} {onbusy} {queuedEdits} />{/if}
  <div class="actions">
    <button class="secondary" disabled={disabled || !!working} onclick={refresh}>{backups ? t('Refresh backup dates') : recoverProjectFromDate}</button>
  </div>
  {#if backups && backup}
    <form class="modal-form" aria-label={recoverProjectFromDate} onsubmit={(event) => { event.preventDefault(); void open(); }}>
      <label>{t("Backup date")}
        <select value={selected} disabled={disabled || !!working} onchange={(event) => select(event.currentTarget.value)}>
          {#each backups as entry (entry.id)}
            <option value={entry.id}>{date(entry.createdAt)}{entry.expiresAt ? ` · Expires ${date(entry.expiresAt)}` : ''}</option>
          {/each}
        </select>
      </label>
      <p>{t("The copy contains")} {count(backup.notes, 'note')}, {count(backup.attachments, 'attachment')}, {count(backup.folders, 'folder')} {t("as saved to Sync on this date. Queued local edits stay in the original project and aren’t included.")}</p>
      <label>{mobile ? t('Recovered project name') : t('Recovered folder name')} <input bind:value={folder} required disabled={disabled || !!working} /></label>
      {#if mobile}
        <p class="muted">{t('A separate local project will appear in')} <strong>{t('Projects')}</strong> {t('on this device.')}</p>
      {:else}
        <p class="muted">{#if parent}{t("Lode will create")} <strong>{folder.trim()}</strong> {t("in")} <strong>{parent}</strong>.{:else}{t("Choose where to create the separate local project folder.")}{/if}</p>
        <button class="secondary" type="button" disabled={disabled || !!working} onclick={chooseLocation}>{parent ? t('Change destination folder') : t('Choose destination folder')}</button>
      {/if}
      <SyncQueuedEdits load={queuedEdits}>
        {#snippet children(checking)}
          <div class="actions">
            <button class="primary" type="submit" disabled={disabled || !!working || checking || !folder.trim() || (!mobile && !parent)}>{recoverProjectFromDate}</button>
            <SettingsBackButton label={t("Close project backups")} disabled={disabled || !!working} onclick={() => { backups = undefined; parent = undefined; select(''); }} />
          </div>
        {/snippet}
      </SyncQueuedEdits>
    </form>
  {:else if backups}
    <p class="muted" role="status">{t('No daily backups are available yet. You can download the current cloud copy.')}</p>
  {/if}
  {#if working}<p role="status">{working}</p>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
</div>
