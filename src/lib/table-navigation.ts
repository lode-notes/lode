export const tableMoves = ['down', 'right', 'stay', 'leave'] as const;
type Move = typeof tableMoves[number];
export interface TableNavigation { Enter: Move; Tab: Move; append: boolean }
const key = 'lode.table-navigation.v1';

export function tableNavigation(): TableNavigation {
  const defaults: TableNavigation = { Enter: 'down', Tab: 'right', append: false };
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    for (const name of ['Enter', 'Tab'] as const) {
      if (tableMoves.includes(saved[name])) defaults[name] = saved[name];
    }
    defaults.append = saved.append === true;
  } catch { /* Storage may be unavailable. */ }
  return defaults;
}

export function saveTableNavigation(settings: TableNavigation) {
  localStorage.setItem(key, JSON.stringify(settings));
}
