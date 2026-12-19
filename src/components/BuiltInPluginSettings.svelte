<script lang="ts">
  import { untrack } from 'svelte';
  import { loadBuiltInSettings, saveBuiltInSettings } from '../lib/built-in-settings';
  import type { GraphFilters, SavedGraphView, SettingsKind } from '../lib/built-in-settings';

  let { kind, project, onsave }: {
    kind: SettingsKind; project: string | null; onsave: () => void;
  } = $props();
  const initial = untrack(() => project);
  let journal = $state(loadBuiltInSettings(initial, 'journal'));
  let visual = $state(loadBuiltInSettings(initial, 'visual'));
  let relationships = $state(loadBuiltInSettings(initial, 'relationships'));
  let graphView = $state<SavedGraphView>(untrack(() => ({ name: '', ...visual.filters })));
  let editing = $state('');
  let status = $state('');
  let error = $state('');

  function run(action: () => void) {
    status = error = '';
    try { action(); onsave(); status = 'Settings saved.'; }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    run(() => {
      if (kind === 'journal') saveBuiltInSettings(project, kind, journal);
      if (kind === 'visual') saveBuiltInSettings(project, kind, {
        ...visual, grouping: visual.grouping.trim() || 'status', views: loadBuiltInSettings(project, 'visual').views,
      });
      if (kind === 'relationships') {
        const fields = new Set(['up', 'down', 'prev', 'next', 'same']);
        for (const field of ['up', 'down', 'prev', 'next', 'same'] as const) {
          const name = relationships[field].trim().toLowerCase();
          if (!name || /[\r\n\0]/u.test(name) || (name !== field && fields.has(name))) {
            throw new Error('Use a distinct property name for each relationship.');
          }
          fields.add(name);
          relationships[field] = name;
        }
        saveBuiltInSettings(project, kind, relationships);
      }
    });
  }

  function uniqueName(name: string, items: { name: string }[]) {
    const trimmed = name.trim();
    if (!trimmed || items.some((item) => item.name !== editing && item.name.toLowerCase() === trimmed.toLowerCase())) {
      throw new Error('Enter a unique name.');
    }
    return trimmed;
  }

  function editView(item?: SavedGraphView) {
    editing = item?.name ?? '';
    graphView = item ? { ...item } : { name: '', ...visual.filters };
  }

  function saveView(event: SubmitEvent) {
    event.preventDefault();
    run(() => {
      const current = loadBuiltInSettings(project, 'visual');
      const name = uniqueName(graphView.name, current.views);
      const views = [...current.views.filter((item) => item.name !== editing), { ...graphView, name }];
      saveBuiltInSettings(project, 'visual', { ...current, views });
      visual.views = views;
      editing = name;
    });
  }

  function removeView() {
    run(() => {
      const current = loadBuiltInSettings(project, 'visual');
      const views = current.views.filter(({ name }) => name !== editing);
      saveBuiltInSettings(project, 'visual', { ...current, views });
      visual.views = views;
      editView();
    });
  }
</script>

{#snippet graphFields(filters: GraphFilters)}
  <label>Filter by name or path <input bind:value={filters.query} maxlength="200" /></label>
  <label><input type="checkbox" bind:checked={filters.tags} /> Show tags</label>
  <label><input type="checkbox" bind:checked={filters.attachments} /> Show attachments</label>
  <label>Orphan notes <select bind:value={filters.orphans}>
    <option value="all">Show all nodes</option><option value="hide">Hide orphans</option><option value="only">Only orphans</option>
  </select></label>
  <label>Local graph hops <input type="number" bind:value={filters.hops} min="1" max="5" step="1" required /></label>
{/snippet}

<form class="plugin-fields" onsubmit={save}>
  {#if kind === 'journal'}
    {#each ['daily', 'weekly'] as period (period)}
      {@const key = period as 'daily' | 'weekly'}
      <fieldset class="plugin-fields">
        <legend>{key === 'daily' ? 'Daily notes' : 'Weekly notes'}</legend>
        <label>Folder <input bind:value={journal[key].folder} maxlength="240" placeholder="Project root" /></label>
        <label>Filename pattern <input bind:value={journal[key].pattern} maxlength="120" required /></label>
        <small>Use {key === 'daily' ? '{year}, {month}, and {day}' : '{year} and {week}'}.</small>
        <label>Template path <input bind:value={journal[key].template} maxlength="240" placeholder="Use the default template" /></label>
      </fieldset>
    {/each}
  {:else if kind === 'visual'}
    <label>Property board grouping <input bind:value={visual.grouping} maxlength="120" required /></label>
    <fieldset class="plugin-fields"><legend>Default graph filters</legend>{@render graphFields(visual.filters)}</fieldset>
  {:else if kind === 'relationships'}
    <label>Parent property <input bind:value={relationships.up} maxlength="120" required /></label>
    <label>Child property <input bind:value={relationships.down} maxlength="120" required /></label>
    <label>Previous note property <input bind:value={relationships.prev} maxlength="120" required /></label>
    <label>Next note property <input bind:value={relationships.next} maxlength="120" required /></label>
    <label>Peer property <input bind:value={relationships.same} maxlength="120" required /></label>
  {/if}
  <button type="submit" class="primary">Save settings</button>
</form>

{#if kind === 'visual'}
  <form class="plugin-fields saved-views" onsubmit={saveView}>
    <label>Saved graph view <select value={editing} onchange={(event) => editView(visual.views.find(({ name }) => name === event.currentTarget.value))}>
      <option value="">New view</option>
      {#each visual.views as item (item.name)}<option value={item.name}>{item.name}</option>{/each}
    </select></label>
    <label>View name <input bind:value={graphView.name} maxlength="80" required /></label>
    {@render graphFields(graphView)}
    <div class="actions">
      <button type="submit" class="primary">Save view</button>
      {#if editing}<button type="button" class="secondary" onclick={removeView}>Remove view</button>{/if}
    </div>
  </form>
{/if}
{#if error}<p class="modal-error" role="alert">{error}</p>{/if}
{#if status}<p role="status">{status}</p>{/if}

<style>
  .plugin-fields { display: grid; gap: 8px; min-width: 0; }
  .plugin-fields label { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .plugin-fields :is(input, select) { max-width: 100%; }
  .plugin-fields fieldset { padding: 8px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); }
  .saved-views { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--line); }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; }
</style>
