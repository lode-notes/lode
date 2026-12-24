<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { invoke } from '@tauri-apps/api/core';
  import type { PluginSavedMountInfo } from '@lode/plugin-sdk';

  let { id, project, sha256 }: { id: string; project: string; sha256: string } = $props();
  type Grant = { mount: PluginSavedMountInfo; path: string; sha256: string };
  let open = $state(false);
  let entries = $state.raw<Grant[]>([]);
  let error = $state('');
  let busy = $state(false);

  async function load(revoke?: string) {
    if (busy) return;
    const selected = project;
    busy = true;
    error = '';
    try {
      const values = await invoke<Grant[]>('community_manage_mounts', { id, project: selected, revoke: revoke ?? null });
      if (project === selected) entries = values;
    } catch (problem) { if (project === selected) error = String(problem); }
    finally { busy = false; }
  }
</script>

<details ontoggle={(event) => { open = event.currentTarget.open; if (open) void load(); }}>
  <summary>{t('Saved external folders')}</summary>
  {#if busy}<p class="muted" role="status">{t('Loading folders…')}</p>{/if}
  {#if error}<p class="notice warning" role="alert">{error}</p>{/if}
  {#if entries.length}
    <ul>
      {#each entries as entry (entry.mount.id)}
        <li>
          <span>{entry.path} · {entry.mount.access === 'read-write' ? t('Read and write') : t('Read only')}{entry.sha256 !== sha256 ? ` · ${t('Previous release')}` : ''}</span>
          <button class="secondary" disabled={busy} onclick={() => load(entry.mount.id)}>{t('Revoke {name}', { name: entry.mount.name })}</button>
        </li>
      {/each}
    </ul>
  {:else if open && !busy && !error}<p class="muted">{t('No saved folders for this project.')}</p>{/if}
</details>
