const key = 'lode.plugin.tasks-planning.v1';

export const loadTaskPlanner = () => import('./tasks-planning/TaskPlanner.svelte');
export const loadTaskActions = () => import('./tasks-planning/tasks');

export function taskPlannerInstalled() {
  try { return localStorage.getItem(key) === 'installed'; }
  catch { return false; }
}

export function setTaskPlannerInstalled(installed: boolean) {
  if (installed) localStorage.setItem(key, 'installed');
  else localStorage.removeItem(key);
}
