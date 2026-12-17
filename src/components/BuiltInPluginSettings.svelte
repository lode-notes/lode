<script lang="ts">
  import { untrack } from 'svelte';
  import { loadBuiltInSettings, plannerViews, saveBuiltInSettings } from '../lib/built-in-settings';
  import type { GraphFilters, PublishProfile, SavedGraphView, SettingsKind } from '../lib/built-in-settings';

  let { kind, project, notes, onsave }: {
    kind: SettingsKind; project: string | null; notes: string[]; onsave: () => void;
  } = $props();
  const initial = untrack(() => project);
  let journal = $state(loadBuiltInSettings(initial, 'journal'));
  let tasks = $state(loadBuiltInSettings(initial, 'tasks'));
  let flashcards = $state(loadBuiltInSettings(initial, 'flashcards'));
  let visual = $state(loadBuiltInSettings(initial, 'visual'));
  let relationships = $state(loadBuiltInSettings(initial, 'relationships'));
  let profiles = $state(loadBuiltInSettings(initial, 'publish'));
  let profile = $state<PublishProfile>({ name: '', title: '', notes: [], images: true });
  let graphView = $state<SavedGraphView>(untrack(() => ({ name: '', ...visual.filters })));
  let editing = $state('');
  let noteQuery = $state('');
  let status = $state('');
  let error = $state('');
  const weekdays = new Intl.DateTimeFormat(undefined, { weekday: 'long' });
  const viewLabels = { inbox: 'Inbox', calendar: 'Calendar', agenda: 'Agenda', board: 'Kanban' };

  function run(action: () => void) {
    status = error = '';
    try { action(); onsave(); status = 'Settings saved.'; }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    run(() => {
      if (kind === 'journal') saveBuiltInSettings(project, kind, journal);
      if (kind === 'tasks') saveBuiltInSettings(project, kind, tasks);
      if (kind === 'flashcards') saveBuiltInSettings(project, kind, flashcards);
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

  function editProfile(item?: PublishProfile) {
    editing = item?.name ?? '';
    profile = item ? { ...item, notes: [...item.notes] } : { name: '', title: '', notes: [], images: true };
  }

  function editView(item?: SavedGraphView) {
    editing = item?.name ?? '';
    graphView = item ? { ...item } : { name: '', ...visual.filters };
  }

  function saveProfile(event: SubmitEvent) {
    event.preventDefault();
    run(() => {
      const current = loadBuiltInSettings(project, 'publish');
      const name = uniqueName(profile.name, current);
      const next = [...current.filter((item) => item.name !== editing), { ...profile, name, title: profile.title.trim() }];
      saveBuiltInSettings(project, 'publish', next);
      profiles = next;
      editing = name;
    });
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

  function removeProfile() {
    run(() => {
      const next = loadBuiltInSettings(project, 'publish').filter(({ name }) => name !== editing);
      saveBuiltInSettings(project, 'publish', next);
      profiles = next;
      editProfile();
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

{#if kind === 'publish'}
  <form class="plugin-fields" onsubmit={saveProfile}>
    <label>Export profile <select value={editing} onchange={(event) => editProfile(profiles.find(({ name }) => name === event.currentTarget.value))}>
      <option value="">New profile</option>
      {#each profiles as item (item.name)}<option value={item.name}>{item.name}</option>{/each}
    </select></label>
    <label>Profile name <input required maxlength="80" bind:value={profile.name} /></label>
    <label>Website title <input maxlength="160" bind:value={profile.title} /></label>
    <label><input type="checkbox" bind:checked={profile.images} /> Include referenced local images</label>
    <label>Find notes to include <input type="search" bind:value={noteQuery} /></label>
    <fieldset class="note-choices">
      <legend>Notes to publish ({profile.notes.length})</legend>
      {#each notes.filter((path) => path.toLowerCase().includes(noteQuery.trim().toLowerCase())) as path (path)}
        <label><input type="checkbox" checked={profile.notes.includes(path)} onchange={(event) => {
          profile.notes = event.currentTarget.checked ? [...profile.notes, path] : profile.notes.filter((note) => note !== path);
        }} /> {path}</label>
      {/each}
    </fieldset>
    <div class="actions">
      <button type="submit" class="primary">Save profile</button>
      {#if editing}<button type="button" class="secondary" onclick={removeProfile}>Remove profile</button>{/if}
    </div>
  </form>
{:else}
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
    {:else if kind === 'tasks'}
      {#if project}<label>Default task inbox note <input bind:value={tasks.inbox} maxlength="240" required /></label>{/if}
      <label>Default planner view <select bind:value={tasks.view}>
        {#each plannerViews as view (view)}<option value={view}>{viewLabels[view]}</option>{/each}
      </select></label>
      <label>First day of the week <select bind:value={tasks.weekStart}>
        {#each Array.from({ length: 7 }, (_, day) => day) as day (day)}<option value={day}>{weekdays.format(new Date(2023, 0, day + 1))}</option>{/each}
      </select></label>
    {:else if kind === 'flashcards'}
      <label>Daily new-card limit <input type="number" bind:value={flashcards.newLimit} min="0" max="10000" step="1" required /></label>
      <label>Daily review limit <input type="number" bind:value={flashcards.reviewLimit} min="0" max="10000" step="1" required /></label>
      <small>Use 0 for unlimited.</small>
      <label>Scheduling preset <select bind:value={flashcards.preset}>
        <option value="frequent">Frequent</option><option value="balanced">Balanced</option><option value="relaxed">Relaxed</option>
      </select></label>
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
{/if}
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
  .note-choices { max-height: 240px; overflow: auto; overflow-wrap: anywhere; }
  .saved-views { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--line); }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; }
</style>
