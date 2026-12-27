<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { renderMarkdownSnapshot } from '../lib/markdown';

  let { source }: { source: string } = $props();
  let open = $state(false);
  const html = $derived(open ? renderMarkdownSnapshot(source).trim() : '');
</script>

<details bind:open>
  <summary>{t('Rendered preview')}</summary>
  {#if open}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (Focus allows keyboard scrolling.) -->
    <div class="markdown-body" role="region" aria-label={t('Rendered recovery snapshot')} tabindex="0">
      {#if html}{@html html}
      {:else}<p class="muted">{t('No visible Markdown content.')}</p>{/if}
    </div>
  {/if}
</details>

<style>
  details { min-width: 0; }
  summary { cursor: pointer; }
  .markdown-body { max-height: 45vh; overflow: auto; margin-block-start: 8px; padding: 10px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); }
  .markdown-body :global(p + p) { margin-block-start: var(--style-workspace-paragraph-spacing, 1.15em); }
</style>
