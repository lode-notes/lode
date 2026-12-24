<script lang="ts">
  import { onMount } from 'svelte';
  import { interfaceLanguages, language, systemLanguageOption, t, type LanguagePreference } from '../lib/i18n.svelte';

  let { onchoose }: { onchoose: (preference: LanguagePreference) => void } = $props();
  let dialog: HTMLDialogElement;
  let preference = $state(language.preference);
  const systemOption = $derived(systemLanguageOption());
  onMount(() => { dialog.showModal(); });
</script>

<dialog bind:this={dialog} aria-labelledby="first-launch-language" oncancel={(event) => event.preventDefault()}>
  <header class="modal-heading">
    <h2 id="first-launch-language">{t('Interface language')}</h2>
  </header>
  <form class="modal-form" onsubmit={(event) => { event.preventDefault(); onchoose(preference); }}>
    <select aria-labelledby="first-launch-language" bind:value={preference}>
      <option value="system" lang={systemOption.code} dir={systemOption.direction}>{systemOption.label}</option>
      {#each interfaceLanguages as { code, name, direction } (code)}
        <option value={code} lang={code} dir={direction}>{name}</option>
      {/each}
    </select>
    <button class="primary" type="submit">{t('Save')}</button>
  </form>
</dialog>
