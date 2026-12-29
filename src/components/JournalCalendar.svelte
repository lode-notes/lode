<script lang="ts">
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import { calendarDate, journalNote, monthWeeks } from '../lib/journal';
  import type { JournalKind } from '../lib/journal';
  import type { JournalSettings } from '../lib/built-in-settings';
  import { templateDate } from '../lib/templates';
  import { language, t } from '../lib/i18n.svelte';
  import { frontmatter } from '../lib/frontmatter';
  import { countWords } from '../lib/writing-metrics';
  import { dataviewTasks } from '../lib/bases/dataview';

  let { month, paths, settings, activePath, sourceFor, disabled = false, onmonthchange, onopen, ondock }: {
    month: Date;
    paths: ReadonlyMap<string, string>;
    settings: JournalSettings;
    activePath: string;
    sourceFor: (path: string) => string | undefined;
    disabled?: boolean;
    onmonthchange: (month: Date) => void;
    onopen: (kind: JournalKind, date: Date) => void | Promise<void>;
    ondock?: () => void | Promise<void>;
  } = $props();

  const today = templateDate(new Date());
  const readableDate = $derived(new Intl.DateTimeFormat(language.current, { dateStyle: 'full' }));
  const weekdayFormat = $derived(new Intl.DateTimeFormat(language.current, { weekday: 'narrow' }));
  const fullWeekdayFormat = $derived(new Intl.DateTimeFormat(language.current, { weekday: 'long' }));
  const weekdays = $derived(Array.from({ length: 7 }, (_, day) => calendarDate(2024, 0, day + 7 + settings.firstDay)));
  const longerPeriods = ['monthly', 'yearly'] as const;
  const weeks = $derived(monthWeeks(month, settings.firstDay));
  // Each row links to the ISO week containing its Thursday, regardless of the display order.
  const thursdayColumn = $derived((4 - settings.firstDay + 7) % 7);
  const monthValue = $derived(templateDate(month).slice(0, 7));
  const active = $derived(activePath.toLowerCase());

  function noteMarkers(path: string | undefined) {
    if (!path) return;
    const source = sourceFor(path);
    if (source === undefined) return;
    const words = countWords(source.slice(frontmatter(source)?.end ?? 0));
    return { words, dots: Math.max(1, Math.min(5, Math.floor(words / 250))), unfinished: dataviewTasks(source).some((task) => !task.completed) };
  }

  function noteLabel(label: string, written: boolean) {
    return written ? t('{label}, existing note', { label }) : label;
  }

  function moveMonth(offset: number) {
    onmonthchange(calendarDate(month.getFullYear(), month.getMonth() + offset, 1));
  }

  function pickMonth(event: Event & { currentTarget: HTMLInputElement }) {
    const { value } = event.currentTarget;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return;
    const [year, month] = value.split('-').map(Number);
    if (year > 0) onmonthchange(calendarDate(year, month - 1, 1));
  }
</script>

