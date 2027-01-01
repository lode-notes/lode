export const fileName = (path: string) => path.split('/').at(-1) ?? path;
export const parentPath = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
export const noteTitle = (path: string) => fileName(path).replace(/\.md$/i, '');
export const isMarkdown = (path: string) => /\.md$/i.test(path);
export const isBase = (path: string) => /\.base$/i.test(path);
export const isCanvas = (path: string) => /\.canvas$/i.test(path);
const filenameEncoder = new TextEncoder();
const portablePathError = 'Choose a portable file name or folder name with at most 255 UTF-8 bytes per path segment, including the extension.';

export function portableProjectPath(path: string) {
  return path.length <= 4000 && path.split('/').every(validName);
}

export function requirePortableProjectPath(path: string) {
  if (!portableProjectPath(path)) throw new Error(portablePathError);
  return path;
}

export function canvasEmbedLink(path: string) {
  if (!/[\[\]#|\r\n]/u.test(path)) return `![[/${path}]]`;
  return `![Canvas](</${path.split('/').map(encodeURIComponent).join('/')}>)`;
}

export function newBasePath(input: string, folder = '') {
  const name = input.trim().replace(/\.base$/i, '').trim();
  if (!name || name.includes('/') || name.endsWith('.')) throw new Error(portablePathError);
  return requirePortableProjectPath((folder ? folder + '/' : '') + name + '.base');
}

export function safeRelative(path: string) {
  return path.length > 0 && !/[\\:\0]/.test(path) &&
    path.split('/').every((part) => part && part !== '.' && part !== '..');
}

export function newNotePath(input: string, folder = '') {
  const name = input.trim().replace(/\.md$/i, '').trim();
  if (!name || name.includes('/') || name.endsWith('.')) throw new Error(portablePathError);
  return requirePortableProjectPath(`${folder ? `${folder}/` : ''}${name}.md`);
}

export function numberedNotePath(path: string, copy: number) {
  const stem = noteTitle(path);
  const suffix = ` (${copy})`;
  const { read } = filenameEncoder.encodeInto(stem, new Uint8Array(255 - suffix.length - '.md'.length));
  return newNotePath(`${stem.slice(0, read).trimEnd()}${suffix}`, parentPath(path));
}

export function renameAttachmentPath(path: string, input: string) {
  const name = input.trim();
  if (name.includes('/') || isMarkdown(name)) throw new Error('Enter a valid attachment file name.');
  const folder = parentPath(path);
  return requirePortableProjectPath(folder ? `${folder}/${name}` : name);
}

export function projectFileDestination(path: string, name: string, folder: string) {
  if (name.includes('/') || isMarkdown(path) !== isMarkdown(name)) throw new Error('Enter a valid file name and keep its file type.');
  return requirePortableProjectPath(folder ? `${folder}/${name}` : name);
}

function validName(name: string) {
  return name.length > 0 && filenameEncoder.encode(name).length <= 255
    && !/[<>:"/\\|?*\p{Cc}\uD800-\uDFFF]|[. ]$|^\./u.test(name)
    && name.toLowerCase() !== 'lode trash' && !isReservedFileName(name);
}

export function isReservedFileName(name: string) {
  return /^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[0-9¹²³]|LPT[0-9¹²³])$/i.test(
    name.split('.', 1)[0].replace(/\p{White_Space}+$/u, ''),
  );
}

export function newFolderPath(input: string, parent = '') {
  const name = input.trim();
  if (name.includes('/')) throw new Error(portablePathError);
  return requirePortableProjectPath(parent ? `${parent}/${name}` : name);
}

export function portableFolder(input: string, optional = true) {
  const folder = input.trim();
  if (!folder && optional) return '';
  if (!folder || folder.length > 240) throw new Error('Enter a project-relative folder.');
  const parts = folder.split('/');
  if (/^lode trash$/iu.test(parts[0]) || parts.some((part) => !part || part !== part.trim() || newFolderPath(part) !== part)) {
    throw new Error('Choose a regular project folder outside Lode Trash.');
  }
  return folder;
}

export function pathInFolder(path: string, folder: string) {
  return path.startsWith(`${folder}/`);
}

function decoded(value: string) {
  try { return decodeURIComponent(value); } catch { return value; }
}

function relativeTo(folder: string, target: string) {
  const segments = folder ? folder.split('/') : [];
  for (const part of target.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!segments.length) return '';
      segments.pop();
    } else {
      segments.push(part);
    }
  }
  return segments.join('/');
}

