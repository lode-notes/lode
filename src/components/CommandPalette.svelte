<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { tick } from 'svelte';
  import ArrowLeft from '@lucide/svelte/icons/corner-down-left';
  import BookmarkIcon from '@lucide/svelte/icons/bookmark';
  import Check from '@lucide/svelte/icons/check';
  import Command from '@lucide/svelte/icons/command';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import FileText from '@lucide/svelte/icons/file-text';
  import Search from '@lucide/svelte/icons/search';
  import Square from '@lucide/svelte/icons/square';
  import X from '@lucide/svelte/icons/x';
  import { paletteMatchScore, paletteScopes, rankPaletteEntries, resultDestinations } from '../lib/commands';
  import type { CommandReference, PaletteEntry, PaletteNoteResults, PaletteScope, PaletteSearch, ProjectPaletteScope, ResultDestination, ResultFile, ResultPreview } from '../lib/commands';
  import type { ContextAction } from '../lib/context-menu';
  import { fileName, isMarkdown } from '../lib/paths';
  import type { ProjectSearchFolders, ProjectSearchHit } from '../lib/all-projects-search';
  import { fuseSearchPaths, type SearchPage, type VaultSearchClient } from '../lib/search-client';
  import { quoteSearchTerm } from '../lib/search-query';
  import type { SearchDocument, VaultSearchResult } from '../lib/vault-search';
  import PalettePreview from './PalettePreview.svelte';
  import ShortcutCapture from './ShortcutCapture.svelte';

  let { initialScope, initialQuery, commands, headings, projectHeadings, projectIndexing, linkedNotesStatus, activePath, symbolsFor,
    bookmarks, tagRenames, noteResults, projectEntries, notes, tagPages, hasSearchBookmark, ontogglebookmark,
    pinned, recent, onpinchange, cansetshortcut, onsetshortcut, destinationReason, actionsFor, bulkActions, previewFor, feedback, recentEditStatus, onscope, onchoose, onclose,
    fileSearch, meaningSearch, projectSearch }: {
    initialScope: PaletteScope;
    initialQuery: string;
    commands: PaletteEntry[];
    headings: PaletteEntry[];
    projectHeadings: PaletteEntry[];
    projectIndexing: boolean;
    linkedNotesStatus: string;
    activePath: string;
    symbolsFor: (path: string, signal: AbortSignal) => Promise<PaletteEntry[]>;
    bookmarks: PaletteEntry[];
    tagRenames: PaletteEntry[];
    noteResults?: PaletteNoteResults;
    projectEntries: Record<ProjectPaletteScope, PaletteEntry[]>;
    notes: (query: string) => PaletteEntry[];
    tagPages: (query: string) => PaletteEntry[];
    hasSearchBookmark: (query: string) => boolean;
    ontogglebookmark: (query: string) => void;
    pinned: CommandReference[];
    recent: CommandReference[];
    onpinchange: (pinned: CommandReference[]) => void;
    cansetshortcut: (entry: PaletteEntry) => boolean;
    onsetshortcut: (entry: PaletteEntry, binding: string) => string | undefined;
    destinationReason: (file: ResultFile, destination: ResultDestination) => string | undefined;
    actionsFor: (entry: PaletteEntry, search: PaletteSearch) => ContextAction[];
    bulkActions: (entries: PaletteEntry[], search: PaletteSearch) => ContextAction[];
    previewFor: (file: ResultFile, query: string, signal: AbortSignal) => Promise<ResultPreview | undefined>;
    feedback: string;
    recentEditStatus: string;
    onscope: (scope: PaletteScope) => void;
    onchoose: (result: PaletteEntry, destination?: ResultDestination) => void;
    onclose: () => void;
    fileSearch: { client: VaultSearchClient; documents: () => readonly SearchDocument[]; excludedFolders: readonly string[]; indexing: boolean };
    meaningSearch: { project: string | null; unavailable: string; openPlugins?: () => void };
    projectSearch?: { windows: boolean; draftFor: (root: string, path: string) => string | undefined;
      open: (root: string, hit: ProjectSearchHit) => Promise<void> };
  } = $props();

  const placeholders: Record<PaletteScope, string> = $derived({ all: t("Search the project or run a command…"), commands: t("Type a command…"),
    'project-blocks': t('Search project blocks'),
    notes: t("Search notes…"), headings: t("Jump to a heading…"), bookmarks: t("Search bookmarks…"), tags: t("Search tags…"),
    'project-headings': t("Search headings across the project…"), symbols: t("Search headings, tags, links, embeds, and callouts…"),
    'linked-notes': t("Search notes linked to the active note…"),
    'new-tab': t("Choose a file for the new tab…"), 'open-tabs': t("Search open tabs…"), 'closed-tabs': t("Search recently closed tabs…"),
    'recent-files': t("Search recently opened files…"), 'recent-edits': t("Search recently edited files…"), folders: t("Search folders…"),
    attachments: t("Search attachments…"), 'saved-searches': t("Find a saved search…"), projects: t("Search projects and saved workspaces…"),
    'rename-tag': t("Search tags to rename…"), 'note-results': t("Filter notes…"),
    'all-projects': t('Search filenames, paths, and note text…') });
  const scopeLabels = $derived({ 'project-blocks': t('Project blocks'), "all": t("All"), "commands": t("Commands"), "notes": t("Notes"), "headings": t("Headings"), "project-headings": t("Project headings"), "bookmarks": t("Bookmarks"), "open-tabs": t("Open tabs"), "closed-tabs": t("Recently closed tabs"), "recent-files": t("Recent files"), "recent-edits": t("Recently edited"), "folders": t("Folders"), "attachments": t("Attachments"), "tags": t("Tags"), "linked-notes": t("Linked notes"), "saved-searches": t("Saved searches"), "projects": t("Projects"), "all-projects": t('All projects') });
  const destinationLabels = $derived({ "current": t("Current tab"), "new-tab": t("New tab"), "background": t("Background tab"), "other-pane": t("Other pane"), "new-window": t("New window") });
  const fileFilters = $derived({
    names: { label: t('File names'), accepts: undefined },
    contents: { label: t('File contents'), accepts: undefined },
    meaning: { label: t('Search by meaning'), accepts: undefined },
    notes: { label: t('Notes'), accepts: ({ id }: PaletteEntry) => isMarkdown(id) },
    attachments: { label: t('Attachments'), accepts: ({ id }: PaletteEntry) => !isMarkdown(id) },
  });
  type FileFilter = keyof typeof fileFilters;
  const fileResultLimit = 40;
  const recommendedEmbeddingModel = 'qwen3-embedding:0.6b';
  const embeddingModelKey = 'lode.file-picker.embedding-model.v1';
  function loadEmbeddingModel() {
    try { return localStorage.getItem(embeddingModelKey)?.trim().slice(0, 120) || recommendedEmbeddingModel; }
    catch { return recommendedEmbeddingModel; }
  }
  let mode = $state<PaletteScope>('all');
  let fileFilter = $state<FileFilter>('names');
  let fileMatches = $state.raw<VaultSearchResult[]>([]);
  let fileSearchStatus = $state('');
  let embeddingModel = $state(loadEmbeddingModel());
  let modelDraft = $state(loadEmbeddingModel());
  let modelOptionsOpen = $state(false);
  let meaningAttempt = $state(0);
  let meaningPage = $state.raw<SearchPage>();
  let meaningPending = $state(false);
  let meaningFailed = $state(false);
  let meaningProgress = $state.raw<{ completed: number; total: number }>();
  let query = $state('');
  let index = $state(0);
  let moreResults = $state(0);
  let category = $state('');
  let recording = $state<string>();
  let destination = $state<ResultDestination>('new-tab');
  let actionError = $state('');
  let actionPending = $state(false);
  let selecting = $state(false);
  let chosen = $state.raw(new Map<string, PaletteEntry>());
  let drill = $state.raw<{ path: string; query: string; index: number }>();
  let symbols = $state.raw<PaletteEntry[]>([]);
  let symbolStatus = $state('');
  let searchFolders = $state.raw<ProjectSearchFolders>();
  let projectGroups = $state.raw<{ title: string; entries: PaletteEntry[] }[]>([]);
  let projectSearchNotice = $state('');
  let folderPickerError = $state('');
  let pickingFolders = $state(false);
  let input: HTMLInputElement;
  let list: HTMLDivElement;

  $effect(() => {
    mode = initialScope;
    fileFilter = 'names';
    query = initialQuery;
    index = 0;
    moreResults = 0;
    category = '';
    recording = undefined;
    destination = 'new-tab';
    selecting = false;
    chosen = new Map();
    drill = undefined;
  });

  const literal = $derived(mode === 'saved-searches' || mode === 'projects' || mode === 'note-results' ||
    mode === 'rename-tag' || mode === 'new-tab' || mode === 'tags' || mode === 'symbols' || mode === 'linked-notes' || mode === 'all-projects');
  const prefix = $derived(literal || drill ? '' : mode === 'all' && query.startsWith('@') ? '@' : query.match(/^(?:##|[>#^])/)?.[0] ?? '');
  const scope = $derived(drill || prefix === '@' ? 'symbols' : prefix === '##' ? 'project-headings'
    : prefix === '^' ? 'project-blocks' : prefix === '#' ? 'headings' : prefix === '>' ? 'commands' : mode);
  $effect(() => {
    onscope(scope);
    if (scope === 'symbols') {
      selecting = false;
      chosen = new Map();
    }
  });
  const term = $derived((prefix ? query.slice(prefix.length)
    : !drill && (mode === 'tags' || mode === 'rename-tag') ? query.replace(/^[>#]/, '') : query).trim());
  const searchingContents = $derived(scope === 'new-tab' && fileFilter === 'contents');
  const searchingMeaning = $derived(scope === 'new-tab' && fileFilter === 'meaning');

  $effect(() => {
    fileMatches = [];
    fileSearchStatus = '';
    const text = term;
    if ((!searchingContents && !searchingMeaning) || !text) return;
    const { client, documents, excludedFolders } = fileSearch;
    const corpus = documents();
    // Ask for enough results to fill the picker after skipping already-open tabs.
    const limit = fileResultLimit + corpus.length - projectEntries['new-tab'].length;
    const controller = new AbortController();
    const { signal } = controller;
    fileSearchStatus = t('Searching…');
    const timer = setTimeout(async () => {
      try {
        const { results } = await client.run(corpus, {
          query: `content:${quoteSearchTerm(text)}`, matchCase: false, sort: 'relevance', offset: 0, limit, excludedFolders,
        }, signal);
        if (signal.aborted) return;
        fileMatches = results;
        fileSearchStatus = '';
      } catch {
        if (!signal.aborted) fileSearchStatus = t('Could not search file contents.');
      }
    }, 140);
    return () => { clearTimeout(timer); controller.abort(); };
  });

  $effect(() => {
    meaningAttempt;
    meaningPage = undefined;
    meaningPending = false;
    meaningFailed = false;
    meaningProgress = undefined;
    const text = term;
    const { project, unavailable } = meaningSearch;
    if (!searchingMeaning || !text || !project || unavailable) return;
    meaningPending = true;
    if (fileSearch.indexing) return;
    const model = embeddingModel;
    const { client, documents, excludedFolders } = fileSearch;
    const corpus = documents();
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        const page = await client.runSemantic(corpus, project, model, text, excludedFolders, signal, (completed, total) => {
          if (!signal.aborted) meaningProgress = { completed, total };
        });
        if (!signal.aborted) meaningPage = page;
      } catch {
        if (!signal.aborted) meaningFailed = true;
      } finally {
        if (!signal.aborted) meaningPending = false;
      }
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  });

  function saveEmbeddingModel(event: SubmitEvent) {
    event.preventDefault();
    const model = modelDraft.trim();
    if (!model) return;
    embeddingModel = modelDraft = model;
    modelOptionsOpen = false;
    meaningAttempt++;
    index = 0;
    try { localStorage.setItem(embeddingModelKey, model); }
    catch { /* Keep the choice for this picker session. */ }
    input.focus();
  }

  async function chooseSearchFolders(parent: boolean) {
    pickingFolders = true;
    folderPickerError = '';
    try {
      const { pickProjectSearchFolders } = await import('../lib/all-projects-search');
      const folders = await pickProjectSearchFolders(parent);
      if (folders) { searchFolders = folders; index = 0; }
    } catch {
      folderPickerError = t('Could not select project folders.');
    } finally {
      pickingFolders = false;
      if (input?.isConnected) input.focus();
    }
  }

  $effect(() => {
    const folders = searchFolders;
    const query = term;
    const search = projectSearch;
    projectGroups = [];
    projectSearchNotice = '';
    if (scope !== 'all-projects' || !folders || !query || !search) return;
    const request = new AbortController();
    projectSearchNotice = t('Searching selected folders…');
    const timer = setTimeout(async () => {
      try {
        const { searchProjects } = await import('../lib/all-projects-search');
        request.signal.throwIfAborted();
        const { skipped, limited } = await searchProjects(folders, query, request.signal, search.windows, search.draftFor,
          ({ root, title, hits }) => {
            projectGroups = [...projectGroups, { title, entries: hits.map((hit) => ({
              id: hit.path, title: fileName(hit.path), icon: FileText, run: () => search.open(root, hit),
              detail: hit.match ? `${hit.path} · ${hit.match.before}${hit.match.text}${hit.match.after}` : hit.path,
            })) }];
          });
        if (!request.signal.aborted) projectSearchNotice = [
          skipped ? t('Some folders or note text could not be read. Text search is limited to notes up to 2 MiB.') : '',
          limited ? t('Showing up to 40 notes per project. Refine your search to find more.') : '',
        ].filter(Boolean).join(' ');
      } catch {
        if (!request.signal.aborted) projectSearchNotice = t('Could not search the selected folders.');
      }
    }, 220);
    return () => { clearTimeout(timer); request.abort(); };
  });
  const symbolPath = $derived(scope === 'symbols' ? drill?.path ?? activePath : '');
  $effect(() => {
    const path = symbolPath;
    symbols = [];
    symbolStatus = scope === 'symbols' && !path ? t('Open a note to search its symbols.') : '';
    if (!path) return;
    symbolStatus = t('Reading note symbols…');
    const request = new AbortController();
    void symbolsFor(path, request.signal).then((entries) => {
      if (request.signal.aborted) return;
      symbols = entries;
      symbolStatus = '';
    }).catch((error) => {
      if (!request.signal.aborted) symbolStatus = error instanceof Error ? error.message : String(error);
    });
    return () => request.abort();
  });
  const canBookmark = $derived(Boolean(term) && (scope === 'notes' || scope === 'all'));
  const searchBookmarked = $derived(canBookmark && hasSearchBookmark(term));
  const commandsById = $derived(new Map(commands.map((entry) => [entry.id, entry])));
  const categories = $derived([...new Set(commands.flatMap((entry) => entry.category ? [entry.category] : []))]
    .sort((a, b) => a.localeCompare(b)));
  const pinnedIds = $derived(new Set(pinned.map(({ id }) => id)));
  function commandReference(reference: CommandReference): PaletteEntry {
    return commandsById.get(reference.id) ?? {
      ...reference, detail: t('Command palette'), category: t('Command palette'), icon: Command,
      unavailable: t('This command is unavailable in the current project or context.'), run: () => {},
    };
  }
  type ResultGroup = { title: string; entries: PaletteEntry[]; unlimited?: boolean };
  const rankedGroups = $derived.by<ResultGroup[]>(() => {
    if (scope === 'all-projects') return projectGroups;
    if (scope === 'symbols' || scope === 'project-headings') {
      const entries = rankPaletteEntries(scope === 'symbols' ? symbols : projectHeadings, term).slice(0, 50);
      return entries.length ? [{ title: scope === 'symbols' ? t('Symbols') : t('Project headings'), entries }] : [];
    }
    if (scope === 'note-results') {
      const entries = rankPaletteEntries(noteResults?.entries ?? [], term);
      return entries.length ? [{ title: noteResults?.title ?? t('Notes'), entries }] : [];
    }
    if (scope === 'new-tab') {
      const files = projectEntries['new-tab'];
      if (searchingContents || searchingMeaning) {
        if (!term) return [];
        const byPath = new Map(files.map((entry) => [entry.id, entry]));
        const matches = new Map(meaningPage?.results.map((result) => [result.path, result]));
        for (const result of fileMatches) matches.set(result.path, result);
        const namePaths = searchingMeaning ? rankPaletteEntries(files.filter(({ id }) =>
          !fileSearch.excludedFolders.some((folder) => id.startsWith(folder + '/'))), term).map(({ id }) => id) : [];
        const keywordPaths = [...new Set([...namePaths, ...fileMatches.map(({ path }) => path)])];
        const rankedPaths = meaningPage ? fuseSearchPaths(keywordPaths, meaningPage.paths) : keywordPaths;
        const entries = rankedPaths.flatMap((path) => {
          const entry = byPath.get(path);
          if (!entry) return [];
          const match = matches.get(path)?.matches[0];
          return [{ ...entry, detail: match ? `${entry.detail} · ${match.before}${match.text}${match.after}` : entry.detail }];
        }).slice(0, fileResultLimit);
        return entries.length ? [{ title: fileFilters[fileFilter].label, entries }] : [];
      }
      const { accepts } = fileFilters[fileFilter];
      const entries = rankPaletteEntries(accepts ? files.filter(accepts) : files, term).slice(0, fileResultLimit);
      return entries.length ? [{ title: t('New tab'), entries }] : [];
    }
    if (scope === 'rename-tag') {
      const entries = rankPaletteEntries(tagRenames, term).slice(0, 40);
      return entries.length ? [{ title: t("Tags"), entries }] : [];
    }
    const all = scope === 'all';
    const showCommands = all || scope === 'commands';
    const browse = scope === 'commands' && categories.includes(category) ? category : '';
    const favorites = showCommands && !term && !browse ? pinned.map(commandReference) : [];
    const usedRecently = showCommands && !term && !browse ? recent.filter(({ id }) => !pinnedIds.has(id)).map(commandReference) : [];
    const featured = new Set([...favorites, ...usedRecently].map(({ id }) => id));
    const commandRecency = new Map(recent.map(({ id }, index) => [id, recent.length - index]));
    const matchingCommands = showCommands ? rankPaletteEntries(commands.filter((entry) =>
      !featured.has(entry.id) && (!browse || entry.category === browse)
    ).map((entry) => ({ ...entry, recency: term ? commandRecency.get(entry.id) : undefined })), term) : [];
    if (all && !term) {
      const lessUseful = (entry: PaletteEntry) => Number(Boolean(entry.unavailable || entry.category === t('Command palette')));
      matchingCommands.sort((a, b) => lessUseful(a) - lessUseful(b));
    }
    const matchingNotes = all || scope === 'notes' ? notes(term) : [];
    const matchingHeadings = all || scope === 'headings' ? rankPaletteEntries(headings, term) : [];
    const matchingBookmarks = all || scope === 'bookmarks'
      ? rankPaletteEntries(all ? bookmarks.filter(({ file }) => file) : bookmarks, term) : [];
    const result: ResultGroup[] = [
      { title: t("Commands"), entries: matchingCommands },
      { title: t("Notes"), entries: all ? matchingNotes : matchingNotes.slice(0, 30) },
      { title: t("Tag pages"), entries: scope === 'headings' && query.startsWith('#') ? tagPages(term).slice(0, 40) : [] },
      { title: t("Headings"), entries: all ? matchingHeadings : matchingHeadings.slice(0, 40) },
      { title: t("Bookmarks"), entries: all ? matchingBookmarks : matchingBookmarks.slice(0, 40) },
    ];
    for (const [value] of paletteScopes) {
      if (all && value === 'project-headings') {
        const currentHeadings = new Set(matchingHeadings.map(({ id }) => id));
        result.push({ title: scopeLabels[value], entries: rankPaletteEntries(projectHeadings.filter(({ id }) => !currentHeadings.has(id)), term) });
      } else if ((all || scope === value) && value in projectEntries) {
        const entries = rankPaletteEntries(projectEntries[value as ProjectPaletteScope], term);
        result.push({ title: scopeLabels[value], entries: all ? entries : entries.slice(0, 40) });
      }
    }
    if (all && term) {
      const best = (entries: PaletteEntry[]) => entries[0] ? paletteMatchScore(entries[0], term) : -1;
      result.sort((a, b) => best(b.entries) - best(a.entries));
    }
    if (scope === 'commands') {
      const commandGroups = term && !browse ? [{ title: t("Commands"), entries: matchingCommands }]
        : (browse ? [browse] : categories).map((title) => ({
          title, entries: matchingCommands.filter(({ category }) => category === title),
        }));
      result.splice(0, 1, ...commandGroups);
    }
    result.unshift(
      { title: t('Pinned commands'), entries: favorites, unlimited: true },
      { title: t('Recent commands'), entries: usedRecently, unlimited: true },
    );
    return result.filter(({ entries }) => entries.length);
  });
  const allLimit = $derived((term ? 20 : 5) + moreResults);
  const groups = $derived.by(() => {
    let offset = 0;
    return rankedGroups.map(({ title, entries, unlimited }) => {
      const hasMore = scope === 'all' && !unlimited && entries.length > allLimit;
      const shown = hasMore ? entries.slice(0, allLimit) : entries;
      const start = offset;
      offset += shown.length;
      return { title, entries: shown, start, hasMore };
    });
  });
  const hasMoreResults = $derived(groups.some(({ hasMore }) => hasMore));
  const results = $derived(groups.flatMap(({ entries }) => entries));
  const active = $derived(Math.min(index, Math.max(results.length - 1, 0)));
  const selected = $derived(results[active]);
  const openDestination = $derived(selected?.file && !destinationReason(selected.file, destination) ? destination : 'new-tab');
  const shortcutEntry = $derived(recording === undefined ? undefined : commandsById.get(recording));
  const pinIndex = $derived(pinned.findIndex(({ id }) => id === selected?.id));
  const actions = $derived(selected ? actionsFor(selected, { scope: scope === 'symbols' ? scope : mode, query }) : []);
  const selectionActions = $derived(selecting && chosen.size ? bulkActions([...chosen.values()], { scope: mode, query }) : []);
  const canSelect = $derived(scope !== 'symbols' && results.some((entry) => entry.file && !entry.unavailable));
  const canDrill = $derived(!selecting && !actionPending && scope !== 'symbols' && scope !== 'new-tab' && scope !== 'note-results' &&
    Boolean(selected?.file && !selected.unavailable && isMarkdown(selected.file.path)));
  const emptyStatus = $derived((scope === 'all-projects' ? !searchFolders ? t('Choose which folders to search.')
    : !term ? t('Type to search the selected folders.') : t('No matches.')
    : scope === 'symbols' ? symbolStatus || (!term && t('No symbols in this note.'))
    : scope === 'project-blocks' && projectIndexing ? t('Indexing project…')
    : (scope === 'project-headings' || scope === 'all') && projectIndexing ? t('Indexing project headings…')
    : scope === 'linked-notes' ? linkedNotesStatus || (!term && t('No notes link to or from this note.'))
    : searchingMeaning ? fileSearchStatus || (!term && t('Type to search by meaning.'))
    : searchingContents ? fileSearchStatus || (!term && t('Type to search inside files.'))
      || (fileSearch.indexing && t('Indexing…'))
    : scope === 'recent-edits' ? recentEditStatus
    : !term && scope === 'note-results' ? noteResults?.empty
    : !term && scope === 'headings' ? t('No headings.') : '') || t('No matches.'));

  async function runAction(action: ContextAction) {
    if (actionPending) return;
    actionError = '';
    actionPending = true;
    try { await action.run(); }
    catch (error) { actionError = error instanceof Error ? error.message : String(error); }
    finally {
      actionPending = false;
      if (input?.isConnected) input.focus();
    }
  }

  function selectionKey(file: ResultFile) {
    return JSON.stringify([file.path, file.location?.kind, file.location?.id]);
  }

  function toggleSelected(entry: PaletteEntry) {
    if (!entry.file || entry.unavailable || actionPending || scope === 'symbols') return;
    actionError = '';
    selecting = true;
    const key = selectionKey(entry.file);
    const next = new Map(chosen);
    if (!next.delete(key)) next.set(key, entry);
    chosen = next;
  }

  function stopSelecting() {
    selecting = false;
    chosen = new Map();
    actionError = '';
    input.focus();
  }

  function choose(entry: PaletteEntry) {
    if (!entry.unavailable) onchoose(entry, entry === selected ? openDestination : 'new-tab');
  }

  async function finishShortcut() {
    recording = undefined;
    await tick();
    input.focus();
  }

  async function changePins(entry: PaletteEntry, direction?: -1 | 1) {
    const position = pinned.findIndex(({ id }) => id === entry.id);
    const next = [...pinned];
    if (direction && position >= 0) {
      const destination = position + direction;
      if (destination < 0 || destination >= next.length) return;
      [next[position], next[destination]] = [next[destination], next[position]];
    } else if (position >= 0) next.splice(position, 1);
    else next.push({ id: entry.id, title: entry.title });
    onpinchange(next);
    await tick();
    const nextIndex = results.findIndex(({ id }) => id === entry.id);
    if (nextIndex >= 0) index = nextIndex;
    input.focus();
  }

  function selectScope(next: PaletteScope) {
    query = term;
    drill = undefined;
    mode = next;
    index = 0;
    moreResults = 0;
    category = '';
    recording = undefined;
    actionError = '';
    if (next === 'all-projects') stopSelecting();
    input.focus();
  }

  async function showMoreResults() {
    const groupIndex = groups.findIndex(({ start, entries }) => active >= start && active < start + entries.length);
    const group = groups[groupIndex];
    const position = active - (group?.start ?? 0);
    moreResults += 30;
    index = (groups[groupIndex]?.start ?? 0) + position;
    input.focus();
    await tick();
    list.querySelector('[data-highlighted]')?.scrollIntoView({ block: 'nearest' });
  }

  function drillIntoNote() {
    if (!canDrill || !selected?.file) return;
    drill = { path: selected.file.path, query, index };
    query = '';
    index = 0;
    actionError = '';
    input.focus();
  }

  function backToResults() {
    if (!drill) return;
    ({ query, index } = drill);
    drill = undefined;
    actionError = '';
    input.focus();
    void tick().then(() => list.querySelector('[data-highlighted]')?.scrollIntoView({ block: 'nearest' }));
  }

  function keys(event: KeyboardEvent) {
    if (event.isComposing || actionPending) return;
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      if (event.key === 'ArrowRight' && canDrill) {
        event.preventDefault();
        drillIntoNote();
        return;
      }
      if (event.key === 'ArrowLeft' && drill) {
        event.preventDefault();
        backToResults();
        return;
      }
    }
    if (!results.length) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (selecting || event.shiftKey && scope !== 'all-projects') toggleSelected(results[active]);
      else choose(results[active]);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      index = (active + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
      actionError = '';
      void tick().then(() => list.querySelector('[data-highlighted]')?.scrollIntoView({ block: 'nearest' }));
    }
  }
</script>

<h2 id="modal-title" class="visually-hidden">{scope === 'note-results' ? noteResults?.title : scope === 'rename-tag' ? t('Choose a tag to rename') : t('Command palette')}</h2>
<div class="palette-input-row">
  {#if scope === 'commands'}<Command size={20} />{:else}<Search size={20} />{/if}
  <input data-palette-input bind:this={input} bind:value={query} oninput={() => { index = 0; moreResults = 0; actionError = ''; }} onkeydown={keys}
    role="combobox" aria-label={t('Search the command palette')} aria-controls="palette-results" aria-expanded="true"
    aria-autocomplete="list" aria-activedescendant={results.length ? `palette-choice-${active}` : undefined}
    placeholder={searchingMeaning ? t('Describe the file you want to find…') : searchingContents ? t('Search inside files…') : placeholders[scope]}
    autocomplete="off" spellcheck="false" />
  <button class="icon-button small" aria-label={t('Close command palette')} onclick={onclose}><X size={17} /></button>
</div>

{#if drill}
  <div class="palette-filters" aria-label={t('Symbol search')}>
    <button title={t('Alt+Left')} onclick={backToResults}>{t('Back to results')}</button>
    <span class="palette-symbol-target" title={drill.path}>{drill.path}</span>
  </div>
{:else if scope === 'new-tab'}
  <div class="palette-filters" role="group" aria-label={t('Search scope')}>
    {#each Object.keys(fileFilters) as FileFilter[] as filter (filter)}
      <button aria-pressed={fileFilter === filter} onclick={() => {
        fileFilter = filter;
        index = 0;
        actionError = '';
        input.focus();
      }}>{fileFilters[filter].label}</button>
    {/each}
  </div>
  {#if searchingMeaning}
    <div class="palette-meaning">
      {#if meaningSearch.unavailable}
        <p role="status">{meaningSearch.unavailable}</p>
        {#if meaningSearch.openPlugins}
          <button class="secondary" onclick={meaningSearch.openPlugins}>{t('Official plugins')}</button>
        {/if}
      {:else}
        <details bind:open={modelOptionsOpen}>
          <summary>{t('Ollama model')}: <code>{embeddingModel}</code></summary>
          <form onsubmit={saveEmbeddingModel}>
            <label>{t('Ollama model')} <input bind:value={modelDraft} maxlength={120} required spellcheck="false" /></label>
            <button class="secondary" type="submit" disabled={!modelDraft.trim()}>{t('Use this model')}</button>
          </form>
          <p>{t('For quick results, download a small embedding model such as Qwen3 Embedding 0.6B. Run this command with Ollama installed:')}</p>
          <code>ollama pull {recommendedEmbeddingModel}</code>
        </details>
        {#if meaningPending}
          <p role="status">{fileSearch.indexing ? t('Indexing…') : meaningProgress
            ? t('Embedding {completed} of {total} passages…', meaningProgress) : t('Searching by meaning…')}</p>
        {:else if meaningFailed}
          <p role="status">{t('Meaning search is unavailable. Start Ollama and check that the selected embedding model is installed. Keyword results are still available.')}</p>
          <button class="secondary" onclick={() => { meaningAttempt++; input.focus(); }}>{t('Try again')}</button>
        {/if}
      {/if}
    </div>
  {/if}
{:else if scope !== 'rename-tag' && scope !== 'note-results'}
<div class="palette-filters" aria-label={t('Search scope')}>
  {#each paletteScopes as [value] (value)}
    {#if value !== 'all-projects' || projectSearch}
      <button aria-pressed={scope === value} onclick={() => selectScope(value)}>{scopeLabels[value]}</button>
    {/if}
  {/each}
  {#if scope === 'commands'}
    <select class="secondary palette-category" aria-label={t('Command category')} value={categories.includes(category) ? category : ''}
      onchange={(event) => { category = event.currentTarget.value; index = 0; }}>
      <option value="">{t('All categories')}</option>
      {#each categories as name (name)}<option value={name}>{name}</option>{/each}
    </select>
  {/if}
  {#if canBookmark}
    <button class="palette-bookmark" aria-pressed={searchBookmarked} aria-label={t('Bookmark note search')}
      title={searchBookmarked ? t('Remove search bookmark') : t('Bookmark note search')} onclick={() => ontogglebookmark(term)}>
      <BookmarkIcon size={15} fill={searchBookmarked ? 'currentColor' : 'none'} />
    </button>
  {/if}
  {#if scope === 'all-projects'}
    <div class="project-search-folders" role="group" aria-label={t('Project search folders')}>
      <button disabled={pickingFolders} onclick={() => chooseSearchFolders(true)}>{t('Choose parent folder…')}</button>
      <button disabled={pickingFolders} onclick={() => chooseSearchFolders(false)}>{t('Choose project folders…')}</button>
      <div class="palette-symbol-target" title={searchFolders?.roots.join('\n')} role="status">{folderPickerError || (searchFolders
        ? searchFolders.roots.join(' · ') : t('Search a parent and all its subfolders, or choose project folders individually.'))}</div>
    </div>
  {/if}
</div>
{/if}

<div class="palette-content" class:with-preview={selected?.file && !selected.unavailable}>
<div id="palette-results" class="palette-results" role="listbox" aria-label={t('Search results')} aria-multiselectable={selecting || undefined} bind:this={list}>
  {#each groups as group}
    <div role="group" aria-label={group.title}>
      <div class="palette-group-title" aria-hidden="true">{group.title}</div>
      {#each group.entries as entry, i (entry.id)}
        {@const option = group.start + i}
        {@const checked = entry.file && chosen.has(selectionKey(entry.file))}
        <button class="palette-option" id={`palette-choice-${option}`} role="option" tabindex="-1"
          aria-selected={selecting ? Boolean(checked) : active === option} aria-disabled={entry.unavailable || selecting && !entry.file ? 'true' : undefined}
          data-highlighted={active === option ? '' : undefined} data-picked={checked ? '' : undefined}
          onclick={(event) => {
            if (actionPending) return;
            if (scope !== 'symbols' && scope !== 'all-projects' && (selecting || event.ctrlKey || event.metaKey)) {
              index = option;
              toggleSelected(entry);
              input.focus();
            } else if (event.target instanceof Element && event.target.closest('.palette-result-options')) {
              index = option;
              actionError = '';
              input.focus();
            }
            else choose(entry);
          }}>
          <entry.icon size={17} />
          <span><strong>{entry.title}</strong><small>{entry.unavailable ?? entry.detail}</small></span>
          {#if entry.shortcut}<kbd>{entry.shortcut}</kbd>{/if}
          {#if selecting && entry.file && !entry.unavailable}
            {#if checked}<Check size={16} />{:else}<Square size={16} />{/if}
          {:else if entry.file || entry.folder || entry.category || entry.nameable}
            <span class="palette-result-options" title={t('Result options')} aria-hidden="true"><Ellipsis size={17} /></span>
          {:else if active === option && !entry.shortcut}
            <ArrowLeft size={15} />
          {/if}
        </button>
      {/each}
    </div>
  {/each}
  {#if !results.length && !meaningPending}
    <p class="palette-empty" role="status">{(scope === 'all-projects' && projectSearchNotice) || emptyStatus}</p>
  {/if}
</div>
{#if selected?.file && !selected.unavailable}
  <PalettePreview file={selected.file} query={term} {previewFor} />
{/if}
</div>

<footer class="palette-footer">
  {#if scope === 'note-results' && noteResults?.notice}<span role="status">{noteResults.notice}</span>{/if}
  {#if scope === 'linked-notes' && linkedNotesStatus && results.length}<span role="status">{linkedNotesStatus}</span>{/if}
  {#if scope === 'all-projects' && projectSearchNotice && results.length}<span role="status">{projectSearchNotice}</span>{/if}
  {#if selecting}
    <div class="palette-actions" role="group" aria-label={t('Selected result actions')}>
      <span>{chosen.size} {t("selected")}</span>
      {#each selectionActions as action (action.label)}
        <button class="secondary" disabled={actionPending || action.disabled} onclick={() => runAction(action)}>{action.label}</button>
      {/each}
      <button class="secondary" disabled={actionPending} onclick={stopSelecting}>{t('Clear selection')}</button>
    </div>
  {:else if shortcutEntry}
    <div class="palette-actions">
      <ShortcutCapture title={shortcutEntry.title} oncancel={finishShortcut} onbinding={(binding) => {
        const error = onsetshortcut(shortcutEntry, binding);
        if (!error) void finishShortcut();
        return error;
      }} />
    </div>
  {:else if selected?.category}
    <div class="palette-actions" role="group" aria-label={t('Actions for {title}', { title: selected.title })}>
      <button class="secondary" onclick={() => changePins(selected)}>{pinIndex < 0 ? t('Pin command') : t('Unpin command')}</button>
      {#if pinIndex >= 0 && pinned.length > 1}
        <button class="secondary" disabled={pinIndex === 0} onclick={() => changePins(selected, -1)}>{t('Move up')}</button>
        <button class="secondary" disabled={pinIndex === pinned.length - 1} onclick={() => changePins(selected, 1)}>{t('Move down')}</button>
      {/if}
      {#if cansetshortcut(selected)}
        <button class="secondary" onclick={() => recording = selected.id}>{selected.shortcut ? t('Change shortcut') : t('Assign shortcut')}</button>
      {/if}
      {#each actions as action (action.label)}
        <button class="secondary" disabled={actionPending || action.disabled} onclick={() => runAction(action)}>{action.label}</button>
      {/each}
    </div>
  {:else if selected && !selected.unavailable && (selected.file || actions.length)}
    <div class="palette-actions" role="group" aria-label={t('Actions for {title}', { title: selected.title })}>
      {#if selected.file}
      {@const file = selected.file}
      <label for="palette-destination">{t('Open in')}</label>
      <select class="secondary" id="palette-destination" value={openDestination}
        onchange={(event) => destination = event.currentTarget.value as ResultDestination}>
        {#each resultDestinations as [value] (value)}
          {@const reason = destinationReason(file, value)}
          <option {value} disabled={!!reason}>{reason ? t('{destination} · {reason}', { destination: destinationLabels[value], reason }) : destinationLabels[value]}</option>
        {/each}
      </select>
      <button class="secondary" disabled={!!destinationReason(file, openDestination)} onclick={() => choose(selected)}>{t('Open')}</button>
      {#if canDrill}
        <button class="secondary" title={t('Alt+Right')} onclick={drillIntoNote}>{t('Search note symbols')}</button>
      {/if}
      {/if}
      {#each actions as action (action.label)}
        <button class="secondary" disabled={actionPending || action.disabled} onclick={() => runAction(action)}>{action.label}</button>
      {/each}
    </div>
  {/if}
  {#if actionError}<span role="alert">{actionError}</span>{:else if feedback}<span role="status">{feedback}</span>{/if}
  <div class="palette-keys">
    <span><kbd>↑</kbd><kbd>↓</kbd>{t('highlight')}</span><span><kbd>{t("Enter")}</kbd> {selecting ? t('toggle selection') : scope === 'rename-tag' ? t('choose tag') : scope === 'note-results' && !selected?.file ? t('choose note') : t('open')}</span><span><kbd>{t("Esc")}</kbd>{t('close')}</span>
    {#if hasMoreResults}<button class="secondary" disabled={actionPending} onclick={showMoreResults}>{t('Show more results')}</button>{/if}
    {#if canSelect && !selecting && !shortcutEntry}
      <button class="secondary" disabled={actionPending} title={t('Shift+Enter selects the highlighted file')} onclick={() => { selecting = true; input.focus(); }}>{t('Select results')}</button>
    {/if}
  </div>
</footer>

<style>
  .palette-meaning { padding: 6px 14px; border-bottom: 1px solid var(--line); font-size: .86rem; color: var(--muted); }
  .palette-meaning summary { cursor: pointer; }
  .palette-meaning p { margin: 4px 0; }
  .palette-meaning form, .palette-meaning label { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .palette-meaning form { margin-top: 6px; }
  .palette-meaning input { min-width: 0; max-width: 100%; }
  .project-search-folders { flex: 1 0 100%; min-width: 0; padding-top: 4px; border-top: 1px solid var(--line); }
  .project-search-folders > div { padding: 4px 9px 0; color: var(--muted); }
</style>
