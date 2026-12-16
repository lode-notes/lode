<script lang="ts">
  import { parseSearch } from '../../lib/search-query';
  import { colorGroupLimit } from './graph-groups';
  import type { ColorGroup } from './graph-groups';

  let { groups, errors, onsave }: { groups: readonly ColorGroup[]; errors: readonly string[]; onsave: (groups: ColorGroup[]) => void } = $props();
  let editing = $state<number>();
  let query = $state('');
  let color = $state('#5989d8');
  let error = $state('');

  function reset() { editing = undefined; query = ''; error = ''; }

  function save(event: SubmitEvent) {
    event.preventDefault();
    const text = query.trim();
    try {
      if (!text || !parseSearch(text)) throw new Error('Enter a Project Search query.');
      const next = [...groups];
      if (editing === undefined) {
        if (next.length >= colorGroupLimit) return;
        next.push({ query: text, color });
      } else { next[editing] = { query: text, color }; }
      onsave(next);
      reset();
    } catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }

  function edit(index: number) {
    editing = index;
    ({ query, color } = groups[index]);
    error = '';
  }

  function remove(index: number) {
    try { onsave(groups.filter((_, position) => position !== index)); reset(); }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }
</script>

<details class="groups">
  <summary>Color groups{groups.length ? ` (${groups.length})` : ''}</summary>
  {#if groups.length}
    <ul aria-label="Graph color groups">
      {#each groups as item, index}
        <li>
          <span class="swatch" style:background={item.color} title={item.color}></span>
          <code>{item.query}</code>
          <button type="button" class="secondary" aria-label={'Edit color group ' + item.query} onclick={() => edit(index)}>Edit</button>
          <button type="button" class="secondary" aria-label={'Remove color group ' + item.query} onclick={() => remove(index)}>Remove</button>
        </li>
      {/each}
    </ul>
  {/if}
  <form onsubmit={save}>
    <label>Group query <input type="text" placeholder="tag:#work" bind:value={query} maxlength="1000" required /></label>
    <label>Group color <input type="color" bind:value={color} /></label>
    <button class="secondary" type="submit" disabled={editing === undefined && groups.length >= colorGroupLimit}>
      {editing === undefined ? 'Add color group' : 'Save color group'}
    </button>
    {#if editing !== undefined}<button type="button" onclick={reset}>Cancel edit</button>{/if}
  </form>
  {#if error}<p class="group-error" role="alert">{error}</p>{/if}
  {#each errors as message}<p class="group-error" role="status">{message}</p>{/each}
</details>

<style>
  .groups { padding: 5px 0; font-size: .85rem; }
  summary { cursor: pointer; }
  ul { list-style: none; padding: 0; margin: 6px 0; }
  li, form, label { display: flex; align-items: center; gap: 6px; }
  li { margin: 3px 0; }
  form { flex-wrap: wrap; margin-top: 6px; }
  .swatch { width: 12px; height: 12px; flex: 0 0 12px; border-radius: 50%; border: 1px solid var(--line); }
  code { flex: 1; overflow-wrap: anywhere; }
  input { min-width: 0; }
  input[type='text'] { width: min(200px, 46vw); }
  .group-error { margin: 4px 0 0; overflow-wrap: anywhere; color: var(--danger, var(--text)); }
</style>
