<script lang="ts">
  import { untrack } from 'svelte';
  import PdfProgress from '../../components/PdfProgress.svelte';
  import InboxReview from './InboxReview.svelte';
  import InboxRules from './InboxRules.svelte';
  import { inboxFormats } from './model';
  import type { InboxItem, InboxSession } from './session.svelte';

  let { session, onopen }: { session: InboxSession; onopen: (path: string) => void } = $props();
  let folder = $state(untrack(() => session.settings.folder || 'Import Inbox'));
  let selectedPath = $state('');
  let choice = $state('');
  let rulesOpen = $state(false);
  let error = $state('');
  let status = $state('');
  let limit = $state(60);
  let configuring = $state(false);
  const item = $derived(session.items.find(({ file }) => file.path === selectedPath) ?? session.items[0]);
  const rule = $derived(session.settings.rules.find(({ id }) => id === choice)
    ?? session.settings.rules.find(({ id }) => id === item?.rule?.id));
  const locked = $derived(session.busy || Boolean(session.activePath) || session.batch || configuring);
  const labels: Record<InboxItem['state'], string> = {
    settling: 'Waiting for file', ready: 'Ready', unmatched: 'Choose a rule', preparing: 'Preparing',
    review: 'Needs review', failed: 'Failed', paused: 'Paused', duplicate: 'Duplicate', imported: 'Imported',
  };

  const basename = (path: string) => path.split('/').pop() ?? path;
  function select(path: string) {
    selectedPath = path;
    choice = '';
    error = '';
  }

  async function run(action: () => Promise<unknown>) {
    error = '';
    try { await action(); }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }

  function watch(event: SubmitEvent) {
    event.preventDefault();
    return run(async () => {
      configuring = true;
      try {
        await session.watch(folder);
        folder = session.settings.folder;
      } finally { configuring = false; }
    });
  }

  function add(files: FileList | undefined | null) {
    if (!files?.length) return;
    status = '';
    return run(async () => {
      const { added, skipped } = await session.stage(Array.from(files));
      status = 'Added ' + added + (added === 1 ? ' file.' : ' files.') + (skipped ? ' Skipped ' + skipped + ' unsupported or oversized.' : '');
    });
  }

  function handleDrag(event: DragEvent) {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = session.settings.folder && !locked ? 'copy' : 'none';
  }
</script>

