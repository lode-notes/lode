<script module lang="ts">
  export interface ImportFile { path: string; destination: string; collision: boolean; digest: string; }
  export interface ImportReview { files: ImportFile[]; identical: number; }
</script>

<script lang="ts">
  import { tick } from 'svelte';
  import BookOpen from '@lucide/svelte/icons/book-open';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import CircleCheck from '@lucide/svelte/icons/circle-check';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import FilePlus from '@lucide/svelte/icons/file-plus';
  import FileText from '@lucide/svelte/icons/file-text';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import GitBranch from '@lucide/svelte/icons/git-branch';
  import Search from '@lucide/svelte/icons/search';
  import Star from '@lucide/svelte/icons/star';
  import X from '@lucide/svelte/icons/x';
  import DocsLink from './DocsLink.svelte';
  import { t } from '../lib/i18n.svelte';
  import { uiErrorMessage } from '../lib/ui-error-message';
  import { DesktopVault } from '../lib/vault';
  import lodeIcon from '../../src-tauri/icons/32x32.png';
  import type { OpenProjectWindow } from './LooseFileViewer.svelte';
  import type { GitBranchBadge } from '../lib/plugin-project-git';

  interface Props {
    inline?: boolean;
    recent: string[];
    favorites: string[];
    current: DesktopVault | null;
    desktop: boolean;
    busy: boolean;
    error: string;
    openProjects?: OpenProjectWindow[];
    windowLabel?: string;
    recentFiles?: string[];
    dropToOpen?: boolean;
    onfocusproject?: (label: string) => void;
    onopenfile?: (path?: string) => void;
    onforgetfile?: (path: string) => Promise<void>;
    onopen: (root?: string) => void;
    ongitbranches?: (roots: string[]) => Promise<ReadonlyMap<string, GitBranchBadge>>;
    onbranches?: (remote: string) => Promise<{ defaultBranch: string | null; branches: string[] }>;
    onclone?: (remote: string, name: string, branch: string, source?: string) => Promise<string | null>;
    onreview?: (source: string, destination: string) => Promise<ImportReview>;
    onimport?: (source: string, destination: string, files: ImportFile[]) => Promise<number>;
    onrecover?: (source: string, destination: string) => Promise<number>;
    onopenclone?: (path: string) => Promise<void>;
    onnewwindow?: (root?: string) => void;
    onactions?: (event: MouseEvent, project: DesktopVault) => void;
    onsample?: () => void;
    onfavorite: (root: string) => void;
    onclose?: () => void;
  }

  let { inline = false, recent, favorites, current, desktop, busy, error, openProjects = [], windowLabel, recentFiles = [], dropToOpen,
    onfocusproject, onopenfile, onforgetfile, onopen, ongitbranches, onbranches, onclone, onreview, onimport,
    onrecover, onopenclone, onnewwindow, onactions, onsample, onfavorite, onclose }: Props = $props();
  let cloning = $state(false);
  let remote = $state('');
  let folderName = $state('');
  let branch = $state('');
  let branchOptions = $state<{ defaultBranch: string | null; branches: string[] }>();
  let branchError = $state('');
  let loadingBranches = $state(false);

  async function loadBranches() {
    if (!onbranches || !remote.trim() || loadingBranches) return;
    const address = remote.trim();
    loadingBranches = true;
    branchError = '';
    try {
      const options = await onbranches(address);
      if (remote.trim() === address) {
        branchOptions = options;
        if (branch === options.defaultBranch || (branch && !options.branches.includes(branch))) branch = '';
      }
    } catch (error) {
      if (remote.trim() === address) branchError = uiErrorMessage(error);
    } finally {
      loadingBranches = false;
    }
  }
  let expanded = $state(false);
  const pickerId = $props.id();
  const previewCount = 3;
  let query = $state('');
  const groups = $derived([
    { id: `${pickerId}-favorites`, title: t('Favorites'), roots: favorites, favorite: true },
    { id: `${pickerId}-recent`, title: t('Recent projects'), roots: recent.filter((root) => !favorites.includes(root)), favorite: false },
  ]);
  const terms = $derived(query.trim().toLowerCase().replaceAll('\\', '/').split(/\s+/).filter(Boolean));
  const visibleGroups = $derived(groups.map((group) => ({
    ...group,
    projects: (expanded
      ? group.roots.filter((root) => terms.every((term) => root.toLowerCase().replaceAll('\\', '/').includes(term)))
      : group.roots.slice(0, previewCount)).map((root) => new DesktopVault(root)),
  })).filter(({ projects }) => projects.length));

  let gitBranches = $state.raw<ReadonlyMap<string, GitBranchBadge>>();
  $effect(() => {
    const roots = new Set(openProjects.map(({ root }) => root));
    if (current && !current.synced) roots.add(current.root);
    for (const group of groups) {
      for (const root of expanded ? group.roots : group.roots.slice(0, previewCount)) roots.add(root);
    }
    let active = true;
    gitBranches = undefined;
    if (ongitbranches && roots.size) {
      void ongitbranches([...roots]).then((branches) => {
        if (active) gitBranches = branches;
      }).catch(() => {});
    }
    return () => { active = false; };
  });
  let browse: HTMLButtonElement;
  let disclosure: HTMLButtonElement;
  let search = $state<HTMLInputElement>();
  let results = $state<HTMLDivElement>();
  let browseFile = $state<HTMLButtonElement>();

  let importing = $state(false);
  let transferBusy = $state(false);
  let cloneRoot = $state('');
  let sourceRoot = $state('');
  let review = $state<ImportReview>();
  let selected = $state<string[]>([]);
  let importError = $state('');
  let recoveredHistory = $state(false);
  let historyError = $state('');
  let fileQuery = $state('');
  let visibleCount = $state(100);
  const pending = $derived(busy || transferBusy);
  const reviewFiles = $derived(review?.files.filter((file) => file.path.toLowerCase().includes(fileQuery.trim().toLowerCase())) ?? []);

  function startClone(copyLocal: boolean) {
    importing = copyLocal;
    cloning = true;
    if (copyLocal && !folderName) folderName = (current?.name ?? 'Project') + ' - Git copy';
  }

  async function refreshImport() {
    if (!onreview || !cloneRoot || !sourceRoot) return;
    transferBusy = true;
    importError = '';
    review = undefined;
    try {
      review = await onreview(sourceRoot, cloneRoot);
      selected = review.files.filter((file) => !file.collision).map((file) => file.path);
      visibleCount = 100;
    } catch (failure) {
      importError = uiErrorMessage(failure);
    } finally {
      transferBusy = false;
    }
  }

  async function createClone(event: SubmitEvent) {
    event.preventDefault();
    if (!onclone || pending) return;
    sourceRoot = importing ? current?.root ?? '' : '';
    const root = await onclone(remote.trim(), folderName.trim(), branch.trim(), sourceRoot || undefined);
    if (root && sourceRoot) {
      cloneRoot = root;
      await refreshImport();
    }
  }

  async function recoverHistory() {
    if (!onrecover || !sourceRoot || !cloneRoot || pending) return;
    transferBusy = true;
    historyError = '';
    try {
      await onrecover(sourceRoot, cloneRoot);
      recoveredHistory = true;
    } catch (failure) {
      historyError = uiErrorMessage(failure);
    } finally {
      transferBusy = false;
    }
  }

  async function openClone(copyFiles: boolean) {
    if (!onopenclone || !cloneRoot || pending) return;
    const files = review?.files.filter((file) => selected.includes(file.path)) ?? [];
    importError = '';
    transferBusy = true;
    try {
      if (copyFiles && files.length && onimport) await onimport(sourceRoot, cloneRoot, files);
      await onopenclone(cloneRoot);
    } catch (failure) {
      importError = uiErrorMessage(failure);
    } finally {
      transferBusy = false;
    }
  }

  export function focus() {
    (browse.disabled ? disclosure : browse).focus();
  }

  export async function showRecent() {
    expanded = true;
    await tick();
    search?.focus();
  }

  export function dismissRecent() {
    if (!expanded) return false;
    expanded = false;
    query = '';
    disclosure.focus();
    return true;
  }

  function navigateRecent(event: KeyboardEvent) {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (inline && event.key === 'Escape' && dismissRecent()) {
      event.preventDefault();
      return;
    }
    const fromSearch = event.currentTarget === search;
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && !(fromSearch && event.key === 'Enter')) return;
    const buttons = Array.from(results?.querySelectorAll<HTMLButtonElement>('[data-open-recent]:enabled') ?? []);
    event.preventDefault();
    if (event.key === 'Enter') buttons[0]?.click();
    else {
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next = fromSearch ? (step === 1 ? 0 : buttons.length - 1) : buttons.indexOf(event.currentTarget as HTMLButtonElement) + step;
      (buttons[next] ?? search ?? disclosure).focus();
    }
  }

  async function toggleFavorite(root: string) {
    onfavorite(root);
    await tick();
    if (document.activeElement === document.body) {
      (results?.querySelector<HTMLButtonElement>(`[data-project-favorite="${CSS.escape(root)}"]`) ?? search ?? disclosure).focus();
    }
  }

  async function forgetFile(path: string) {
    await onforgetfile?.(path);
    await tick();
    if (document.activeElement === document.body) browseFile?.focus();
  }
