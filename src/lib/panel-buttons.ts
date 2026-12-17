import type { CommandReference } from './commands';

export const panelButtonLocations = {
  rail: 'Tool rail',
  header: 'Top bar',
  status: 'Status bar',
} as const;
export type PanelButtonLocation = keyof typeof panelButtonLocations;

export const builtInPanelButtons = {
  header: { find: 'Find in note', bookmark: 'Bookmark note', view: 'Note view', split: 'Split notes' },
  formatting: { insert: 'Insert' },
  rail: { tasks: 'Tasks', flashcards: 'Review flashcards' },
} as const;
export type BuiltInPanelButton = keyof typeof builtInPanelButtons.header |
  keyof typeof builtInPanelButtons.formatting | keyof typeof builtInPanelButtons.rail;

export interface CommandButton {
  id: string;
  command: CommandReference;
  label: string;
  location: PanelButtonLocation;
  visible: boolean;
}

export interface PanelButtons {
  hidden: BuiltInPanelButton[];
  custom: CommandButton[];
}

const builtInIds = Object.values(builtInPanelButtons).flatMap(Object.keys);

export function normalizePanelButtons(value: unknown): PanelButtons {
  const stored = value as Partial<PanelButtons> | null;
  const hidden = Array.isArray(stored?.hidden) ? [...new Set(stored.hidden.filter((id) => builtInIds.includes(id)))] : [];
  const custom = new Map<string, CommandButton>();
  if (Array.isArray(stored?.custom)) {
    for (const button of stored.custom) {
      if (!button || typeof button.id !== 'string' || !button.id || typeof button.label !== 'string' ||
          typeof button.command?.id !== 'string' || !button.command.id || typeof button.command.title !== 'string' ||
          typeof button.location !== 'string' || !Object.hasOwn(panelButtonLocations, button.location)) continue;
      custom.set(button.id, {
        id: button.id, location: button.location, label: button.label.trim(),
        command: { id: button.command.id, title: button.command.title }, visible: button.visible !== false,
      });
    }
  }
  return { hidden, custom: [...custom.values()] };
}

export function commandButtonLabel(button: CommandButton) {
  return button.label || button.command.title;
}
