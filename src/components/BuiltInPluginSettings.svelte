<script lang="ts">
  import { language, t } from '../lib/i18n.svelte';
  import { untrack } from 'svelte';
  import { journalFields, journalKinds, loadBuiltInSettings, saveBuiltInSettings } from '../lib/built-in-settings';
  import type { SettingsKind } from '../lib/built-in-settings';
  import { calendarDate } from '../lib/journal';

  let { kind, project, onsave }: {
    kind: SettingsKind; project: string | null; onsave: () => void;
  } = $props();
  const initial = untrack(() => project);
  let journal = $state(loadBuiltInSettings(initial, 'journal'));
  let relationships = $state(loadBuiltInSettings(initial, 'relationships'));
  let status = $state('');
  let error = $state('');
  const weekdayFormat = $derived(new Intl.DateTimeFormat(language.current, { weekday: 'long' }));
  const weekdays = $derived(Array.from({ length: 7 }, (_, day) => weekdayFormat.format(calendarDate(2024, 0, day + 7))));
  const periodLabels = $derived({ daily: t('Daily notes'), weekly: t('Weekly notes'), monthly: t('Monthly notes'), yearly: t('Yearly notes') });

  function run(action: () => void) {
    status = error = '';
    try { action(); onsave(); status = t('Settings saved.'); }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    run(() => {
      if (kind === 'journal') saveBuiltInSettings(project, kind, journal);
      if (kind === 'relationships') {
        const fields = new Set(['up', 'down', 'prev', 'next', 'same']);
        for (const field of ['up', 'down', 'prev', 'next', 'same'] as const) {
          const name = relationships[field].trim().toLowerCase();
          if (!name || /[\r\n\0]/u.test(name) || (name !== field && fields.has(name))) {
            throw new Error(t('Use a distinct property name for each relationship.'));
          }
          fields.add(name);
          relationships[field] = name;
        }
        saveBuiltInSettings(project, kind, relationships);
      }
    });
  }
</script>

<form class="plugin-fields" onsubmit={save}>
  {#if kind === 'journal'}
    <fieldset class="plugin-fields">
      <legend>{t('Journal calendar')}</legend>
      <label>{t('First day of the week')}
        <select bind:value={journal.firstDay}>
          {#each weekdays as weekday, day (day)}
            <option value={day}>{weekday}</option>
          {/each}
        </select>
      </label>
    </fieldset>
    {#each journalKinds as key (key)}
      <fieldset class="plugin-fields">
        <legend>{periodLabels[key]}</legend>
        <label>{t("Folder")} <input bind:value={journal[key].folder} maxlength="240" placeholder={t('Project root')} /></label>
        <label>{t("Filename pattern")} <input bind:value={journal[key].pattern} maxlength="120" required /></label>
        <small>{t('Use {fields}.', { fields: journalFields[key].map((field) => `{${field}}`).join(', ') })}</small>
        <label>{t("Template path")} <input bind:value={journal[key].template} maxlength="240" placeholder={t('Use the default template')} /></label>
      </fieldset>
    {/each}
  {:else if kind === 'relationships'}
    <label>{t("Parent property")} <input bind:value={relationships.up} maxlength="120" required /></label>
    <label>{t("Child property")} <input bind:value={relationships.down} maxlength="120" required /></label>
    <label>{t("Previous note property")} <input bind:value={relationships.prev} maxlength="120" required /></label>
    <label>{t("Next note property")} <input bind:value={relationships.next} maxlength="120" required /></label>
    <label>{t("Peer property")} <input bind:value={relationships.same} maxlength="120" required /></label>
  {/if}
  <button type="submit" class="primary">{t('Save settings')}</button>
</form>

{#if error}<p class="modal-error" role="alert">{error}</p>{/if}
{#if status}<p role="status">{status}</p>{/if}

<style>
  .plugin-fields { display: grid; gap: 8px; min-width: 0; }
  .plugin-fields label { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .plugin-fields input { max-width: 100%; }
  .plugin-fields fieldset { padding: 8px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); }
</style>
