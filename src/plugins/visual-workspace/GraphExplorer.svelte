<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { fileName } from '../../lib/paths';
  import { defaultGraphFilters } from '../../lib/built-in-settings';
  import type { GraphFilters, SavedGraphView } from '../../lib/built-in-settings';
  import { VaultSearchClient } from '../../lib/search-client';
  import type { Workspace } from '../../lib/workspace.svelte';
  import SpatialView from './SpatialView.svelte';
  import GraphColorGroups from './GraphColorGroups.svelte';
  import { buildProjectGraph, exploreGraph, graphNodeColors, graphNodeKinds, graphPluginLayout } from './graph';
  import type { GraphColorContribution, GraphLayoutContribution, OrphanFilter, ProjectGraph } from './graph';
  import { graphColors, readColorGroups, writeColorGroups } from './graph-groups';
  import type { ColorGroup } from './graph-groups';

  let { model, project, initialCenter, defaults = defaultGraphFilters, savedViews = [], hardwareAcceleration, pluginStyles = [], pluginLayouts = [], onopen, ontag, onrefresh }: {
    model: Workspace; project: string | null; initialCenter?: string;
    hardwareAcceleration: boolean;
    defaults?: GraphFilters; savedViews?: SavedGraphView[];
    pluginStyles?: readonly GraphColorContribution[]; pluginLayouts?: readonly GraphLayoutContribution[];
    onopen: (path: string) => void; ontag: (tag: string) => void; onrefresh: () => Promise<void>;
  } = $props();

  const colorSearch = new VaultSearchClient();
  let projectGraph = $state.raw<ProjectGraph>();
  let center = $state(untrack(() => initialCenter));
  let hops = $state(untrack(() => defaults.hops));
  let tags = $state(untrack(() => defaults.tags));
  let attachments = $state(untrack(() => defaults.attachments));
  let orphans = $state<OrphanFilter>(untrack(() => defaults.orphans));
  let filter = $state(untrack(() => defaults.query));
  let selected = $state<string>();
  let focusNode = $state.raw<{ id: string }>();
  let error = $state('');
  let building = $state(false);
  let refresh = $state(0);
  let groups = $state.raw(readColorGroups(untrack(() => project)));
  let colors = $state.raw<ReadonlyMap<string, string>>(new Map());
  let groupErrors = $state.raw<string[]>([]);
  let connectionLimit = $state(25);
  let layoutId = $state('');

  const graph = $derived(projectGraph && graphNodeKinds(projectGraph, tags, attachments));
  const local = $derived(center && graph?.nodes.has(center) ? center : undefined);
  const view = $derived(graph && exploreGraph(graph, { center: local, hops, filter, orphans }));
  const layouts = $derived([...pluginLayouts].sort((a, b) => a.id.localeCompare(b.id)));
  const layout = $derived(layouts.find(({ id }) => id === layoutId));
  const styles = $derived([...pluginStyles].sort((a, b) => a.id.localeCompare(b.id)));
  const nodes = $derived(view && graph && layout ? graphPluginLayout(graph, view.nodes, view.edges, layout, local) : view?.nodes);
  const nodeColors = $derived(view && graph ? graphNodeColors(graph, view.nodes, colors, styles, local) : colors);
  const active = $derived(selected && view?.visible.has(selected) ? graph?.nodes.get(selected) : undefined);
  const related = $derived.by(() => {
    if (!graph || !active) return [];
    return [...graph.neighbors.get(active.id) ?? []].map((id) => graph.nodes.get(id)!)
      .sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
  });

  $effect(() => {
    const indexing = model.indexing;
    void refresh;
    if (indexing) return;
    const paths = model.entries.filter(({ kind }) => kind !== 'folder').map(({ path }) => path);
    const notes = model.graphNotes();
    const links = new Map(notes.map(({ path, links }) => [path, links]));
    const controller = new AbortController();
    const { signal } = controller;
    building = true;
    error = '';
    void buildProjectGraph(paths, notes, (path) => links.get(path) ?? [], signal).then((next) => {
      if (!signal.aborted) projectGraph = next;
    }).catch((failure) => {
      if (!signal.aborted) error = failure instanceof Error ? failure.message : String(failure);
    }).finally(() => {
      if (!signal.aborted) building = false;
    });
    return () => controller.abort();
  });

  $effect(() => {
    const rules = groups;
    groupErrors = [];
    if (!rules.length) { colors = new Map(); return; }
    if (model.indexing) return;
    const documents = model.searchCorpus;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      void graphColors(colorSearch, documents, rules, signal).then((result) => {
        if (!signal.aborted) { colors = result.colors; groupErrors = result.errors; }
      }).catch((failure) => {
        if (!signal.aborted) groupErrors = [failure instanceof Error ? failure.message : String(failure)];
      });
    }, 100);
    return () => { clearTimeout(timer); controller.abort(); };
  });

  onDestroy(() => colorSearch.destroy());

  function setGroups(next: ColorGroup[]) {
    writeColorGroups(project, next);
    groups = next;
  }

  function selectNode(id: string, focus = false) {
    selected = id;
    connectionLimit = 25;
    if (focus) focusNode = { id };
  }

  function followNode(id: string) {
    if (!view?.visible.has(id)) {
      filter = '';
      orphans = 'all';
      if (local && !view?.distances?.has(id)) center = id;
    }
    selectNode(id, true);
  }

  function showNearby(id: string) {
    filter = '';
    orphans = 'all';
    center = id;
    selectNode(id);
  }

  function showVault() { center = undefined; }

  function applyView(filters: GraphFilters) {
    hops = filters.hops;
    tags = filters.tags || !!local?.startsWith('tag:');
    attachments = filters.attachments || Boolean(local && graph?.nodes.get(local)?.kind === 'attachment');
    orphans = filters.orphans;
    filter = filters.query;
  }

  async function refreshProject() { await onrefresh(); refresh++; }
