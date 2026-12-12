import { taskPriorities } from './metadata';
import type { PlannedTask } from './tasks';

export type PlanningDate = 'all' | 'due' | 'scheduled' | 'start';
export interface TaskEvent { task: PlannedTask; kinds: string[] }

const labels = { due: 'Due', scheduled: 'Scheduled', start: 'Starts' };
const rank = new Map(taskPriorities.map(({ id }, index) => [id, index]));

export function taskKey(task: PlannedTask) {
  return JSON.stringify([task.path, task.marker]);
}

export function compareTasks(left: PlannedTask, right: PlannedTask) {
  const a = left.due ?? left.scheduled ?? left.start ?? '9999-12-31';
  const b = right.due ?? right.scheduled ?? right.start ?? '9999-12-31';
  return a.localeCompare(b) || (rank.get(left.priority) ?? 0) - (rank.get(right.priority) ?? 0) ||
    left.path.localeCompare(right.path) || left.marker - right.marker;
}

export function taskEvents(tasks: readonly PlannedTask[], mode: PlanningDate) {
  const events = new Map<string, TaskEvent[]>();
  const fields = mode === 'all' ? ['due', 'scheduled', 'start'] as const : [mode];
  for (const task of tasks) {
    const days = new Map<string, string[]>();
    for (const field of fields) {
      const date = task[field];
      if (date) days.set(date, [...days.get(date) ?? [], labels[field]]);
    }
    for (const [date, kinds] of days) {
      const onDay = events.get(date) ?? [];
      onDay.push({ task, kinds });
      events.set(date, onDay);
    }
  }
  for (const day of events.values()) day.sort((a, b) => compareTasks(a.task, b.task));
  return events;
}
