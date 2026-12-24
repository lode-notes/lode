<script lang="ts">
  import { commandLabel } from '../lib/command-labels.svelte';
  import { t } from '../lib/i18n.svelte';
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
    const builtIn = shortcutCatalog.map((item) => ({ ...item, title: commandLabel(item.title), group: commandLabel(item.group), keywords: item.title }));
    const available = new Map([...builtIn, ...additional].map((item) =>
      [item.id, { ...item, canChange: true }]));
    const inactive = Object.keys(settings.overrides).filter((id) => !available.has(id)).map((id) =>
      ({ id, title: commandTitles.get(id) ?? id, group: t('Unavailable commands'), canChange: false }));
    return rankEntries([...available.values(), ...inactive].map((item) => {
      const keys = bindingsFor(settings, item.id).map((key) => formatChord(key));
      return { ...item, keys, detail: item.group, keywords: `${keys.join(' ')} ${'keywords' in item ? item.keywords ?? '' : ''}` };
    }), query);
  });
  const contextualRows = $derived(rankEntries([...contextualShortcuts.map((item) => ({ ...item, title: commandLabel(item.title), group: commandLabel(item.group) })), ...contextual].map((item) => {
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
    <legend>{t('Keyboard behavior')}</legend>
    <div class="settings-row settings-group-row">
      <label for="shortcut-tab-switch">{t('Switch note tab behavior')}</label>
      <select id="shortcut-tab-switch" class="secondary" value={settings.tabSwitch} onchange={(event) =>
        onchange({ ...settings, tabSwitch: event.currentTarget.value === 'cycle' ? 'cycle' : 'recent' })}>
        <option value="recent">{t('Toggle between last two')}</option>
        <option value="cycle">{t('Cycle through open tabs')}</option>
      </select>
    </div>
    <div class="settings-row settings-group-row">
      <div>
        <label for="shortcut-vim">{t('Vim-style editing')}</label>
        {#if settings.vim}<p class="muted setting-description"><kbd>{t("i")}</kbd> {t("for Insert,")} <kbd>{t("v")}</kbd> {t("for Visual,")} <kbd>{t("Esc")}</kbd> {t("for Normal.")}</p>{/if}
      </div>
      <input id="shortcut-vim" type="checkbox" class="settings-switch" checked={settings.vim}
        onchange={(event) => onchange({ ...settings, vim: event.currentTarget.checked })} />
    </div>
    {#if settings.vim}
      <div class="settings-row settings-group-row">
        <div>
          <label for="shortcut-vim-clipboard">{t('Use system clipboard for Vim')}</label>
          <p id="shortcut-vim-clipboard-help" class="muted setting-description">
            {t("Yank with")} <kbd>{t("y")}</kbd> {t("and paste with")} <kbd>{t("p")}</kbd> {t("across apps. Use")} <kbd>{t("\"\"p")}</kbd> {t("to put text from Vim's unnamed register.")}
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
      <legend>{t('Vim key mappings')}</legend>
      <label for="vim-mappings">{t('Custom Vim bindings')}</label>
      <p id="vim-mapping-help" class="muted setting-description">
        {t("Enter one mapping per line. Use")} <code>nnoremap</code> {t("for Normal,")} <code>inoremap</code> {t("for Insert,")}
        <code>vnoremap</code> {t("for Visual, and")} <code>onoremap</code> {t("for operator-pending.\n        Use")} <code>&lt;Nop&gt;</code> {t("to disable a binding.")}
      </p>
      <textarea id="vim-mappings" aria-describedby="vim-mapping-help" rows="4" spellcheck="false" autocapitalize="off"
        placeholder={'inoremap jk <Esc>\nnnoremap <C-j> 5j'}
        value={vimDraft ?? settings.vimMappings ?? ''}
        oninput={(event) => { vimDraft = event.currentTarget.value; vimFeedback = ''; }}></textarea>
      <div class="shortcut-actions">
        <button class="secondary" disabled={vimDraft === undefined} onclick={saveVimMappings}>{t('Save Vim mappings')}</button>
      </div>
      {#if vimFeedback}<p class="setting-description" role="status">{vimFeedback}</p>{/if}
    </fieldset>
  {/if}
  <div class="shortcut-search">
    <label class="shortcut-search-field"><Search size={16} aria-hidden="true" />
      <input type="search" aria-label={t('Search keyboard shortcuts')} data-shortcut-search bind:this={search} bind:value={query}
        placeholder={t('Search actions or keys')} />
    </label>
    {#if Object.keys(settings.overrides).length}
      <button class="secondary" onclick={() => { recording = undefined; feedback = ''; onchange({ ...settings, overrides: {} }); search?.focus(); }}>{t('Reset shortcuts')}</button>
    {/if}
  </div>
  {#if feedback}<p class="modal-error" role="status">{feedback}</p>{/if}
  {#if rows.length}
    <ul class="shortcut-list" aria-label={t("Remappable shortcuts")} bind:this={list}>
      {#each rows as row (row.id)}
        <li>
          <div class="shortcut-label"><strong>{row.title}</strong><small>{row.group}</small></div>
          {#if recording === row.id}
            <ShortcutCapture title={row.title} onbinding={(binding) => change(row.id, binding)} oncancel={() => finish(row.id)} />
          {:else}
            <div class="shortcut-keys">
              {#each row.keys as key}<kbd>{key}</kbd>{:else}<small>{t('Unassigned')}</small>{/each}
            </div>
            <div class="shortcut-actions">
              {#if row.canChange}
                <button class="secondary" data-shortcut-edit={row.id} aria-label={t('Change shortcut for {title}', { title: row.title })} onclick={() => record(row.id)}>{t('Change')}</button>
              {/if}
              {#if row.keys.length}
                <button class="secondary" aria-label={t('Clear shortcut for {title}', { title: row.title })} onclick={() => { feedback = change(row.id, null) ?? ''; }}>{t('Clear')}</button>
              {/if}
              {#if Object.hasOwn(settings.overrides, row.id)}
                <button class="secondary" aria-label={t('Reset shortcut for {title}', { title: row.title })} onclick={() => { feedback = change(row.id, undefined) ?? ''; }}>{t('Reset')}</button>
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  {#if contextualRows.length}
    <fieldset class="palette-group shortcut-options">
      <legend>{t('Contextual shortcuts')}</legend>
      <p class="muted setting-description">{t('These keys apply in the indicated view or tool.')}</p>
      <ul class="shortcut-list" aria-label={t("Contextual shortcuts")}>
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
    <p class="muted setting-description">{t('No matching shortcuts.')}</p>
  {/if}
</div>

<style>
  .vim-mappings textarea { width: 100%; font-family: monospace; resize: vertical; }
  .vim-mappings > * + * { margin-top: .4rem; }
</style>
