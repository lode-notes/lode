import { t } from '../../lib/i18n.svelte';
import type { PluginFrontmatter, PluginFrontmatterValue, PluginMarkdownRenderContext } from '@lode/plugin-sdk';
import { frontmatter, readStructuredFrontmatter } from '../../lib/frontmatter';
import { compatible, fieldValue, parseField, validPropertyNumber } from './fields';
import type { Field, Target } from './fields';

type Scalar = string | number | boolean | null;
type Snapshot = { source?: string; disabled: boolean };
export interface InlinePropertyHost {
  resolve(origin: string, target: Target): string | undefined;
  snapshot(path: string): Snapshot;
  observe(path: string, update: (snapshot: Snapshot) => void): () => void;
  write(path: string, field: Field, expected: PluginFrontmatterValue, value: Scalar): Promise<void>;
}

const marker = '[data-lode-property][data-lode-property-source]';
const mounts = new WeakMap<HTMLElement, () => void>();
const resumeFocus = new WeakSet<HTMLElement>();
let cachedHeader: string | undefined;
let cachedData: PluginFrontmatter = {};

function properties(source: string) {
  const header = frontmatter(source)?.text;
  if (header !== cachedHeader) {
    cachedData = readStructuredFrontmatter(source);
    cachedHeader = header;
  }
  return cachedData;
}

function display(value: PluginFrontmatterValue): string {
  if (value === null) return '—';
  if (Array.isArray(value)) return value.length ? value.map(display).join(', ') : '—';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function appendOption(select: HTMLSelectElement, value: string, label = value) {
  const option = select.ownerDocument.createElement('option');
  option.value = value;
  option.textContent = label;
  select.append(option);
  return option;
}

function mountField(element: HTMLElement, field: Field, path: string, host: InlinePropertyHost) {
  const document = element.ownerDocument;
  const events = new AbortController();
  const options = { signal: events.signal };
  const label = field.target.label;
  const { kind } = field;
  const input = kind === 'input' ? field.input : undefined;
  const control = kind === 'button' ? document.createElement('button')
    : input?.type === 'select' ? document.createElement('select') : input ? document.createElement('input') : undefined;
  const output = document.createElement('span');
  const status = document.createElement('span');
  status.className = 'lode-property-error';
  status.setAttribute('role', 'status');
  const progress = kind === 'progress' ? document.createElement('progress') : undefined;
  if (progress && kind === 'progress') {
    progress.max = field.max;
    progress.setAttribute('aria-label', label);
  }

  if (control) {
    control.className = 'lode-property-control';
    control.disabled = true;
    if (kind !== 'button') control.setAttribute('aria-label', label);
    control.addEventListener('click', (event) => event.stopPropagation(), options);
  }
  if (control instanceof HTMLButtonElement && kind === 'button') {
    control.type = 'button';
    control.textContent = field.label;
    control.addEventListener('click', () => { void commit(field.value); }, options);
  }
  const placeholder = control instanceof HTMLSelectElement && input?.type === 'select'
    ? appendOption(control, '', 'Choose…') : undefined;
  if (control instanceof HTMLSelectElement && input?.type === 'select' && placeholder) {
    placeholder.disabled = true;
    for (const value of input.options) appendOption(control, value);
    control.addEventListener('change', () => { void commit(control.value); }, options);
  }
  if (control instanceof HTMLInputElement && input) {
    control.type = input.type === 'slider' ? 'range' : input.type;
    if (input.type === 'slider') {
      control.min = String(input.min);
      control.max = String(input.max);
      control.step = 'any';
      control.addEventListener('input', () => { output.textContent = control.value; }, options);
    }
    if (input.type === 'number') control.step = 'any';
    control.addEventListener('input', () => { draft ??= { expected: current }; }, options);
    control.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && input.type !== 'checkbox' && input.type !== 'slider' && !event.isComposing) {
        event.preventDefault();
        control.blur();
      }
    }, options);
    control.addEventListener('change', () => {
      if (control.validity.badInput || (control.value && input.type === 'number' && !validPropertyNumber(control.valueAsNumber))) {
        status.textContent = t('Enter a finite number within the supported range.');
        return;
      }
      status.textContent = '';
      const value = input.type === 'checkbox' ? control.checked
        : input.type === 'number' || input.type === 'slider' ? (control.value ? control.valueAsNumber : null)
        : input.type === 'date' ? (control.value || null) : control.value;
      void commit(value);
    }, options);
  }

  element.classList.add('lode-inline-property');
  element.replaceChildren(...(control ? [control] : []), ...(progress ? [progress] : []),
    ...(control && input?.type !== 'slider' ? [] : [output]), status);
  let current: PluginFrontmatterValue = null;
  let disabled = true;
  let pending = false;
  let error = '';
  let draft: { expected: PluginFrontmatterValue } | undefined;

  function update({ source, disabled: unavailable }: Snapshot) {
    let detail = '';
    try {
      if (source === undefined) throw new Error(t('The target note is unavailable.'));
      current = fieldValue(properties(source), field.target.keys);
      if (!compatible(field, current)) throw new Error(t('The {label} property has a different type.', { label }));
    } catch (failure) { detail = errorText(failure); }
    disabled = unavailable || Boolean(detail);
    status.textContent = detail || error;
    if (control) control.disabled = disabled || pending;
    if (control instanceof HTMLInputElement) {
      if (input?.type === 'checkbox') control.checked = current === true;
      else {
        const value = current === null ? (input?.type === 'slider' ? String(input.min) : '') : String(current);
        if (control.value !== value && (document.activeElement !== control || pending || input?.type === 'slider')) control.value = value;
      }
    }
    if (control instanceof HTMLSelectElement && input?.type === 'select' && placeholder) {
      const value = typeof current === 'string' ? current : '';
      const outsideOptions = value && !input.options.includes(value);
      placeholder.textContent = outsideOptions ? value : t('Choose…');
      control.value = outsideOptions ? '' : value;
    }
    if (progress && kind === 'progress') {
      progress.value = typeof current === 'number' ? current : 0;
      output.textContent = `${display(current)} / ${field.max}`;
    } else if (!control || input?.type === 'slider') output.textContent = display(current);
    if (control && !control.disabled && resumeFocus.has(element)) {
      resumeFocus.delete(element);
      if (document.activeElement === document.body) control.focus({ preventScroll: true });
    }
  }

  async function commit(value: Scalar) {
    const expected = draft ? draft.expected : current;
    draft = undefined;
    if (disabled || pending || events.signal.aborted || !element.isConnected || value === current) return;
    if (typeof value === 'number' && !validPropertyNumber(value)) return;
    pending = true;
    error = '';
    try { await host.write(path, field, expected, value); }
    catch (failure) { error = errorText(failure); }
    finally {
      pending = false;
      if (!events.signal.aborted) update(host.snapshot(path));
    }
  }

  update(host.snapshot(path));
  const stop = host.observe(path, update);
  return () => {
    if (control && document.activeElement === control) resumeFocus.add(element);
    events.abort();
    stop();
  };
}

