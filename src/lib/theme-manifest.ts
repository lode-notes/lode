export type StyleManifest = {
  id: string;
  name: string;
  author: string;
  description: string;
  version: string;
  modes: ('dark' | 'light')[];
  layout?: string;
};

export const isStyleId = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,39}(?:\.[a-z0-9][a-z0-9-]{0,39}){1,2}$/.test(value);
const versionPattern = /^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/;
const layouts = new Set(['Balanced', 'Focus', 'Browse', 'Read', 'Compare', 'Stacked', 'Left dock', 'Right dock', 'Reference', 'Writing', 'Terminal', 'Drafting', 'Field notes', 'Workbench', 'Manuscript']);

export function styleRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid theme package metadata.');
  return value as Record<string, unknown>;
}

export function styleLabel(value: unknown, max: number) {
  if (typeof value === 'string' && value.trim() && value.length <= max && /^[^\u0000-\u001f\u007f]+$/.test(value)) return value.trim();
  throw new Error('A theme metadata field is missing, invalid, or too long.');
}

export function parseManifest(value: unknown): StyleManifest {
  const { id, name, author, description, version, modes, layout } = styleRecord(value);
  if (!isStyleId(id) || typeof version !== 'string' || !versionPattern.test(version)) throw new Error('Use a namespaced theme ID and a major.minor.patch version.');
  if (!Array.isArray(modes) || !modes.length || modes.length > 2 || modes.some((mode) => mode !== 'dark' && mode !== 'light') || new Set(modes).size !== modes.length) {
    throw new Error('List dark, light, or both in the theme’s modes.');
  }
  if (layout !== undefined && (typeof layout !== 'string' || !layouts.has(layout))) throw new Error('The suggested layout must name a built-in Lode layout.');
  return { id, name: styleLabel(name, 80), author: styleLabel(author, 80), description: styleLabel(description, 360), version, modes, layout };
}
