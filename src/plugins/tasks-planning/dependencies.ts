import { taskDependencyIds, validTaskId } from './metadata';
import type { PlannedTask } from './tasks';

export function blockedTasks(tasks: readonly PlannedTask[]) {
  const byId = new Map<string, PlannedTask | null>();
  for (const task of tasks) {
    const id = task.parts.fields.id;
    if (id && validTaskId(id)) byId.set(id, byId.has(id) ? null : task);
  }
  const blocked = new Map<PlannedTask, string>();
  for (const task of tasks) {
    const dependencies = task.parts.fields.dependencies;
    if (task.checked || !dependencies) continue;
    const problems: string[] = [];
    for (const id of new Set(taskDependencyIds(dependencies))) {
      const prerequisite = byId.get(id);
      if (prerequisite === undefined) problems.push('Missing task ID: ' + id);
      else if (prerequisite === null) problems.push('Duplicate task ID: ' + id);
      else if (!prerequisite.checked) problems.push(prerequisite.title || id);
    }
    if (problems.length) blocked.set(task, problems.join(', '));
  }
  return blocked;
}
