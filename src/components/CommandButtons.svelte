<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { untrack } from 'svelte';
  import { rankEntries, type PaletteEntry } from '../lib/commands';
  import { commandButtonLabel, panelButtonLocations, type CommandButton, type PanelButtonLocation } from '../lib/panel-buttons';

  let { buttons, commands, initialLocation, onsave, onremove }: {
    buttons: readonly CommandButton[];
    commands: readonly PaletteEntry[];
    initialLocation: PanelButtonLocation;
    onsave: (button: CommandButton) => void;
    onremove: (id: string) => void;
  } = $props();

  let editing = $state<string>();
  let query = $state('');
  let commandId = $state('');
  let label = $state('');
  let location = $state<PanelButtonLocation>(untrack(() => initialLocation));
  let status = $state('');

  const existing = $derived(buttons.find(({ id }) => id === editing));
  const selected = $derived(commands.find(({ id }) => commandId === id) ??
    (existing?.command.id === commandId ? existing.command : undefined));
  const matching = $derived(rankEntries(commands, query));

  function edit(button?: CommandButton) {
    editing = button?.id;
    query = '';
    commandId = button?.command.id ?? '';
    label = button?.label ?? '';
    location = button?.location ?? initialLocation;
    status = '';
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!selected) return;
    const button = {
      id: existing?.id ?? crypto.randomUUID(), command: { id: selected.id, title: selected.title },
      label: label.trim(), location, visible: existing?.visible ?? true,
    };
    onsave(button);
    edit(button);
    status = t('Button saved.');
  }

  function remove(button: CommandButton) {
    onremove(button.id);
    edit();
    status = t('Button removed.');
  }
</script>

<div class="modal-form">
  {#if buttons.length}
    <label>
      {t("Saved button")}
      <select value={editing ?? ''} onchange={(event) => edit(buttons.find(({ id }) => id === event.currentTarget.value))}>
        <option value="">{t('New button')}</option>
        {#each buttons as button (button.id)}
          <option value={button.id}>{commandButtonLabel(button)} · {panelButtonLocations[button.location]}</option>
        {/each}
      </select>
    </label>
  {/if}
  <form class="button-fields" onsubmit={submit}>
    <label>{t("Search commands")}<input type="search" bind:value={query} data-command-button-search autocomplete="off" /></label>
    <label>
      {t("Command")}
      <select size="6" aria-label={t('Command')} bind:value={commandId} required>
        <option value="" disabled>{matching.length ? t('Choose a command') : t('No matching commands')}</option>
        {#if selected && !matching.some(({ id }) => id === selected.id)}
          <option value={selected.id}>{selected.title}</option>
        {/if}
        {#each matching as command (command.id)}
          <option value={command.id} title={command.unavailable}>{command.title} · {command.detail}</option>
        {/each}
      </select>
    </label>
    <label>{t("Button label (optional)")}<input bind:value={label} placeholder={selected?.title ?? ''} maxlength="80" /></label>
    <label>
      {t("Location")}
      <select bind:value={location}>
        {#each Object.entries(panelButtonLocations) as [id, title] (id)}
          <option value={id}>{title}</option>
        {/each}
      </select>
    </label>
    <div class="button-actions">
      {#if existing}
        <button class="secondary" type="button" onclick={() => remove(existing)}>{t('Remove button')}</button>
      {/if}
      <button class="primary" type="submit" disabled={!selected}>{existing ? t('Save changes') : t('Add button')}</button>
    </div>
    {#if status}<span role="status">{status}</span>{/if}
  </form>
</div>

<style>
  .button-fields { display: grid; min-width: 0; gap: 10px; }
  .button-fields label, .modal-form > label { display: grid; gap: 4px; min-width: 0; }
  .button-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  select[size] { width: 100%; max-width: 100%; }
</style>