<div class="inbox">
  <form class="inbox-tools" onsubmit={watch}>
    <label>Watched folder <input bind:value={folder} placeholder="Project-relative path" required disabled={locked} /></label>
    <button type="submit" class="primary" disabled={locked || !folder.trim()}>{session.settings.folder ? 'Update folder' : 'Watch folder'}</button>
    <button type="button" class="secondary" aria-expanded={rulesOpen} onclick={() => rulesOpen = !rulesOpen}>Conversion rules</button>
  </form>
  {#if rulesOpen}<InboxRules {session} />{/if}
  {#if session.error}<p class="modal-error" role="alert">{session.error}</p>{/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if status}<p class="muted" role="status">{status}</p>{/if}
  {#if session.settings.folder}
    <div class="inbox-tools drop-zone" role="group" aria-label="Add files to the inbox" ondragover={handleDrag}
      ondrop={(event) => {
        if (!event.dataTransfer?.types.includes('Files')) return;
        event.preventDefault();
        if (!locked) void add(event.dataTransfer.files);
      }}>
      <p class="muted">Drop files here or into <strong>{session.settings.folder}</strong>.</p>
      <label class="file-picker">Choose files
        <input type="file" multiple disabled={locked} onchange={(event) => {
          const input = event.currentTarget;
          void add(input.files);
          input.value = '';
        }} />
      </label>
      <button type="button" class="secondary" disabled={session.scanning || configuring} onclick={() => session.scan()}>
        {session.scanning ? 'Scanning…' : 'Scan now'}
      </button>
      <button type="button" class="secondary" disabled={locked || !session.items.some(({ state }) => state === 'ready')}
        onclick={() => session.preparePending()}>Prepare pending</button>
      {#if session.activePath || session.batch}<button type="button" class="secondary" onclick={() => session.cancel()}>Cancel preparation</button>{/if}
    </div>
    {#if session.activePath}
      <div class="progress" role="status">
        <strong>{basename(session.activePath)}</strong>
        {#if session.progress === 'image-ocr'}<label>Recognizing image text… <progress></progress></label>
        {:else if session.progress}<PdfProgress progress={session.progress} />
        {:else}<span>Preparing…</span>{/if}
      </div>
    {/if}
    {#if item}
      <div class="inbox-content">
        <nav aria-label="Import queue">
          <ul>
            {#each session.items.slice(0, limit) as entry (entry.file.path)}
              <li><button type="button" class="queue-item" aria-pressed={entry.file.path === item.file.path} onclick={() => select(entry.file.path)}>
                <span>{basename(entry.file.path)}</span><small>{labels[entry.state]}</small>
              </button></li>
            {/each}
          </ul>
          {#if session.items.length > limit}<button type="button" class="secondary" onclick={() => limit += 60}>Show more files</button>{/if}
        </nav>
        <section class="details" aria-label="Selected import">
          <div>
            <h3>{basename(item.file.path)}</h3>
            <p class="muted">{inboxFormats.find(({ value }) => value === item?.format)?.label} · {labels[item.state]}</p>
          </div>
          {#if item.state === 'review'}
            {@const selected = item}
            <InboxReview {session} {item} oncommit={() => run(() => session.commit(selected))} />
          {:else if item.output}
            <p class="muted">{item.state === 'duplicate' ? 'Already imported as' : 'Imported to'} <strong>{item.output}</strong></p>
            <button type="button" class="secondary" onclick={() => { if (item?.output) onopen(item.output); }}>Open imported note</button>
          {:else if item.duplicate}
            <p class="muted">Duplicate of {basename(item.duplicate)}, which is awaiting review.</p>
            <button type="button" class="secondary" onclick={() => { if (item?.duplicate) select(item.duplicate); }}>Review matching file</button>
          {:else if item.state === 'settling'}
            <p class="muted">Waiting for the file’s size and timestamp to match across two scans.</p>
          {:else if item.state !== 'preparing'}
            {#if item.error}<p class="modal-error" role="alert">{item.error}</p>{/if}
            <div class="inbox-tools">
              <label>Conversion rule <select value={rule?.id ?? ''} disabled={locked} onchange={(event) => choice = event.currentTarget.value}>
                <option value="" disabled>Choose a rule</option>
                {#each session.settings.rules as option (option.id)}<option value={option.id}>{option.name}</option>{/each}
              </select></label>
              <button type="button" class="primary" disabled={locked || !rule}
                onclick={() => { if (item && rule) { error = ''; void session.prepare(item, rule); } }}>
                {item.state === 'failed' || item.state === 'paused' ? 'Retry this file' : 'Prepare for review'}
              </button>
            </div>
          {/if}
        </section>
      </div>
    {:else}
      <p class="muted">{session.scanning ? 'Looking for files…' : 'No supported files in the watched folder.'}</p>
    {/if}
  {:else}
    <p class="muted">Watch a project folder for PDFs, web pages, text, tables, and images.</p>
  {/if}
</div>

<style>
  .inbox { display: grid; gap: 10px; min-height: 0; overflow: auto; padding: 0 15px 16px; }
  .inbox-tools { display: flex; flex-wrap: wrap; gap: 6px; align-items: end; }
  .inbox-tools label { display: grid; gap: 3px; min-width: 0; }
  .inbox-tools input, .inbox-tools select { min-width: 0; }
  .drop-zone { border: 1px dashed var(--border); border-radius: 6px; padding: 8px; align-items: center; }
  .drop-zone p, .inbox p { margin: 0; overflow-wrap: anywhere; }
  .file-picker { font-size: .85em; }
  .file-picker input { max-width: 165px; }
  .progress { display: grid; gap: 3px; }
  .inbox-content { display: grid; grid-template-columns: minmax(145px, 28%) minmax(0, 1fr); gap: 10px; align-items: start; }
  nav { display: grid; gap: 5px; max-height: 53vh; overflow: auto; }
  nav ul { display: grid; gap: 3px; list-style: none; margin: 0; padding: 0; }
  .queue-item { display: grid; justify-items: start; width: 100%; padding: 5px 7px; border: 1px solid var(--border); border-radius: 5px; text-align: left; overflow-wrap: anywhere; background: transparent; color: var(--text); }
  .queue-item[aria-pressed="true"] { border-color: var(--accent); }
  small { color: var(--muted); }
  .details { display: grid; gap: 8px; min-width: 0; }
  .details h3 { margin: 0; overflow-wrap: anywhere; }
  .details > button { justify-self: start; }
  @media (max-width: 650px) {
    .inbox-content { grid-template-columns: minmax(0, 1fr); }
    nav { max-height: 24vh; }
  }
</style>
