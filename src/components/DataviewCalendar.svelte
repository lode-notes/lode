<script lang="ts">
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import { calendarDate, monthWeeks } from '../lib/journal';
  import { templateDate } from '../lib/templates';
  import type { EvaluatedGroup, EvaluatedRow } from '../lib/bases/evaluate';
  import { t } from '../lib/i18n.svelte';

  let { groups, indexing, onopen }: {
    groups: readonly EvaluatedGroup[]; indexing: boolean; onopen: (path: string) => void;
  } = $props();

  const today = templateDate(new Date());
  const weekdays = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
  const readableDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' });
  const labels = Array.from({ length: 7 }, (_, day) => weekdays.format(calendarDate(2024, 0, day + 1)));
  let chosenMonth = $state('');
  let chosenDay = $state('');
  const days = $derived.by(() => {
    const byDay = new Map<string, EvaluatedRow[]>();
    for (const group of groups) for (const item of group.rows) {
      if (!item.day) continue;
      const items = byDay.get(item.day) ?? [];
      items.push(item);
      byDay.set(item.day, items);
    }
    return byDay;
  });
  const dates = $derived([...days.keys()].sort());
  const resultMonths = $derived([...new Set(dates.map((day) => day.slice(0, 7)))]);
  const monthValue = $derived(chosenMonth || resultMonths.find((value) => value >= today.slice(0, 7)) || resultMonths.at(-1) || today.slice(0, 7));
  const previousMonth = $derived(resultMonths.filter((value) => value < monthValue).at(-1));
  const nextMonth = $derived(resultMonths.find((value) => value > monthValue));
  const parts = $derived(monthValue.split('-').map(Number));
  const month = $derived(calendarDate(parts[0], parts[1] - 1, 1));
  const weeks = $derived(monthWeeks(month));
  const selectedDay = $derived(chosenDay.startsWith(monthValue) && days.has(chosenDay)
    ? chosenDay : dates.find((day) => day.startsWith(monthValue)));
</script>

{#if dates.length === 0}
  <p class="muted status" role="status">{indexing ? t('Indexing…') : t('No dated notes match this query.')}</p>
{:else}
  <div class="calendar-month">
    <button type="button" class="icon-button" aria-label={t('Previous month with results')} disabled={!previousMonth}
      onclick={() => chosenMonth = previousMonth ?? monthValue}><ChevronLeft size={18} /></button>
    <input type="month" aria-label={t('Calendar month')} min="0001-01" max="9999-12" value={monthValue} onchange={(event) => {
      const input = event.currentTarget;
      if (/^(?!0000)\d{4}-(?:0[1-9]|1[0-2])$/u.test(input.value)) chosenMonth = input.value;
      else input.value = monthValue;
    }} />
    <button type="button" class="icon-button" aria-label={t('Next month with results')} disabled={!nextMonth}
      onclick={() => chosenMonth = nextMonth ?? monthValue}><ChevronRight size={18} /></button>
  </div>
  <table class="calendar-grid" aria-label={t('Dataview calendar')}>
    <thead><tr>{#each labels as label}<th scope="col">{label}</th>{/each}</tr></thead>
    <tbody>
      {#each weeks as week (templateDate(week[0]))}
        <tr>
          {#each week as date (templateDate(date))}
            {@const day = templateDate(date)}
            {@const count = days.get(day)?.length ?? 0}
            <td>
              {#if date.getMonth() === month.getMonth()}
                {#if count}
                  <button type="button" aria-label={t('{date}, {count} {notes}', { date: readableDate.format(date), count, notes: count === 1 ? t('note') : t('notes') })}
                    aria-pressed={day === selectedDay} aria-current={day === today ? 'date' : undefined}
                    onclick={() => { chosenMonth = monthValue; chosenDay = day; }}>
                    {date.getDate()} <span class="date-count" aria-hidden="true">{count}</span>
                  </button>
                {:else}
                  <span class="empty-day" aria-current={day === today ? 'date' : undefined}>{date.getDate()}</span>
                {/if}
              {/if}
            </td>
          {/each}
        </tr>
      {/each}
    </tbody>
  </table>
  {#if selectedDay}
    <ul class="day-notes" aria-label={t('Notes for {date}', { date: selectedDay })}>
      {#each days.get(selectedDay) ?? [] as { row } (row.path)}
        <li><button type="button" title={row.path} onclick={() => onopen(row.path)}>{row.name}</button></li>
      {/each}
    </ul>
  {:else}
    <p class="muted status">{t('No dated notes this month.')}</p>
  {/if}
  {#if indexing}<p class="muted status" role="status">{t('Indexing…')}</p>{/if}
{/if}

<style>
  .calendar-month { display: flex; align-items: center; gap: 6px; }
  .calendar-month input { flex: 1; min-width: 0; }
  .calendar-grid { display: table; width: 100%; table-layout: fixed; border-collapse: collapse; margin: 0; text-align: center; font-size: .85em; }
  .calendar-grid th { color: var(--muted); font-weight: 600; }
  .calendar-grid :is(th, td) { padding: 2px; border: 1px solid var(--line); text-align: center; }
  .calendar-grid :is(button, .empty-day) { display: grid; justify-items: center; width: 100%; min-height: 2.5em; }
  .calendar-grid button { color: var(--accent); background: var(--field); border: 1px solid transparent; border-radius: var(--lode-control-radius); }
  .calendar-grid button:hover, .calendar-grid button[aria-pressed='true'] { background: var(--highlight); border-color: var(--accent); }
  .calendar-grid [aria-current='date'] { font-weight: 750; }
  .date-count { border-radius: 1em; min-width: 1.35em; padding-inline: .25em; background: var(--highlight); font-size: .8em; }
  .empty-day { place-items: center; color: var(--muted); }
  .day-notes, .status { margin: 0; }
  .day-notes button { color: var(--accent); text-align: start; overflow-wrap: anywhere; }
</style>
