<script lang="ts">
  import { invoke } from '@tauri-apps/api/core';
  import { onMount } from 'svelte';
  import type { VaultEntry } from '../lib/vault';

  type Status = {
    sharing: {
      url: string;
      token: string;
      folder: string;
      clients: { id: string; name: string }[];
    } | null;
    activity: { time: number; client: string; action: string; outcome: string; path: string | null }[];
  };
  type Request = { action: 'status' | 'stop' } | { action: 'start'; folder: string } | { action: 'disconnect'; id: string };

  let { project, name, entries, ready, onsharing, oncopy }: {
    project: string;
    name: string;
    entries: readonly VaultEntry[];
    ready: () => Promise<void>;
    onsharing: (project: string, active: boolean) => void;
    oncopy: (text: string) => Promise<void>;
  } = $props();

  const folders = $derived(entries.filter(({ kind }) => kind === 'folder')
    .map(({ path }) => path).sort((a, b) => a.localeCompare(b)));
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'medium' });
  let status = $state.raw<Status>();
  let folder = $state('.');
  let busy = $state(false);
  let error = $state('');
  let refreshError = $state('');
  let mounted = false;
  let refreshing = false;
  let generation = 0;

  async function send(request: Request) {
    await ready();
    return invoke<Status>('mcp_settings', { project, request });
  }

  function update(next: Status) {
    onsharing(project, !!next.sharing);
    if (mounted) {
      status = next;
      refreshError = '';
    }
  }

  async function refresh() {
    if (busy || refreshing) return;
    refreshing = true;
    const current = generation;
    try {
      const next = await send({ action: 'status' });
      if (mounted && current === generation) update(next);
    } catch (problem) {
      if (mounted && current === generation) refreshError = String(problem);
    } finally {
      refreshing = false;
    }
  }

  async function change(request: Request) {
    busy = true;
    generation++;
    error = '';
    try {
      update(await send(request));
    } catch (problem) {
      if (mounted) error = String(problem);
    } finally {
      busy = false;
    }
  }

  async function copy(text: string) {
    error = '';
    try { await oncopy(text); }
    catch (problem) { error = String(problem); }
  }

  onMount(() => {
    mounted = true;
    void refresh();
    const timer = setInterval(refresh, 1500);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  });
</script>

<div class="layout-settings">
  <fieldset class="palette-group">
    <legend>Share project notes</legend>
    <p class="muted setting-description">
      Allow desktop MCP clients to search and read saved Markdown in <strong>{name}</strong>.
      Lode asks you to approve each connection. Sharing ends when you switch projects, close this window, or quit Lode.
      Hiding Lode in the tray keeps sharing active.
    </p>
    {#if status?.sharing}
      {@const sharing = status.sharing}
      <p>Sharing <strong>{sharing.folder || 'Entire project'}</strong> on this computer.</p>
      <div class="layout-controls">
        <label>Streamable HTTP URL<input readonly value={sharing.url} /></label>
        <label>Authorization header<input type="password" readonly value={`Bearer ${sharing.token}`} /></label>
      </div>
      <div class="recovery-actions">
        <button class="secondary" onclick={() => copy(sharing.url)}>Copy URL</button>
        <button class="secondary" onclick={() => copy(`Bearer ${sharing.token}`)}>Copy authorization value</button>
        <button class="secondary" disabled={busy} onclick={() => change({ action: 'stop' })}>Stop sharing</button>
      </div>
      <p class="muted setting-description">In your client, set the <code>Authorization</code> header to the copied value.</p>
    {:else if status}
      <div class="layout-controls">
        <label>Folder to share
          <select bind:value={folder} disabled={busy}>
            <option value=".">Choose folder…</option>
            <option value="">Entire project</option>
            {#each folders as path (path)}
              <option value={path}>{path}</option>
            {/each}
          </select>
        </label>
      </div>
      <div class="recovery-actions">
        <button class="secondary" disabled={busy || folder === '.'} onclick={() => change({ action: 'start', folder })}>Start sharing</button>
      </div>
    {:else if !refreshError}
      <p class="muted setting-description" role="status">Checking sharing status…</p>
    {/if}
    {#if error || refreshError}<p role="alert">{error || refreshError}</p>{/if}
  </fieldset>

  {#if status?.sharing}
    <fieldset class="palette-group">
      <legend>Approved connections</legend>
      {#each status.sharing.clients as client (client.id)}
        <div class="client">
          <bdi>{client.name}</bdi>
          <button class="secondary" aria-label={`Disconnect ${client.name}`} disabled={busy} onclick={() => change({ action: 'disconnect', id: client.id })}>Disconnect</button>
        </div>
      {:else}
        <p class="muted setting-description">No approved clients are connected.</p>
      {/each}
    </fieldset>
  {/if}

  {#if status}
    <fieldset class="palette-group">
      <legend>Recent activity</legend>
      <ul class="activity">
        {#each status.activity as event}
          <li>
            <strong>{event.action} · {event.outcome}</strong>
            {#if event.path}<div><bdi>{event.path}</bdi></div>{/if}
            <div class="muted"><bdi>{event.client}</bdi> · <time datetime={new Date(event.time).toISOString()}>{date.format(event.time)}</time></div>
          </li>
        {:else}
          <li class="muted">No activity for this open project.</li>
        {/each}
      </ul>
    </fieldset>
  {/if}
</div>

<style>
  .client {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .activity {
    list-style: none;
    padding: 0;
    margin: 0;
    overflow-wrap: anywhere;
  }

  .activity li + li {
    margin-top: 0.75rem;
  }
</style>
