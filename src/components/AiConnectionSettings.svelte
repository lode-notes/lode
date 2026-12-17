<script lang="ts">
  import { invoke } from '@tauri-apps/api/core';
  import { onDestroy } from 'svelte';
  import { aiProvider, aiProviders, aiRequestConnection, customAiUrl, loadAiConnection, ollamaEndpoint, saveAiConnection,
    type AiConnection, type AiProvider } from '../lib/ai-connection';

  let { id, sha256, disabled = false, setup = false, onchange }: {
    id: string;
    sha256: string;
    disabled?: boolean;
    setup?: boolean;
    onchange?: (connection: AiConnection, ready: boolean) => void;
  } = $props();

  let connection = $state(loadAiConnection());
  let key = $state('');
  let hasKey = $state(false);
  let keyBusy = $state(false);
  let showKey = $state(false);
  let checkedSlot = $state<string>();
  let keyError = $state('');
  let error = $state('');
  let status = $state('');
  let request = $state('');
  let progress = $state('');
  let models = $state<string[]>([]);
  let alive = true;
  let keyAttempt = 0;
  let showPull = $state(false);
  let link = $state('');
  const provider = $derived(connection.provider);
  const endpointRequired = $derived(provider === 'local' || provider === 'custom');
  const endpointValid = $derived(provider === 'custom' ? !!customAiUrl(connection.endpoint) :
    provider === 'local' ? !!connection.endpoint.trim() : true);
  const keyRequired = $derived(provider !== 'local' && provider !== 'custom');
  // Keep key checks tied to the endpoint entered by the user.
  const keyEndpoint = $derived(provider === 'custom' ? connection.endpoint.trim() : null);
  const slot = $derived(keyEndpoint === null ? provider : `${provider}:${keyEndpoint}`);
  const canLoadModels = $derived(endpointValid && checkedSlot === slot && !keyBusy && (!keyRequired || hasKey));
  const ready = $derived(!!connection.model.trim() && canLoadModels);
  const describe = (err: unknown) => err instanceof Error ? err.message : String(err);

  $effect(() => {
    const activeSlot = slot;
    // Track the endpoint validity only for custom credentials.
    if (provider !== 'custom' || endpointValid) {
      const timer = setTimeout(() => {
        if (checkedSlot !== activeSlot) void updateKey('status');
      }, 250);
      return () => clearTimeout(timer);
    }
  });

  $effect(() => {
    onchange?.({ provider, model: connection.model, endpoint: connection.endpoint }, ready && !request);
  });

  function remember() {
    if (provider === 'custom' && connection.endpoint.trim() && !endpointValid) return;
    try { saveAiConnection(connection); }
    catch { error = 'Could not save the connection settings in this app profile.'; }
  }

  async function updateKey(action: 'status' | 'save' | 'remove') {
    const attempt = ++keyAttempt;
    const current = slot;
    keyBusy = true;
    keyError = '';
    try {
      const value = await invoke<boolean>('community_ai_key', {
        id, sha256, provider, endpoint: keyEndpoint, action, key: action === 'save' ? key : null,
      });
      if (alive && attempt === keyAttempt && current === slot) {
        hasKey = value;
        checkedSlot = current;
        if (action !== 'status') {
          models = [];
          key = '';
          showKey = false;
        }
      }
    } catch (err) {
      if (alive && attempt === keyAttempt && current === slot) {
        checkedSlot = undefined;
        keyError = describe(err);
      }
    } finally {
      if (alive && attempt === keyAttempt && current === slot) keyBusy = false;
    }
  }

  function chooseProvider(event: Event) {
    keyAttempt++;
    connection = loadAiConnection((event.currentTarget as HTMLSelectElement).value as AiProvider);
    checkedSlot = undefined;
    keyBusy = false;
    hasKey = false;
    models = [];
    showKey = false;
    showPull = false;
    key = '';
    keyError = '';
    error = '';
    status = '';
    remember();
  }

  function editEndpoint(event: Event) {
    const endpoint = (event.currentTarget as HTMLInputElement).value;
    if (endpoint.trim() !== connection.endpoint.trim()) {
      models = [];
      error = '';
      if (provider === 'custom') {
        keyAttempt++;
        checkedSlot = undefined;
        keyBusy = false;
        hasKey = false;
        key = '';
        keyError = '';
      }
    }
    connection.endpoint = endpoint;
    status = '';
  }

  function selectModel(model: string) {
    connection.model = model;
    status = '';
    remember();
  }

  async function run(action: 'models' | 'test' | 'import' | 'pull') {
    status = '';
    error = '';
    if (request || disabled) return;
    if (action === 'models' && !canLoadModels) return;
    if (action === 'test' && !ready) return;
    if ((action === 'import' || action === 'pull') && (!endpointValid || provider !== 'local')) return;
    const current = request = crypto.randomUUID();
    progress = {
      models: 'Loading models…',
      test: 'Testing connection…',
      import: 'Importing model into Ollama…',
      pull: 'Downloading model with Ollama…',
    }[action];
    if (action !== 'models') remember();
    try {
      if (action === 'models') {
        models = [];
        const available = await invoke<string[]>('community_ai_list_models', {
          id, sha256, request: current, provider, endpoint: endpointRequired ? connection.endpoint.trim() : null,
        });
        if (alive && request === current) {
          models = available;
          if (!available.length) status = 'The provider returned no available models.';
          else if (available.length === 1 && !connection.model.trim()) selectModel(available[0]);
        }
      } else if (action === 'test') {
        await invoke<string>('community_ai_ask', { id, sha256, request: current, ask: {
          ...aiRequestConnection(connection), question: 'Reply with OK.', sources: [],
        } });
        if (alive && request === current) status = 'Connection works.';
      } else {
        const model = await invoke<string | null>('community_ai_model', {
          id, sha256, request: current, endpoint: connection.endpoint,
          action: action === 'import' ? { kind: 'import' } : { kind: 'pull', link: link.trim() },
        });
        if (alive && request === current && model) {
          models = [];
          selectModel(model);
          showPull = false;
          link = '';
          status = 'Model is ready in Ollama.';
        }
      }
    } catch (err) {
      if (alive && request === current) error = describe(err);
    } finally {
      if (alive && request === current) request = '';
    }
  }

  function cancel() {
    if (!request) return;
    const current = request;
    void invoke('community_ai_cancel', { request: current }).catch((err) => {
      if (alive && request === current) error = describe(err);
    });
  }

  onDestroy(() => { alive = false; cancel(); });
