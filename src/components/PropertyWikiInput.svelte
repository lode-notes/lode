<script lang="ts">
  import { tick } from 'svelte';
  import { t } from '../lib/i18n.svelte';
  import { wikiInputAt } from '../lib/wiki-completion';
  import type { WikiSuggestion } from '../lib/wiki-completion';

  let { value = $bindable(), field = $bindable(), list, disabled, onsuggest }: {
    value: string;
    field?: HTMLElement;
    list: boolean;
    disabled: boolean;
    onsuggest: (query: string, signal: AbortSignal) => Promise<WikiSuggestion[]>;
  } = $props();

  const id = $props.id();
  const menuId = `${id}-links`;
  let match = $state<ReturnType<typeof matchAt>>();
  let choices = $state<WikiSuggestion[]>([]);
  let selected = $state(0);

  function matchAt(input: HTMLTextAreaElement) {
    const { value, selectionStart: caret, selectionEnd } = input;
    if (caret !== selectionEnd) return;
    const start = value.slice(0, caret).lastIndexOf('\n') + 1;
    const end = value.indexOf('\n', caret);
    const line = value.slice(start, end === -1 ? undefined : end);
    const offset = caret - start;
    const query = wikiInputAt(line, offset);
    if (!query) return;
    // Editing inside a closed link replaces its remaining text and brackets as well.
    const suffix = /^[^[\]]*\]\]/.exec(line.slice(offset));
    return { from: start + query.from, to: start + (suffix ? offset + suffix[0].length : query.to), query: query.query };
  }

  $effect(() => {
    const request = match;
    if (!request || disabled) return;
    const lookup = new AbortController();
    void onsuggest(request.query, lookup.signal).then((results) => {
      if (!lookup.signal.aborted && match === request) {
        selected = 0;
        choices = results;
      }
    }, () => {});
    return () => lookup.abort();
  });

  function dismiss() {
    match = undefined;
    choices = [];
  }

  function refresh(input: HTMLTextAreaElement) {
    choices = [];
    selected = 0;
    match = matchAt(input);
  }

  async function choose({ target }: WikiSuggestion) {
    if (!match || !(field instanceof HTMLTextAreaElement) || disabled) return;
    const current = matchAt(field);
    if (!current || current.from !== match.from || current.to !== match.to || current.query !== match.query) {
      dismiss();
      return;
    }
    const link = `[[${target}]]`;
    const caret = current.from + link.length;
    value = field.value.slice(0, current.from) + link + field.value.slice(current.to);
    dismiss();
    await tick();
    if (field instanceof HTMLTextAreaElement) {
      field.focus();
      field.setSelectionRange(caret, caret);
    }
  }

  function keydown(event: KeyboardEvent) {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !match) return;
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      dismiss();
      return;
    }
    if (event.key === 'Escape') dismiss();
    else if (!choices.length) return;
    else if (event.key === 'Enter') void choose(choices[selected]);
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      selected = (selected + (event.key === 'ArrowDown' ? 1 : choices.length - 1)) % choices.length;
      document.getElementById(`${menuId}-${selected}`)?.scrollIntoView({ block: 'nearest' });
    } else return;
    event.preventDefault();
  }
</script>

<label>
  {list ? t('Values (one per line)') : t('Value')}
  <textarea rows={list ? 4 : 2} bind:this={field} bind:value {disabled} aria-autocomplete="list"
    aria-controls={choices.length ? menuId : undefined} aria-activedescendant={choices.length ? `${menuId}-${selected}` : undefined}
    oninput={(event) => { if (!(event instanceof InputEvent && event.isComposing)) refresh(event.currentTarget); }}
    oncompositionend={(event) => refresh(event.currentTarget)} onclick={dismiss} onblur={dismiss} onkeydown={keydown}></textarea>
</label>
{#if choices.length && !disabled}
  <div class="wiki-menu property-wiki-menu" id={menuId} role="listbox" aria-label={t('Link suggestions')}>
    {#each choices as choice, index}
      <button type="button" id={`${menuId}-${index}`} role="option" tabindex="-1" aria-selected={index === selected}
        onpointerdown={(event) => event.preventDefault()} onclick={() => choose(choice)}>
        {choice.title}{#if choice.detail}<small>{choice.detail}</small>{/if}
      </button>
    {/each}
  </div>
{/if}
