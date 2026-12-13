<script lang="ts">
  import { untrack } from 'svelte';
  import type { Snippet } from 'svelte';
  import { boundsFor, edgeGeometry, fitView } from './scene';
  import type { SceneEdge, SceneNode } from './scene';
  import { drawGraph, graphSegments, intersectsGraphArea, visibleGraphArea } from './graph-drawing';
  import { createGraphRenderer } from './graph-webgl';

  let { label, nodes, edges, card, graph, focusNode, fitOnChange = true, wheelZoom = true, connector, hardwareAcceleration = false }: {
    label: string; nodes: readonly SceneNode[]; edges: readonly SceneEdge[]; card: Snippet<[string, number]>;
    graph?: { colors: ReadonlyMap<string, string>; selected?: string; onselect: (id: string) => void };
    focusNode?: { id: string };
    fitOnChange?: boolean;
    wheelZoom?: boolean;
    connector?: { selected?: string; onselect: (id: string) => void };
    hardwareAcceleration?: boolean;
  } = $props();

  const arrow = $props.id();
  let frame = $state<HTMLDivElement>();
  let canvas = $state<HTMLCanvasElement>();
  let graphRenderer = $state.raw<ReturnType<typeof createGraphRenderer>>();
  let gpuUnavailable = $state(false);
  let width = $state(0);
  let height = $state(0);
  let camera = $state.raw({ x: 0, y: 0, scale: 1 });
  let drag = $state.raw<{ id: number; x: number; y: number; moved: boolean }>();
  let lastFocus: typeof focusNode;
  const bounds = $derived(boundsFor(nodes));
  const graphMode = $derived(Boolean(graph));
  const links = $derived.by(() => {
    if (graphMode) return [];
    const byId = new Map(nodes.map((node) => [node.id, node]));
    return edges.flatMap((edge) => {
      const from = byId.get(edge.from), to = byId.get(edge.to);
      return from && to ? [{ ...edge, ...edgeGeometry(edge, from, to) }] : [];
    });
  });
  const segments = $derived(graphMode ? graphSegments(nodes, edges) : []);
  const noMarks: readonly SceneNode[] = [];
  const inFrame = $derived.by(() => {
    if (!graphMode) return nodes;
    const visible = visibleGraphArea(camera, width, height);
    return nodes.filter((node) => intersectsGraphArea(node, visible));
  });
  const showGraphCards = $derived(!graphMode || camera.scale >= .42 && inFrame.length <= 360);

  function fit() { camera = fitView(bounds, width, height); }
  $effect(() => {
    if (fitOnChange) fit();
    else if (width && height) untrack(fit);
  });

  export function center() {
    return { x: (width / 2 - camera.x) / camera.scale, y: (height / 2 - camera.y) / camera.scale };
  }

  $effect(() => {
    const request = focusNode;
    if (!request || lastFocus === request || !width || !height) return;
    const node = nodes.find(({ id }) => id === request.id);
    if (!node) return;
    const scale = Math.max(.9, untrack(() => camera.scale));
    lastFocus = request;
    camera = { x: width / 2 - (node.x + node.width / 2) * scale,
      y: height / 2 - (node.y + node.height / 2) * scale, scale };
  });

  $effect(() => {
    if (!hardwareAcceleration) gpuUnavailable = false;
  });

  function mountGraphRenderer(surface: HTMLCanvasElement) {
    try {
      const renderer = createGraphRenderer(surface);
      if (renderer) {
        const lost = () => { gpuUnavailable = true; };
        graphRenderer = renderer;
        surface.addEventListener('webglcontextlost', lost);
        return { destroy() {
          surface.removeEventListener('webglcontextlost', lost);
          graphRenderer = undefined;
          renderer.destroy();
        } };
      }
    } catch {
      // Some webviews reject context creation instead of returning null.
    }
    gpuUnavailable = true;
  }

  $effect(() => {
    const surface = canvas;
    const renderer = hardwareAcceleration && !gpuUnavailable ? graphRenderer : undefined;
    const options = graph;
    if ((!surface && !renderer) || !options) return;
    const view = camera, w = width, h = height, lines = segments;
    const marks = showGraphCards ? noMarks : renderer ? nodes : inFrame;
    const { colors, selected } = options;
    const paint = requestAnimationFrame(() => {
      if (renderer) renderer.draw(view, w, h, lines, marks, colors, selected);
      else if (surface) drawGraph(surface, view, w, h, lines, marks, colors, selected);
    });
    return () => cancelAnimationFrame(paint);
  });

  function zoom(factor: number, x = width / 2, y = height / 2) {
    const min = Math.min(.1, fitView(bounds, width, height).scale);
    const scale = Math.max(min, Math.min(3, camera.scale * factor));
    const ratio = scale / camera.scale;
    camera = { x: x - (x - camera.x) * ratio, y: y - (y - camera.y) * ratio, scale };
  }

  $effect(() => {
    const surface = frame;
    if (!surface || !wheelZoom) return;
    function wheel(event: WheelEvent) {
      if (!surface) return;
      event.preventDefault();
      const rect = surface.getBoundingClientRect();
      const delta = event.deltaY * (event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? rect.height : 1);
      zoom(Math.exp(-Math.max(-240, Math.min(240, delta)) / 360), event.clientX - rect.left, event.clientY - rect.top);
    }
    surface.addEventListener('wheel', wheel, { passive: false });
    return () => surface.removeEventListener('wheel', wheel);
  });

  function begin(event: PointerEvent) {
    if (event.button !== 0 || drag) return;
    if (event.target instanceof Element) {
      const edge = event.target.getAttribute('data-connector');
      if (edge !== null) { connector?.onselect(edge); return; }
      if (event.target.closest('button, a')) return;
    }
    frame?.focus({ preventScroll: true });
    frame?.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  }

  function pan(event: PointerEvent) {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (graph && !drag.moved && Math.hypot(dx, dy) < 4) return;
    camera = { ...camera, x: camera.x + dx, y: camera.y + dy };
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: true };
  }

  function end(event: PointerEvent) {
    if (drag?.id !== event.pointerId) return;
    const click = !drag.moved && event.type === 'pointerup' && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 4;
    drag = undefined;
    if (!click || !graph || showGraphCards || !frame) return;
    const rect = frame.getBoundingClientRect();
    const x = (event.clientX - rect.left - frame.clientLeft - camera.x) / camera.scale;
    const y = (event.clientY - rect.top - frame.clientTop - camera.y) / camera.scale;
    const node = inFrame.find((node) => x >= node.x && x <= node.x + node.width && y >= node.y && y <= node.y + node.height);
    if (node) graph.onselect(node.id);
  }

  function keys(event: KeyboardEvent) {
    if (event.target !== frame || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === '+' || event.key === '=') zoom(1.25);
    else if (event.key === '-') zoom(.8);
    else if (event.key === '0') fit();
    else if (event.key.startsWith('Arrow')) {
      camera = { ...camera, x: camera.x + (event.key === 'ArrowLeft' ? 80 : event.key === 'ArrowRight' ? -80 : 0),
        y: camera.y + (event.key === 'ArrowUp' ? 80 : event.key === 'ArrowDown' ? -80 : 0) };
    } else return;
    event.preventDefault();
  }