</script>

<fieldset class="connection" disabled={disabled || !!request}>
  <legend>Model connection</legend>
  <label>Provider
    <select value={provider} onchange={chooseProvider}>
      {#each aiProviders as item (item.id)}<option value={item.id}>{item.label}</option>{/each}
    </select>
  </label>
  {#if endpointRequired}
    <label>{provider === 'local' ? 'Server URL' : 'API URL'}
      <input value={connection.endpoint} oninput={editEndpoint} onchange={remember} type="url" spellcheck="false"
        maxlength={provider === 'local' ? 300 : 1024} placeholder={provider === 'local' ? ollamaEndpoint : 'https://openrouter.ai/api/v1'} />
    </label>
    {#if provider === 'custom'}
      <p class="muted">Enter the HTTPS base URL or full Chat Completions URL for an OpenAI-compatible API.</p>
    {/if}
  {/if}
  <label>{provider === 'hugging-face' ? 'Model ID or Hugging Face link' : 'Model ID'}
    <input bind:value={connection.model} maxlength="200" spellcheck="false" onchange={remember}
      placeholder={provider === 'hugging-face' ? 'https://huggingface.co/owner/model' : aiProvider(provider).model || 'Exact model ID'} />
  </label>
  <div class="actions">
    <button class="secondary" type="button" disabled={!canLoadModels} onclick={() => run('models')}>
      {models.length ? 'Refresh models' : 'Load models'}
    </button>
  </div>
  {#if models.length}
    <label>Available models
      <select value={models.includes(connection.model) ? connection.model : ''}
        onchange={(event) => selectModel(event.currentTarget.value)}>
        <option value="" disabled>Choose a model</option>
        {#each models as model (model)}<option value={model}>{model}</option>{/each}
      </select>
    </label>
  {/if}
  {#if provider === 'hugging-face'}
    <p class="muted">Choose a Hub model with chat inference available and use a token with Inference Providers access.</p>
  {:else if provider === 'local'}
    <p class="muted">Start Ollama, LM Studio, or another local OpenAI-compatible server.</p>
  {/if}

  {#if (keyRequired && !hasKey) || showKey}
    <label>{hasKey ? 'Replacement API key or token' : 'API key or token'}
      <input type="password" bind:value={key} maxlength="2048" autocomplete="off" spellcheck="false" disabled={!endpointValid} />
    </label>
    <p class="muted">Windows uses Credential Manager. On macOS and Linux, keys last for the app session.</p>
    <div class="actions">
      <button class="secondary" type="button" disabled={keyBusy || !endpointValid || !key.trim()} onclick={() => updateKey('save')}>Save key</button>
      {#if hasKey}<button class="secondary" type="button" disabled={keyBusy} onclick={() => updateKey('remove')}>Remove key</button>{/if}
    </div>
  {:else}
    <div class="actions">
      <button class="secondary" type="button" disabled={!endpointValid || keyBusy} onclick={() => { showKey = true; key = ''; }}>
        {hasKey ? 'Manage saved key' : 'Add optional token'}
      </button>
    </div>
  {/if}
  {#if keyError}<p class="modal-error" role="alert">{keyError}</p>{/if}

  {#if setup && provider === 'local'}
    <div class="actions">
      <button class="secondary" type="button" disabled={!endpointValid} onclick={() => run('import')}>Import GGUF file…</button>
      <button class="secondary" type="button" disabled={!endpointValid} onclick={() => { showPull = !showPull; }}>Use a Hugging Face link</button>
    </div>
    {#if showPull}
      <label>Hugging Face GGUF repository URL
        <input type="url" bind:value={link} maxlength="200" placeholder="https://huggingface.co/owner/model-GGUF" />
      </label>
      <button class="secondary" type="button" disabled={!link.trim() || !endpointValid} onclick={() => run('pull')}>Download with Ollama</button>
    {/if}
    <p class="muted">Ollama must be running to import a single-file GGUF or download a Hugging Face GGUF model.</p>
  {/if}
  {#if setup}
    <div class="actions">
      <button class="primary" type="button" disabled={!ready} onclick={() => run('test')}>Test connection</button>
    </div>
    <p class="muted">The test sends a short prompt without project notes.</p>
  {/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if status}<p role="status">{status}</p>{/if}
</fieldset>
{#if request}
  <div class="actions"><p role="status">{progress}</p><button class="secondary" type="button" onclick={cancel}>Cancel</button></div>
{/if}

<style>
  .connection { display: grid; min-width: 0; gap: .55rem; border: 1px solid var(--line); border-radius: .45rem; }
  legend { font-weight: 600; }
  label { display: grid; gap: .2rem; min-width: 0; }
  input, select { min-width: 0; width: 100%; }
  .actions { display: flex; flex-wrap: wrap; align-items: center; gap: .45rem; }
  p { margin: 0; }
</style>
