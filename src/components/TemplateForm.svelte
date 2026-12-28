<script lang="ts">
  import { onMount } from 'svelte';
  import { templateFields, templatesFolder } from '../lib/templates';
  import { message } from '../lib/workspace.svelte';
  import { t } from '../lib/i18n.svelte';

  let { paths = [], read, busy, folder, name = $bindable(''), fixedName = false, fixedSource, initialPath, oncreate,
    submitLabel = folder === undefined ? t('Insert template') : t('Create note'), apply }: {
    paths?: readonly string[];
    read?: (path: string) => Promise<string>;
    busy: boolean;
    folder?: string;
    name?: string;
    fixedName?: boolean;
    fixedSource?: string;
    initialPath?: string;
    oncreate?: () => void;
    submitLabel?: string;
    apply: (markdown: string, answers: ReadonlyMap<string, string>, name: string) => void | Promise<void>;
  } = $props();

  let selected = $state('');
  let source = $state<string>();
  let readError = $state('');
  let loading = $state(false);
  let request = 0;
  const markdown = $derived(fixedSource ?? source);
  const fields = $derived(templateFields(markdown ?? ''));

  onMount(() => {
    if (initialPath && paths.includes(initialPath)) void choose(initialPath);
  });

  async function choose(path: string) {
    const id = ++request;
    selected = path;
    source = undefined;
    readError = '';
    loading = Boolean(path);
    if (!path || !read) return;
    try {
      const markdown = await read(path);
      if (id === request) source = markdown;
    } catch (error) {
      if (id === request) readError = message(error);
    } finally {
      if (id === request) loading = false;
    }
  }

  function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault();
    if (markdown === undefined || busy) return;
    const data = new FormData(event.currentTarget);
    const answers = new Map(fields.map(({ label }, index) => [label, String(data.get(`answer-${index}`) ?? '')]));
    return apply(markdown, answers, String(data.get('name') ?? ''));
  }
</script>

{#if paths.length || fixedSource !== undefined || oncreate}
  <form class="modal-form" onsubmit={submit}>
    {#if fixedSource === undefined}
      {#if paths.length}
        <label for="template-path">{t('Template')}</label>
        <select id="template-path" data-template-focus value={selected} onchange={(event) => choose(event.currentTarget.value)} disabled={busy} required>
          <option value="">{t('Choose a template')}</option>
          {#each paths as path (path)}
            <option value={path}>{path.slice(templatesFolder.length + 1)}</option>
          {/each}
        </select>
      {:else}
        <p class="muted">{t('No templates yet.')}</p>
      {/if}
      {#if oncreate}
        <button class="secondary" type="button" disabled={busy} data-template-focus={!paths.length ? '' : undefined} onclick={oncreate}>{t('Create template')}</button>
      {/if}
    {/if}
    {#if folder !== undefined}
      <label for="template-note-name">{t('File name')}</label>
      <input id="template-note-name" name="name" bind:value={name} placeholder={t('Untitled')} autocomplete="off" required readonly={fixedName} disabled={busy}
        data-template-focus={fixedSource !== undefined && (!name || !fields.length) ? '' : undefined} />
      <p class="muted">{t('Create in {folder}.', { folder: folder || t('the project root') })}</p>
    {/if}
    {#if loading}<p class="muted" role="status">{t('Loading template…')}</p>{/if}
    {#if readError}<p class="modal-error" role="alert">{readError}</p>{/if}
    {#key selected}
      {#each fields as { label, defaultValue, checkbox }, index (label)}
        {@const focus = fixedSource !== undefined && (folder === undefined || name) && index === 0 ? '' : undefined}
        {#if checkbox}
          <label><input type="checkbox" name={'answer-' + index} value="yes" disabled={busy} data-template-focus={focus} /> {label}</label>
        {:else}
          <label for={'template-field-' + index}>{label}</label>
          <input id={'template-field-' + index} name={'answer-' + index} value={defaultValue ?? ''} autocomplete="off" disabled={busy}
            data-template-focus={focus} />
        {/if}
      {/each}
    {/key}
    <button class="primary" type="submit" disabled={markdown === undefined || busy}>{submitLabel}</button>
  </form>
{:else}
  <p class="modal-form muted">{t('Run')} <strong>{t('Create template')}</strong> {t('or add a Markdown file to')} {templatesFolder}/.</p>
{/if}
