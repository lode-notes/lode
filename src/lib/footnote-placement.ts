import { noteProperties, setNoteProperty } from './frontmatter';

export const footnotePlacementProperty = 'lode-footnotes';
export const footnotePlacements = ['document', 'heading', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const;
export type FootnotePlacement = typeof footnotePlacements[number];
export const newFootnotePlacements = ['document', 'h1', 'heading'] as const;
export type NewFootnotePlacement = typeof newFootnotePlacements[number];
export const newFootnotePlacementKey = 'lode.new-footnote-placement.v1';
export const footnotePromptKey = 'lode.footnote-prompt.v1';

export function normalizeNewFootnotePlacement(value: unknown): NewFootnotePlacement {
  return newFootnotePlacements.find((placement) => placement === value) ?? 'document';
}

export function loadNewFootnotePlacement() {
  try { return normalizeNewFootnotePlacement(localStorage.getItem(newFootnotePlacementKey)); }
  catch { return 'document'; }
}

export function footnotePlacement(fields: ReturnType<typeof noteProperties>['fields'], fallback: FootnotePlacement = 'document'): FootnotePlacement {
  const value = fields.find(({ name }) => name === footnotePlacementProperty)?.data;
  return footnotePlacements.find((placement) => placement === value) ?? fallback;
}

export function setFootnotePlacement(source: string, placement: FootnotePlacement) {
  const { fields, error } = noteProperties(source);
  if (error) throw new Error(error);
  const existing = fields.some(({ name }) => name === footnotePlacementProperty);
  return setNoteProperty(source, footnotePlacementProperty, { type: 'text', input: placement }, existing);
}
