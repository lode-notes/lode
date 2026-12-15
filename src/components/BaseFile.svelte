<script lang="ts">
  import { untrack } from 'svelte';
  import { fileName } from '../lib/paths';
  import { parseBase, updateBaseView } from '../lib/bases/model';
  import type { RawConfig } from '../lib/bases/model';
  import type { Workspace } from '../lib/workspace.svelte';
  import CommunityPanel from './CommunityPanel.svelte';
  import type { ComponentProps } from 'svelte';
  import BaseResults from './BaseResults.svelte';
  import BaseViewSettings from './BaseViewSettings.svelte';
  import type { BaseFunctions } from '../lib/bases/expression';
  import type { LiveBaseView } from '../lib/plugin-bases';
  import type { PluginBaseViewOption } from '@lode/plugin-sdk';

  let { model, path, viewRequest, pluginPanel, pluginViews, liveViews, functions, onopen, oncopy }: {
    pluginPanel?: (type: string, path: string, view: string) => { run: ComponentProps<typeof CommunityPanel>['run'] } | undefined;
    pluginViews?: readonly { type: string; title: string; options?: readonly PluginBaseViewOption[] }[];
    liveViews?: readonly LiveBaseView[];
    functions?: BaseFunctions;
    model: Workspace; path: string; viewRequest?: { name: string }; onopen: (path: string) => void; oncopy: (text: string) => void;
  } = $props();

  let source = $state<string>();
  let draft = $state('');
  let editing = $state(false);
  let configuring = $state<'edit' | 'new'>();
  let selected = $state('');
  let error = $state('');
  let reload = $state(0);
  let busy = $state(false);
  const parsed = $derived.by(() => {
    if (source === undefined) return;
    try { return { base: parseBase(source), error: '' }; }
    catch (failure) { return { error: failure instanceof Error ? failure.message : String(failure) }; }
  });
  const view = $derived(parsed?.base?.views.find((item) => item.name === selected) ?? parsed?.base?.views[0]);

  $effect(() => { selected = viewRequest?.name ?? ''; });

  $effect(() => {
    const vault = model.vault;
    const file = path;
    reload;
    model.baseRevisions.get(path);
    let stale = false;
    if (vault) {
      void vault.readBase(file).then((text) => {
        if (!stale) {
          if (untrack(() => (editing || configuring) && source !== text)) {
            error = 'This base changed on disk. Cancel the current edit and reload it.';
          } else { source = text; error = ''; }
        }
      }).catch((failure) => { if (!stale) error = failure instanceof Error ? failure.message : String(failure); });
    }
    return () => { stale = true; };
  });

  async function save(text: string, nextView?: string) {
    if (source === undefined || busy) return;
    busy = true;
    error = '';
    try {
      parseBase(text);
      await model.saveBase(path, source, text);
      source = text;
      if (nextView) selected = nextView;
      editing = false;
      configuring = undefined;
    } catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
    finally { busy = false; }
  }

  async function saveSettings(changes: RawConfig, formula?: { name: string; expression: string }) {
    if (!parsed?.base || source === undefined) return;
    const views = parsed.base.views;
    const index = configuring === 'new' ? views.length : views.findIndex((item) => item.name === view?.name);
    if (index < 0) return;
    try { await save(updateBaseView(source, index, changes, formula), typeof changes.name === 'string' ? changes.name : undefined); }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }

  function copyEmbed() {
    const fragment = view ? '#' + encodeURIComponent(view.name) : '';
    const link = /[#\[\]|]/u.test(path) ? '![](/' + path.split('/').map(encodeURIComponent).join('/') + fragment + ')'
      : '![[' + path + fragment + ']]';
    oncopy(link);
  }
</script>

<section class="base-file" aria-label={fileName(path)}>
  <header>
    <h1>{fileName(path).replace(/\.base$/i, '')}</h1>
    {#if source !== undefined}
      <div class="base-toolbar">
        {#if view && parsed?.base}
          <select aria-label="Base view" value={view.name} disabled={editing || Boolean(configuring) || busy} onchange={(event) => selected = event.currentTarget.value}>
            {#each parsed.base.views as item (item.name)}<option value={item.name}>{item.name}</option>{/each}
          </select>
          <button class="secondary" disabled={editing || Boolean(configuring)} onclick={() => configuring = 'edit'}>Configure view</button>
          <button class="secondary" disabled={editing || Boolean(configuring)} onclick={() => configuring = 'new'}>Add view</button>
        {/if}
        <button class="secondary" disabled={editing || Boolean(configuring)} onclick={() => { draft = source ?? ''; editing = true; error = ''; }}>Edit YAML</button>
        <button class="secondary" onclick={() => reload++} disabled={editing || Boolean(configuring) || busy}>Reload</button>
        <button class="secondary" onclick={copyEmbed}>Copy embed</button>
      </div>
    {/if}
  </header>
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if editing}
    <form onsubmit={(event) => { event.preventDefault(); void save(draft); }}>
      <label>Base YAML <textarea rows="12" spellcheck="false" bind:value={draft}></textarea></label>
      <div class="base-toolbar">
        <button class="primary" type="submit" disabled={busy || model.busy}>Save base</button>
        <button class="secondary" type="button" disabled={busy} onclick={() => { editing = false; error = ''; }}>Cancel</button>
      </div>
    </form>
  {:else if configuring && parsed?.base}
    <BaseViewSettings {model} base={parsed.base} view={configuring === 'edit' ? view : undefined} {pluginViews}
      busy={busy || model.busy} onsave={saveSettings} oncancel={() => { configuring = undefined; error = ''; }} />
  {:else if parsed?.error}
    <p class="modal-error" role="alert">{parsed.error}</p>
  {:else if parsed?.base && view}
    {@const pluginView = liveViews?.find(({ type }) => type === view.type)}
    {@const panel = !pluginView && pluginPanel?.(view.type, path, view.name)}
    {#if panel}
      {#key panel}<CommunityPanel run={panel.run} />{/key}
    {:else}
      {#key view.name}<BaseResults {model} base={parsed.base} {view} {pluginView} {functions} {path} {onopen} />{/key}
    {/if}
  {:else if !error}
    <p class="muted" role="status">Loading base…</p>
  {/if}
</section>

<style>
  .base-file { padding: 16px; height: 100%; overflow: auto; min-width: 0; }
  h1 { margin: 0 0 10px; font-size: 1.45rem; }
  .base-toolbar { display: flex; flex-wrap: wrap; gap: 6px; margin-block: 6px; }
  textarea { display: block; width: 100%; font-family: var(--lode-mono-font, monospace); }
</style>