export interface VaultLink {
  target: string;
  wiki: boolean;
  from?: string;
  tag?: true;
  tagPage?: 'current' | 'other';
}

export function linkFragment(target: string) {
  const hash = target.indexOf('#');
  return hash === -1 ? '' : decoded(target.slice(hash + 1));
}

export function folderWikiLink(path: string) {
  const target = path.replace(/[%\]#|]/g, encodeURIComponent);
  return `folder:${target}|${fileName(path).replace(/[\]|]/g, ' ')}`;
}

export function folderLinkTarget({ target, wiki }: VaultLink) {
  if (wiki && /^folder:(?!:)/i.test(target)) return decoded(target.slice(7).trim());
}

export function validProjectLinkName(name: string) {
  return name.trim().length > 0 && !/[\\/:\[\]#|\x00-\x1f]/u.test(name);
}

export function projectLinkTarget({ target, wiki }: Pick<VaultLink, 'target' | 'wiki'>) {
  if (!wiki) return;
  const separator = target.indexOf('::');
  if (separator < 0) return;
  const project = target.slice(0, separator).trim();
  const note = target.slice(separator + 2).trim();
  const path = note.split('#', 1)[0].trim().replace(/^\//u, '');
  if (validProjectLinkName(project) && safeRelative(path)) return { project, note };
}

export function externalUrl(target: string) {
  return /^(https?:\/\/|mailto:)/i.test(target);
}

export type WikiPathStyle = 'shortest' | 'project';

const pathKey = (path: string) => path.normalize('NFC').toLowerCase();
const withoutMarkdownExtension = (path: string) => isMarkdown(path) ? path.slice(0, -3) : path;

/** Identifies a missing local wikilink independently of its alias, section or block. */
export function unresolvedWikiTarget(from: string, { target, wiki, tag }: VaultLink) {
  if (!wiki || tag) return;
  const name = target.split('#', 1)[0].trim();
  if (!name || name.startsWith('//') || /[\\:\0]/.test(name)) return;
  const folder = /^\.{1,2}\//.test(name) ? parentPath(from) : '';
  const path = withoutMarkdownExtension(relativeTo(folder, name));
  if (safeRelative(path)) return { path, key: pathKey(path) };
}

function* pathSuffixes(path: string) {
  for (let end = path.length; end > 0;) {
    const slash = path.lastIndexOf('/', end - 1);
    if (slash < 0) break;
    yield path.slice(slash + 1);
    end = slash;
  }
  yield path;
}

class LinkPathIndex {
  readonly exact: ReadonlySet<string>;
  readonly paths = new Map<string, string | null>();
  readonly suffixes = new Map<string, string | null>();

  constructor(paths: readonly string[]) {
    this.exact = new Set(paths);
    for (const path of paths) {
      this.add(this.paths, path, path);
      for (const suffix of pathSuffixes(path)) {
        this.add(this.suffixes, suffix, path);
        if (isMarkdown(path)) this.add(this.suffixes, withoutMarkdownExtension(suffix), path);
      }
    }
  }

  private add(index: Map<string, string | null>, key: string, path: string) {
    key = pathKey(key);
    const existing = index.get(key);
    index.set(key, existing === undefined || existing === path ? path : null);
  }
}

type NoteAliases = ReadonlyMap<string, readonly string[]>;

export class LinkResolver {
  private readonly files: LinkPathIndex;
  private aliasNames: NoteAliases = new Map();
  private aliases: ReadonlyMap<string, ReadonlySet<string>> = new Map();

  constructor(paths: readonly string[] | LinkPathIndex, aliases: Iterable<readonly [string, readonly string[]]> = []) {
    this.files = paths instanceof LinkPathIndex ? paths : new LinkPathIndex(paths);
    const byPath = new Map<string, readonly string[]>();
    for (const [path, names] of aliases) {
      if (names.length) byPath.set(path, [...(byPath.get(path) ?? []), ...names]);
    }
    this.aliases = this.updatedAliases(byPath);
    this.aliasNames = byPath;
  }

  withAliases(names: NoteAliases) {
    const aliases = this.updatedAliases(names);
    if (aliases === this.aliases) return this;
    // Existing readers keep their alias snapshot and share the immutable file lookups.
    const next = new LinkResolver(this.files);
    next.aliasNames = names;
    next.aliases = aliases;
    return next;
  }

  private updatedAliases(names: NoteAliases) {
    const changed = new Map<string, Set<string>>();
    const update = (path: string, names: readonly string[], add: boolean) => {
      if (!this.files.exact.has(path) || !isMarkdown(path)) return;
      for (const name of names) {
        const key = pathKey(name);
        let paths = changed.get(key);
        if (!paths) changed.set(key, paths = new Set(this.aliases.get(key)));
        if (add) paths.add(path);
        else paths.delete(path);
      }
    };
    for (const [path, previous] of this.aliasNames) {
      if (previous !== names.get(path)) update(path, previous, false);
    }
    for (const [path, current] of names) {
      if (current !== this.aliasNames.get(path)) update(path, current, true);
    }
    if (!changed.size) return this.aliases;
    const aliases = new Map(this.aliases);
    for (const [key, paths] of changed) {
      if (paths.size) aliases.set(key, paths);
      else aliases.delete(key);
    }
    return aliases;
  }

  // null means several files share this suffix. undefined means no indexed file has it.
  wikiSuffix(target: string) {
    return this.files.suffixes.get(pathKey(target));
  }

  hasWikiPathCollision(path: string, aliases: readonly string[]) {
    for (const suffix of pathSuffixes(path)) {
      const key = pathKey(suffix);
      const short = withoutMarkdownExtension(key);
      if (this.files.suffixes.has(key) || this.files.suffixes.has(short) || this.aliases.has(key) || this.aliases.has(short)) return true;
    }
    return aliases.some((alias) => this.aliases.has(pathKey(alias)));
  }

  wikiTarget(from: string, path: string, style: WikiPathStyle = 'shortest', includeExtension = false) {
    const name = includeExtension ? path : withoutMarkdownExtension(path);
    const matches = (target: string) =>
      !/[\]#|\r\n]/.test(target) && this.resolve(from, { target, wiki: true }) === path;
    if (style === 'shortest') {
      for (const suffix of pathSuffixes(name)) {
        if (this.wikiSuffix(suffix) === path && matches(suffix)) return suffix;
      }
    }
    // A root file can share its entire path with the suffix of a nested file.
    return [...(style === 'project' && (name.includes('/') || this.wikiSuffix(name) === path) ? [name] : []),
      `/${name}`, `/${path}`].find(matches);
  }

  resolve(from: string, { target, wiki, tag }: VaultLink) {
    if (tag) return;
    const raw = target.split('#', 1)[0];
    if (!raw) return target.startsWith('#') ? from : undefined;
    if (raw.startsWith('//') || /[\\:\0]/.test(raw)) return undefined;
    const name = wiki ? raw.trim() : decoded(raw);
    if (/[\\:\0]/.test(name)) return undefined;
    const absolute = name.startsWith('/');
    const parentRelative = name.startsWith('../');
    const candidates = absolute ? [relativeTo('', name)] : [relativeTo(parentPath(from), name)];
    if (wiki && !absolute && !parentRelative) {
      const root = relativeTo('', name);
      // v1.3.0 also checked the project root first for ./ wiki links.
      if (name.includes('/')) candidates.unshift(root);
      else candidates.push(root);
    }
    for (const candidate of candidates.filter(Boolean)) {
      for (const path of [candidate, `${candidate}.md`]) {
        const match = this.files.exact.has(path) ? path : this.files.paths.get(pathKey(path));
        if (match) return match;
      }
    }
    if (!wiki || absolute || parentRelative) return;
    const suffix = name.startsWith('./') ? undefined : this.wikiSuffix(name);
    if (suffix !== undefined) return suffix ?? undefined;
    const aliases = this.aliases.get(pathKey(name));
    if (aliases?.size === 1) return aliases.values().next().value;
  }
}
