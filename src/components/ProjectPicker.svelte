<script lang="ts">
  import { tick } from 'svelte';
  import BookOpen from '@lucide/svelte/icons/book-open';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import CircleCheck from '@lucide/svelte/icons/circle-check';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import History from '@lucide/svelte/icons/history';
  import Search from '@lucide/svelte/icons/search';
  import Star from '@lucide/svelte/icons/star';
  import X from '@lucide/svelte/icons/x';
  import { t } from '../lib/i18n.svelte';
  import { DesktopVault } from '../lib/vault';

  interface Props {
    recent: string[];
    favorites: string[];
    current: DesktopVault | null;
    desktop: boolean;
    busy: boolean;
    error: string;
    onopen: (root?: string) => void;
    onnewwindow?: (root?: string) => void;
    onactions?: (event: MouseEvent, project: DesktopVault) => void;
    onsample?: () => void;
    onfavorite: (root: string) => void;
    onclose: () => void;
  }

  let { recent, favorites, current, desktop, busy, error, onopen, onnewwindow, onactions, onsample, onfavorite, onclose }: Props = $props();
  let expanded = $state(false);
  let query = $state('');
  let browse: HTMLButtonElement;
  let disclosure: HTMLButtonElement;
  let search = $state<HTMLInputElement>();
  let results = $state<HTMLDivElement>();

  const groups = $derived([
    { id: 'favorite-projects', title: t('Favorites'), roots: favorites, favorite: true },
    { id: 'recent-projects', title: t('Recent projects'), roots: recent.filter((root) => !favorites.includes(root)), favorite: false },
  ]);
  const terms = $derived(query.trim().toLowerCase().replaceAll('\\', '/').split(/\s+/).filter(Boolean));
  const visibleGroups = $derived(groups.map((group) => ({ ...group, projects: group.roots
    .filter((root) => terms.every((term) => root.toLowerCase().replaceAll('\\', '/').includes(term)))
    .map((root) => new DesktopVault(root)),
  })).filter(({ projects }) => projects.length));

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
    const fromSearch = event.currentTarget === search;
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && !(fromSearch && event.key === 'Enter')) return;
    const buttons = Array.from(results?.querySelectorAll<HTMLButtonElement>('[data-open-recent]:enabled') ?? []);
    event.preventDefault();
    if (event.key === 'Enter') buttons[0]?.click();
    else {
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next = fromSearch ? (step === 1 ? 0 : buttons.length - 1) : buttons.indexOf(event.currentTarget as HTMLButtonElement) + step;
      (buttons[next] ?? search)?.focus();
    }
  }

  async function toggleFavorite(root: string) {
    onfavorite(root);
    await tick();
    if (expanded && document.activeElement === document.body) {
      (results?.querySelector<HTMLButtonElement>(`[data-project-favorite="${CSS.escape(root)}"]`) ?? search)?.focus();
    }
  }
</script>

<header class="picker-titlebar">
  <FolderOpen size={16} />
  <h2 id="modal-title">{t('Open project')}</h2>
  <button type="button" class="icon-button" aria-label={t('Close dialog')} title={t('Close')} disabled={busy} onclick={onclose}><X size={17} /></button>
</header>

