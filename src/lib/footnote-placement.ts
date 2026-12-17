import { noteProperties, setNoteProperty } from './frontmatter';

export const footnotePlacementProperty = 'lode-footnotes';
export const footnotePlacements = ['document', 'heading', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const;
export type FootnotePlacement = typeof footnotePlacements[number];

export function footnotePlacement(fields: ReturnType<typeof noteProperties>['fields']): FootnotePlacement {
  const value = fields.find(({ name }) => name === footnotePlacementProperty)?.data;
  return footnotePlacements.find((placement) => placement === value) ?? 'document';
}

export function setFootnotePlacement(source: string, placement: FootnotePlacement) {
  const { fields, error } = noteProperties(source);
  if (error) throw new Error(error);
  const existing = fields.some(({ name }) => name === footnotePlacementProperty);
  return setNoteProperty(source, footnotePlacementProperty, { type: 'text', input: placement }, existing);
}
