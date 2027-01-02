<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { untrack } from 'svelte';
  import { fileName } from '../lib/paths';
  import { editBase, parseBase, updateBaseView } from '../lib/bases/model';
  import type { RawConfig } from '../lib/bases/model';
  import { isSeq } from 'yaml';
  import type { Workspace } from '../lib/workspace.svelte';
  import CommunityPanel from './CommunityPanel.svelte';
  import type { ComponentProps } from 'svelte';
  import BaseResults from './BaseResults.svelte';
  import BaseViewSettings from './BaseViewSettings.svelte';
  import type { BaseFunctions } from '../lib/bases/expression';
  import { findBaseView, type LiveBaseView } from '../lib/plugin-bases';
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
  let managing = $state(false);
  const canEdit = $derived(model.vault?.storageCapabilities.writeBases ?? false);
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
            error = t('This base changed on disk. Cancel the current edit and reload it.');
          } else { source = text; error = ''; }
        }
      }).catch((failure) => { if (!stale) error = failure instanceof Error ? failure.message : String(failure); });
    }
    return () => { stale = true; };
  });

  async function save(text: string, nextView?: string) {
    if (!canEdit || source === undefined || busy) return;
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

  async function saveSettings(changes: RawConfig, formula?: { name: string; expression: string }, baseChanges?: RawConfig) {
    if (!parsed?.base || source === undefined) return;
    const views = parsed.base.views;
    const index = configuring === 'new' ? views.length : views.findIndex((item) => item.name === view?.name);
    if (index < 0) return;
    try { await save(updateBaseView(source, index, changes, formula, baseChanges), typeof changes.name === 'string' ? changes.name : undefined); }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }

  async function saveGroups(order: unknown[] | undefined) {
    if (source === undefined || !parsed?.base || !view) return;
    try { await save(updateBaseView(source, parsed.base.views.indexOf(view), { groupOrder: order })); }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }

  async function manageView(action: 'earlier' | 'later' | 'duplicate' | 'delete') {
    if (!parsed?.base || !view || source === undefined || busy) return;
    const { views } = parsed.base;
    const index = views.indexOf(view);
    const destination = index + (action === 'earlier' ? -1 : 1);
    if ((action === 'earlier' || action === 'later') && !views[destination]) return;
    if (action === 'delete' && views.length < 2) return;
    let next = view.name;
    try {
      const yaml = editBase(source, (doc) => {
        const sequence = doc.get('views', true);
        if (!isSeq(sequence)) throw new Error(t('The base has no views.'));
        if (action === 'duplicate') {
          next = view!.name + ' copy';
          for (let suffix = 2; views.some(({ name }) => name === next); suffix++) next = view!.name + ' copy ' + suffix;
          sequence.items.splice(index + 1, 0, doc.createNode({ ...view!.config, name: next }));
        } else {
          const [item] = sequence.items.splice(index, 1);
          if (action === 'delete') next = (views[index + 1] ?? views[index - 1]).name;
          else sequence.items.splice(destination, 0, item);
        }
      });
      await save(yaml, next);
      managing = false;
    } catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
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
          <select aria-label={t('Base view')} value={view.name} disabled={editing || Boolean(configuring) || busy} onchange={(event) => selected = event.currentTarget.value}>
            {#each parsed.base.views as item (item.name)}<option value={item.name}>{item.name}</option>{/each}
          </select>
          {#if canEdit}
            <button class="secondary" disabled={editing || Boolean(configuring)} onclick={() => configuring = 'edit'}>{t('Configure view')}</button>
            <button class="secondary" disabled={editing || Boolean(configuring)} onclick={() => configuring = 'new'}>{t('Add view')}</button>
            <button class="secondary" disabled={editing || Boolean(configuring) || busy} aria-expanded={managing} onclick={() => managing = !managing}>{t('Manage view')}</button>
          {/if}
        {/if}
        {#if canEdit}
          <button class="secondary" disabled={editing || Boolean(configuring)} onclick={() => { draft = source ?? ''; editing = true; error = ''; }}>{t('Edit YAML')}</button>
        {/if}
        <button class="secondary" onclick={() => reload++} disabled={editing || Boolean(configuring) || busy}>{t('Reload')}</button>
        <button class="secondary" onclick={copyEmbed}>{t('Copy embed')}</button>
      </div>
    {/if}
  </header>
  {#if managing && view && parsed?.base && !editing && !configuring}
    <div class="base-toolbar" aria-label={t('Manage base view')}>
      <button class="secondary" disabled={busy || view === parsed.base.views[0]} onclick={() => manageView('earlier')}>{t('Move earlier')}</button>
      <button class="secondary" disabled={busy || view === parsed.base.views.at(-1)} onclick={() => manageView('later')}>{t('Move later')}</button>
      <button class="secondary" disabled={busy} onclick={() => manageView('duplicate')}>{t('Duplicate view')}</button>
      {#if parsed.base.views.length > 1}
        <button class="secondary" disabled={busy} onclick={() => { if (window.confirm('Delete view “' + view?.name + '”?')) void manageView('delete'); }}>{t('Delete view')}</button>
      {/if}
    </div>
  {/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if editing}
    <form onsubmit={(event) => { event.preventDefault(); void save(draft); }}>
      <label>{t('Base YAML')} <textarea rows="12" spellcheck="false" bind:value={draft}></textarea></label>
      <div class="base-toolbar">
        <button class="primary" type="submit" disabled={busy || model.busy}>{t('Save base')}</button>
        <button class="secondary" type="button" disabled={busy} onclick={() => { editing = false; error = ''; }}>{t('Cancel')}</button>
      </div>
    </form>
  {:else if configuring && parsed?.base}
    <BaseViewSettings {model} base={parsed.base} view={configuring === 'edit' ? view : undefined} {pluginViews}
      busy={busy || model.busy} onsave={saveSettings} oncancel={() => { configuring = undefined; error = ''; }} />
  {:else if parsed?.error}
    <p class="modal-error" role="alert">{parsed.error}</p>
  {:else if parsed?.base && view}
    {@const pluginView = findBaseView(liveViews, view.type)}
    {@const panel = !pluginView && pluginPanel?.(view.type, path, view.name)}
    {#if panel}
      {#key panel}<CommunityPanel run={panel.run} />{/key}
    {:else}
      {#key view.name}<BaseResults {model} base={parsed.base} {view} {pluginView} {functions} {path} {onopen} ongroups={canEdit ? saveGroups : undefined} groupBusy={busy} />{/key}
    {/if}
  {:else if !error}
    <p class="muted" role="status">{t('Loading base…')}</p>
  {/if}
</section>

<style>
  .base-file { padding: 16px; height: 100%; overflow: auto; min-width: 0; }
  h1 { margin: 0 0 10px; font-size: 1.45rem; }
  .base-toolbar { display: flex; flex-wrap: wrap; gap: 6px; margin-block: 6px; }
  textarea { display: block; width: 100%; font-family: var(--lode-mono-font, monospace); }
</style>