</script>

<div class="explorer">
  <div class="toolbar">
    {#if savedViews.length}
      <label>Saved graph view <select value="" onchange={(event) => {
        const view = savedViews.find(({ name }) => name === event.currentTarget.value);
        if (view) applyView(view);
        event.currentTarget.value = '';
      }}>
        <option value="" disabled>Choose saved view</option>
        {#each savedViews as view (view.name)}<option value={view.name}>{view.name}</option>{/each}
      </select></label>
    {/if}
    <input type="search" placeholder="Filter by name or path" aria-label="Filter graph by name or path" bind:value={filter} />
    <label><input type="checkbox" bind:checked={tags} disabled={local?.startsWith('tag:')} /> Tags</label>
    <label><input type="checkbox" bind:checked={attachments} disabled={Boolean(local && graph?.nodes.get(local)?.kind === 'attachment')} /> Attachments</label>
    <select aria-label="Orphan filter" bind:value={orphans}>
      <option value="all">Show all nodes</option>
      <option value="hide">Hide orphans</option>
      <option value="only">Only orphans</option>
    </select>
    {#if layouts.length}
      <label>Graph layout <select value={layout?.id ?? ''} onchange={(event) => layoutId = event.currentTarget.value}>
        <option value="">Default</option>
        {#each layouts as item (item.id)}<option value={item.id}>{item.title}</option>{/each}
      </select></label>
    {/if}
    {#if local}
      <label>Hops <select bind:value={hops}>
        {#each [1, 2, 3, 4, 5] as depth (depth)}<option value={depth}>{depth}</option>{/each}
      </select></label>
      <button class="secondary" onclick={showVault}>Show project graph</button>
    {/if}
    <button class="secondary" disabled={model.busy} onclick={refreshProject}>Refresh graph</button>
  </div>
  <GraphColorGroups {groups} errors={groupErrors} onsave={setGroups} />
  {#if error}<p role="alert">{error}</p>{/if}
  {#if view && graph && nodes}
    <p class="summary muted" role="status">{view.nodes.length} {view.nodes.length === 1 ? 'node' : 'nodes'} · {view.edges.length} {view.edges.length === 1 ? 'connection' : 'connections'}{model.indexMisses ? ` · ${model.indexMisses} index entries unavailable` : ''}{building || model.indexing ? ' · Updating…' : ''}</p>
    {#if local}<p class="scope">Near <strong>{graph.nodes.get(local)?.label}</strong></p>{/if}
    {#if view.nodes.length}
      <div class="graph-layout">
        <SpatialView label={local ? 'Local graph' : 'Project graph'} {nodes} edges={view.edges} {focusNode} {hardwareAcceleration}
          graph={{ colors: nodeColors, selected: active?.id, onselect: (id) => selectNode(id, true) }}>
          {#snippet card(id)}
            {@const node = graph?.nodes.get(id)}
            {#if node}
              <button class="graph-node" class:tag={node.kind === 'tag'} class:attachment={node.kind === 'attachment'} class:center={id === local}
                aria-label={'Select ' + ('path' in node ? node.path : node.label)} title={'path' in node ? node.path : node.label}
                aria-pressed={id === active?.id} style:border-color={nodeColors.get(id)} onclick={() => selectNode(id)}>{node.label}</button>
            {/if}
          {/snippet}
        </SpatialView>
        <aside class="inspector" aria-label="Node connections">
          {#if active}
            <h3>{active.label}</h3>
            {#if 'path' in active && active.path !== fileName(active.path)}<p class="muted path">{active.path}</p>{/if}
            <div class="actions">
              {#if 'path' in active}
                <button class="secondary" onclick={() => onopen(active.path)}>Open {active.kind === 'note' ? 'note' : 'attachment'}</button>
              {:else}<button class="secondary" onclick={() => ontag(active.tag)}>Browse tag</button>{/if}
              {#if active.id !== local}<button class="secondary" onclick={() => showNearby(active.id)}>Explore nearby</button>{/if}
            </div>
            <p>{related.length} {related.length === 1 ? 'connection' : 'connections'}</p>
            {#if related.length}
              <ul>
                {#each related.slice(0, connectionLimit) as node (node.id)}
                  <li><button title={'path' in node ? node.path : node.label} onclick={() => followNode(node.id)}>{node.label}</button></li>
                {/each}
              </ul>
              {#if related.length > connectionLimit}<button class="secondary" onclick={() => connectionLimit += 25}>Show more connections</button>{/if}
            {/if}
          {:else}<p class="muted">Select a node to see its links.</p>{/if}
        </aside>
      </div>
    {:else}<p class="muted">No matching nodes.</p>{/if}
  {:else if !error}
    <p class="muted" role="status">{model.indexing ? 'Indexing project…' : 'Building graph…'}</p>
  {/if}
</div>

<style>
  .explorer { display: flex; flex-direction: column; gap: 7px; padding: 0 16px 12px; min-height: 365px; height: min(690px, 74vh); }
  .toolbar, .toolbar label, .actions { display: flex; align-items: center; gap: 6px; }
  .toolbar, .actions { flex-wrap: wrap; }
  input[type='search'] { width: min(225px, 100%); }
  p, h3 { margin: 0; }
  .summary, .scope, .inspector { font-size: .87rem; }
  .graph-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(140px, 210px); gap: 10px; flex: 1; min-height: 230px; }
  .inspector { overflow: auto; min-width: 0; padding: 9px; border: 1px solid var(--line); border-radius: 8px; background: var(--paper); overflow-wrap: anywhere; }
  .inspector .path { margin-top: 4px; }
  .actions { margin: 7px 0; }
  .inspector ul { list-style: none; padding: 0; margin: 4px 0; }
  .inspector li button { width: 100%; text-align: start; padding: 4px 6px; border-radius: 4px; overflow-wrap: anywhere; }
  .inspector li button:hover, .inspector li button:focus-visible { background: var(--highlight); }
  .graph-node { display: block; width: 100%; height: 100%; padding: 0 8px; border: 2px solid var(--line);
    border-radius: 18px; background: var(--surface); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .graph-node.tag { border-color: var(--accent); }
  .graph-node.attachment { border-style: dashed; }
  .graph-node:hover, .graph-node:focus-visible, .graph-node.center { background: var(--highlight); }
  .graph-node[aria-pressed='true'], .graph-node.center { outline: 2px solid var(--accent); outline-offset: 2px; }
  @media (max-width: 670px) {
    .graph-layout { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(150px, 1fr) minmax(60px, 130px); }
  }
</style>
