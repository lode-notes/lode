<script lang="ts">
  import { untrack } from 'svelte';
  import DocsLink from '../../components/DocsLink.svelte';
  import { defaultTasks } from '../../lib/built-in-settings';
  import type { Workspace } from '../../lib/workspace.svelte';
  import { taskPriorities } from './metadata';
  import type { TaskPriority } from './metadata';
  import { repeatPresets } from './recurrence';
  import type { PlannedTask, TaskDetails } from './tasks';

  let { model, task, initialNote, initialDay, inbox = defaultTasks.inbox, busy, onsubmit, oncancel }: {
    model: Workspace; task?: PlannedTask; initialNote?: string; initialDay?: string; busy: boolean;
    inbox?: string;
    onsubmit: (details: TaskDetails, path?: string) => void; oncancel: () => void;
  } = $props();
  const choices = $props.id();
  let title = $state(untrack(() => task?.title ?? ''));
  let priority = $state<TaskPriority>(untrack(() => task?.priority ?? 'normal'));
  let due = $state(untrack(() => task?.due ?? ''));
  let scheduled = $state(untrack(() => task ? task.scheduled ?? '' : initialDay ?? ''));
  let start = $state(untrack(() => task?.start ?? ''));
  let repeat = $state(untrack(() => task?.repeat ?? ''));
  let id = $state(untrack(() => task?.parts.fields.id ?? ''));
  let dependencies = $state(untrack(() => task?.parts.fields.dependencies ?? ''));
  let path = $state(untrack(() => {
    if (model.vault && (inbox !== defaultTasks.inbox || initialNote?.toLowerCase() === inbox.toLowerCase())) return '';
    if (initialNote && model.notes.some((entry) => entry.path === initialNote)) return initialNote;
    return model.vault ? '' : model.notes[0]?.path ?? '';
  }));
</script>

<form class="task-form" onsubmit={(event) => { event.preventDefault(); onsubmit({ title, priority, due, scheduled, start, repeat, id, dependencies }, path || undefined); }}>
  <h3>{task ? 'Edit task' : 'Add task'}</h3>
  <label>Task title <input required maxlength="2000" bind:value={title} /></label>
  {#if !task}
    <label>Save in
      <select bind:value={path}>
        {#if model.vault}<option value="">{inbox}</option>{/if}
        {#each model.notes as { path: note } (note)}
          {#if !model.vault || note.toLowerCase() !== inbox.toLowerCase()}<option value={note}>{note}</option>{/if}
        {/each}
      </select>
    </label>
  {/if}
  <div class="fields">
    <label>Due date <input type="date" min="0001-01-01" max="9999-12-31" bind:value={due} /></label>
    <label>Scheduled date <input type="date" min="0001-01-01" max="9999-12-31" bind:value={scheduled} /></label>
    <label>Start date <input type="date" min="0001-01-01" max="9999-12-31" bind:value={start} /></label>
    <label>Priority <select bind:value={priority}>
      {#each taskPriorities as item (item.id)}<option value={item.id}>{item.label}</option>{/each}
    </select></label>
  </div>
  <label>Repeat <input placeholder="No recurrence" list={choices} maxlength="120" bind:value={repeat} /></label>
  <datalist id={choices}>{#each repeatPresets as rule (rule)}<option value={rule}></option>{/each}</datalist>
  <details class="muted">
    <summary>Repeat rule examples</summary>
    <p>Try <code>every week on Monday and Thursday</code>. Add <code>when done</code> to repeat from completion. See <DocsLink path="/workflows/tasks/#store-dates-and-recurrence-in-markdown">how recurrence is stored in Markdown</DocsLink>.</p>
  </details>
  <details open={Boolean(task?.parts.fields.id || task?.parts.fields.dependencies)}>
    <summary>Task dependencies</summary>
    <div class="fields">
      <label>Task ID <input placeholder="review-draft" maxlength="80" bind:value={id} /></label>
      <label>Prerequisite task IDs <input placeholder="draft, fact-check" maxlength="500" bind:value={dependencies} /></label>
    </div>
  </details>
  <div class="task-actions">
    <button class="primary" type="submit" disabled={busy || !title.trim()}>{task ? 'Save task' : 'Add task'}</button>
    <button class="secondary" type="button" disabled={busy} onclick={oncancel}>Cancel</button>
  </div>
</form>

<style>
  .task-form { display: grid; gap: 7px; border: 1px solid var(--line); padding: 10px; border-radius: var(--lode-control-radius); }
  h3, p { margin: 0; }
  label { display: grid; gap: 3px; font-size: .86em; min-width: 0; }
  input, select { min-width: 0; }
  .fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(140px, 100%), 1fr)); gap: 8px; }
  .task-actions { display: flex; gap: 5px; }
  details { font-size: .8em; }
</style>
