<script lang="ts">
  import type { PluginPermissionV11 } from '@lode/plugin-sdk';
  import { supportsPluginPermissionOnPlatform } from '../lib/plugin-platform';
  import { pluginAccessRows, type PluginAccessRow } from '../plugins/community-access';
  import type { InstalledManifest } from '../plugins/community.svelte';

  let { manifest, selected, state, community, canChange, onchange }: {
    manifest: InstalledManifest;
    selected: readonly PluginPermissionV11[];
    state: 'no-project' | 'unavailable' | 'disabled' | 'enabled';
    community: boolean;
    canChange?: (permission: PluginPermissionV11) => boolean;
    onchange?: (permission: PluginPermissionV11, checked: boolean) => void;
  } = $props();

  const rows = $derived(pluginAccessRows(manifest));

  function accessStatus({ permission, requires = [] }: PluginAccessRow) {
    if (state === 'no-project') return 'No project open';
    if (state === 'unavailable' || (permission && !supportsPluginPermissionOnPlatform(permission))) return 'Unavailable';
    if ((permission && !selected.includes(permission)) || requires.some((grant) => !selected.includes(grant))) return 'Off';
    if (state === 'enabled') return 'Allowed';
    return permission || requires.length ? 'Allow on enable' : 'Enabled with plugin';
  }
</script>

{#if manifest.permissions.includes('app:trusted')}
  <p class="trusted"><strong>Runs with Lode’s app-window privileges</strong><br />Lode asks for trusted access approval for each release.</p>
{/if}
{#if community}
  <p class="muted review-note">This table summarizes package grants and declared hooks. It cannot predict every behavior. Lode does not vet community plugins for security. Check the author and review the source before enabling.</p>
{/if}
{#if rows.length}
  <table aria-label="Project access">
    <thead>
      <tr><th scope="col">What the plugin can do</th><th scope="col">Scope</th><th scope="col">Current project</th></tr>
    </thead>
    <tbody>
      {#each rows as row (row.id)}
        {@const permission = row.permission}
        {@const status = accessStatus(row)}
        <tr>
          <th scope="row">{row.action}</th>
          <td>{row.scope}</td>
          <td>
            {#if permission && onchange && supportsPluginPermissionOnPlatform(permission)}
              <label>
                <input type="checkbox" aria-label={`Grant permission to ${row.action.toLowerCase()}`} checked={selected.includes(permission)} disabled={!canChange?.(permission)}
                  onchange={(event) => {
                    const checked = event.currentTarget.checked;
                    event.currentTarget.checked = selected.includes(permission);
                    onchange?.(permission, checked);
                  }} />
                <span>{status}</span>
              </label>
            {:else}{status}{/if}
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
{:else}
  <p class="muted review-note">This package declares no project permissions or data hooks.</p>
{/if}

<style>
  p { margin: 0; }
  .review-note, .trusted, table { font-size: .86rem; }
  .trusted { padding: 8px 10px; border-inline-start: 2px solid var(--warning); background: var(--sidebar); }
  .trusted strong { color: var(--warning); }
  table { width: 100%; table-layout: fixed; border-collapse: collapse; line-height: 1.4; }
  th, td { padding: 6px; border-bottom: 1px solid var(--line); text-align: start; vertical-align: top; overflow-wrap: anywhere; }
  thead th { color: var(--muted); }
  thead th:first-child { width: 30%; }
  thead th:last-child { width: 24%; }
  tbody th { font-weight: 600; }
  label { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px; }
  label input { flex: none; margin: 0; }
  label span { min-width: 0; }
</style>
