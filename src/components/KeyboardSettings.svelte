<script lang="ts">
  import { tick } from 'svelte';
  import Search from '@lucide/svelte/icons/search';
  import { rankEntries } from '../lib/commands';
  import { bindingsFor, eventChord, formatChord, shortcutCatalog, shortcutConflict } from '../lib/keyboard';
  import type { KeyboardSettings, ShortcutId } from '../lib/keyboard';

  let { settings, onchange }: { settings: KeyboardSettings; onchange: (settings: KeyboardSettings) => void } = $props();
  let query = $state('');
  let recording = $state<ShortcutId>();
  let feedback = $state('');
  let capture: HTMLInputElement | undefined = $state();
  let search: HTMLInputElement;
  let list: HTMLUListElement | undefined = $state();
  const rows = $derived(rankEntries(shortcutCatalog.map((item) => {
    const keys = bindingsFor(settings, item.id).map((key) => formatChord(key));
    return { ...item, keys, detail: item.group, keywords: keys.join(' ') };
  }), query));

  async function record(id: ShortcutId) {
    recording = id;
    feedback = '';
    await tick();
    capture?.focus();
  }

  async function finish(id: ShortcutId) {
    recording = undefined;
    await tick();
    (list?.querySelector<HTMLButtonElement>(`[data-shortcut-edit="${id}"]`) ?? search)?.focus();
  }

  function change(id: ShortcutId, binding: string | null | undefined) {
    const overrides = { ...settings.overrides };
    if (binding === undefined) delete overrides[id];
    else overrides[id] = binding;
    const next = { ...settings, overrides };
    const conflict = shortcutConflict(next, id, bindingsFor(next, id));
    if (conflict) {
      feedback = `That shortcut is assigned to ${conflict.title}.`;
      return;
    }
    feedback = '';
    onchange(next);
    void finish(id);
  }

  function captureKey(event: KeyboardEvent, id: ShortcutId) {
    if (event.isComposing || (event.key === 'Tab' && !(event.ctrlKey || event.metaKey || event.altKey))) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      feedback = '';
      void finish(id);
    } else if (!event.repeat && !['Alt', 'Control', 'Meta', 'Shift', 'AltGraph'].includes(event.key)) {
      const binding = eventChord(event);
      if (binding) change(id, binding);
      else feedback = 'Choose an available key with Ctrl, Alt, or Command, or press a function key.';
    }
  }
</script>

<div class="shortcut-settings">
  <fieldset class="palette-group shortcut-options">
    <legend>Keyboard behavior</legend>
    <div class="settings-row settings-group-row">
      <label for="shortcut-tab-switch">Switch note tab behavior</label>
      <select id="shortcut-tab-switch" class="secondary" value={settings.tabSwitch} onchange={(event) =>
        onchange({ ...settings, tabSwitch: event.currentTarget.value === 'cycle' ? 'cycle' : 'recent' })}>
        <option value="recent">Toggle between last two</option>
        <option value="cycle">Cycle through open tabs</option>
      </select>
    </div>
    <div class="settings-row settings-group-row">
      <div>
        <label for="shortcut-vim">Vim-style editing</label>
        {#if settings.vim}<p class="muted setting-description"><kbd>i</kbd> to type, <kbd>Esc</kbd> for Normal mode, <kbd>h</kbd> <kbd>j</kbd> <kbd>k</kbd> <kbd>l</kbd> to move.</p>{/if}
      </div>
      <input id="shortcut-vim" type="checkbox" class="settings-switch" checked={settings.vim}
        onchange={(event) => onchange({ ...settings, vim: event.currentTarget.checked })} />
    </div>
  </fieldset>
  <div class="shortcut-search">
    <label class="shortcut-search-field"><Search size={16} aria-hidden="true" />
      <input type="search" aria-label="Search keyboard shortcuts" data-shortcut-search bind:this={search} bind:value={query}
        placeholder="Search actions or keys" />
    </label>
    {#if Object.keys(settings.overrides).length}
      <button class="secondary" onclick={() => { recording = undefined; feedback = ''; onchange({ ...settings, overrides: {} }); search?.focus(); }}>Reset shortcuts</button>
    {/if}
  </div>
  {#if feedback}<p class="modal-error" role="status">{feedback}</p>{/if}
  {#if rows.length}
    <ul class="shortcut-list" aria-label="Remappable shortcuts" bind:this={list}>
      {#each rows as row (row.id)}
        <li>
          <div class="shortcut-label"><strong>{row.title}</strong><small>{row.group}</small></div>
          {#if recording === row.id}
            <input class="shortcut-capture" readonly bind:this={capture} onkeydown={(event) => captureKey(event, row.id)}
              aria-label={`New shortcut for ${row.title}`} placeholder="Press a shortcut" />
            <button class="secondary" onclick={() => { feedback = ''; void finish(row.id); }}>Cancel</button>
          {:else}
            <div class="shortcut-keys">
              {#each row.keys as key}<kbd>{key}</kbd>{:else}<small>Unassigned</small>{/each}
            </div>
            <div class="shortcut-actions">
              <button class="secondary" data-shortcut-edit={row.id} aria-label={`Change shortcut for ${row.title}`} onclick={() => record(row.id)}>Change</button>
              {#if row.keys.length}
                <button class="secondary" aria-label={`Clear shortcut for ${row.title}`} onclick={() => change(row.id, null)}>Clear</button>
              {/if}
              {#if Object.hasOwn(settings.overrides, row.id)}
                <button class="secondary" aria-label={`Reset shortcut for ${row.title}`} onclick={() => change(row.id, undefined)}>Reset</button>
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p class="muted setting-description">No matching shortcuts.</p>
  {/if}
</div>
