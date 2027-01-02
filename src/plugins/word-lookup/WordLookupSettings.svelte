<script lang="ts">import { t } from '../../lib/i18n.svelte';

  import { onMount } from 'svelte';
  import type { WordLookupSettings } from '../word-lookup';
  import type { DictionaryLibrary } from './library.svelte';
  import { bundledDictionary } from './dictionary';

  let { library, settings, onchange, openExternal }: {
    library: DictionaryLibrary;
    settings: WordLookupSettings;
    onchange: (settings: WordLookupSettings) => void;
    openExternal: (url: string) => void | Promise<void>;
  } = $props();

  const sources = [
    { name: 'Download German WordNet', url: 'https://raw.githubusercontent.com/hdaSprachtechnologie/odenet/master/odenet/wordnet/deWordNet.xml' },
    { name: 'Download Portuguese WordNet', url: 'https://github.com/own-pt/openWordnet-PT/releases/download/v1.1.0/own-pt-2026.04.07.tar.xz' },
    { name: 'More WordNet dictionaries', url: 'https://github.com/omwn/omw-data/releases/tag/v1.4' },
  ];
  let busy = $state(false);
  let status = $state('');
  let error = $state('');
  let input: HTMLInputElement;

  onMount(() => { void library.initialize().catch((reason) => { error = String(reason); }); });

  async function change(action: () => Promise<string>) {
    busy = true;
    status = error = '';
    try { status = await action(); }
    catch (reason) { error = reason instanceof Error ? reason.message : String(reason); }
    finally { busy = false; }
  }

  function importFile() {
    const file = input.files?.[0];
    input.value = '';
    if (file) void change(async () => t('Installed {name}.', { name: (await library.install(file)).label }));
  }
</script>

<div class="dictionary-settings">
  <label class="lookup-option">
    {t("Right-click lookup results")}
    <select value={settings.contextMenuDestination} onchange={(event) => {
      onchange({ ...settings, contextMenuDestination: event.currentTarget.value === 'sidebar' ? 'sidebar' : 'popup' });
    }}>
      <option value="popup">{t("Popup")}</option>
      <option value="sidebar">{t("Lookup sidebar")}</option>
    </select>
  </label>
  <label class="lookup-option"><input type="checkbox" checked={settings.panel}
    onchange={(event) => onchange({ ...settings, panel: event.currentTarget.checked })} /> {t("Show Lookup tab in the note sidebar")}</label>
  <h5>{t("Installed dictionaries")}</h5>
  <ul aria-label={t("Installed dictionaries")}>
    {#each library.packs as pack (pack.id)}
      <li>
        <div>
          <strong>{pack.id === 'bundled-english' ? t('English (bundled)') : pack.label}</strong>
          {#if pack.id === bundledDictionary.id}
            <p>{t("Open English WordNet 2025 · CC BY 4.0")}</p>
          {:else if pack.version || pack.license}
            <p>{[pack.version, pack.license].filter(Boolean).join(' · ')}</p>
          {/if}
        </div>
        {#if pack.id !== bundledDictionary.id}
          <button type="button" class="secondary" disabled={busy} aria-label={t('Remove {name}', { name: pack.label })}
            onclick={() => change(async () => { await library.remove(pack.id); return t('Removed {name}.', { name: pack.label }); })}>{t("Remove")}</button>
        {/if}
      </li>
    {/each}
  </ul>
  <h5>{t("Add a dictionary")}</h5>
  <p>{t("Install a WordNet WN-LMF .xml or .xml.gz file for offline lookup. For archives, extract the XML file first.")}</p>
  <div class="sources">
    {#each sources as source (source.url)}
      <button type="button" class="secondary" onclick={() => openExternal(source.url)}>{source.name}</button>
    {/each}
  </div>
  <input hidden type="file" accept=".xml,.gz" bind:this={input} onchange={importFile} />
  <button type="button" class="secondary" disabled={busy} onclick={() => input.click()}>{busy ? t('Working…') : t('Install dictionary from file…')}</button>
  {#if status}<p role="status">{status}</p>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
</div>

<style>
  .dictionary-settings { display: grid; gap: 9px; padding-block: 8px; }
  .lookup-option, .sources { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  h5 { margin: 4px 0 0; font-size: .9rem; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding-block: 5px; }
  li div { min-width: 0; overflow-wrap: anywhere; }
  .dictionary-settings > button { justify-self: start; }
</style>
