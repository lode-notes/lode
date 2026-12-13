<script lang="ts">
  import { onMount } from 'svelte';
  import { confirm } from '@tauri-apps/plugin-dialog';
  import Plus from '@lucide/svelte/icons/plus';
  import Link2 from '@lucide/svelte/icons/link-2';
  import Save from '@lucide/svelte/icons/save';
  import { fileName } from '../../lib/paths';
  import type { DesktopVault } from '../../lib/vault';
  import { message, type Workspace } from '../../lib/workspace.svelte';
  import { canvasByteLimit, canvasScene, canvasSides, readCanvasDocument } from './scene';
  import type { CanvasDocument, CanvasItem, CanvasNode, Rect } from './scene';
  import { addCanvasEdge, addCanvasNode, canvasEmbedLink, canvasPosition, canvasSize, moveCanvasNodes,
    removeCanvasItem, serializeCanvas, updateCanvasItem } from './canvas-document';
  import SpatialView from './SpatialView.svelte';

  let { model, vault, path, initialNote, dirty = $bindable(false), oncopy }: {
    model: Workspace; vault: DesktopVault; path: string; initialNote?: string; dirty?: boolean; oncopy: (text: string) => void;
  } = $props();
  const inspectorId = $props.id();

  type Selection = { kind: 'node' | 'edge'; id: string };
  type Drag = { pointer: number; mode: 'move' | 'resize'; node: CanvasNode; scale: number; x: number; y: number; dx: number; dy: number };
  const nodeTypes = [['text', 'Text card'], ['file', 'File card'], ['link', 'Link card'], ['group', 'Group']] as const;
  const colors = ['', '1', '2', '3', '4', '5', '6'];
  const colorNames = ['Default', 'Red', 'Orange', 'Yellow', 'Green', 'Cyan', 'Purple'];
  const geometry = [['x', 'X'], ['y', 'Y'], ['width', 'Width'], ['height', 'Height']] as const;
  const raw = (item: CanvasItem | undefined, field: string) => typeof item?.[field] === 'string' ? item[field] as string : '';

  let source = '';
  let draft = $state.raw<CanvasDocument>();
  let saved = $state.raw<CanvasDocument>();
  let past = $state.raw<CanvasDocument[]>([]);
  let future = $state.raw<CanvasDocument[]>([]);
  let selection = $state.raw<Selection>();
  let connectFrom = $state<string>();
  let focusNode = $state.raw<{ id: string }>();
  let drag = $state.raw<Drag>();
  let spatial = $state<ReturnType<typeof SpatialView>>();
  let loading = $state(true);
  let saving = $state(false);
  let error = $state('');
  let status = $state('');
  let controller: AbortController | undefined;
  let insertedInitialNote = false;
  const locked = $derived(loading || saving || model.busy);
  const scene = $derived(draft && canvasScene(draft));
  const previewDocument = $derived(drag && hasDragged(drag) && draft ? moved(draft, drag) : draft);
  const preview = $derived(previewDocument === draft ? scene : previewDocument && canvasScene(previewDocument));
  const cards = $derived(new Map(preview?.nodes.map((node) => [node.id, node])));
  const selectedNode = $derived(selection?.kind === 'node' ? cards.get(selection.id) : undefined);
  const selectedEdge = $derived(selection?.kind === 'edge' ? scene?.edges.find(({ id }) => id === selection?.id) : undefined);
  const nodeItem = $derived(selectedNode && scene?.nodeItems.get(selectedNode.id));
  const edgeItem = $derived(selectedEdge && scene?.edgeItems.get(selectedEdge.id));
  const files = $derived(model.entries.filter((entry) => entry.kind !== 'folder' && entry.path !== path).map((entry) => entry.path).sort());

  onMount(() => {
    void load();
    return () => controller?.abort();
  });

  $effect(() => { dirty = !!draft && draft !== saved; });

  async function load() {
    controller?.abort();
    const signal = (controller = new AbortController()).signal;
    loading = true;
    error = status = '';
    try {
      const text = await vault.readCanvas(path, canvasByteLimit, signal);
      if (signal.aborted) return;
      const data = readCanvasDocument(text);
      source = text;
      saved = draft = data;
      past = future = [];
      selection = connectFrom = undefined;
      if (initialNote && !insertedInitialNote) {
        if (!files.includes(initialNote)) throw new Error('The note is no longer available in this project.');
        create('file', initialNote);
        insertedInitialNote = true;
      }
    } catch (failure) { if (!signal.aborted) error = message(failure); }
    finally { if (!signal.aborted) loading = false; }
  }

  async function reload() {
    if (locked) return;
    if (dirty && !await confirm('Discard your unsaved canvas edits and reload the file?', { title: 'Reload canvas', kind: 'warning' })) return;
    await load();
  }

  async function save() {
    if (locked || !draft || draft === saved) return;
    saving = true;
    error = status = '';
    const data = draft;
    try {
      const text = serializeCanvas(data, source);
      await model.saveCanvas(vault, path, source, text);
      source = text;
      saved = data;
      status = 'Canvas saved';
    } catch (failure) { error = message(failure); }
    finally { saving = false; }
  }

  function change(next: CanvasDocument) {
    if (!draft || next === draft) return;
    past = [...past.slice(-39), draft];
    future = [];
    draft = next;
    status = '';
  }

  function undo(redo = false) {
    if (!draft || locked) return;
    const next = (redo ? future : past).at(-1);
    if (!next) return;
    if (redo) { past = [...past, draft]; future = future.slice(0, -1); }
    else { future = [...future, draft]; past = past.slice(0, -1); }
    draft = next;
    connectFrom = undefined;
    status = '';
  }

  function selectNode(id: string) {
    if (connectFrom && connectFrom !== id && draft) {
      try {
        const added = addCanvasEdge(draft, connectFrom, id);
        change(added.data);
        selection = { kind: 'edge', id: added.id };
        connectFrom = undefined;
      } catch (failure) { error = message(failure); }
    } else selection = { kind: 'node', id };
  }

  function create(type: CanvasNode['type'], file = files[0]) {
    if (!draft || type === 'file' && !file) return;
    const center = spatial?.center() ?? { x: 0, y: 0 };
    const inside = selectedNode?.type === 'group' && type !== 'group';
    const x = inside ? selectedNode.x + 24 : selectedNode ? selectedNode.x + selectedNode.width + 34 : center.x - (type === 'group' ? 260 : 125);
    const y = inside ? selectedNode.y + 50 : selectedNode?.y ?? center.y - (type === 'group' ? 160 : 75);
    try {
      const added = addCanvasNode(draft, type, x, y, file);
      change(added.data);
      selection = { kind: 'node', id: added.id };
      focusNode = { id: added.id };
      connectFrom = undefined;
    } catch (failure) { error = message(failure); }
  }

  function patch(key: 'nodes' | 'edges', item: CanvasItem | undefined, fields: CanvasItem) {
    if (draft && item) change(updateCanvasItem(draft, key, item, fields));
  }

  function setGeometry(field: keyof Rect, value: number) {
    if (!draft || !scene || !selectedNode || !Number.isFinite(value)) return;
    if (field === 'x' || field === 'y') {
      change(moveCanvasNodes(draft, selectedNode, scene, field === 'x' ? value : selectedNode.x, field === 'y' ? value : selectedNode.y));
    } else patch('nodes', nodeItem, { [field]: canvasSize(value) });
  }

  function remove() {
    if (!draft || !selection) return;
    change(removeCanvasItem(draft, selection.kind === 'node' ? 'nodes' : 'edges', selection.id));
    selection = connectFrom = undefined;
  }

  function begin(event: PointerEvent & { currentTarget: HTMLButtonElement }, node: CanvasNode, scale: number, mode: Drag['mode']) {
    if (event.button !== 0 || locked || drag || connectFrom) return;
    selection = { kind: 'node', id: node.id };
    event.currentTarget.setPointerCapture(event.pointerId);
    drag = { pointer: event.pointerId, node, scale, mode, x: event.clientX, y: event.clientY, dx: 0, dy: 0 };
  }

  function track(event: PointerEvent) {
    if (drag?.pointer === event.pointerId) drag = { ...drag, dx: event.clientX - drag.x, dy: event.clientY - drag.y };
  }

  function hasDragged(motion: Drag) { return Math.hypot(motion.dx, motion.dy) >= 3; }

  function moved(data: CanvasDocument, motion: Drag) {
    if (!scene) return data;
    const { node, mode, scale, dx, dy } = motion;
    if (mode === 'move') return moveCanvasNodes(data, node, scene, node.x + dx / scale, node.y + dy / scale);
    const item = scene.nodeItems.get(node.id);
    return item ? updateCanvasItem(data, 'nodes', item, { width: canvasSize(node.width + dx / scale), height: canvasSize(node.height + dy / scale) }) : data;
  }

  function finish(event: PointerEvent) {
    if (drag?.pointer !== event.pointerId) return;
    if (event.type === 'pointerup') {
      const motion = { ...drag, dx: event.clientX - drag.x, dy: event.clientY - drag.y };
      if (draft && hasDragged(motion)) change(moved(draft, motion));
    }
    drag = undefined;
  }

  function title(node: CanvasNode) {
    if (node.type === 'group') return node.text || 'Group';
    if (node.type === 'file') return fileName(node.text) || 'File card';
    if (node.type === 'link') return node.text || 'Link card';
    return node.text.split('\n', 1)[0].replace(/^#+\s+/, '').trim() || 'Text card';
  }

  function shortcut(event: KeyboardEvent) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 's') { event.preventDefault(); void save(); }
    else if ((key === 'z' || key === 'y') && !(event.target instanceof Element && event.target.closest('input, textarea, select'))) {
      event.preventDefault();
      undo(key === 'y' || event.shiftKey);
    }
  }