<div class="modal-form" class:docked={!ondock}>
  <div class="calendar-month">
    <button class="icon-button" aria-label={t('Previous month')} disabled={monthValue === '0001-01'} onclick={() => moveMonth(-1)}><ChevronLeft size={18} /></button>
    <input type="month" min="0001-01" max="9999-12" aria-label={t('Journal month')} value={monthValue} onchange={pickMonth} data-journal-focus />
    <button class="icon-button" aria-label={t('Next month')} disabled={monthValue === '9999-12'} onclick={() => moveMonth(1)}><ChevronRight size={18} /></button>
    <button class="secondary calendar-today" onclick={() => onmonthchange(new Date())}>{t('Today')}</button>
  </div>

  <div class="calendar-periods">
    {#each longerPeriods as kind (kind)}
      {@const entry = journalNote(kind, month, settings[kind])}
      {@const path = entry.path.toLowerCase()}
      {@const selected = path === active}
      <button class="secondary" class:written={paths.has(path)} class:selected {disabled}
        aria-current={selected ? 'true' : undefined}
        aria-label={noteLabel(kind === 'monthly' ? t('Monthly note {title}', { title: entry.title }) : t('Yearly note {title}', { title: entry.title }), paths.has(path))}
        onclick={() => onopen(kind, month)}>{kind === 'monthly' ? t('Monthly note') : t('Yearly note')}</button>
    {/each}
  </div>

  <div class="calendar-days">
    <span>{t('Week')}</span>
    {#each weekdays as day, index (index)}
      <span aria-label={fullWeekdayFormat.format(day)} title={fullWeekdayFormat.format(day)}>{weekdayFormat.format(day)}</span>
    {/each}
    {#each weeks as days (templateDate(days[0]))}
      {@const thursday = days[thursdayColumn]}
      {@const week = journalNote('weekly', thursday, settings.weekly)}
      {@const weekPath = week.path.toLowerCase()}
      <button class="calendar-week" class:written={paths.has(weekPath)} class:selected={weekPath === active}
        disabled={disabled || thursday.getFullYear() < 1 || thursday.getFullYear() > 9999}
        aria-current={weekPath === active ? 'true' : undefined}
        aria-label={noteLabel(t('Open week {title}', { title: week.title }), paths.has(weekPath))}
        onclick={() => onopen('weekly', thursday)}>{t('W{number}', { number: week.weekNumber ?? '' })}</button>
      {#each days as day (templateDate(day))}
        {#if day.getMonth() === month.getMonth()}
          {@const entry = journalNote('daily', day, settings.daily)}
          {@const path = entry.path.toLowerCase()}
          {@const written = paths.has(path)}
          {@const selected = path === active}
          {@const markers = noteMarkers(paths.get(path))}
          {@const label = noteLabel(readableDate.format(day), written)}
          {@const wordLabel = markers ? t('{label}, words: {count}', { label, count: markers.words }) : label}
          <button class="calendar-day" class:written class:selected {disabled}
            aria-current={templateDate(day) === today ? 'date' : selected ? 'true' : undefined}
            aria-label={markers?.unfinished ? t('{label}, unfinished tasks', { label: wordLabel }) : wordLabel}
            onclick={() => onopen('daily', day)}>
            {day.getDate()}
            {#if markers}
              <span class="calendar-markers" aria-hidden="true">
                {#each Array(markers.dots) as _, dot (dot)}<i class="word-dot"></i>{/each}
                {#if markers.unfinished}<i class="task-dot"></i>{/if}
              </span>
            {/if}
          </button>
        {:else}
          <span aria-hidden="true"></span>
        {/if}
      {/each}
    {/each}
  </div>
  {#if ondock}
    <button class="secondary" onclick={ondock}>{t('Open calendar in sidebar')}</button>
  {/if}
</div>

<style>
  .docked { padding: 6px; }
  .calendar-month { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; align-items: center; gap: 4px; }
  .calendar-month input { min-width: 0; }
  .docked .calendar-month { grid-template-columns: auto minmax(0, 1fr) auto; }
  .docked .calendar-month input { padding-inline: 2px; }
  .docked .calendar-today { grid-column: 1 / -1; justify-self: center; }
  .calendar-periods { display: flex; gap: 8px; }
  .calendar-periods button { flex: 1; }
  .calendar-days { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 4px; text-align: center; }
  .docked .calendar-days { gap: 2px; }
  .calendar-days span { align-self: center; color: var(--muted); font-size: 0.85rem; }
  .calendar-days button { width: 100%; min-height: 36px; padding: 0; border-radius: 6px; border: 1px solid transparent; }
  .calendar-days .calendar-week { color: var(--muted); font-size: 0.75rem; }
  .calendar-day { display: flex; flex-direction: column; align-items: center; justify-content: center; }
  .calendar-day .calendar-markers { display: flex; flex-wrap: wrap; justify-content: center; gap: 1px; }
  .calendar-markers i { width: 3px; height: 3px; border-radius: 50%; }
  .word-dot { background: var(--accent); }
  .calendar-markers .task-dot { width: 5px; height: 5px; border: 1px solid currentColor; }
  .calendar-markers { align-items: center; }
  .written { background: var(--highlight); color: var(--text); font-weight: 600; }
  .calendar-days button[aria-current='date'] { border-color: var(--accent); }
  .calendar-days button:hover { border-color: var(--line); background: var(--field); }
  button.selected { box-shadow: inset 0 0 0 2px var(--accent); }
</style>
