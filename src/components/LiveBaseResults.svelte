<script lang="ts">
  import { untrack } from 'svelte';
  import type { PluginBaseViewSnapshot, PluginCleanup } from '@lode/plugin-sdk';
  import { columnTitle } from '../lib/bases/model';
  import type { BaseDefinition, BaseView } from '../lib/bases/model';
  import type { evaluateBase } from '../lib/bases/evaluate';
  import { baseViewOptions, baseViewOptionValue } from '../lib/plugin-bases';
  import type { LiveBaseView } from '../lib/plugin-bases';
  import { safeRelative } from '../lib/paths';

  let { plugin, base, view, result, indexing, path, embedPath, onopen }: {
    plugin: LiveBaseView; base: BaseDefinition; view: BaseView; result?: ReturnType<typeof evaluateBase>;
    indexing: boolean; path?: string; embedPath?: string; onopen: (path: string) => void;
  } = $props();
  let root: HTMLDivElement;
  let session = $state.raw<{ signal: AbortSignal; publish: (snapshot: PluginBaseViewSnapshot | null) => void }>();

  $effect(() => {
    const contribution = plugin;
    const container = root;
    const file = path;
    const origin = embedPath;
    const controller = new AbortController();
    const { signal } = controller;
    type Listener = (snapshot: PluginBaseViewSnapshot | null) => void;
    const listeners = new Set<Listener>();
    let current: PluginBaseViewSnapshot | null | undefined;
    const report = (error: unknown) => untrack(() => contribution.report(error));
    const notify = (listener: Listener, snapshot: PluginBaseViewSnapshot | null) => {
      try { untrack(() => listener(snapshot)); }
      catch (error) { report(error); }
    };
    let cleanup: void | PluginCleanup;
    try {
      cleanup = untrack(() => contribution.mount(container, {
        path: file, embedPath: origin, signal,
        subscribe: (listener) => {
          signal.throwIfAborted();
          listeners.add(listener);
          if (current !== undefined) notify(listener, current);
          return () => { listeners.delete(listener); };
        },
        open: (target) => {
          if (!signal.aborted && safeRelative(target)) onopen(target);
        },
      }));
    } catch (error) { report(error); }
    session = { signal, publish: (snapshot) => {
      current = snapshot;
      for (const listener of [...listeners]) if (listeners.has(listener) && !signal.aborted) notify(listener, snapshot);
    } };
    return () => {
      controller.abort();
      listeners.clear();
      try { cleanup?.(); }
      catch (error) { report(error); }
      container.replaceChildren();
    };
  });

  function snapshot(signal: AbortSignal): PluginBaseViewSnapshot | null {
    const evaluated = result;
    if (!evaluated) return null;
    const { groups, count, grouped, summary } = evaluated;
    const order = [...view.order];
    const saved = baseViewOptions(view.config, view.type);
    return {
      name: view.name, indexing, total: count, grouped,
      columns: order.map((id) => ({ id, title: columnTitle(base, id) })),
      summaries: Object.fromEntries(summary),
      options: Object.fromEntries((plugin.options ?? []).map((option) => [option.id, baseViewOptionValue(option, saved[option.id])])),
      readRows(offset = 0, limit = 100) {
        signal.throwIfAborted();
        let skip = Number.isFinite(offset) ? Math.max(0, Math.trunc(offset)) : count;
        let remaining = Number.isFinite(limit) ? Math.min(500, Math.max(0, Math.trunc(limit))) : 0;
        const rows = [];
        for (const group of groups) {
          if (!remaining) break;
          if (skip >= group.rows.length) { skip -= group.rows.length; continue; }
          const items = group.rows.slice(skip, skip + remaining);
          const groupSummaries = Object.fromEntries(group.summaries);
          for (const item of items) {
            const values = order.map((column) => item.get(column));
            rows.push({ path: item.row.path, group: group.value, values,
              errors: Object.fromEntries(item.errors), groupSummaries });
          }
          remaining -= items.length;
          skip = 0;
        }
        return structuredClone(rows);
      },
    };
  }

  $effect(() => {
    if (session) session.publish(snapshot(session.signal));
  });
</script>

<div class="trusted-plugin-content" bind:this={root}></div>
