<script lang="ts">
  import { stringify } from 'yaml';
  import { record } from '../lib/bases/model';

  let { label, text = $bindable(), placeholder, choices, read }: {
    label: string; text: string; placeholder: string; choices: string[]; read: (source: string) => unknown;
  } = $props();
  let property = $state('');
  let operator = $state('==');
  let value = $state('');
  let conjunction = $state('and');
  let error = $state('');

  function add() {
    error = '';
    try {
      const separator = property.indexOf('.');
      const access = property.slice(0, separator) + '[' + JSON.stringify(property.slice(separator + 1)) + ']';
      const literal = /^(?:null|true|false|-?\d+(?:\.\d+)?)$/u.test(value.trim()) ? value.trim() : JSON.stringify(value);
      const condition = operator === 'isEmpty' ? access + '.isEmpty()' : operator === 'contains' ? access + '.contains(' + literal + ')' : access + ' ' + operator + ' ' + literal;
      const previous = read(text);
      const group = record(previous)[conjunction];
      if (!previous && conjunction !== 'not') text = condition;
      else {
        const conditions = Array.isArray(group) ? group : previous ? [previous] : [];
        text = stringify({ [conjunction]: [...conditions, condition] }).trimEnd();
      }
    } catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }
</script>

<div class="filter-editor">
  <label>{label} <textarea rows="3" spellcheck="false" {placeholder} bind:value={text}></textarea></label>
  <details>
    <summary>Add a condition</summary>
    <div class="fields">
      <label>Match <select bind:value={conjunction}><option value="and">All</option><option value="or">Any</option><option value="not">None</option></select></label>
      <label>Property <select bind:value={property}>
        <option value="">Choose a property</option>
        {#each choices as column (column)}<option value={column}>{column}</option>{/each}
      </select></label>
      <label>Operator <select bind:value={operator}>
        <option value="==">Equals</option><option value="!=">Does not equal</option>
        <option value=">">Greater than</option><option value="<">Less than</option>
        <option value=">=">At least</option><option value="<=">At most</option>
        <option value="contains">Contains</option><option value="isEmpty">Is empty</option>
      </select></label>
      {#if operator !== 'isEmpty'}<label>Value <input bind:value /></label>{/if}
    </div>
    <button type="button" class="secondary" disabled={!property} onclick={add}>Add condition</button>
    {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  </details>
</div>

<style>
  .filter-editor, label { min-width: 0; display: grid; gap: 3px; }
  label { font-size: .86em; }
  textarea { resize: vertical; }
  .fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(110px, 100%), 1fr)); gap: 6px; margin-block: 6px; }
</style>