</script>

{#if !inline}
  <header class="picker-titlebar">
    <img src={lodeIcon} width="19" height="19" alt="" />
    <h2 id="modal-title">{t('Open project')}</h2>
    <button type="button" class="icon-button" aria-label={t('Close dialog')} title={t('Close')} disabled={pending} onclick={onclose}><X size={17} /></button>
  </header>
{/if}

<div class="picker-body" class:inline class:with-files={!!onopenfile}>
  <section class="picker-main" aria-labelledby={`${pickerId}-projects`}>
    <div class="project-heading">
      {#if inline}
        <h1 id={`${pickerId}-projects`}>{t('Projects')}</h1>
      {:else}
        <h3 id={`${pickerId}-projects`} class="column-title">{t('Projects')}</h3>
      {/if}
      <button type="button" class="secondary browse" bind:this={browse} disabled={pending || !desktop} onclick={() => onopen()}>
        <FolderOpen size={16} /> <span>{t('Open folder…')}</span>
      </button>
    </div>
    {#if current}
      <div class="current-project">
        <CircleCheck size={16} />
        <div><small>{t('Current project')}</small><strong>{current.name}</strong>{@render gitBranch(current.root)}<small class="item-path" title={current.root}>{current.root}</small></div>
        {#if onnewwindow && !current.synced}
          <button type="button" class="icon-button" disabled={pending} aria-label={t('Open current project in new window')}
            title={t('Open current project in new window')} onclick={() => onnewwindow?.(current.root)}><ExternalLink size={15} /></button>
        {/if}
      </div>
    {/if}
    {#if openProjects.some(({ label }) => label !== windowLabel) && onfocusproject}
      <h4 class="list-title">{t('Open in other windows')}</h4>
      <ul class="open-projects">
        {#each openProjects.filter(({ label }) => label !== windowLabel) as { label, name, root } (label)}
          <li><button type="button" class="recent-project" disabled={pending} onclick={() => onfocusproject?.(label)}>
            <FolderOpen size={16} />
            <span><strong>{name}</strong>{@render gitBranch(root)}<small class="item-path" title={root}>{root}</small></span>
            <ExternalLink size={14} />
          </button></li>
        {/each}
      </ul>
    {/if}

    {#if !desktop}<p class="picker-message">{t('Use the Lode desktop app to open a local project.')}</p>{/if}
    <section class="recent-pane" aria-label={t('Recent projects')}>
      <button type="button" class="recent-toggle" bind:this={disclosure} aria-expanded={expanded}
        aria-controls={`${pickerId}-recents`} title={expanded ? t('Collapse') : t('Show more')} disabled={pending}
        onclick={() => { if (!dismissRecent()) void showRecent(); }}
        onkeydown={(event) => { if (event.key === 'ArrowRight' && !expanded) { event.preventDefault(); void showRecent(); } }}>
        <span>{t('Recent projects')}</span> <ChevronRight class="recent-arrow" size={17} aria-hidden="true" />
      </button>
      {@render recentProjects()}
    </section>
    <div class="picker-actions">
      {#if onclone}
        <button type="button" class="picker-action" disabled={pending || !!cloneRoot} aria-expanded={cloning && !importing}
          onclick={() => { if (cloning && !importing) cloning = false; else startClone(false); }}>{t('Clone from Git…')}</button>
        {#if current && onreview}
          <button type="button" class="picker-action" disabled={pending || !!cloneRoot} aria-expanded={cloning && importing}
            onclick={() => { if (cloning && importing) cloning = false; else startClone(true); }}>{t('Clone and bring local files…')}</button>
        {/if}
      {/if}
      {#if onnewwindow}
        <button type="button" class="picker-action" disabled={pending} onclick={() => onnewwindow?.()}>
          <ExternalLink size={17} /> <span>{t('Open in new window…')}</span>
        </button>
      {/if}
      {#if onsample}
        <button type="button" class="picker-action" disabled={pending} onclick={onsample}>
          <BookOpen size={17} /> <span>{t('Open sample project')}</span>
        </button>
      {/if}
    </div>
    {#if desktop && !inline && !cloning}
      <details class="picker-message">
        <summary>{t('Use a Nextcloud folder')}</summary>
        <p>{t('Sync the project folder with the Nextcloud desktop app and keep its files available offline. Then open the local folder in Lode.')}</p>
        <div class="picker-actions">
          <button type="button" class="picker-action" disabled={pending} onclick={() => onopen()}>
            <FolderOpen size={17} /> <span>{t('Open synced folder…')}</span>
          </button>
        </div>
        <p><DocsLink path="/start/projects/#sync-a-project-with-nextcloud">{t('Nextcloud setup and conflict guide')}</DocsLink></p>
      </details>
    {/if}
    {#if cloning && onclone && !cloneRoot}
      <form class="clone-form" onsubmit={createClone}>
        <label>{t('Git remote')} <input required bind:value={remote} disabled={pending} oninput={() => { branchOptions = undefined; branchError = ''; branch = ''; }} placeholder="https://… / git@…" /></label>
        <label>{t('New folder name')} <input required bind:value={folderName} disabled={pending} /></label>
        {#if onbranches}
          <button type="button" class="picker-action" disabled={pending || loadingBranches || !remote.trim()} onclick={loadBranches}>
            {loadingBranches ? t('Loading branches…') : t('List branches')}
          </button>
        {/if}
        {#if branchOptions}
          <label>{t('Branch')} <select bind:value={branch} disabled={pending}>
            {#if branchOptions.defaultBranch}
              <option value="">{t('Remote default')} · {branchOptions.defaultBranch}</option>
            {:else}
              <option value="" disabled>{t('Choose a branch')}</option>
            {/if}
            {#each branchOptions.branches.filter((option) => option !== branchOptions?.defaultBranch) as option (option)}
              <option value={option}>{option}</option>
            {/each}
          </select></label>
          {#if !branchOptions.branches.length}<p>{t('This remote has no branches yet.')}</p>{/if}
        {:else}
          <label>{t('Branch')} <input bind:value={branch} disabled={pending} placeholder={t('Remote default')} /></label>
        {/if}
        {#if branchError}<p class="picker-error" role="alert">{branchError}</p>{/if}
        <button type="submit" class="picker-action"
          disabled={pending || !remote.trim() || !folderName.trim() || (!!branchOptions && !branchOptions.defaultBranch && !branch)}>
          {busy ? t('Cloning…') : importing ? t('Clone and review files…') : t('Choose location and clone…')}
        </button>
      </form>
    {/if}
    {#if cloneRoot}
      <section class="import-review" aria-label={t('Local files to bring')}>
        <strong>{t('Choose local files to bring')}</strong>
        {#if review}
          <p>{t('{count} identical files skipped', { count: review.identical })}</p>
          {#if review.files.some((file) => file.collision)}
            <p>{t('Collisions are off by default. Select one to save a separate copy. Check links and attachments after importing.')}</p>
          {/if}
          {#if review.files.length}
            <input type="search" aria-label={t('Filter files')} bind:value={fileQuery} placeholder={t('Filter files…')} />
            <ul>
              {#each reviewFiles.slice(0, visibleCount) as file (file.path)}
                <li>
                  <label><input type="checkbox" bind:group={selected} value={file.path} disabled={pending} />
                    <span>{file.path}{#if file.collision}<small>{t('Collision')} · {file.destination}</small>{/if}</span>
                  </label>
                </li>
              {/each}
            </ul>
            {#if visibleCount < reviewFiles.length}
              <button type="button" class="picker-action" onclick={() => visibleCount += 100}>{t('Show more files')}</button>
            {/if}
          {:else}
            <p>{t('No local files to bring.')}</p>
          {/if}
        {/if}
        {#if onrecover}
          {#if recoveredHistory}
            <p role="status">{t('Commit history recovered. Open Recovered history in Project Git.')}</p>
          {:else}
            <button type="button" class="picker-action" disabled={pending} onclick={recoverHistory}>{t('Recover Git history')}</button>
          {/if}
          {#if historyError}<p class="picker-error" role="alert">{historyError}</p>{/if}
        {/if}
        {#if importError}<p class="picker-error" role="alert">{importError}</p>{/if}
        {#if transferBusy}<p role="status">{t('Working…')}</p>{/if}
        <div class="picker-actions">
          <button type="button" class="picker-action" disabled={pending || !review || !selected.length} onclick={() => openClone(true)}>
            {t('Copy {count} files and open', { count: selected.length })}
          </button>
          <button type="button" class="picker-action" disabled={pending} onclick={() => openClone(false)}>{t('Open clone')}</button>
          <button type="button" class="picker-action" disabled={pending} onclick={refreshImport}>{t('Refresh review')}</button>
        </div>
      </section>
    {/if}
    {#if error}<p class="picker-message picker-error" role="alert">{error}</p>{/if}
  </section>

  {#if onopenfile}
    <section class="file-pane" aria-labelledby={`${pickerId}-files`}>
      <h3 id={`${pickerId}-files`} class="column-title">{t('Open files')}</h3>
      <div class="file-entry-point">
        <button type="button" class="picker-action browse" bind:this={browseFile} disabled={pending} onclick={() => onopenfile?.()}>
          <FilePlus size={17} /> <span>{t('Open file…')}</span>
        </button>
        {#if dropToOpen}<p>{t('Or drop files here from File Explorer.')}</p>{/if}
      </div>
      <h4 class="list-title">{t('Recent files')}</h4>
      {#if recentFiles.length}
        <ul class="file-results">
          {#each recentFiles as path (path)}
            {@const name = path.split(/[\\/]/).at(-1) ?? path}
            <li>
              <button type="button" class="recent-project" disabled={pending} onclick={() => onopenfile?.(path)}>
                <FileText size={16} />
                <span><strong>{name}</strong><small class="item-path" title={path}>{path}</small></span>
              </button>
              <button type="button" class="icon-button forget-file" disabled={pending}
                aria-label={t('Remove {name} from recent files', { name })} title={t('Remove from recent files')}
                onclick={() => forgetFile(path)}><X size={15} /></button>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="file-empty">{t('Files opened outside a project will appear here.')}</p>
      {/if}
    </section>
  {/if}
</div>

{#snippet gitBranch(root: string)}
  {@const branch = gitBranches?.get(root)}
  {#if branch}
    {@const label = branch.detached ? t('Detached HEAD at {commit}', { commit: branch.label }) : branch.label}
    <small class="git-branch" title={branch.detached ? label : t('Git branch: {name}', { name: label })}>
      <GitBranch size={12} aria-hidden="true" /><bdi>{label}</bdi>
    </small>
  {/if}
{/snippet}

{#snippet recentProjects()}
    <div id={`${pickerId}-recents`}>
      {#if expanded}
        <label class="recent-search">
          <Search size={16} />
          <input type="search" aria-label={t('Filter recent projects')} placeholder={t('Filter by name or path…')} autocomplete="off"
            bind:this={search} bind:value={query} onkeydown={navigateRecent} />
        </label>
      {/if}
      <div class="recent-results" bind:this={results}>
        {#each visibleGroups as { id, title, projects, favorite } (id)}
          <h4 {id} class:visually-hidden={!favorite && !visibleGroups[0]?.favorite}>{title}</h4>
          <ul aria-labelledby={id}>
            {#each projects as project (project.root)}
              {@const { root, name } = project}
              {@const active = root === current?.root}
              <li class:active>
                <button type="button" class="recent-project" data-open-recent disabled={pending || active || !desktop}
                  aria-current={active ? 'true' : undefined} onclick={() => onopen(root)} onkeydown={navigateRecent}>
                  <FolderOpen size={16} />
                  <span><strong>{name}</strong>{@render gitBranch(root)}<small title={root}>{root}</small></span>
                  {#if active}<CircleCheck size={15} aria-label={t('Current project')} />{/if}
                </button>
                <button type="button" class="icon-button" class:favorite data-project-favorite={root} disabled={pending}
                  aria-label={favorite ? t('Remove {name} from favorites', { name }) : t('Add {name} to favorites', { name })}
                  title={favorite ? t('Remove from favorites') : t('Add to favorites')} onclick={() => toggleFavorite(root)}>
                  <Star size={15} fill={favorite ? 'currentColor' : 'none'} />
                </button>
                {#if onnewwindow}
                  <button type="button" class="icon-button" disabled={pending} aria-label={t('Open {name} in new window', { name })}
                    title={t('Open in new window')} onclick={() => onnewwindow?.(root)}><ExternalLink size={15} /></button>
                {/if}
                {#if onactions}
                  <button type="button" class="icon-button" disabled={pending} aria-haspopup="menu"
                    aria-label={t('Actions for {name}', { name })} title={t('Project actions')}
                    onclick={(event) => onactions?.(event, project)}><Ellipsis size={16} /></button>
                {/if}
              </li>
            {/each}
          </ul>
        {:else}
          <p class="picker-message" role="status">{terms.length ? t('No matching projects.') : t('No recent projects yet.')}</p>
        {/each}
      </div>
    </div>
{/snippet}

<style>
  .clone-form, .clone-form label { display: grid; gap: .3rem; }
  .import-review { display: grid; gap: .5rem; margin-block: .5rem; }
  .import-review p, .import-review ul { margin: 0; }
  .import-review ul { list-style: none; padding: 0; max-height: 14rem; overflow: auto; }
  .import-review li label { display: flex; gap: .4rem; align-items: baseline; overflow-wrap: anywhere; }
  .import-review small { display: block; }
  .clone-form { gap: .55rem; margin-block: .5rem; }
  .picker-titlebar {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 41px;
    padding: 4px 8px 4px 15px;
    border-bottom: 1px solid var(--line);
    background: var(--panel);
    color: var(--muted);
  }
  .picker-titlebar h2 { flex: 1; margin: 0; color: var(--text); font-size: .97rem; font-weight: 650; }
  .picker-titlebar .icon-button, .recent-results .icon-button { width: 28px; height: 28px; flex: none; }
  .picker-body { display: grid; }
  .picker-main, .file-pane { min-width: 0; padding: 20px; }
  .inline .picker-main { padding: 0; }
  .project-heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
    margin-bottom: 14px;
  }
  .project-heading h1 {
    margin: 0;
    color: var(--text);
    font: var(--lode-title-weight) clamp(1.5rem, 3vw, 2rem)/1.2 var(--font-heading, var(--lode-heading-font));
    letter-spacing: var(--lode-heading-tracking);
  }
  .column-title { margin: 0 0 12px; font-size: 1.05rem; font-weight: 650; }
  .project-heading .column-title { margin: 0; }
  .list-title { margin: 14px 0 6px; color: var(--muted); font-size: .82rem; font-weight: 650; }
  .current-project {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 6px 8px 10px;
    color: var(--accent);
  }
  .current-project div, .recent-project span { display: grid; min-width: 0; gap: 2px; }
  .current-project div { flex: 1; }
  .current-project strong, .recent-project strong { overflow: hidden; color: var(--text); font-weight: 650; text-overflow: ellipsis; white-space: nowrap; }
  .current-project small, .recent-project small { color: var(--muted); font-size: .82rem; }
  .item-path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .git-branch { display: flex; align-items: center; gap: 4px; }
  .git-branch :global(svg) { flex: none; }
  .git-branch bdi { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .open-projects, .file-results { margin: 0 0 8px; padding: 0; list-style: none; }
  .file-results { max-height: min(350px, 38dvh); overflow: auto; }
  .file-results li { display: flex; align-items: center; }
  .file-results .forget-file { width: 28px; height: 28px; flex: none; }
  .file-pane { border-top: 1px solid var(--line); background: var(--sidebar); }
  .file-entry-point p, .file-empty { margin: 4px 8px 8px; color: var(--muted); font-size: .86rem; }
  .picker-actions { display: grid; gap: 3px; }
  .picker-action, .recent-project {
    display: flex;
    align-items: center;
    width: 100%;
    min-width: 0;
    gap: 9px;
    padding: 7px 8px;
    border-radius: var(--lode-control-radius);
    color: var(--text);
    text-align: start;
  }
  .picker-action { min-height: 38px; }
  .picker-action :global(svg) { color: var(--muted); }
  .picker-action.browse { font-weight: 650; }
  .browse :global(svg), .recent-results .favorite { color: var(--accent); }
  .picker-action:hover:enabled, .recent-project:hover:enabled, .recent-toggle:hover:enabled { background: var(--highlight); }
  .recent-toggle {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    min-height: 34px;
    padding: 4px 8px;
    border-radius: var(--lode-control-radius);
    color: var(--text);
    font-weight: 650;
    text-align: start;
  }
  .recent-toggle :global(.recent-arrow) { color: var(--muted); }
  .recent-toggle:dir(rtl) :global(.recent-arrow) { transform: rotate(180deg); }
  .recent-toggle[aria-expanded='true'] :global(.recent-arrow) { color: var(--accent); transform: rotate(90deg); }
  .picker-message { margin: 6px 8px; color: var(--muted); font-size: .9rem; overflow-wrap: anywhere; }
  .picker-error { margin-top: 10px; color: var(--danger); }
  .recent-pane { min-width: 0; margin-block: 10px; padding-block: 6px; border-block: 1px solid var(--line); }
  .recent-search {
    display: flex;
    align-items: center;
    gap: 7px;
    min-height: 34px;
    padding: 0 9px;
    border: 1px solid var(--line);
    border-radius: var(--lode-control-radius);
    background: var(--field);
    color: var(--muted);
    margin: 4px 4px 0;
  }
  .recent-search:focus-within { outline: 2px solid var(--accent); outline-offset: -1px; }
  .recent-search input { width: 100%; min-width: 0; padding: 4px 0; border: 0; background: transparent; color: var(--text); }
  .recent-search input:focus-visible { outline: none; }
  .recent-search input::placeholder { color: var(--muted); }
  .recent-results { max-height: min(350px, 40dvh); overflow: auto; padding-top: 6px; }
  .recent-results h4 { margin: 6px 8px 4px; color: var(--muted); font-size: .82rem; font-weight: 650; }
  .recent-results ul { display: grid; gap: 2px; padding: 0; margin: 0; list-style: none; }
  .recent-results li { display: flex; align-items: center; gap: 2px; padding-inline-end: 3px; border-radius: var(--lode-control-radius); }
  .recent-results li.active { background: color-mix(in srgb, var(--accent) 12%, var(--sidebar)); }
  .recent-project { flex: 1; min-height: 42px; color: var(--muted); }
  .recent-project span { flex: 1; }
  .recent-project small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .recent-project[aria-current='true'] { opacity: 1; color: var(--accent); }
  .recent-results button:focus-visible { outline-offset: -2px; }

  @media (min-width: 660px) {
    .picker-body.with-files { grid-template-columns: minmax(0, 7fr) minmax(0, 5fr); }
    .file-pane { border-top: 0; border-inline-start: 1px solid var(--line); }
  }
</style>
