<script lang="ts">
  import { untrack } from 'svelte';
  import CalendarDays from '@lucide/svelte/icons/calendar-days';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Columns2 from '@lucide/svelte/icons/columns-2';
  import Inbox from '@lucide/svelte/icons/inbox';
  import List from '@lucide/svelte/icons/list';
  import Plus from '@lucide/svelte/icons/plus';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import { calendarDate, shiftDay } from '../../lib/journal';
  import type { JournalKind } from '../../lib/journal';
  import { defaultTasks } from '../../lib/built-in-settings';
  import type { TaskSettings } from '../../lib/built-in-settings';
  import { templateDate } from '../../lib/templates';
  import type { Workspace } from '../../lib/workspace.svelte';
  import { taskPriorities, taskStatuses } from './metadata';
  import type { TaskPriority, TaskStatus } from './metadata';
  import { taskDate } from './recurrence';
  import { changeTaskStatus, editTaskDetails, newTaskLine, saveTaskEdits } from './tasks';
  import type { PlannedTask, TaskDetails } from './tasks';
  import { compareTasks, taskEvents, taskKey } from './timeline';
  import type { PlanningDate, TaskEvent } from './timeline';
  import TaskCalendar from './TaskCalendar.svelte';
  import TaskCard from './TaskCard.svelte';
  import TaskForm from './TaskForm.svelte';

  let { model, settings = defaultTasks, tasks, blocked, initialNote, initialCalendarDate, initialFilter, createTask, onopen, onrefresh, onjournal }: {
    model: Workspace; initialNote?: string; initialCalendarDate?: Date;
    tasks: readonly PlannedTask[]; blocked: ReadonlyMap<PlannedTask, string>;
    settings?: TaskSettings;
    initialFilter?: 'today' | 'upcoming' | 'overdue'; createTask?: boolean;
    onopen: (task: PlannedTask) => void; onrefresh: () => void | Promise<void>;
    onjournal?: (kind: JournalKind, date: Date) => void | Promise<void>;
  } = $props();

  const views = [
    { id: 'inbox', title: 'Inbox', icon: Inbox },
    { id: 'calendar', title: 'Calendar', icon: CalendarDays },
    { id: 'agenda', title: 'Agenda', icon: List },
    { id: 'board', title: 'Kanban', icon: Columns2 },
  ] as const;
  const dragType = 'application/x-lode-planned-task';
  const pageSize = 40;
  const readableDay = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' });
  const now = new Date();
  const today = templateDate(now);
  const calendarStart = untrack(() => initialCalendarDate ?? now);
  let view = $state<typeof views[number]['id']>(untrack(() => initialCalendarDate ? 'calendar' : initialFilter ? 'inbox' : settings.view));
  let query = $state('');
  let priority = $state<TaskPriority | ''>('');
  let showDone = $state(false);
  let dateMode = $state<PlanningDate>('all');
  let inboxFilter = $state(untrack(() => initialFilter ?? ''));
  let dependencyFilter = $state('');
  let month = $state(calendarDate(calendarStart.getFullYear(), calendarStart.getMonth(), 1));
  let day = $state(templateDate(calendarStart));
  let agendaStart = $state(today);
  let agendaLength = $state(7);
  let form = $state.raw<{ task?: PlannedTask; day?: string } | undefined>(untrack(() => createTask ? {} : undefined));
  let dragging = $state.raw<PlannedTask>();
  let dropStatus = $state<TaskStatus>();
  let limit = $state(pageSize);
  let saving = $state(false);
  let error = $state('');
  let feedback = $state('');
  const busy = $derived(saving || model.busy);
  const matches = $derived.by(() => {
    const words = query.toLowerCase().trim().split(/\s+/u).filter(Boolean);
    return tasks.filter((task) => {
      if (priority && task.priority !== priority) return false;
      const text = (task.title + ' ' + task.path + ' ' + (task.repeat ?? '')).toLowerCase();
      return words.every((word) => text.includes(word));
    }).sort(compareTasks);
  });
  const visible = $derived(matches.filter((task) => showDone || !task.checked));
  const columns = $derived(taskStatuses.map((lane) => ({ ...lane, tasks: matches.filter((task) => task.status === lane.id) })));
  const events = $derived(taskEvents(visible, dateMode));
  const selectedDate = $derived(taskDate(day) ?? now);
  const selectedEvents = $derived(events.get(day) ?? []);
  const agendaDays = $derived.by(() => {
    const start = taskDate(agendaStart) ?? now;
    return Array.from({ length: agendaLength }, (_, step) => shiftDay(start, step))
      .filter((date) => date.getFullYear() <= 9999).map((date) => ({ date, tasks: events.get(templateDate(date)) ?? [] }));
  });
  const agendaCount = $derived(agendaDays.reduce((total, current) => total + current.tasks.length, 0));
  const inbox = $derived(visible.filter((task) => {
    if (dependencyFilter === 'blocked' && !blocked.has(task)) return false;
    if (dependencyFilter === 'unblocked' && (task.checked || blocked.has(task))) return false;
    if (inboxFilter === 'overdue') return !task.checked && task.due && task.due < today;
    const dates = [task.due, task.scheduled, task.start];
    if (inboxFilter === 'today') return dates.includes(today);
    return inboxFilter !== 'upcoming' || dates.some((date) => date && date > today);
  }));
  const overdue = $derived(inbox.filter((task) => !task.checked && task.due && task.due < today).length);

  function switchView(next: typeof view) {
    view = next;
    limit = pageSize;
    endDrag();
  }

  function chooseMonth(next: Date) {
    month = next;
    if (!day.startsWith(templateDate(next).slice(0, 7))) day = templateDate(next);
    limit = pageSize;
  }

  function shiftAgenda(by: number) {
    const shifted = shiftDay(taskDate(agendaStart) ?? now, by);
    if (shifted.getFullYear() >= 1 && shifted.getFullYear() <= 9999) agendaStart = templateDate(shifted);
    limit = pageSize;
  }

  function edit(task?: PlannedTask) {
    error = feedback = '';
    form = { task, day: view === 'calendar' ? day : undefined };
  }

  async function mutate(action: () => Promise<void>, success?: string) {
    if (busy) return;
    saving = true;
    error = feedback = '';
    try { await action(); if (success) feedback = success; }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
    finally { saving = false; }
  }

  function save(details: TaskDetails, path?: string) {
    const current = form;
    if (!current) return;
    return mutate(async () => {
      if (current.task) await saveTaskEdits(model, current.task, editTaskDetails(current.task, details));
      else await model.addPlannedTask(newTaskLine(details), path, settings.inbox);
      form = undefined;
    }, current.task ? 'Task saved' : 'Task added');
  }

  function statusTask(task: PlannedTask, status: TaskStatus) {
    return mutate(() => saveTaskEdits(model, task, changeTaskStatus(task, status)));
  }

  function beginDrag(event: DragEvent, task: PlannedTask) {
    if (busy || !event.dataTransfer || !(event.target instanceof Element) || event.target.closest('button, input, select')) {
      event.preventDefault();
      return;
    }
    dragging = task;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(dragType, taskKey(task));
  }

  function endDrag() { dragging = undefined; dropStatus = undefined; }

  function dragOver(event: DragEvent, status: TaskStatus) {
    if (!dragging || dragging.status === status || busy || !event.dataTransfer?.types.includes(dragType)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    dropStatus = status;
  }

  function drop(event: DragEvent, status: TaskStatus) {
    const task = dragging;
    if (!task || event.dataTransfer?.getData(dragType) !== taskKey(task)) return;
    event.preventDefault();
    endDrag();
    if (task.status !== status) void statusTask(task, status);
  }
</script>

{#snippet taskRows(items: readonly PlannedTask[], label: string)}
  <ul class="task-rows" aria-label={label}>
    {#each items as task (taskKey(task))}
      <TaskCard {task} {today} {busy} blocked={blocked.get(task)} onstatus={statusTask} onedit={edit} {onopen} />
    {/each}
  </ul>
{/snippet}

{#snippet datedRows(items: readonly TaskEvent[], label: string)}
  <ul class="task-rows" aria-label={label}>
    {#each items as item (taskKey(item.task))}
      <TaskCard task={item.task} eventLabel={item.kinds.join(' · ')} {today} {busy} blocked={blocked.get(item.task)} onstatus={statusTask} onedit={edit} {onopen} />
    {/each}
  </ul>
{/snippet}

<div class="task-planner">
  <div class="planner-header">
    <nav aria-label="Task views">
      {#each views as item (item.id)}
        {@const Icon = item.icon}
        <button type="button" aria-pressed={view === item.id} class="secondary"
          onclick={() => switchView(item.id)}><Icon size={15} /> {item.title}</button>
      {/each}
    </nav>
    <div class="planner-actions">
      {#if model.vault}<button type="button" class="icon-button" title="Refresh task index" aria-label="Refresh task index"
        disabled={busy} onclick={() => mutate(async () => { await onrefresh(); if (model.error) throw new Error(model.error); })}><RefreshCw size={16} /></button>{/if}
      <button type="button" class="primary" disabled={busy || Boolean(form)} onclick={() => edit()}><Plus size={15} /> Add task</button>
    </div>
  </div>
  <div class="planner-filters">
    <input type="search" placeholder="Filter tasks" aria-label="Filter tasks" bind:value={query} oninput={() => limit = pageSize} />
    <select aria-label="Filter by priority" bind:value={priority} onchange={() => limit = pageSize}>
      <option value="">All priorities</option>
      {#each taskPriorities as item (item.id)}<option value={item.id}>{item.label} priority</option>{/each}
    </select>
    {#if view !== 'board'}<label><input type="checkbox" bind:checked={showDone} /> Show completed</label>{/if}
    {#if view === 'inbox'}
      <select aria-label="Filter by date" bind:value={inboxFilter} onchange={() => limit = pageSize}>
        <option value="">All dates</option><option value="today">Today</option>
        <option value="upcoming">Upcoming</option><option value="overdue">Overdue</option>
      </select>
      <select aria-label="Filter by dependencies" bind:value={dependencyFilter} onchange={() => limit = pageSize}>
        <option value="">All dependencies</option><option value="unblocked">Unblocked</option><option value="blocked">Blocked</option>
      </select>
    {/if}
    {#if view === 'calendar' || view === 'agenda'}
      <select aria-label="Planning dates" bind:value={dateMode}>
        <option value="all">All dates</option><option value="due">Due dates</option>
        <option value="scheduled">Scheduled dates</option><option value="start">Start dates</option>
      </select>
    {/if}
  </div>

  {#if form}
    {#key form}
      <TaskForm {model} task={form.task} initialDay={form.day} {initialNote} inbox={settings.inbox} {busy} onsubmit={save}
        oncancel={() => { form = undefined; error = ''; }} />
    {/key}
  {/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if feedback}<p class="planner-count" role="status">{feedback}</p>{/if}
  {#if model.indexing}<p class="muted planner-count" role="status">Indexing notes…</p>{/if}
  {#if model.indexMisses}<p class="muted planner-count">Index skipped {model.indexMisses} {model.indexMisses === 1 ? 'item' : 'items'}.</p>{/if}

  {#if view === 'inbox'}
    <p class="muted planner-count" role="status">{inbox.length} {inbox.length === 1 ? 'task' : 'tasks'}{overdue ? ' · ' + overdue + ' overdue' : ''}</p>
    {#if inbox.length}
      {@render taskRows(inbox.slice(0, limit), 'Task inbox')}
      {#if inbox.length > limit}<button type="button" class="secondary more" onclick={() => limit += pageSize}>Show more tasks</button>{/if}
    {:else}<p class="muted">No matching tasks.</p>{/if}
  {:else if view === 'board'}
    <div class="kanban" aria-label="Task Kanban">
      {#each columns as lane (lane.id)}
        <section class="kanban-lane" class:drop-target={dropStatus === lane.id} aria-label={lane.label}
          ondragover={(event) => dragOver(event, lane.id)} ondrop={(event) => drop(event, lane.id)}
          ondragleave={(event) => {
            if (dropStatus === lane.id && !(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) dropStatus = undefined;
          }}>
          <h3>{lane.label} <small class="muted">{lane.tasks.length}</small></h3>
          <ul class="task-rows" aria-label={lane.label + ' tasks'}>
            {#each lane.tasks.slice(0, limit) as task (taskKey(task))}
              <TaskCard {task} {today} {busy} blocked={blocked.get(task)} draggable={!busy} onstatus={statusTask} onedit={edit} {onopen}
                ondragstart={beginDrag} ondragend={endDrag} />
            {/each}
          </ul>
          {#if lane.tasks.length > limit}<button type="button" class="secondary more" onclick={() => limit += pageSize}>Show more tasks</button>{/if}
        </section>
      {/each}
    </div>
  {:else if view === 'calendar'}
    <TaskCalendar {today} {month} selected={day} {events} firstDay={settings.weekStart} onmonth={chooseMonth} onselect={(value) => { day = value; limit = pageSize; }} />
    <section aria-label="Selected calendar date">
      <h3>{readableDay.format(selectedDate)}</h3>
      {#if onjournal}
        <div class="journal-actions" role="group" aria-label="Journal notes for selected date">
          <button type="button" class="secondary" disabled={busy || Boolean(form)} onclick={() => onjournal?.('daily', selectedDate)}>Open daily note</button>
          <button type="button" class="secondary" disabled={busy || Boolean(form)} onclick={() => onjournal?.('weekly', selectedDate)}>Open weekly note</button>
        </div>
      {/if}
      {#if selectedEvents.length}
        {@render datedRows(selectedEvents.slice(0, limit), 'Calendar tasks')}
        {#if selectedEvents.length > limit}<button type="button" class="secondary more" onclick={() => limit += pageSize}>Show more tasks</button>{/if}
      {:else}<p class="muted">No tasks on this date.</p>{/if}
    </section>
  {:else}
    <div class="planner-filters agenda-controls">
      <button type="button" class="icon-button" aria-label="Previous agenda range" onclick={() => shiftAgenda(-agendaLength)}><ChevronLeft size={16} /></button>
      <input type="date" min="0001-01-01" max="9999-12-31" aria-label="Agenda start date" value={agendaStart} onchange={(event) => {
        if (taskDate(event.currentTarget.value)) { agendaStart = event.currentTarget.value; limit = pageSize; }
      }} />
      <button type="button" class="icon-button" aria-label="Next agenda range" onclick={() => shiftAgenda(agendaLength)}><ChevronRight size={16} /></button>
      <button type="button" class="secondary" onclick={() => { agendaStart = today; limit = pageSize; }}>Today</button>
      <select aria-label="Agenda range" bind:value={agendaLength} onchange={() => limit = pageSize}>
        <option value={7}>7 days</option><option value={30}>30 days</option>
      </select>
    </div>
    {#if agendaCount}
      {#each agendaDays.filter((entry) => entry.tasks.length) as entry (templateDate(entry.date))}
        <section aria-label={readableDay.format(entry.date)}>
          <h3>{readableDay.format(entry.date)}</h3>
          {@render datedRows(entry.tasks.slice(0, limit), 'Agenda tasks')}
        </section>
      {/each}
      {#if agendaDays.some((entry) => entry.tasks.length > limit)}
        <button type="button" class="secondary more" onclick={() => limit += pageSize}>Show more tasks</button>
      {/if}
    {:else}<p class="muted">No dated tasks in this range.</p>{/if}
  {/if}
</div>

<style>
  .task-planner { display: grid; gap: 9px; padding: 0 15px 16px; min-height: 0; overflow: auto; }
  .planner-header, nav, .planner-filters, .planner-actions, .journal-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .journal-actions { margin-bottom: 6px; }
  .planner-header { justify-content: space-between; }
  nav button[aria-pressed='true'] { background: var(--highlight); color: var(--accent); border-color: var(--accent); }
  .planner-filters input[type='search'] { flex: 1; min-width: min(100%, 160px); }
  .planner-filters label { display: flex; align-items: center; gap: 4px; }
  .planner-count, p, h3 { margin: 0; }
  .planner-count { font-size: .82em; }
  h3 { font-size: .94rem; margin-bottom: 4px; }
  .task-rows { display: grid; gap: 5px; list-style: none; padding: 0; margin: 0; }
  .kanban { display: grid; grid-template-columns: repeat(3, minmax(190px, 1fr)); align-items: start; gap: 8px; overflow-x: auto; }
  .kanban-lane { border: 1px solid var(--line); border-radius: var(--lode-control-radius); padding: 7px; min-height: 110px; min-width: 0; }
  .kanban-lane h3 { display: flex; justify-content: space-between; }
  .drop-target { background: var(--highlight); border-color: var(--accent); }
  .more { justify-self: start; margin-top: 4px; }
</style>
