<script lang="ts" module>
  export type ProjectBackup = { id: string; createdAt: string; notes: number; attachments: number; folders: number };
</script>

<script lang="ts">
  import SettingsBackButton from './SettingsBackButton.svelte';

  let { disabled, list, download, recover, onbusy }: {
    disabled: boolean;
    list: () => Promise<ProjectBackup[]>;
    download: () => Promise<string | null>;
    recover: (backupId: string, name: string) => Promise<void>;
    onbusy: (busy: boolean) => void;
  } = $props();

  let backups = $state.raw<ProjectBackup[]>();
  let selected = $state('');
  let folder = $state('');
  let working = $state('');
  let error = $state('');
  let notice = $state('');
  let backup = $derived(backups?.find(({ id }) => id === selected));

  const date = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

  async function run(status: string, task: () => Promise<void>) {
    if (disabled || working) return;
    working = status;
    error = notice = '';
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

  function save() {
    return run('Preparing the project ZIP…', async () => {
      notice = (await download()) ?? '';
    });
  }

  function open() {
    if (!backup || !folder.trim()) return;
    const { id } = backup;
    const name = folder.trim();
    return run('Recovering the project…', () => recover(id, name));
  }
</script>

<div class="modal-form">
  <div class="actions">
    <button class="secondary" disabled={disabled || !!working} onclick={save}>Download whole project as ZIP</button>
    <button class="secondary" disabled={disabled || !!working} onclick={refresh}>{backups ? 'Refresh backups' : 'Recover project'}</button>
  </div>
  <p class="muted">Copies include the notes, folders, and attachments saved to Lode Sync.</p>
  {#if backups && backup}
    <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void open(); }}>
      <label>Backup date
        <select value={selected} disabled={disabled || !!working} onchange={(event) => select(event.currentTarget.value)}>
          {#each backups as entry (entry.id)}
            <option value={entry.id}>{date(entry.createdAt)}</option>
          {/each}
        </select>
      </label>
      <p>{count(backup.notes, 'note')}, {count(backup.attachments, 'attachment')}, {count(backup.folders, 'folder')}. Lode opens a separate local copy.</p>
      <label>Recovered folder name <input bind:value={folder} required disabled={disabled || !!working} /></label>
      <div class="actions">
        <button class="primary" type="submit" disabled={disabled || !!working || !folder.trim()}>Open recovered copy</button>
        <SettingsBackButton label="Close project backups" disabled={disabled || !!working} onclick={() => { backups = undefined; select(''); }} />
      </div>
    </form>
  {:else if backups}
    <p class="muted" role="status">No daily backups are available yet. You can download the current cloud copy.</p>
  {/if}
  {#if working || notice}<p role="status">{working || notice}</p>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
</div>
