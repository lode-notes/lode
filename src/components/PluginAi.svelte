<script lang="ts">
  import { invoke } from '@tauri-apps/api/core';
  import { onDestroy, onMount, untrack } from 'svelte';
  import { aiContextBytes, aiExcerpt, aiNoteLimit, aiQuestionBytes, utf8Size, type AiSource, type SelectedAiScope } from '../lib/ai-context';

  type Provider = 'local' | 'open-ai' | 'gemini' | 'claude' | 'hugging-face';
  type Connection = { model?: string; endpoint?: string };
  const providers: { id: Provider; label: string; host: string }[] = [
    { id: 'local', label: 'Local server', host: 'this device' },
    { id: 'open-ai', label: 'OpenAI', host: 'api.openai.com' },
    { id: 'gemini', label: 'Gemini', host: 'generativelanguage.googleapis.com' },
    { id: 'claude', label: 'Claude', host: 'api.anthropic.com' },
    { id: 'hugging-face', label: 'Hugging Face', host: 'router.huggingface.co' },
  ];
  type Props = {
    id: string;
    sha256: string;
    initialScope: SelectedAiScope;
    path: string;
    selection: string;
    notes: readonly string[];
    checkNote: (path: string, signal: AbortSignal) => Promise<void>;
    read: (path: string, signal: AbortSignal) => Promise<string>;
    search: (term: string) => readonly string[];
    active: () => boolean;
    copy: (text: string) => Promise<void>;
    insert?: (text: string) => boolean;
    save: (title: string, text: string) => Promise<boolean>;
    openNote: (path: string) => Promise<void>;
  };
  let { id, sha256, initialScope, path, selection, notes, checkNote, read, search, active, copy, insert, save, openNote }: Props = $props();

  const preference = 'lode.ai-connection.v1';
  function load() {
    try { return JSON.parse(localStorage.getItem(preference) ?? '{}') ?? {}; }
    catch { return {}; }
  }
  const preferences = load();
  const defaultProvider = providers.find((item) => item.id === preferences.provider)?.id ?? 'local';
  let provider = $state<Provider>(defaultProvider);
  const connection = (id: Provider): Connection => {
    const value = preferences.connections?.[id];
    return { model: typeof value?.model === 'string' ? value.model : '', endpoint: typeof value?.endpoint === 'string' ? value.endpoint : undefined };
  };
  const defaultEndpoint = 'http://127.0.0.1:11434/v1';
  let model = $state(connection(defaultProvider).model ?? '');
  let endpoint = $state(connection(defaultProvider).endpoint ?? defaultEndpoint);
  const destination = $derived(providers.find((item) => item.id === provider)!);
  let scope = $state<SelectedAiScope>(untrack(() => initialScope));
  let chosen = $state.raw<string[]>([]);
  let filter = $state('');
  let term = $state('');
  let question = $state('');
  let key = $state('');
  let hasKey = $state(false);
  let keyBusy = $state(false);
  let showKey = $state(false);
  let sources = $state.raw<AiSource[]>([]);
  let result = $state('');
  let title = $state('');
  let saving = $state(false);
  let error = $state('');
  let keyError = $state('');
  let loading = $state(false);
  let request = $state('');
  let reads: AbortController | undefined;
  let mounted = true;
  const candidates = $derived(notes.filter((note) => note.toLowerCase().includes(filter.trim().toLowerCase())).slice(0, 50));
  const canPreview = $derived(scope === 'selection' ? !!selection.trim() : scope === 'note' ? !!path
    : scope === 'selected-notes' ? chosen.length > 0 : !!term.trim());
  const canSend = $derived(sources.length > 0 && !!question.trim() && utf8Size(question) <= aiQuestionBytes && !!model.trim()
    && (provider === 'local' ? !!endpoint.trim() : hasKey) && !keyBusy && !loading && !request && !saving);
  const describe = (err: unknown) => err instanceof Error ? err.message : String(err);

  function remember() {
    preferences.provider = provider;
    preferences.connections = { ...preferences.connections, [provider]: { model: model.trim(), ...(provider === 'local' ? { endpoint: endpoint.trim() } : {}) } };
    try { localStorage.setItem(preference, JSON.stringify(preferences)); } catch { /* Optional convenience. */ }
  }

  async function updateKey(action: 'status' | 'save' | 'remove') {
    const current = provider;
    keyBusy = true;
    keyError = '';
    try {
      const value = await invoke<boolean>('community_ai_key', { id, sha256, provider: current, action, key: action === 'save' ? key : null });
      if (mounted && current === provider) { hasKey = value; key = ''; }
    } catch (err) { if (mounted && current === provider) keyError = describe(err); }
    finally { if (mounted && current === provider) keyBusy = false; }
  }

  function changeProvider(event: Event) {
    remember();
    provider = (event.currentTarget as HTMLSelectElement).value as Provider;
    model = connection(provider).model ?? '';
    endpoint = connection(provider).endpoint ?? defaultEndpoint;
    showKey = false;
    key = '';
    hasKey = false;
    result = '';
    error = '';
    remember();
    void updateKey('status');
  }

  function invalidate() {
    reads?.abort();
    loading = false;
    sources = [];
    result = '';
    error = '';
  }

  async function preview() {
    invalidate();
    if (!active() || !canPreview) return;
    const controller = reads = new AbortController();
    const mode = scope;
    const query = term.trim();
    loading = true;
    try {
      const list: AiSource[] = [];
      if (mode === 'selection') {
        await checkNote(path, controller.signal);
        list.push({ markdown: selection });
      } else {
        const paths = mode === 'note' ? [path] : mode === 'selected-notes' ? chosen : search(query);
        for (const candidate of paths) {
          if (controller.signal.aborted || !active() || list.length >= aiNoteLimit) break;
          try {
            const markdown = await read(candidate, controller.signal);
            list.push({ path: candidate, label: candidate, markdown: mode === 'project-search' ? aiExcerpt(markdown, query) : markdown });
          } catch (err) { if (mode !== 'project-search') throw err; }
        }
      }
      if (controller.signal.aborted || !active()) return;
      if (!list.length) throw new Error('No readable notes matched. Try another search.');
      if (list.reduce((size, source) => size + utf8Size(source.markdown), 0) > aiContextBytes) {
        throw new Error('That context is over 48 KiB. Use a smaller selection, fewer notes, or project search excerpts.');
      }
      sources = list;
    } catch (err) { if (!controller.signal.aborted && active()) error = describe(err); }
    finally { if (!controller.signal.aborted && mounted) loading = false; }
  }

  function toggle(note: string) {
    chosen = chosen.includes(note) ? chosen.filter((item) => item !== note) : [...chosen, note].slice(0, aiNoteLimit);
    invalidate();
  }

  function cancel() {
    if (!request) return;
    void invoke('community_ai_cancel', { request }).catch(() => {});
  }

  async function send() {
    if (!canSend || !active()) return;
    const current = request = crypto.randomUUID();
    result = title = error = '';
    remember();
    try {
      const answer = await invoke<string>('community_ai_ask', { id, sha256, request: current, ask: {
        provider, model: model.trim(), localEndpoint: provider === 'local' ? endpoint.trim() : null, question: question.trim(),
        sources: sources.map(({ label, markdown }) => ({ label: label ?? null, markdown })),
      } });
      if (mounted && active() && request === current) result = answer;
    } catch (err) { if (mounted && active()) error = describe(err); }
    finally { if (mounted && request === current) request = ''; }
  }

  async function saveNote() {
    if (!title.trim() || !result || !active() || saving) return;
    saving = true;
    try { await save(title, result); }
    catch (err) { if (mounted) error = describe(err); }
    finally { if (mounted) saving = false; }
  }

  onMount(() => {
    void updateKey('status');
    if (scope === 'note' || scope === 'selection') void preview();
  });
  onDestroy(() => { mounted = false; reads?.abort(); cancel(); });
