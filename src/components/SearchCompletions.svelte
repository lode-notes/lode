<script lang="ts">
  import { tick } from 'svelte';
  import { searchCompletion } from '../lib/search-completion';
  import { quoteSearchTerm, searchNameKey } from '../lib/search-query';
  import type { SavedSearch } from '../lib/search-query';
  import { t } from '../lib/i18n.svelte';

  let { input, value = $bindable(), savedSearches, notes }: {
    input?: HTMLInputElement | HTMLTextAreaElement;
    value: string;
    savedSearches: readonly SavedSearch[];
    notes: readonly { path: string }[];
  } = $props();

  let caret = $state(-1);
  let active = $state(-1);
  const context = $derived(caret < 0 ? undefined : searchCompletion(value, caret));
  const choices = $derived.by(() => {
    if (!context) return [];
    const candidates = context.saved ? savedSearches : notes;
    const titles: string[] = [];
    for (const candidate of candidates) {
      const title = 'name' in candidate ? candidate.name : candidate.path;
      if (!searchNameKey(title).includes(context.needle)) continue;
      if (context.insert(title).length > 2000 || value.slice(context.from, context.to) === quoteSearchTerm(title)) continue;
      titles.push(title);
      if (titles.length === 8) break;
    }
    return titles;
  });

  async function select(choice: string) {
    if (!input || !context) return;
    const end = context.from + quoteSearchTerm(choice).length;
    value = context.insert(choice);
    close();
    await tick();
    input?.setSelectionRange(end, end);
  }

  function close() { caret = active = -1; }

  $effect(() => {
    const field = input;
    if (!field) return;
    const update = () => {
      if (document.activeElement !== field) return;
      caret = field.selectionStart === field.selectionEnd ? field.selectionStart ?? -1 : -1;
      active = -1;
    };
    const keys = (event: Event) => {
      if (!(event instanceof KeyboardEvent) || event.isComposing || !choices.length) return;
      if (event.key === 'Escape') close();
      else if (event.key === 'ArrowDown') active = (active + 1) % choices.length;
      else if (event.key === 'ArrowUp') active = (active < 0 ? choices.length - 1 : (active + choices.length - 1) % choices.length);
      else if (event.key === 'Enter' && choices[active]) void select(choices[active]);
      else return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const updates = ['input', 'click', 'focus', 'selectionchange', 'compositionend'];
    for (const type of updates) field.addEventListener(type, update);
    field.addEventListener('keydown', keys, true);
    field.addEventListener('blur', close);
    return () => {
      for (const type of updates) field.removeEventListener(type, update);
      field.removeEventListener('keydown', keys, true);
      field.removeEventListener('blur', close);
    };
  });
</script>

{#if choices.length}
  <ul aria-label={context?.saved ? t('Saved search suggestions') : t('Note link suggestions')}>
    {#each choices as choice, index (choice)}
      <li><button type="button" tabindex="-1" class:active={active === index}
        onmousedown={(event) => event.preventDefault()} onclick={() => select(choice)}>{choice}</button></li>
    {/each}
  </ul>
{/if}
<span class="visually-hidden" role="status">{choices[active] ?? (choices.length ? t('Suggestions available. Use the arrow keys to choose.') : '')}</span>

<style>
  ul { list-style: none; margin: 0; padding: 2px; border: 1px solid var(--line); border-radius: 5px; }
  button { width: 100%; padding: 3px 6px; text-align: start; overflow-wrap: anywhere; }
  button.active { background: var(--highlight); color: var(--accent); }
</style>
