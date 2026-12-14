<script lang="ts">
  import { tick } from 'svelte';

  let { title, onrename, disabled = false }: {
    title: string;
    onrename?: (title: string) => Promise<void>;
    disabled?: boolean;
  } = $props();

  let editing = $state(false);
  let draft = $state('');
  let input = $state<HTMLInputElement>();
  let button = $state<HTMLButtonElement>();

  async function edit() {
    draft = title;
    editing = true;
    await tick();
    input?.focus();
    input?.select();
  }

  async function finish(save: boolean, restoreFocus = false) {
    if (!editing) return;
    editing = false;
    if (save && !disabled && draft !== title) await onrename?.(draft);
    if (restoreFocus) {
      await tick();
      button?.focus();
    }
  }

  function titleKeys(event: KeyboardEvent) {
    if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
    event.preventDefault();
    void finish(event.key === 'Enter', true);
  }
</script>

<h1 class="note-title" data-lode-part="note-title" dir="auto">
  {#if editing}
    <input class="note-title-input" aria-label="Note title" type="text" bind:this={input} bind:value={draft}
      dir="auto" autocomplete="off" {disabled} onkeydown={titleKeys} onblur={() => finish(true)} />
  {:else if onrename}
    <button class="note-title-button" type="button" bind:this={button} {disabled} aria-label={`Rename note: ${title}`}
      onclick={edit}>{title}</button>
  {:else}
    {title}
  {/if}
</h1>
