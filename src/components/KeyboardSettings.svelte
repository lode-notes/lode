<script lang="ts">
  import { tick } from 'svelte';
  import Search from '@lucide/svelte/icons/search';
  import { rankEntries } from '../lib/commands';
  import { bindingsFor, changeShortcut, contextualShortcuts, formatChord, shortcutCatalog } from '../lib/keyboard';
  import type { CommandShortcut, ContextualShortcut, KeyboardSettings } from '../lib/keyboard';
  import { parseVimMappings } from '../lib/vim-mappings';
  import ShortcutCapture from './ShortcutCapture.svelte';

  let { settings, additional, contextual, commandTitles, onchange }: {
    settings: KeyboardSettings;
    additional: CommandShortcut[];
    contextual: ContextualShortcut[];
    commandTitles: ReadonlyMap<string, string>;
    onchange: (settings: KeyboardSettings) => void;
  } = $props();
  let query = $state('');
  let recording = $state<string>();
  let feedback = $state('');
  let vimDraft = $state<string>();
  let vimFeedback = $state('');
  let search: HTMLInputElement;
  let list: HTMLUListElement | undefined = $state();
  const rows = $derived.by(() => {
    const available = new Map([...shortcutCatalog, ...additional].map((item) =>
      [item.id, { ...item, canChange: true }]));
    const inactive = Object.keys(settings.overrides).filter((id) => !available.has(id)).map((id) =>
      ({ id, title: commandTitles.get(id) ?? id, group: 'Unavailable commands', canChange: false }));
    return rankEntries([...available.values(), ...inactive].map((item) => {
      const keys = bindingsFor(settings, item.id).map((key) => formatChord(key));
      return { ...item, keys, detail: item.group, keywords: `${keys.join(' ')} ${'keywords' in item ? item.keywords ?? '' : ''}` };
    }), query);
  });
  const contextualRows = $derived(rankEntries([...contextualShortcuts, ...contextual].map((item) => {
    const keys = item.keys.map((key) => formatChord(key));
    return { ...item, keys, detail: item.group, keywords: `${keys.join(' ')} ${item.keys.join(' ')}` };
  }), query));

  function record(id: string) {
    recording = id;
    feedback = '';
  }

  async function finish(id: string) {
    recording = undefined;
    await tick();
    (list?.querySelector<HTMLButtonElement>(`[data-shortcut-edit="${CSS.escape(id)}"]`) ?? search)?.focus();
  }

  function change(id: string, binding: string | null | undefined) {
    const result = changeShortcut(settings, id, binding, additional);
    if (!result.settings) return result.error;
    feedback = '';
    onchange(result.settings);
    void finish(id);
  }

  function saveVimMappings() {
    const { text, error } = parseVimMappings(vimDraft);
    if (error) {
      vimFeedback = error;
      return;
    }
    onchange({ ...settings, vimMappings: text || undefined });
    vimDraft = undefined;
    vimFeedback = 'Vim mappings saved.';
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
        {#if settings.vim}<p class="muted setting-description"><kbd>i</kbd> for Insert, <kbd>v</kbd> for Visual, <kbd>Esc</kbd> for Normal.</p>{/if}
      </div>
      <input id="shortcut-vim" type="checkbox" class="settings-switch" checked={settings.vim}
        onchange={(event) => onchange({ ...settings, vim: event.currentTarget.checked })} />
    </div>
    {#if settings.vim}
      <div class="settings-row settings-group-row">
        <div>
          <label for="shortcut-vim-clipboard">Use system clipboard for Vim</label>
          <p id="shortcut-vim-clipboard-help" class="muted setting-description">
            Yank with <kbd>y</kbd> and paste with <kbd>p</kbd> across apps. Use <kbd>""p</kbd> to put text from Vim's unnamed register.
          </p>
        </div>
        <input id="shortcut-vim-clipboard" type="checkbox" class="settings-switch" checked={settings.vimSystemClipboard ?? false}
          aria-describedby="shortcut-vim-clipboard-help"
          onchange={(event) => onchange({ ...settings, vimSystemClipboard: event.currentTarget.checked })} />
      </div>
    {/if}
  </fieldset>
  {#if settings.vim}
    <fieldset class="palette-group shortcut-options vim-mappings">
      <legend>Vim key mappings</legend>
      <label for="vim-mappings">Custom Vim bindings</label>
      <p id="vim-mapping-help" class="muted setting-description">
        Enter one mapping per line. Use <code>nnoremap</code> for Normal, <code>inoremap</code> for Insert,
        <code>vnoremap</code> for Visual, and <code>onoremap</code> for operator-pending.
        Use <code>&lt;Nop&gt;</code> to disable a binding.
      </p>
      <textarea id="vim-mappings" aria-describedby="vim-mapping-help" rows="4" spellcheck="false" autocapitalize="off"
        placeholder={'inoremap jk <Esc>\nnnoremap <C-j> 5j'}
        value={vimDraft ?? settings.vimMappings ?? ''}
        oninput={(event) => { vimDraft = event.currentTarget.value; vimFeedback = ''; }}></textarea>
      <div class="shortcut-actions">
        <button class="secondary" disabled={vimDraft === undefined} onclick={saveVimMappings}>Save Vim mappings</button>
      </div>
      {#if vimFeedback}<p class="setting-description" role="status">{vimFeedback}</p>{/if}
    </fieldset>
  {/if}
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
            <ShortcutCapture title={row.title} onbinding={(binding) => change(row.id, binding)} oncancel={() => finish(row.id)} />
          {:else}
            <div class="shortcut-keys">
              {#each row.keys as key}<kbd>{key}</kbd>{:else}<small>Unassigned</small>{/each}
            </div>
            <div class="shortcut-actions">
              {#if row.canChange}
                <button class="secondary" data-shortcut-edit={row.id} aria-label={`Change shortcut for ${row.title}`} onclick={() => record(row.id)}>Change</button>
              {/if}
              {#if row.keys.length}
                <button class="secondary" aria-label={`Clear shortcut for ${row.title}`} onclick={() => { feedback = change(row.id, null) ?? ''; }}>Clear</button>
              {/if}
              {#if Object.hasOwn(settings.overrides, row.id)}
                <button class="secondary" aria-label={`Reset shortcut for ${row.title}`} onclick={() => { feedback = change(row.id, undefined) ?? ''; }}>Reset</button>
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  {#if contextualRows.length}
    <fieldset class="palette-group shortcut-options">
      <legend>Contextual shortcuts</legend>
      <p class="muted setting-description">These keys apply in the indicated view or tool.</p>
      <ul class="shortcut-list" aria-label="Contextual shortcuts">
        {#each contextualRows as row}
          <li>
            <div class="shortcut-label"><strong>{row.title}</strong><small>{row.group}</small></div>
            <div class="shortcut-keys">{#each row.keys as key}<kbd>{key}</kbd>{/each}</div>
          </li>
        {/each}
      </ul>
    </fieldset>
  {/if}
  {#if !rows.length && !contextualRows.length}
    <p class="muted setting-description">No matching shortcuts.</p>
  {/if}
</div>

<style>
  .vim-mappings textarea { width: 100%; font-family: monospace; resize: vertical; }
  .vim-mappings > * + * { margin-top: .4rem; }
</style>
