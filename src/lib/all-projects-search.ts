import { join } from '@tauri-apps/api/path';
import { open } from '@tauri-apps/plugin-dialog';
import { t } from './i18n.svelte';
import { DesktopVault } from './vault';
import { IndexedSearchDocument, type SearchMatch } from './vault-search';
import { editorText } from './workspace.svelte';

export type ProjectSearchFolders = { roots: string[]; parent: boolean };
export type ProjectSearchHit = { path: string; match?: SearchMatch; score: number };
export type ProjectSearchGroup = { root: string; title: string; hits: ProjectSearchHit[] };

const resultLimit = 40;
const noteSizeLimit = 2 * 1024 * 1024;

export async function pickProjectSearchFolders(parent: boolean): Promise<ProjectSearchFolders | undefined> {
  const root = await open({ directory: true, recursive: true, multiple: !parent,
    title: parent ? t('Choose a parent folder') : t('Choose project folders') });
  if (root) return { roots: Array.isArray(root) ? root : [root], parent };
}

export async function searchProjects(folders: ProjectSearchFolders, term: string, signal: AbortSignal,
  windows: boolean, draftFor: (root: string, path: string) => string | undefined, publish: (group: ProjectSearchGroup) => void) {
  const expression = { kind: 'term', term: { kind: 'phrase', value: term } } as const;
  const key = (path: string) => (windows ? path.replaceAll('\\', '/').toLowerCase() : path).replace(/\/+$/, '');
  const projects = new Map(folders.roots.map((root) => [key(root), new DesktopVault(root)]));
  const parent = folders.parent ? projects.values().next().value : undefined;
  const parentListing = parent && await parent.listForProjectSearch(signal, true);
  for (const entry of parentListing?.entries ?? []) {
    signal.throwIfAborted();
    if (entry.kind !== 'folder') continue;
    const root = await join(parent!.root, entry.path);
    projects.set(key(root), new DesktopVault(root));
  }
  let skipped = 0;
  let limited = false;
  const names = [...projects.values()].map(({ name }) => name);
  for (const [projectKey, project] of projects) {
    signal.throwIfAborted();
    const listing = project === parent ? parentListing : await project.listForProjectSearch(signal).catch(() => undefined);
    signal.throwIfAborted();
    if (!listing) { skipped++; continue; }
    skipped += listing.skippedFolders;
    const paths = listing.entries.filter(({ kind }) => kind === 'note').map(({ path }) => path);
    const nested = [...projects.keys()].filter((root) => root.startsWith(projectKey + '/'))
      .map((root) => root.slice(projectKey.length + 1) + '/');
    const hits: ProjectSearchHit[] = [];
    for (let offset = 0; offset < paths.length; offset += 8) {
      const batch = await Promise.all(paths.slice(offset, offset + 8).map(async (path) => {
        if (nested.some((root) => key(path).startsWith(root))) return;
        const draft = draftFor(project.root, path);
        let source = draft;
        if (source === undefined) {
          try {
            await project.fileInfo(path, signal);
            const raw = await project.readNoteWithin(path, noteSizeLimit, signal);
            if (raw !== undefined) source = editorText(raw);
          } catch { /* A missing or unreadable note may still match by path. */ }
          if (source === undefined) skipped++;
        }
        signal.throwIfAborted();
        const note = new IndexedSearchDocument({ path, source });
        const hit = note.search(expression, false);
        if (!hit) return;
        const match = note.result({ ...hit, ranges: hit.ranges.slice(0, 1) }).matches[0];
        // Keep this navigation in the note even when the match is in a media caption.
        return { path, score: hit.score, match: match && { ...match, location: undefined } };
      }));
      signal.throwIfAborted();
      for (const hit of batch) if (hit) hits.push(hit);
      if (hits.length > resultLimit) {
        limited = true;
        hits.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
        hits.length = resultLimit;
      }
    }
    if (hits.length) {
      hits.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
      const title = names.indexOf(project.name) === names.lastIndexOf(project.name) ? project.name : project.root;
      publish({ root: project.root, title, hits });
    }
  }
  return { skipped, limited };
}
