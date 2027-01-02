<script lang="ts">
  import { tick, type Snippet } from 'svelte';
  import { t } from '../lib/i18n.svelte';
  import ProjectIcon from './ProjectIcon.svelte';
  import type { ProjectIcon as Icon } from '../lib/project-icons';

  let { title, titleIcon, cover, onrename, disabled = false }: {
    title: string;
    titleIcon?: Icon;
    cover?: Snippet;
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
    if (save && !disabled && draft !== title) void onrename?.(draft);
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

{@render cover?.()}
<h1 class="note-title" data-lode-part="note-title" dir="auto">
  {#if titleIcon && !editing}<ProjectIcon icon={titleIcon} size={24} /> {/if}
  {#if editing}
    <input class="note-title-input" aria-label={t('Note title')} type="text" bind:this={input} bind:value={draft}
      dir="auto" autocomplete="off" {disabled} onkeydown={titleKeys} onblur={() => finish(true)} />
  {:else if onrename}
    <button class="note-title-button" type="button" bind:this={button} {disabled} aria-label={t('Rename note: {title}', { title })}
      onclick={edit}>{title}</button>
  {:else}
    {title}
  {/if}
</h1>
