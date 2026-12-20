import { LinkResolver, validProjectLinkName } from './paths';
import type { VaultEntry } from './vault';

const aliasesKey = 'lode.project-link-aliases.v1';
const key = (name: string) => name.trim().normalize('NFC').toLowerCase();

export function loadProjectLinkAliases(): Map<string, string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(aliasesKey) ?? '[]');
    if (Array.isArray(saved)) return new Map(saved.filter((entry) => Array.isArray(entry) && entry.length === 2 &&
      typeof entry[0] === 'string' && entry[0] && typeof entry[1] === 'string' && validProjectLinkName(entry[1])));
  } catch { /* Fall back to project names. */ }
  return new Map();
}

export function saveProjectLinkAlias(root: string, alias: string) {
  const aliases = loadProjectLinkAliases();
  if (alias) {
    if (!validProjectLinkName(alias)) throw new Error('Use a name without slashes, colons, brackets, #, or |.');
    if ([...aliases].some(([folder, name]) => folder !== root && key(name) === key(alias))) {
      throw new Error(`The project link alias “${alias}” is already in use.`);
    }
    aliases.set(root, alias);
  } else aliases.delete(root);
  localStorage.setItem(aliasesKey, JSON.stringify([...aliases]));
}

export function resolveLinkedProject(name: string, roots: readonly string[], aliases: ReadonlyMap<string, string>) {
  const target = key(name);
  const aliasMatches = [...aliases].filter(([, alias]) => key(alias) === target).map(([root]) => root);
  const matches = aliasMatches.length ? aliasMatches : [...new Set([...roots, ...aliases.keys()])]
    .filter((root) => key(root.split(/[\\/]/u).filter(Boolean).at(-1) ?? root) === target);
  if (matches.length > 1) throw new Error(`More than one project is named “${name}”. Set a project link alias on the destination project.`);
  if (!matches.length) throw new Error(`Project “${name}” is unavailable. Open it in Lode or check its project link alias.`);
  return matches[0];
}

export function resolveLinkedProjectNote(entries: readonly VaultEntry[], target: string) {
  const paths = entries.filter(({ kind }) => kind === 'note').map(({ path }) => path);
  const path = new LinkResolver(paths).resolve('', { target, wiki: !target.startsWith('/') });
  if (!path) throw new Error(`Could not find a unique note for “${target.split('#', 1)[0]}”. Check the note’s project-relative path.`);
  return path;
}
