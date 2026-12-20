<script lang="ts">
  import { templateFields, templatesFolder } from '../lib/templates';
  import { message } from '../lib/workspace.svelte';

  let { paths = [], read, busy, folder, name = '', fixedName = false, fixedSource, submitLabel = folder === undefined ? 'Insert template' : 'Create note', apply }: {
    paths?: readonly string[];
    read?: (path: string) => Promise<string>;
    busy: boolean;
    folder?: string;
    name?: string;
    fixedName?: boolean;
    fixedSource?: string;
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
    const values = data.getAll('answer');
    return apply(markdown, new Map(fields.map(({ label }, index) => [label, String(values[index] ?? '')])), String(data.get('name') ?? ''));
  }
</script>

{#if paths.length || fixedSource !== undefined}
  <form class="modal-form" onsubmit={submit}>
    {#if fixedSource === undefined}
      <label for="template-path">Template</label>
      <select id="template-path" data-template-focus value={selected} onchange={(event) => choose(event.currentTarget.value)} disabled={busy} required>
        <option value="">Choose a template</option>
        {#each paths as path (path)}
          <option value={path}>{path.slice(templatesFolder.length + 1)}</option>
        {/each}
      </select>
    {/if}
    {#if folder !== undefined}
      <label for="template-note-name">File name</label>
      <input id="template-note-name" name="name" value={name} placeholder="Untitled" autocomplete="off" required readonly={fixedName} disabled={busy}
        data-template-focus={fixedSource !== undefined && (!name || !fields.length) ? '' : undefined} />
      <p class="muted">Create in {folder || 'the project root'}.</p>
    {/if}
    {#if loading}<p class="muted" role="status">Loading template…</p>{/if}
    {#if readError}<p class="modal-error" role="alert">{readError}</p>{/if}
    {#each fields as { label, defaultValue }, index (label)}
      <label for={'template-field-' + index}>{label}</label>
      <input id={'template-field-' + index} name="answer" value={defaultValue ?? ''} autocomplete="off" disabled={busy}
        data-template-focus={fixedSource !== undefined && (folder === undefined || name) && index === 0 ? '' : undefined} />
    {/each}
    <button class="primary" type="submit" disabled={markdown === undefined || busy}>{submitLabel}</button>
  </form>
{:else}
  <p class="modal-form muted">Run <strong>Create template</strong> or add a Markdown file to {templatesFolder}/.</p>
{/if}