<div class="picker-body" class:expanded>
  <div class="picker-main">
    {#if current}
      <div class="current-project">
        <CircleCheck size={16} />
        <div><small>{t('Current project')}</small><strong title={current.root}>{current.name}</strong></div>
      </div>
    {/if}

    {#if !desktop}<p class="picker-message">{t('Use the Lode desktop app to open a local project.')}</p>{/if}
    <div class="picker-actions">
      <button type="button" class="picker-action browse" bind:this={browse} disabled={busy || !desktop} onclick={() => onopen()}>
        <FolderOpen size={17} /> <span>{t('Open folder…')}</span>
      </button>
      <button type="button" class="picker-action recent-toggle" bind:this={disclosure} aria-expanded={expanded}
        aria-controls={expanded ? 'project-picker-recents' : undefined} disabled={busy}
        onclick={() => { if (!dismissRecent()) void showRecent(); }}
        onkeydown={(event) => { if (event.key === 'ArrowRight' && !expanded) { event.preventDefault(); void showRecent(); } }}>
        <History size={17} /> <span>{t('Recent projects')}</span> <ChevronRight class="recent-arrow" size={15} />
      </button>
      {#if onnewwindow}
        <button type="button" class="picker-action" disabled={busy} onclick={() => onnewwindow?.()}>
          <ExternalLink size={17} /> <span>{t('Open in new window…')}</span>
        </button>
      {/if}
      {#if onsample}
        <button type="button" class="picker-action" disabled={busy} onclick={onsample}>
          <BookOpen size={17} /> <span>{t('Open sample project')}</span>
        </button>
      {/if}
    </div>
    {#if error}<p class="picker-message picker-error" role="alert">{error}</p>{/if}
  </div>

  {#if expanded}
    <section id="project-picker-recents" class="recent-pane" aria-label={t('Recent projects')}>
      <label class="recent-search">
        <Search size={16} />
        <input type="search" aria-label={t('Filter recent projects')} placeholder={t('Filter by name or path…')} autocomplete="off"
          bind:this={search} bind:value={query} onkeydown={navigateRecent} />
      </label>
      <div class="recent-results" bind:this={results}>
        {#each visibleGroups as { id, title, projects, favorite } (id)}
          <h3 {id}>{title}</h3>
          <ul aria-labelledby={id}>
            {#each projects as project (project.root)}
              {@const { root, name } = project}
              {@const active = root === current?.root}
              <li class:active>
                <button type="button" class="recent-project" data-open-recent disabled={busy || active || !desktop}
                  aria-current={active ? 'true' : undefined} onclick={() => onopen(root)} onkeydown={navigateRecent}>
                  <FolderOpen size={16} />
                  <span><strong>{name}</strong><small title={root}>{root}</small></span>
                  {#if active}<CircleCheck size={15} aria-label={t('Current project')} />{/if}
                </button>
                <button type="button" class="icon-button" class:favorite data-project-favorite={root} disabled={busy}
                  aria-label={favorite ? t('Remove {name} from favorites', { name }) : t('Add {name} to favorites', { name })}
                  title={favorite ? t('Remove from favorites') : t('Add to favorites')} onclick={() => toggleFavorite(root)}>
                  <Star size={15} fill={favorite ? 'currentColor' : 'none'} />
                </button>
                {#if onnewwindow}
                  <button type="button" class="icon-button" disabled={busy} aria-label={t('Open {name} in new window', { name })}
                    title={t('Open in new window')} onclick={() => onnewwindow?.(root)}><ExternalLink size={15} /></button>
                {/if}
                {#if onactions}
                  <button type="button" class="icon-button" disabled={busy} aria-haspopup="menu"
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
    </section>
  {/if}
</div>

<style>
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
  .picker-titlebar .icon-button, .recent-results .icon-button { width: 28px; height: 28px; }
  .picker-body { display: grid; }
  .picker-main { padding: 12px; }
  .current-project {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 3px 8px 11px;
    margin-bottom: 7px;
    border-bottom: 1px solid var(--lode-divider);
    color: var(--accent);
  }
  .current-project div, .recent-project span { display: grid; min-width: 0; gap: 2px; }
  .current-project strong, .recent-project strong { overflow: hidden; color: var(--text); font-weight: 650; text-overflow: ellipsis; white-space: nowrap; }
  .current-project small, .recent-project small { color: var(--muted); font-size: .82rem; }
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
  .picker-action:hover:enabled, .recent-project:hover:enabled, .recent-toggle[aria-expanded='true'] { background: var(--highlight); }
  .recent-toggle :global(.recent-arrow) { margin-inline-start: auto; transform: rotate(90deg); }
  .recent-toggle[aria-expanded='true'] :global(.recent-arrow) { color: var(--accent); transform: rotate(-90deg); }
  .picker-message { margin: 6px 8px; color: var(--muted); font-size: .9rem; overflow-wrap: anywhere; }
  .picker-error { margin-top: 10px; color: var(--danger); }
  .recent-pane { min-width: 0; padding: 12px; border-top: 1px solid var(--line); background: var(--sidebar); }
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
  }
  .recent-search:focus-within { outline: 2px solid var(--accent); outline-offset: -1px; }
  .recent-search input { width: 100%; min-width: 0; padding: 4px 0; border: 0; background: transparent; color: var(--text); }
  .recent-search input:focus-visible { outline: none; }
  .recent-search input::placeholder { color: var(--muted); }
  .recent-results { max-height: min(350px, 40dvh); overflow: auto; padding-top: 6px; }
  .recent-results h3 { margin: 6px 8px 4px; color: var(--muted); font-size: .82rem; font-weight: 650; }
  .recent-results ul { display: grid; gap: 2px; padding: 0; margin: 0; list-style: none; }
  .recent-results li { display: flex; align-items: center; gap: 2px; padding-inline-end: 3px; border-radius: var(--lode-control-radius); }
  .recent-results li.active { background: color-mix(in srgb, var(--accent) 12%, var(--sidebar)); }
  .recent-project { flex: 1; min-height: 42px; color: var(--muted); }
  .recent-project span { flex: 1; }
  .recent-project small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .recent-project[aria-current='true'] { opacity: 1; color: var(--accent); }
  .recent-results button:focus-visible { outline-offset: -2px; }

  @media (min-width: 660px) {
    .picker-body.expanded { grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); }
    .recent-pane { border-top: 0; border-inline-start: 1px solid var(--line); }
    .recent-toggle :global(.recent-arrow) { transform: none; }
    .recent-toggle[aria-expanded='true'] :global(.recent-arrow) { transform: rotate(180deg); }
  }
</style>
