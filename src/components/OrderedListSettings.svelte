<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { orderedListPattern, parseOrderedListPattern } from '../lib/ordered-list-style';
  import type { OrderedListSettings } from '../lib/ordered-list-style';

  let { settings, onchange }: { settings: OrderedListSettings; onchange: (settings: OrderedListSettings) => void } = $props();
  let draft = $state<string>();
  const markers = $derived(draft ?? settings.custom.join(', '));
  const invalid = $derived(!parseOrderedListPattern(markers));
  const pattern = $derived(orderedListPattern(settings));
</script>

<div class="settings-row">
  <div>
    <label for="ordered-list-style">{t('Numbered list style')}</label>
    <p class="muted setting-description" id="ordered-list-style-description">
      {t('The pattern repeats at deeper levels in Live Preview and Reading view. Lists started by typing a marker in Live Preview keep that style.')}
    </p>
  </div>
  <select id="ordered-list-style" value={settings.mode} aria-describedby="ordered-list-style-description"
    onchange={(event) => {
      draft = undefined;
      const mode = event.currentTarget.value as OrderedListSettings['mode'];
      onchange({ ...settings, mode });
    }}>
    <option value="outline">{t('Outline (I. → A. → 1. → a. → i.)')}</option>
    <option value="classic">{t('Classic Markdown (1. → 1. → 1.)')}</option>
    <option value="custom">{t('Custom outline')}</option>
  </select>
</div>
{#if settings.mode === 'custom'}
  <div class="settings-row">
    <div>
      <label for="ordered-list-pattern">{t('Custom level order')}</label>
      <p class="muted setting-description" id="ordered-list-pattern-description">
        {t('Enter one marker per level, separated by commas. Choose from I, A, 1, a, and i.')}
      </p>
    </div>
    <input id="ordered-list-pattern" value={markers} aria-describedby="ordered-list-pattern-description ordered-list-pattern-example"
      aria-invalid={invalid} spellcheck="false" oninput={(event) => {
        draft = event.currentTarget.value;
        const custom = parseOrderedListPattern(draft);
        if (custom) onchange({ ...settings, custom });
      }} />
    <p id="ordered-list-pattern-example" class="muted pattern-example" aria-live="polite">
      {#if invalid}{t('Enter a valid level order.')}
      {:else}{pattern.map((marker) => `${marker}.`).join(' → ')}{/if}
    </p>
  </div>
{/if}

<style>
  select, input { max-width: 100%; }
  label { font-weight: 600; }
  .pattern-example { flex-basis: 100%; overflow-wrap: anywhere; }
</style>
