import type { DesktopVault } from '../../lib/vault';
import { watchCsv } from './csv';
import { chartPoints, indexedTables, parseChartConfig } from './data';
import type { ChartChoices, Dataset } from './data';
import './render.css';

const svgNs = 'http://www.w3.org/2000/svg';
const numbers = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 6, notation: 'compact' });

function svgNode<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number> = {}, text?: string) {
  const node = document.createElementNS(svgNs, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
}

function shortLabel(label: string, max = 18) {
  return label.length > max ? label.slice(0, max - 1) + '…' : label;
}

function domain(values: number[], zero: boolean) {
  const min = Math.min(...values, ...(zero ? [0] : []));
  const max = Math.max(...values, ...(zero ? [0] : []));
  const factor = Math.max(Math.abs(min), Math.abs(max)) || 1;
  const low = min / factor;
  const high = max / factor;
  return low === high ? { position: () => 0.5, tick: () => min, flat: true }
    : { position: (value: number) => (value / factor - low) / (high - low), tick: (index: number) => ((1 - index) * low + index * high) * factor, flat: false };
}

function message(text: string) {
  const detail = document.createElement('p');
  detail.className = 'lode-chart-detail';
  detail.textContent = text;
  return detail;
}

export function drawChart(config: ChartChoices, data: Dataset) {
  const { points, skipped, valid } = chartPoints(config, data);
  if (!points.length) return message('No plottable rows. Use numbers for the Y axis and, for scatter charts, the X axis.');
  const figure = document.createElement('figure');
  figure.className = 'lode-chart-figure';
  const xName = config.x.name || 'X';
  const yName = config.y.name || 'Y';
  const caption = document.createElement('figcaption');
  caption.textContent = `${yName} by ${xName}`;
  figure.append(caption);

  const svg = svgNode('svg', { viewBox: '0 0 640 290', role: 'img', 'aria-label': `${config.type} chart: ${caption.textContent}, ${points.length} points` });
  const left = 78, right = 608, top = 16, bottom = 222;
  const width = right - left, height = bottom - top;
  const plotX = domain(points.map(({ x }) => x), false);
  const plotY = domain(points.map(({ y }) => y), config.type === 'bar');
  const spacing = width / points.length;
  const x = (point: typeof points[number], index: number) => config.type === 'scatter' ? left + width * plotX.position(point.x) : left + (index + 0.5) * spacing;
  const y = (value: number) => bottom - height * plotY.position(value);
  const grid = svgNode('g', { class: 'lode-chart-grid' });
  const labels = svgNode('g', { class: 'lode-chart-label' });
  for (const tick of plotY.flat ? [0.5] : [0, 0.25, 0.5, 0.75, 1]) {
    const at = bottom - tick * height;
    grid.append(svgNode('line', { x1: left, x2: right, y1: at, y2: at }));
    labels.append(svgNode('text', { x: left - 8, y: at + 4, 'text-anchor': 'end' }, numbers.format(plotY.tick(tick))));
  }
  if (config.type === 'scatter') {
    for (const tick of plotX.flat ? [0.5] : [0, 0.25, 0.5, 0.75, 1]) {
      labels.append(svgNode('text', { x: left + tick * width, y: bottom + 19, 'text-anchor': 'middle' }, numbers.format(plotX.tick(tick))));
    }
  } else {
    const count = Math.min(points.length, 5);
    for (let tick = 0; tick < count; tick++) {
      const index = count === 1 ? 0 : Math.round(tick * (points.length - 1) / (count - 1));
      const at = x(points[index], index);
      labels.append(svgNode('text', { x: Math.max(left, Math.min(right, at)), y: bottom + 19, 'text-anchor': at < left + 35 ? 'start' : at > right - 35 ? 'end' : 'middle' }, shortLabel(points[index].label, 13)));
    }
  }
  grid.append(svgNode('path', { d: `M${left} ${top}V${bottom}H${right}` }));
  labels.append(svgNode('text', { x: (left + right) / 2, y: 277, 'text-anchor': 'middle' }, shortLabel(xName, 55)),
    svgNode('text', { transform: `translate(16 ${(top + bottom) / 2}) rotate(-90)`, 'text-anchor': 'middle' }, shortLabel(yName, 25)));
  svg.append(grid, labels);

  const marks = svgNode('g', { class: 'lode-chart-marks' });
  if (config.type === 'line') marks.append(svgNode('polyline', { points: points.map((point, index) => `${x(point, index)},${y(point.y)}`).join(' ') }));
  for (const [index, point] of points.entries()) {
    const cx = x(point, index), cy = y(point.y);
    const barWidth = Math.min(64, spacing * 0.76);
    const mark = config.type === 'bar'
      ? svgNode('rect', { x: cx - barWidth / 2, y: Math.min(cy, y(0)), width: barWidth, height: Math.max(0.6, Math.abs(y(0) - cy)) })
      : svgNode('circle', { cx, cy, r: points.length > 160 ? 2 : 3.5 });
    mark.append(svgNode('title', {}, `${shortLabel(point.label, 200)}: ${point.y}`));
    marks.append(mark);
  }
  svg.append(marks);
  figure.append(svg);
  const notes = [valid > points.length && `Showing the first ${points.length} of ${valid} plottable rows.`,
    skipped > 0 && `${skipped} ${skipped === 1 ? 'row skipped' : 'rows skipped'} (missing or non-numeric values).`].filter(Boolean);
  if (notes.length) figure.append(message(notes.join(' ')));
  return figure;
}

export function chartSession(vault: DesktopVault | null, signal: AbortSignal) {
  const notes = new Map<string, ReturnType<typeof indexedTables>>();
  return {
    render(output: HTMLElement, settings: string, note: string, onLayout?: () => void) {
      const show = (content: HTMLElement) => { output.replaceChildren(content); onLayout?.(); };
      const fail = (error: unknown) => show(message(error instanceof Error ? error.message : String(error)));
      try {
        let config;
        try { config = parseChartConfig(settings); }
        catch { throw new Error('Invalid chart settings. Check the lode-chart block in Source view.'); }
        if (config.source.kind === 'table') {
          let table = notes.get(note);
          if (!table) notes.set(note, table = indexedTables(note));
          show(drawChart(config, table(config.source.id)));
        } else {
          if (!vault) throw new Error('Open this note in a desktop project to read its CSV.');
          if (!output.childElementCount) show(message('Reading linked CSV…'));
          watchCsv(vault, config.source.path, () => !signal.aborted && output.isConnected, (state) => {
            if ('error' in state) return fail(state.error);
            try { show(drawChart(config, state.data)); }
            catch (error) { fail(error); }
          });
        }
      } catch (error) { fail(error); }
    },
  };
}
