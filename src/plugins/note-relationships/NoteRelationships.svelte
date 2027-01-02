<script lang="ts">
  import { t } from '../../lib/i18n.svelte';

  import { SvelteSet } from 'svelte/reactivity';
  import { noteTitle } from '../../lib/paths';
  import type { RelationshipGraph } from './graph';

  let { graph, path, sidebar = false, disabled = false, onopen }: {
    graph: RelationshipGraph;
    path: string;
    sidebar?: boolean;
    disabled?: boolean;
    onopen: (path: string) => void;
  } = $props();

  const names = $derived(new Map([
    ['up', t('Parents')], ['down', t('Children')], ['prev', t('Previous')], ['next', t('Next')], ['same', t('Peers')],
  ]));
  const expanded = new SvelteSet<string>();
  const ancestors = $derived(sidebar ? [] : graph.ancestors(path));
  const sequence = $derived(sidebar ? [] : [
    { label: t('Previous'), targets: graph.links(path, 'prev') },
    { label: t('Next'), targets: graph.links(path, 'next') },
  ].filter(({ targets }) => targets.size));
  const groups = $derived(graph.groups(path));
  const unresolved = $derived(graph.unresolved(path));

  function groupName(field: string) {
    const incoming = field.startsWith('incoming:');
    const name = field.slice(incoming ? 'incoming:relationship.'.length : 'relationship.'.length);
    return names.get(field) ?? (incoming ? t('Incoming · {name}', { name }) : name);
  }

  function toggle(branch: string) {
    if (!expanded.delete(branch)) expanded.add(branch);
  }
</script>

{#snippet noteButton(target: string)}
  <button type="button" class="note-link" {disabled} title={target} onclick={() => onopen(target)}>{noteTitle(target)}</button>
{/snippet}

{#snippet tree(children: ReadonlySet<string>, branch: string[])}
  <ul class="tree">
    {#each children as child (child)}
      {@const cycle = branch.includes(child)}
      {@const descendants = graph.links(child, 'down')}
      {@const nextBranch = [...branch, child]}
      {@const key = JSON.stringify(nextBranch)}
      {@const open = expanded.has(key)}
      <li>
        <div class="tree-row">
          {#if descendants.size && !cycle}
            <button type="button" class="disclosure" aria-expanded={open} title={t('{action} {name}', { action: open ? t('Collapse') : t('Expand'), name: child })}
              aria-label={t('{action} {name}', { action: open ? t('Collapse') : t('Expand'), name: noteTitle(child) })} onclick={() => toggle(key)}>{open ? '▾' : '▸'}</button>
          {/if}
          {@render noteButton(child)}
          {#if cycle}<small>{t("Cycle")}</small>{/if}
        </div>
        {#if open && descendants.size && !cycle}
          {@render tree(descendants, nextBranch)}
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

{#if sidebar}
  {#if groups.size || unresolved.size}
    <div class="relationships-panel">
      {#each [...names.keys(), ...[...groups.keys()].filter((field) => !names.has(field)).sort()] as field (field)}
        {@const targets = groups.get(field)}
        {#if targets?.size}
          <section aria-label={groupName(field)}>
            <h3>{groupName(field)}</h3>
            {#if field === 'down'}
              {@render tree(targets, [path])}
            {:else}
              <ul>{#each targets as target (target)}<li>{@render noteButton(target)}</li>{/each}</ul>
            {/if}
          </section>
        {/if}
      {/each}
      {#if unresolved.size}
        <section aria-label={t("Unresolved relationships")}>
          <h3>{t("Unresolved relationships")}</h3>
          <ul>
            {#each unresolved as [field, targets] (field)}
              {#each targets as target (target)}<li><small>{groupName(field)}</small> {target}</li>{/each}
            {/each}
          </ul>
        </section>
      {/if}
    </div>
  {:else}
    <p class="panel-empty">{t("No note relationships. Add an")} <code>up</code>, <code>down</code>, <code>prev</code>, <code>next</code>{t(", or")} <code>same</code> {t("property with a note link.")}</p>
  {/if}
{:else}
  {#if ancestors.length || sequence.length}
    <nav class="relationship-navigation" aria-label={t("Note relationships")}>
      {#if ancestors.length}
        <ol aria-label={t("Ancestor trail")}>
          {#each ancestors as ancestor (ancestor)}
            <li>{@render noteButton(ancestor)}<span aria-hidden="true">›</span></li>
          {/each}
          <li aria-current="page" title={path}>{noteTitle(path)}</li>
        </ol>
      {/if}
      {#if sequence.length}
        <div class="sequence">
          {#each sequence as { label, targets } (label)}
            <div class="sequence-group" role="group" aria-label={label}>
              <small>{label}</small>
              {#each targets as target (target)}{@render noteButton(target)}{/each}
            </div>
          {/each}
        </div>
      {/if}
    </nav>
  {/if}
{/if}

<style>
  .relationship-navigation { flex: none; max-height: 7rem; overflow: auto; padding: 5px 12px; border-bottom: 1px solid var(--line); }
  .relationship-navigation ol, .relationship-navigation li, .sequence, .sequence-group { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 6px; }
  .relationship-navigation ol { padding: 0; margin: 0; list-style: none; }
  .relationship-navigation li { overflow-wrap: anywhere; }
  .sequence { gap: 0 16px; }
  .relationships-panel { display: grid; gap: 12px; padding: 10px; overflow-wrap: anywhere; }
  .relationships-panel section { min-width: 0; }
  .relationships-panel h3 { margin: 0; color: var(--muted); font-size: .85rem; }
  .relationships-panel ul { margin: 0; padding: 0; list-style: none; }
  .relationships-panel .tree .tree { margin-inline-start: 8px; padding-inline-start: 6px; border-inline-start: 1px solid var(--line); }
  .tree-row { display: flex; align-items: baseline; gap: 4px; }
  button { border: 0; border-radius: 4px; background: transparent; }
  button:hover:not(:disabled) { background: var(--highlight); }
  .note-link { color: var(--link); font-size: inherit; padding: 3px 4px; text-align: start; overflow-wrap: anywhere; min-width: 0; }
  .disclosure { flex: none; color: var(--muted); min-width: 24px; }
  small { color: var(--muted); }
</style>
