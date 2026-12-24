<script lang="ts">
  import { clamp } from '../lib/layout';
  import { t } from '../lib/i18n.svelte';

  let { label, controls, value, min, max, orientation = 'vertical', reverse = false, proportional = false, onresize, oncommit }: {
    label: string;
    controls: string;
    value: number;
    min: number;
    max: number;
    orientation?: 'vertical' | 'horizontal';
    reverse?: boolean;
    proportional?: boolean;
    onresize: (value: number) => void;
    oncommit: () => void;
  } = $props();

  let drag = $state.raw<{ pointer: number; start: number; value: number; scale: number }>();
  const coordinate = (event: PointerEvent) => orientation === 'vertical' ? event.clientX : event.clientY;
  function resizeDirection(handle: HTMLElement) {
    const rtl = orientation === 'vertical' && getComputedStyle(handle).direction === 'rtl';
    return reverse === rtl ? 1 : -1;
  }

  function start(event: PointerEvent) {
    if (event.button !== 0 || drag) return;
    const handle = event.currentTarget as HTMLElement;
    const rect = handle.parentElement!.getBoundingClientRect();
    const size = orientation === 'vertical' ? rect.width - handle.offsetWidth : rect.height - handle.offsetHeight;
    handle.focus({ preventScroll: true });
    handle.setPointerCapture(event.pointerId);
    drag = { pointer: event.pointerId, start: coordinate(event), value, scale: resizeDirection(handle) * (proportional ? 100 / Math.max(1, size) : 1) };
    event.preventDefault();
  }

  function move(event: PointerEvent) {
    if (drag?.pointer !== event.pointerId) return;
    const delta = (coordinate(event) - drag.start) * drag.scale;
    if (delta || value !== drag.value) onresize(clamp(drag.value + delta, min, max));
  }

  function finish(event: PointerEvent) {
    if (drag?.pointer !== event.pointerId) return;
    if (event.type === 'pointerup') move(event);
    drag = undefined;
    oncommit();
  }

  function keyboard(event: KeyboardEvent) {
    const backward = orientation === 'vertical' ? 'ArrowLeft' : 'ArrowUp';
    const forward = orientation === 'vertical' ? 'ArrowRight' : 'ArrowDown';
    if (![backward, forward, 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const step = (event.key === forward ? 1 : -1) * resizeDirection(event.currentTarget as HTMLElement) * (proportional ? 5 : 16);
    const next = event.key === 'Home' ? min : event.key === 'End' ? max : value + step;
    onresize(clamp(next, min, max));
    oncommit();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (A focusable separator is an ARIA window splitter.) -->
<div class="resize-handle" class:resizing={Boolean(drag)} role="separator" tabindex="0"
  title={t('{label}. Drag or use arrow keys.', { label })} aria-label={label} aria-controls={controls} aria-orientation={orientation} aria-valuenow={value}
  aria-valuemin={min} aria-valuemax={max} aria-valuetext={proportional ? t('{value}%', { value }) : t('{value} pixels', { value })}
  onpointerdown={start} onpointermove={move} onpointerup={finish} onpointercancel={finish}
  onlostpointercapture={finish} onkeydown={keyboard}></div>
