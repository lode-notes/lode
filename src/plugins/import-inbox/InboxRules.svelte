<script lang="ts">
  import { ocrLanguages } from '../../lib/ocr-settings';
  import { defaultInboxRule, inboxFormats } from './model';
  import type { InboxRule } from './model';
  import type { InboxSession } from './session.svelte';

  let { session }: { session: InboxSession } = $props();
  let editing = $state<InboxRule>();
  let error = $state('');
  const rules = $derived(session.settings.rules);

  function apply(next: InboxRule[], automatic = session.settings.automatic) {
    error = '';
    try { session.setRules(next, automatic); return true; }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); return false; }
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    if (!editing) return;
    const rule = { ...editing, name: editing.name.trim(), prefix: editing.prefix.trim(), destination: editing.destination.trim() };
    const index = rules.findIndex(({ id }) => id === rule.id);
    const next = [...rules];
    if (index >= 0) next[index] = rule;
    else {
      const fallback = next.findIndex((item) => item.match === 'any' && !item.prefix);
      next.splice(fallback >= 0 ? fallback : next.length, 0, rule);
    }
    if (apply(next)) editing = undefined;
  }

  function move(index: number, by: number) {
    const next = [...rules];
    const target = index + by;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    apply(next);
  }
</script>

<section class="rules" aria-label="Conversion rules">
  <div class="rules-tools">
    <label>
      <input type="checkbox" checked={session.settings.automatic}
        onchange={(event) => { if (!apply(rules, event.currentTarget.checked)) event.currentTarget.checked = session.settings.automatic; }} />
      Prepare matching files automatically
    </label>
    <button type="button" class="secondary" disabled={Boolean(editing)} onclick={() => editing = {
      ...defaultInboxRule, id: crypto.randomUUID(), name: '', destination: rules.find((rule) => rule.match === 'any')?.destination ?? '',
    }}>Add rule</button>
  </div>
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if editing}
    <form class="rule-form" onsubmit={save}>
      <div class="rule-fields">
        <label>Rule name <input bind:value={editing.name} required maxlength="90" /></label>
        <label>File type <select bind:value={editing.match}>
          <option value="any">Any supported file</option>
          {#each inboxFormats as format (format.value)}<option value={format.value}>{format.label}</option>{/each}
        </select></label>
        <label>Filename starts with <input bind:value={editing.prefix} maxlength="145" placeholder="Any filename" /></label>
        <label>Destination folder <input bind:value={editing.destination} placeholder="Project root" /></label>
        {#if ['pdf', 'image', 'any'].includes(editing.match)}
          <label>OCR <select bind:value={editing.ocr}>
            <option value="off">Off</option><option value="auto">Scanned pages and images</option><option value="always">All PDF pages and images</option>
          </select></label>
          {#if editing.ocr !== 'off'}
            <label>OCR language <select bind:value={editing.language}>
              {#each Object.entries(ocrLanguages) as [code, language] (code)}<option value={code}>{language}</option>{/each}
            </select></label>
          {/if}
        {/if}
      </div>
      <label class="rule-toggle"><input type="checkbox" bind:checked={editing.linkOriginal} /> Link original file</label>
      <label class="rule-toggle"><input type="checkbox" bind:checked={editing.includeMetadata} /> Save metadata in frontmatter</label>
      <div class="rules-tools">
        <button class="primary" type="submit">Save rule</button>
        <button class="secondary" type="button" onclick={() => { editing = undefined; error = ''; }}>Cancel</button>
      </div>
    </form>
  {/if}
  {#if rules.length}
    <p class="muted precedence">The first match wins.</p>
    <ol>
      {#each rules as rule, index (rule.id)}
        <li>
          <div><strong>{rule.name}</strong><small class="muted">{rule.match === 'any' ? 'Any file' : inboxFormats.find(({ value }) => value === rule.match)?.label} · {rule.destination || 'Project root'}</small></div>
          <button type="button" class="secondary" disabled={Boolean(editing)} onclick={() => { editing = { ...rule }; error = ''; }} aria-label={'Edit rule ' + rule.name}>Edit</button>
          <button type="button" class="icon-button small" disabled={index === 0 || Boolean(editing)} aria-label={'Move ' + rule.name + ' up'} onclick={() => move(index, -1)}>↑</button>
          <button type="button" class="icon-button small" disabled={index === rules.length - 1 || Boolean(editing)} aria-label={'Move ' + rule.name + ' down'} onclick={() => move(index, 1)}>↓</button>
          <button type="button" class="secondary" disabled={Boolean(editing)} aria-label={'Remove rule ' + rule.name}
            onclick={() => apply(rules.filter(({ id }) => id !== rule.id))}>Remove</button>
        </li>
      {/each}
    </ol>
  {:else}<p class="muted">Add a rule to prepare files.</p>{/if}
</section>

<style>
  .rules, .rule-form { display: grid; gap: 7px; padding: 8px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); }
  .rules-tools { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; justify-content: space-between; }
  .rule-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr)); gap: 6px; }
  .rule-fields label, li div { display: grid; gap: 3px; min-width: 0; overflow-wrap: anywhere; }
  .rule-fields input, .rule-fields select { min-width: 0; }
  .rule-toggle { display: flex; gap: 4px; align-items: center; }
  .precedence, p { margin: 0; font-size: .85em; }
  ol { padding: 0; margin: 0; list-style: none; }
  li { display: grid; grid-template-columns: minmax(0, 1fr) repeat(4, auto); gap: 4px; align-items: center; padding: 4px 0; border-top: 1px solid var(--line); }
</style>
