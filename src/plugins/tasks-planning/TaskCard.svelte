<script lang="ts">
  import { noteTitle } from '../../lib/paths';
  import { taskPriorities, taskStatuses } from './metadata';
  import type { TaskStatus } from './metadata';
  import type { PlannedTask } from './tasks';

  let { task, today, busy, blocked, eventLabel, draggable = false, onstatus, onedit, onopen, ondragstart, ondragend }: {
    task: PlannedTask; today: string; busy: boolean; blocked?: string; eventLabel?: string; draggable?: boolean;
    onstatus: (task: PlannedTask, status: TaskStatus) => void;
    onedit: (task: PlannedTask) => void; onopen: (task: PlannedTask) => void;
    ondragstart?: (event: DragEvent, task: PlannedTask) => void; ondragend?: () => void;
  } = $props();
  const priority = $derived(taskPriorities.find(({ id }) => id === task.priority));
  const title = $derived(task.title || 'Untitled task');
</script>

<li class="task-card" class:completed={task.checked} {draggable}
  ondragstart={(event) => ondragstart?.(event, task)} ondragend={() => ondragend?.()}>
  <div class="task-main">
    <input type="checkbox" aria-label={task.checked ? 'Reopen ' + title : 'Complete ' + title} checked={task.checked}
      disabled={busy} onchange={(event) => { event.currentTarget.checked = task.checked; onstatus(task, task.checked ? 'todo' : 'done'); }} />
    <button type="button" class="task-title" title={title} aria-label={'Edit ' + title} disabled={busy} onclick={() => onedit(task)}>{title}</button>
  </div>
  <div class="task-detail">
    <button class="task-link" type="button" title={task.path} aria-label={'Open note for ' + title} disabled={busy} onclick={() => onopen(task)}>{noteTitle(task.path)}</button>
    {#if eventLabel}<span>{eventLabel}</span>{/if}
    {#if task.due}<span class:overdue={!task.checked && task.due < today}>Due <time datetime={task.due}>{task.due}</time></span>{/if}
    {#if task.scheduled}<span>Scheduled <time datetime={task.scheduled}>{task.scheduled}</time></span>{/if}
    {#if task.start}<span>Starts <time datetime={task.start}>{task.start}</time></span>{/if}
    {#if task.completed && task.checked}<span>Done <time datetime={task.completed}>{task.completed}</time></span>{/if}
    {#if priority?.symbol}<span class="priority" data-priority={priority.id}>{priority.label} priority</span>{/if}
    {#if task.repeat}<span title={task.repeat}>↻ {task.repeat}</span>{/if}
    {#if blocked}<span class="blocked">Blocked · {blocked}</span>{/if}
  </div>
  <select aria-label={'Status for ' + title} value={task.status} disabled={busy}
    onchange={(event) => { const next = event.currentTarget.value as TaskStatus; event.currentTarget.value = task.status; onstatus(task, next); }}>
    {#each taskStatuses as status (status.id)}<option value={status.id}>{status.label}</option>{/each}
  </select>
</li>

<style>
  .task-card { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: 3px 8px; padding: 8px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); background: var(--surface); }
  .task-card[draggable='true'] { cursor: grab; }
  .task-main { display: flex; align-items: start; min-width: 0; gap: 5px; }
  .task-main input { margin-top: 3px; }
  .task-title { padding: 0; text-align: start; color: var(--text); font-weight: 650; overflow-wrap: anywhere; }
  .task-title:hover, .task-link:hover { text-decoration: underline; }
  .completed .task-title { color: var(--muted); }
  .task-detail { display: flex; min-width: 0; flex-wrap: wrap; gap: 3px 9px; color: var(--muted); font-size: .78em; grid-column: 1 / -1; }
  .task-detail span { overflow-wrap: anywhere; }
  .task-link { color: var(--accent); padding: 0; overflow-wrap: anywhere; text-align: start; }
  select { grid-column: 2; grid-row: 1; font-size: .76em; padding: 2px 4px; }
  .overdue, .blocked, .priority[data-priority='highest'], .priority[data-priority='high'] { color: var(--warning); }
</style>
