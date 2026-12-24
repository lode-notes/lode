<script lang="ts">
  import type { Snippet } from 'svelte';
  import { t } from '../lib/i18n.svelte';

  let { label, project, detail, lastSync, children }: {
    label: string; project?: string; detail?: string; lastSync?: number | null; children?: Snippet;
  } = $props();
</script>

<section class="sync-status-card" aria-label={t('Sync status')}>
  <div class="status-text">
    <p class="status-label" role="status">{label}</p>
    {#if project}<h3>{project}</h3>{/if}
    {#if detail}<p class="muted">{detail}</p>{/if}
    {#if lastSync}
      <p class="muted">{t('Last successful sync on this device')} <time datetime={new Date(lastSync).toISOString()}>{new Date(lastSync).toLocaleString()}</time></p>
    {/if}
  </div>
  {#if children}<div class="status-action">{@render children()}</div>{/if}
</section>

<style>
  .sync-status-card {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem 1rem;
    padding: 1rem;
    border: 1px solid var(--line);
    border-radius: var(--lode-control-radius);
    background: var(--field);
  }
  .status-text { flex: 1 1 14rem; min-width: 0; display: grid; gap: 0.25rem; overflow-wrap: anywhere; }
  .status-text :is(p, h3) { margin: 0; }
  .status-text h3 { font-size: 0.95rem; font-weight: 600; }
  .status-label { font-size: 1.15rem; font-weight: 650; line-height: 1.3; }
  .status-action { display: flex; flex-wrap: wrap; gap: 0.5rem; }
</style>