export function mountInlineProperties(root: HTMLElement, context: PluginMarkdownRenderContext, host: InlinePropertyHost) {
  if (context.signal.aborted) return;
  const boundary = root.closest('[data-embed-path]');
  for (const element of root.querySelectorAll<HTMLElement>(marker)) {
    if (element.closest('[data-embed-path]') !== boundary || mounts.has(element)) continue;
    const kind = element.dataset.lodeProperty!;
    const definition = element.dataset.lodePropertySource!;
    if (context.surface === 'export') {
      element.removeAttribute('data-lode-property');
      element.removeAttribute('data-lode-property-source');
    }
    try {
      const field = parseField(kind, definition);
      const path = host.resolve(context.path, field.target);
      if (!path) throw new Error(t('The target note could not be resolved.'));
      if (context.surface === 'export') {
        const source = host.snapshot(path).source;
        const value = source === undefined ? null : fieldValue(properties(source), field.target.keys);
        element.textContent = field.kind === 'progress' ? `${display(value)} / ${field.max}`
          : field.kind === 'button' ? field.label : display(value);
        continue;
      }
      const stop = mountField(element, field, path, host);
      mounts.set(element, stop);
      context.signal.addEventListener('abort', () => {
        stop();
        mounts.delete(element);
      }, { once: true });
    } catch (error) {
      element.classList.add('lode-property-error');
      element.textContent = errorText(error);
    }
  }
}
