<script lang="ts">
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import { calendarDate, journalNote, monthWeeks } from '../lib/journal';
  import type { JournalKind } from '../lib/journal';
  import type { JournalSettings } from '../lib/built-in-settings';
  import { templateDate } from '../lib/templates';

  let { initial, paths, settings, onopen }: {
    initial: Date;
    paths: ReadonlySet<string>;
    settings: JournalSettings;
    onopen: (kind: JournalKind, date: Date) => void | Promise<void>;
  } = $props();

  const today = templateDate(new Date());
  const readableDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' });
  const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
  const weekdays = Array.from({ length: 7 }, (_, day) => weekdayFormat.format(calendarDate(2024, 0, day + 1)));
  let chosenMonth = $state<Date>();
  const month = $derived(chosenMonth ?? initial);
  const weeks = $derived(monthWeeks(month));
  const monthValue = $derived(templateDate(month).slice(0, 7));

  function moveMonth(offset: number) {
    chosenMonth = calendarDate(month.getFullYear(), month.getMonth() + offset, 1);
  }

  function pickMonth(event: Event & { currentTarget: HTMLInputElement }) {
    const { value } = event.currentTarget;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return;
    const [year, month] = value.split('-').map(Number);
    if (year > 0) chosenMonth = calendarDate(year, month - 1, 1);
  }
</script>

<div class="modal-form">
  <div class="calendar-month">
    <button class="icon-button" aria-label="Previous month" disabled={monthValue === '0001-01'} onclick={() => moveMonth(-1)}><ChevronLeft size={18} /></button>
    <input type="month" min="0001-01" max="9999-12" aria-label="Journal month" value={monthValue} onchange={pickMonth} data-journal-focus />
    <button class="icon-button" aria-label="Next month" disabled={monthValue === '9999-12'} onclick={() => moveMonth(1)}><ChevronRight size={18} /></button>
  </div>

  <div class="calendar-days">
    <span>Week</span>
    {#each weekdays as day}<span>{day}</span>{/each}
    {#each weeks as days (templateDate(days[0]))}
      {@const week = journalNote('weekly', days[0], settings.weekly)}
      {@const writtenWeek = paths.has(week.path)}
      <button class="calendar-week" class:written={writtenWeek} aria-label={`Open week ${week.title}${writtenWeek ? ', existing note' : ''}`}
        onclick={() => onopen('weekly', days[0])}>W{week.weekNumber}</button>
      {#each days as day (templateDate(day))}
        {#if day.getMonth() === month.getMonth()}
          {@const entry = journalNote('daily', day, settings.daily)}
          {@const written = paths.has(entry.path)}
          <button class:written aria-current={templateDate(day) === today ? 'date' : undefined}
            aria-label={`${readableDate.format(day)}${written ? ', existing note' : ''}`}
            onclick={() => onopen('daily', day)}>{day.getDate()}</button>
        {:else}
          <span aria-hidden="true"></span>
        {/if}
      {/each}
    {/each}
  </div>
</div>

<style>
  .calendar-month { display: flex; align-items: center; gap: 8px; }
  .calendar-month input { flex: 1; min-width: 0; }
  .calendar-days { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 4px; text-align: center; }
  .calendar-days span { align-self: center; color: var(--muted); font-size: 0.85rem; }
  .calendar-days button { width: 100%; min-height: 34px; border-radius: 6px; border: 1px solid transparent; }
  .calendar-days .calendar-week { color: var(--muted); font-size: 0.85rem; }
  .calendar-days .written { background: var(--highlight); color: var(--text); font-weight: 600; }
  .calendar-days button[aria-current='date'] { border-color: var(--accent); }
  .calendar-days button:hover { border-color: var(--line); background: var(--field); }
</style>