</script>

<svelte:window onkeydown={shortcut} />

<div class="canvas-editor">
  <div class="toolbar">
    <div class="actions">
      {#each nodeTypes as [type, label]}
        <button type="button" class="secondary" disabled={locked || !draft || type === 'file' && !files.length} onclick={() => create(type)}><Plus size={14} />{label}</button>
      {/each}
      <button type="button" class="secondary" aria-pressed={!!connectFrom} disabled={locked || (!selectedNode && !connectFrom) || (scene?.nodes.length ?? 0) < 2}
        onclick={() => connectFrom = connectFrom ? undefined : selectedNode?.id}><Link2 size={14} />{connectFrom ? 'Cancel connector' : 'Connect card'}</button>
    </div>
    <div class="actions">
      <button type="button" class="secondary" disabled={locked || !past.length} onclick={() => undo()}>Undo</button>
      <button type="button" class="secondary" disabled={locked || !future.length} onclick={() => undo(true)}>Redo</button>
      <button type="button" class="secondary" disabled={locked} onclick={reload}>Reload</button>
      <button type="button" class="primary" disabled={locked || !dirty} onclick={save}><Save size={15} /> Save canvas</button>
    </div>
  </div>
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if connectFrom}<p class="muted" role="status">Select the destination card.</p>
  {:else if loading || saving || status || dirty}<p class="muted" role="status">{loading ? 'Opening canvas…' : saving ? 'Saving canvas…' : status || 'Unsaved changes'}</p>{/if}
  {#if preview && scene}
    {#if scene.skipped}<p class="muted">{scene.skipped} hidden (invalid or unsupported).</p>{/if}
    <div class="editor-grid">
      <SpatialView label={`${fileName(path)} editor`} nodes={preview.nodes} edges={preview.edges} fitOnChange={false} {focusNode} bind:this={spatial}
        connector={{ selected: selectedEdge?.id, onselect: (id) => { selection = { kind: 'edge', id }; } }}>
        {#snippet card(id, scale)}
          {@const node = cards.get(id)}
          {#if node}
            <div class="edit-card" class:group={node.type === 'group'} class:selected={selectedNode?.id === id} class:source={connectFrom === id}
              style:--card-color={node.color ?? 'var(--line)'}>
              <button type="button" class="card-handle" aria-pressed={selectedNode?.id === id} title="Select or drag card"
                onclick={() => selectNode(id)} onpointerdown={(event) => begin(event, node, scale, 'move')} onpointermove={track}
                onpointerup={finish} onpointercancel={finish} onlostpointercapture={finish}>{title(node)}</button>
              {#if node.type !== 'group' && node.text}<p>{node.text}</p>{/if}
              {#if selectedNode?.id === id && !connectFrom}
                <button type="button" class="resize" aria-label={`Resize ${title(node)}`}
                  onpointerdown={(event) => begin(event, node, scale, 'resize')} onpointermove={track}
                  onpointerup={finish} onpointercancel={finish} onlostpointercapture={finish}>◢</button>
              {/if}
            </div>
          {/if}
        {/snippet}
      </SpatialView>
      <aside class="inspector" aria-label="Canvas properties">
        <div class="field">
          <label for={`${inspectorId}-card`}>Card</label>
          <select id={`${inspectorId}-card`} value={selectedNode?.id ?? ''} onchange={(event) => event.currentTarget.value ? selectNode(event.currentTarget.value) : selection = undefined}>
            <option value="">Select a card</option>
            {#each scene.nodes as node (node.id)}<option value={node.id}>{title(node)}</option>{/each}
          </select>
        </div>
        {#if scene.edges.length}
          <div class="field">
            <label for={`${inspectorId}-connector`}>Connector</label>
            <select id={`${inspectorId}-connector`} value={selectedEdge?.id ?? ''} onchange={(event) => selection = event.currentTarget.value ? { kind: 'edge', id: event.currentTarget.value } : undefined}>
              <option value="">Select a connector</option>
              {#each scene.edges as edge (edge.id)}
                <option value={edge.id}>{edge.label || `${title(cards.get(edge.from)!)} → ${title(cards.get(edge.to)!)}`}</option>
              {/each}
            </select>
          </div>
        {/if}
        {#if selectedNode && nodeItem}
          {#key selectedNode.id}
            <fieldset disabled={locked}>
              {#if selectedNode.type === 'text'}
                <label>Markdown<textarea rows="6" value={raw(nodeItem, 'text')} oninput={(event) => patch('nodes', nodeItem, { text: event.currentTarget.value })}></textarea></label>
              {:else if selectedNode.type === 'group'}
                <label>Group label<input value={raw(nodeItem, 'label')} oninput={(event) => patch('nodes', nodeItem, { label: event.currentTarget.value })} /></label>
              {:else if selectedNode.type === 'link'}
                <label>URL<input type="url" value={raw(nodeItem, 'url')} oninput={(event) => patch('nodes', nodeItem, { url: event.currentTarget.value })} /></label>
              {:else}
                <label>Project file
                  <select value={raw(nodeItem, 'file')} onchange={(event) => patch('nodes', nodeItem, { file: event.currentTarget.value, subpath: undefined })}>
                    {#if !files.includes(raw(nodeItem, 'file'))}<option value={raw(nodeItem, 'file')}>{raw(nodeItem, 'file') || 'Select a file'}</option>{/if}
                    {#each files as file (file)}<option value={file}>{file}</option>{/each}
                  </select>
                </label>
                <label>Heading or block<input placeholder="#Heading" value={raw(nodeItem, 'subpath')} onchange={(event) => {
                  const fragment = event.currentTarget.value.trim().replace(/^#/, '');
                  patch('nodes', nodeItem, { subpath: fragment ? '#' + fragment : undefined });
                }} /></label>
              {/if}
              <div class="geometry">
                {#each geometry as [field, label]}
                  <label>{label}<input type="number" step="1" min={field === 'width' || field === 'height' ? 1 : undefined}
                    value={selectedNode[field]} onchange={(event) => setGeometry(field, event.currentTarget.valueAsNumber)} /></label>
                {/each}
              </div>
              {@render colorPicker('nodes', nodeItem)}
              <button type="button" class="secondary" onclick={remove}>{selectedNode.type === 'group' ? 'Remove group' : 'Remove card'}</button>
            </fieldset>
          {/key}
        {:else if selectedEdge && edgeItem}
          {#key selectedEdge.id}
            <fieldset disabled={locked}>
              <label>Connector label<input value={raw(edgeItem, 'label')} oninput={(event) => patch('edges', edgeItem, { label: event.currentTarget.value })} /></label>
              {#each [['from', 'Start'], ['to', 'End']] as [end, label]}
                <div class="geometry ports">
                  <label>{label} card
                    <select value={raw(edgeItem, end + 'Node')} onchange={(event) => patch('edges', edgeItem, { [end + 'Node']: event.currentTarget.value })}>
                      {#each scene.nodes as node (node.id)}<option value={node.id}>{title(node)}</option>{/each}
                    </select>
                  </label>
                  <label>{label} side
                    <select value={raw(edgeItem, end + 'Side')} onchange={(event) => patch('edges', edgeItem, { [end + 'Side']: event.currentTarget.value || undefined })}>
                      <option value="">Automatic</option>
                      {#each canvasSides as side}<option value={side}>{side}</option>{/each}
                    </select>
                  </label>
                  <label class="check"><input type="checkbox" checked={end === 'from' ? selectedEdge.fromArrow : selectedEdge.toArrow}
                    onchange={(event) => patch('edges', edgeItem, { [end + 'End']: event.currentTarget.checked ? 'arrow' : 'none' })} /> Arrow at {label.toLowerCase()}</label>
                </div>
              {/each}
              {@render colorPicker('edges', edgeItem)}
              <button type="button" class="secondary" onclick={remove}>Remove connector</button>
            </fieldset>
          {/key}
        {:else}
          <p class="muted">{scene.nodes.length ? 'Select a card or connector to edit it.' : 'Add a card or group.'}</p>
        {/if}
      </aside>
    </div>
    <div class="actions">
      <button type="button" class="secondary" onclick={() => oncopy(canvasEmbedLink(path))}>Copy embed link</button>
      {#if error && dirty}
        <button type="button" class="secondary" onclick={() => { if (draft) oncopy(JSON.stringify(draft, null, 2)); }}>Copy unsaved JSON</button>
      {/if}
    </div>
  {/if}
</div>

{#snippet colorPicker(kind: 'nodes' | 'edges', item: CanvasItem)}
  {@const color = raw(item, 'color')}
  <label>Color
    <select value={color} onchange={(event) => patch(kind, item, { color: event.currentTarget.value || undefined })}>
      {#each colors as value, index}<option {value}>{colorNames[index]}</option>{/each}
      {#if color && !colors.includes(color)}<option value={color}>{color}</option>{/if}
    </select>
  </label>
{/snippet}

<style>
  .canvas-editor { display: grid; gap: 10px; padding: 12px 16px 4px; }
  .toolbar, .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .toolbar { justify-content: space-between; }
  .toolbar :is(.primary, .secondary) { min-height: 31px; }
  .toolbar button[aria-pressed='true'] { border-color: var(--accent); background: var(--highlight); }
  .canvas-editor p { margin: 0; }
  .editor-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(210px, 265px); height: min(61vh, 690px); gap: 12px; }
  .inspector { display: flex; flex-direction: column; gap: 9px; overflow: auto; min-width: 0; padding: 9px; border: 1px solid var(--line); border-radius: 8px; }
  fieldset { display: grid; gap: 8px; min-width: 0; margin: 0; padding: 0; border: 0; }
  label, .field { display: grid; gap: 4px; min-width: 0; font-size: .85rem; }
  :is(input:not([type='checkbox']), textarea, select) { width: 100%; min-width: 0; padding: 4px 6px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); background: var(--field); color: var(--text); }
  textarea { resize: vertical; }
  .geometry { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
  .ports { grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); }
  .check { display: flex; align-items: center; gap: 5px; grid-column: span 2; }
  .edit-card { position: relative; z-index: 2; display: grid; align-content: start; width: 100%; height: 100%; overflow: hidden;
    border: 2px solid var(--card-color); border-radius: 8px; background: var(--surface); color: var(--text); }
  .edit-card.group { z-index: 0; background: color-mix(in srgb, var(--card-color) 16%, transparent); }
  .edit-card.selected, .edit-card.source { border-color: var(--accent); }
  .edit-card.source { border-style: dashed; }
  .card-handle { width: 100%; padding: 6px 8px; overflow: hidden; text-align: left; text-overflow: ellipsis; white-space: nowrap; font-weight: 600;
    cursor: move; background: color-mix(in srgb, var(--card-color) 30%, var(--surface)); }
  .edit-card p { padding: 8px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .resize { position: absolute; right: 0; bottom: 0; color: var(--accent); cursor: nwse-resize; padding: 2px 4px; }
  @media (max-width: 670px) {
    .editor-grid { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(240px, 1fr) minmax(0, auto); height: auto; }
    .inspector { max-height: 255px; }
  }
</style>