</script>

<div class="modal-form ai-panel">
  <fieldset disabled={!!request || saving}>
    <legend>Connection</legend>
    <div class="ai-row">
      <label>Provider
        <select value={provider} onchange={changeProvider} disabled={keyBusy}>
          {#each providers as item (item.id)}<option value={item.id}>{item.label}</option>{/each}
        </select>
      </label>
      <label>Model ID <input bind:value={model} maxlength="200" placeholder="Exact model ID" onblur={remember} /></label>
    </div>
    {#if provider === 'local'}
      <label>Server URL <input bind:value={endpoint} maxlength="300" placeholder={defaultEndpoint} onblur={remember} /></label>
      <p class="muted">Enter a model running in Ollama, LM Studio, or llama.cpp. In Ollama, you can use the Hugging Face repo URL after pulling its GGUF model.</p>
    {/if}
    <button class="secondary" type="button" onclick={() => { showKey = !showKey; key = ''; }}>
      {showKey ? 'Hide key settings' : hasKey ? 'Manage API key' : provider === 'local' ? 'Set optional token' : 'Set API key'}
    </button>
    {#if showKey}
      <label>{hasKey ? 'Replacement key or token' : 'Key or token'} <input type="password" bind:value={key} maxlength="2048" autocomplete="off" /></label>
      <p class="muted">Windows saves keys in Credential Manager. Elsewhere, keys last for this session.</p>
      <div class="ai-actions">
        <button class="secondary" disabled={keyBusy || !key.trim()} onclick={() => updateKey('save')}>Save key</button>
        {#if hasKey}<button class="secondary" disabled={keyBusy} onclick={() => updateKey('remove')}>Remove key</button>{/if}
      </div>
    {/if}
    {#if keyError}<p class="modal-error" role="alert">{keyError}</p>{/if}
  </fieldset>

  <fieldset disabled={!!request || saving}>
    <legend>Context</legend>
    <label>Include
      <select bind:value={scope} onchange={invalidate}>
        <option value="selection" disabled={!selection.trim()}>Selection</option>
        <option value="note" disabled={!path}>One note</option>
        <option value="selected-notes">Selected notes</option>
        <option value="project-search">Project search excerpts</option>
      </select>
    </label>
    {#if scope === 'note'}<p class="muted">{path}</p>{/if}
    {#if scope === 'selected-notes'}
      <label>Filter project notes <input placeholder="Filter by path or title" bind:value={filter} /></label>
      {#if chosen.length}<p class="muted">Selected: {chosen.join(', ')}</p>{/if}
      <div class="ai-notes">
        {#each candidates as candidate (candidate)}
          <label><input type="checkbox" checked={chosen.includes(candidate)} disabled={chosen.length >= aiNoteLimit && !chosen.includes(candidate)} onchange={() => toggle(candidate)} /> {candidate}</label>
        {:else}<p class="muted">No matching notes.</p>{/each}
      </div>
    {:else if scope === 'project-search'}
      <label>Search words or phrase <input bind:value={term} oninput={invalidate} placeholder="Search local notes" /></label>
      <p class="muted">Review up to five matching excerpts before sending.</p>
    {/if}
    <button class="secondary" disabled={!canPreview || loading} onclick={preview}>{loading ? 'Preparing…' : 'Preview context'}</button>
    {#each sources as source, index (source)}
      <details>
        <summary>{source.label ? `[${index + 1}] ${source.label}` : 'Selected text'}</summary>
        <pre>{source.markdown}</pre>
      </details>
    {/each}
  </fieldset>

  <label>Question <textarea rows="3" maxlength="8192" bind:value={question} disabled={!!request || saving} placeholder="Summarize this note and list action items." ></textarea></label>
  <p class="muted">
    {#if provider === 'local'}Your question and the previewed context go to your local server.
    {:else}Your question and the previewed context go to {destination.label} ({destination.host}).{/if}
  </p>
  <div class="ai-actions">
    <button class="primary" disabled={!canSend} onclick={send}>{request ? 'Waiting for model…' : provider === 'local' ? 'Send to local server' : `Send to ${destination.label}`}</button>
    {#if request}<button class="secondary" onclick={cancel}>Cancel request</button>{/if}
  </div>
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}

  {#if result}
    <fieldset disabled={saving}>
      <legend>Response</legend>
      <pre>{result}</pre>
      {#if scope === 'project-search'}
        <div class="ai-actions">
          {#each sources as source, index (source)}
            {#if source.path}<button class="secondary" onclick={() => openNote(source.path!)}>[{index + 1}] {source.label}</button>{/if}
          {/each}
        </div>
      {/if}
      <div class="ai-actions">
        <button class="secondary" onclick={() => copy(result).catch((err) => { error = describe(err); })}>Copy</button>
        {#if insert}<button class="secondary" onclick={() => { if (!insert?.(result)) error = 'The editor changed. Copy the response or save it as a new note.'; }}>Insert at cursor</button>{/if}
      </div>
      <label>New note title <input bind:value={title} /></label>
      <button class="secondary" disabled={!title.trim()} onclick={saveNote}>Save as new note</button>
    </fieldset>
  {/if}
</div>

<style>
  .ai-panel { max-height: 73vh; overflow: auto; padding: 2px; }
  fieldset { min-width: 0; display: grid; gap: .55rem; border: 1px solid var(--line); border-radius: .45rem; }
  legend { font-weight: 600; }
  label { display: grid; gap: .2rem; min-width: 0; }
  .ai-row { display: grid; gap: .55rem; grid-template-columns: 1fr 1.2fr; }
  .ai-actions { display: flex; flex-wrap: wrap; gap: .45rem; }
  .ai-notes { display: grid; gap: .2rem; max-height: 9rem; overflow: auto; }
  .ai-notes label { display: flex; gap: .35rem; align-items: baseline; overflow-wrap: anywhere; }
  .ai-notes input { width: auto; }
  summary { cursor: pointer; overflow-wrap: anywhere; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; overflow: auto; max-height: 16rem; margin: 0; padding: .5rem; border: 1px solid var(--line); border-radius: .35rem; }
  p { margin: 0; }
</style>
