<script lang="ts">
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
    <label for="ordered-list-style">Numbered list style</label>
    <p class="muted setting-description" id="ordered-list-style-description">
      The pattern repeats at deeper levels in Live Preview and Reading view. Lists started by typing a marker in Live Preview keep that style.
    </p>
  </div>
  <select id="ordered-list-style" value={settings.mode} aria-describedby="ordered-list-style-description"
    onchange={(event) => {
      draft = undefined;
      const mode = event.currentTarget.value as OrderedListSettings['mode'];
      onchange({ ...settings, mode });
    }}>
    <option value="outline">Outline (I. → A. → 1. → a. → i.)</option>
    <option value="classic">Classic Markdown (1. → 1. → 1.)</option>
    <option value="custom">Custom outline</option>
  </select>
</div>
{#if settings.mode === 'custom'}
  <div class="settings-row">
    <div>
      <label for="ordered-list-pattern">Custom level order</label>
      <p class="muted setting-description" id="ordered-list-pattern-description">
        Enter one marker per level, separated by commas. Choose from I, A, 1, a, and i.
      </p>
    </div>
    <input id="ordered-list-pattern" value={markers} aria-describedby="ordered-list-pattern-description ordered-list-pattern-example"
      aria-invalid={invalid} spellcheck="false" oninput={(event) => {
        draft = event.currentTarget.value;
        const custom = parseOrderedListPattern(draft);
        if (custom) onchange({ ...settings, custom });
      }} />
    <p id="ordered-list-pattern-example" class="muted pattern-example" aria-live="polite">
      {#if invalid}Enter a valid level order.
      {:else}{pattern.map((marker) => `${marker}.`).join(' → ')}{/if}
    </p>
  </div>
{/if}

<style>
  select, input { max-width: 100%; }
  label { font-weight: 600; }
  .pattern-example { flex-basis: 100%; overflow-wrap: anywhere; }
</style>
