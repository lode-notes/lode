<script lang="ts">
  import { tick } from 'svelte';
  import { findBaseView } from '../lib/plugin-bases';
  import { fileName } from '../lib/paths';
  import { parseBase } from '../lib/bases/model';
  import { parseDataview } from '../lib/bases/dataview';
  import type { BaseEmbedContext } from '../lib/base-embed';
  import BaseResults from './BaseResults.svelte';
  import { t } from '../lib/i18n.svelte';

  let { context, source, dataview, file, embedPath, viewName, onLayout }: {
    context: BaseEmbedContext; source?: string; dataview: boolean; file?: string; embedPath?: string; viewName: string; onLayout?: () => void;
  } = $props();

  let saved = $state<string>();
  let chosen = $state('');
  let readError = $state('');
  let root: HTMLElement;
  $effect(() => {
    const vault = context.model.vault;
    const path = file;
    if (!path || !vault) return;
    context.model.baseRevisions.get(path);
    let stale = false;
    void vault.readBase(path).then((content) => {
      if (!stale) { saved = content; readError = ''; }
    }).catch((error) => { if (!stale) readError = error instanceof Error ? error.message : String(error); });
    return () => { stale = true; };
  });

  $effect(() => {
    if (!onLayout) return;
    const observer = new ResizeObserver(() => onLayout?.());
    observer.observe(root);
    void tick().then(() => onLayout?.());
    return () => observer.disconnect();
  });

  const parsed = $derived.by(() => {
    const value = file ? saved : source;
    if (value === undefined) return;
    try { return { base: dataview ? parseDataview(value) : parseBase(value), error: '' }; }
    catch (error) { return { error: error instanceof Error ? error.message : String(error) }; }
  });
  const selection = $derived(chosen || viewName);
  const view = $derived(parsed?.base?.views.find(({ name }) => name === selection) ?? (!selection ? parsed?.base?.views[0] : undefined));
</script>

<section class="embedded-base" aria-label={dataview ? t('Embedded Dataview') : t('Embedded base')} bind:this={root}>
  {#if file || (parsed?.base && parsed.base.views.length > 1)}
    <div class="embed-base-toolbar">
      {#if file}<button class="secondary" onclick={() => context.open(file!, view?.name)}>{fileName(file)}</button>{/if}
      {#if parsed?.base && parsed.base.views.length > 1}
        <select aria-label={t('Embedded base view')} value={view?.name ?? ''} onchange={(event) => chosen = event.currentTarget.value}>
          {#if !view}<option value="" disabled>{t('Choose a view')}</option>{/if}
          {#each parsed.base.views as item (item.name)}<option value={item.name}>{item.name}</option>{/each}
        </select>
      {/if}
    </div>
  {/if}
  {#if readError || parsed?.error}<p role="alert" class="modal-error">{readError || parsed?.error}</p>
  {:else if parsed?.base && view}
    {@const pluginView = findBaseView(context.liveViews, view.type)}
    {#key view.name}
      <BaseResults model={context.model} base={parsed.base} {view} {pluginView} functions={context.functions}
        path={file} {embedPath} onopen={(path) => context.open(path)} />
    {/key}
  {:else if parsed?.base && selection}<p class="muted">{t('View “{view}” unavailable.', { view: selection })}</p>
  {:else}<p class="muted" role="status">{t('Loading base…')}</p>{/if}
</section>

<style>
  .embedded-base { border: 1px solid var(--line); border-radius: var(--lode-control-radius); margin-block: .65em; padding: .5em; min-width: 0; }
  .embed-base-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: .35em; }
</style>