</script>

<div class="spatial">
  <div class="tools" aria-label="View controls">
    <button class="secondary" aria-label="Zoom out" onclick={() => zoom(.8)}>−</button>
    <span>{Number((camera.scale * 100).toPrecision(3))}%</span>
    <button class="secondary" aria-label="Zoom in" onclick={() => zoom(1.25)}>+</button>
    <button class="secondary" onclick={fit}>Fit</button>
    <span class="muted">{wheelZoom ? 'Drag to pan · Scroll to zoom' : 'Drag to pan'}</span>
    {#if graph}<span class="muted">{hardwareAcceleration && !gpuUnavailable && graphRenderer ? 'WebGL' : 'Canvas 2D'}</span>{/if}
  </div>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (The canvas region has keyboard pan and zoom and contains interactive cards.) -->
  <div class="frame" class:dragging={!!drag} role="region" aria-label={`${label}. Arrow keys pan; plus and minus zoom; zero fits.`}
    tabindex="0" bind:this={frame} bind:clientWidth={width} bind:clientHeight={height}
    onpointerdown={begin} onpointermove={pan} onpointerup={end} onlostpointercapture={end} onkeydown={keys}>
    {#if graph}
      {#if hardwareAcceleration && !gpuUnavailable}
        <canvas class="graph-drawing" data-graph-renderer="webgl" use:mountGraphRenderer aria-hidden="true"></canvas>
      {/if}
      {#if !hardwareAcceleration || gpuUnavailable || !graphRenderer}
        <canvas class="graph-drawing" data-graph-renderer="canvas" bind:this={canvas} aria-hidden="true"></canvas>
      {/if}
    {/if}
    <div class="scene" class:canvas-compositing={!graph && wheelZoom}
      style:--camera-x={`${camera.x}px`} style:--camera-y={`${camera.y}px`} style:--camera-scale={camera.scale}>
      {#if !graph}
      <svg class="connections" aria-hidden="true" width="1" height="1">
        <defs>
          <marker id={arrow} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto-start-reverse">
            <path d="M 0 0 L 6 3 L 0 6 z" fill="var(--muted)" />
          </marker>
        </defs>
        {#each links as edge (edge.id)}
          {#if connector}
            <path data-connector={edge.id} class="connector-hit" d={edge.path} stroke="transparent" stroke-width="14" fill="none" />
          {/if}
          <path d={edge.path} stroke={connector?.selected === edge.id ? 'var(--accent)' : edge.color ?? 'var(--muted)'}
            stroke-width={connector?.selected === edge.id ? 4 : 2} fill="none"
            marker-start={edge.fromArrow ? `url(#${arrow})` : undefined} marker-end={edge.toArrow ? `url(#${arrow})` : undefined} />
          {#if edge.label}<text x={edge.x} y={edge.y} text-anchor="middle" dominant-baseline="central">{edge.label}</text>{/if}
        {/each}
      </svg>
      {/if}
      {#each showGraphCards ? inFrame : [] as node (node.id)}
        <div class="card-position" style:left={`${node.x}px`} style:top={`${node.y}px`} style:width={`${node.width}px`} style:height={`${node.height}px`}>
          {@render card(node.id, camera.scale)}
        </div>
      {/each}
    </div>
  </div>
</div>

<style>
  .spatial { min-height: 0; flex: 1; display: flex; flex-direction: column; gap: 7px; }
  .tools { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: .85rem; }
  .tools button { min-height: 28px; }
  .frame { min-height: 120px; flex: 1; position: relative; overflow: hidden; border: 1px solid var(--line); border-radius: 8px;
    background: radial-gradient(circle, var(--line) 1px, transparent 1px) 0 0 / 20px 20px var(--paper);
    cursor: grab; touch-action: none; user-select: none; }
  .dragging { cursor: grabbing; }
  .scene { position: absolute; inset: 0; transform-origin: 0 0; transform: translate(var(--camera-x), var(--camera-y)) scale(var(--camera-scale)); }
  :global(:root[data-canvas-acceleration]) .canvas-compositing {
    transform: translate3d(var(--camera-x), var(--camera-y), 0) scale(var(--camera-scale));
    will-change: transform;
  }
  .graph-drawing { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .connections { position: absolute; z-index: 1; overflow: visible; pointer-events: none; }
  .connector-hit { pointer-events: stroke; cursor: pointer; }
  .connections text { font-size: 14px; fill: var(--text); stroke: var(--paper); stroke-width: 5px; paint-order: stroke; }
  .card-position { position: absolute; }
</style>
