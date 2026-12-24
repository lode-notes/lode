<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { untrack } from 'svelte';
  import { baseText, compareBase } from '../lib/bases/expression';
  import type { BaseValue } from '../lib/bases/model';

  let { values, saved, disabled, onapply }: {
    values: BaseValue[]; saved: unknown; disabled?: boolean; onapply: (order: BaseValue[] | undefined) => void;
  } = $props();
  const key = (value: BaseValue) => JSON.stringify(value);
  const initial = untrack(() => {
    if (!Array.isArray(saved)) return [...values].sort(compareBase);
    // Bases uses the last listed position when a saved group is repeated.
    const latestFirst = (saved as BaseValue[]).slice().reverse();
    return [...new Map(latestFirst.map((value) => [key(value), value])).values()].reverse();
  });
  let groups = $state(initial.map((value) => ({ value, visible: true })).concat(
    untrack(() => values.filter((value) => !initial.some((entry) => key(entry) === key(value))).sort(compareBase)
      .map((value) => ({ value, visible: false })))));
  let name = $state('');

  function add() {
    const value = name.trim();
    if (!value) return;
    const existing = groups.find((group) => key(group.value) === key(value));
    if (existing) existing.visible = true;
    else groups.push({ value, visible: true });
    name = '';
  }

  function move(index: number, step: number) {
    const next = [...groups];
    [next[index], next[index + step]] = [next[index + step], next[index]];
    groups = next;
  }
</script>

<form class="groups" aria-label={t('Group visibility and order')} onsubmit={(event) => {
  event.preventDefault();
  onapply(groups.filter(({ visible }) => visible).map(({ value }) => $state.snapshot(value)));
}}>
  <div class="actions">
    <button type="button" class="secondary" onclick={() => groups.forEach((group) => group.visible = true)}>{t('Show all')}</button>
    <button type="button" class="secondary" onclick={() => groups.forEach((group) => group.visible = false)}>{t('Hide all')}</button>
    <button type="button" class="secondary" {disabled} onclick={() => onapply(undefined)}>{t('Restore automatic order')}</button>
  </div>
  <ul>
    {#each groups as group, index (key(group.value))}
      {@const label = baseText(group.value) || t('No value')}
      <li>
        <label><input type="checkbox" bind:checked={group.visible} /> {label}</label>
        <button type="button" class="secondary" disabled={index === 0} aria-label={t('Move {label} up', { label })} onclick={() => move(index, -1)}>↑</button>
        <button type="button" class="secondary" disabled={index === groups.length - 1} aria-label={t('Move {label} down', { label })} onclick={() => move(index, 1)}>↓</button>
      </li>
    {/each}
  </ul>
  <div class="actions">
    <input aria-label={t('New text group')} placeholder={t('New text group')} bind:value={name} />
    <button type="button" class="secondary" disabled={!name.trim()} onclick={add}>{t('Add group')}</button>
    <button type="submit" class="primary" {disabled}>{t('Save groups')}</button>
  </div>
</form>

<style>
  .groups { border: 1px solid var(--line); border-radius: var(--lode-control-radius); padding: 9px; display: grid; gap: 8px; }
  ul { list-style: none; padding: 0; margin: 0; display: grid; gap: 3px; max-height: 16rem; overflow: auto; }
  li { display: flex; gap: 4px; align-items: center; }
  label { margin-inline-end: auto; overflow-wrap: anywhere; }
  .actions { display: flex; flex-wrap: wrap; gap: 4px; }
</style>
