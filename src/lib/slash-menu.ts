import { Prec, StateEffect, StateField } from '@codemirror/state';
import type { EditorState } from '@codemirror/state';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { EditorView, keymap, repositionTooltips, showTooltip } from '@codemirror/view';
import type { TooltipView } from '@codemirror/view';
import { rankEntries } from './commands';
import type { PaletteEntry } from './commands';

export interface SlashQuery {
  from: number;
  to: number;
  query: string;
}

export interface EditorPaletteEntry extends PaletteEntry {
  run: (slash?: SlashQuery) => void | Promise<void>;
}

type MenuQuery = SlashQuery & { kind: 'slash' | 'wiki' };
type MenuEntry = Pick<EditorPaletteEntry, 'title' | 'run'> & { detail?: string };

export function readSlashQuery(state: EditorState): SlashQuery | undefined {
  const { main, ranges } = state.selection;
  if (state.readOnly || ranges.length !== 1 || !main.empty) return;
  const line = state.doc.lineAt(main.head);
  const text = state.sliceDoc(line.from, main.head);
  if (!/^\/[^/]*$/.test(text)) return;
  return { from: line.from, to: main.head, query: text.slice(1) };
}

export function matchesSlashQuery(state: EditorState, expected: SlashQuery) {
  const actual = readSlashQuery(state);
  return actual?.from === expected.from && actual.to === expected.to && actual.query === expected.query;
}

function readWikiQuery(state: EditorState): SlashQuery | undefined {
  const { main, ranges } = state.selection;
  if (state.readOnly || ranges.length !== 1 || !main.empty) return;
  const line = state.doc.lineAt(main.head);
  const before = state.sliceDoc(line.from, main.head);
  const start = before.lastIndexOf('[[');
  if (start < 0 || before[start - 1] === '!' || before[start - 1] === '[') return;
  const query = before.slice(start + 2);
  const escapes = /\\+$/.exec(before.slice(0, start));
  if (/[\[\]]/.test(query) || (escapes && escapes[0].length % 2)) return;
  const closing = /^\]{1,2}/.exec(state.sliceDoc(main.head, Math.min(main.head + 2, line.to)));
  return { from: line.from + start, to: main.head + (closing?.[0].length ?? 0), query };
}

function readMenuQuery(state: EditorState, kind: MenuQuery['kind']): MenuQuery | undefined {
  const query = kind === 'slash' ? readSlashQuery(state) : readWikiQuery(state);
  if (query) return { ...query, kind };
}

function inLiteralBlock(state: EditorState, position: number, wiki: boolean) {
  const tree = ensureSyntaxTree(state, position, 15) ?? syntaxTree(state);
  for (let node = tree.resolveInner(position, -1); node.parent; node = node.parent) {
    if (['FencedCode', 'CodeBlock', 'HTMLBlock'].includes(node.name) || (wiki && node.name === 'InlineCode')) return true;
  }
  return false;
}

let menuNumber = 0;

export function editorMenu(commands: (state: EditorState) => EditorPaletteEntry[],
  links: (view: EditorView, query: SlashQuery, signal: AbortSignal) => Promise<MenuEntry[]>, onerror: (error: unknown) => void) {
  const id = `editor-menu-${++menuNumber}`;
  const dismiss = StateEffect.define<null>();
  let menu: { step: (offset: number) => boolean; choose: () => boolean } | undefined;

  const session = StateField.define<MenuQuery | undefined>({
    create: () => undefined,
    update(previous, transaction) {
      if (transaction.effects.some((effect) => effect.is(dismiss))) return;
      if (!transaction.docChanged) return transaction.selection ? undefined : previous;
      const typing = transaction.isUserEvent('input.type');
      if (previous) {
        const next = readMenuQuery(transaction.state, previous.kind);
        if (next && (typing || transaction.isUserEvent('delete')) && transaction.changes.mapPos(previous.from) === next.from) return next;
      } else if (typing) {
        const next = readMenuQuery(transaction.state, 'wiki') ?? readMenuQuery(transaction.state, 'slash');
        if (!next || next.query) return;
        const wiki = next.kind === 'wiki';
        let started = false;
        transaction.changes.iterChanges((_from, _to, from, _end, inserted) => {
          const text = inserted.toString();
          if (wiki ? (from === next.from + 1 && /^\[\]?$/.test(text)) || (from === next.from && text === '[[') : from === next.from && text === '/') {
            started = true;
          }
        });
        if (started && !inLiteralBlock(transaction.state, transaction.state.selection.main.head, wiki)) return next;
      }
    },
    provide: (field) => showTooltip.from(field, (match) => match ? { pos: match.from + (match.kind === 'wiki' ? 2 : 1), create } : null),
  });

  function create(view: EditorView): TooltipView {
    const dom = view.dom.ownerDocument.createElement('div');
    const wiki = view.state.field(session)?.kind === 'wiki';
    dom.className = wiki ? 'wiki-menu' : 'slash-menu';
    dom.id = id;
    dom.setAttribute('role', 'listbox');
    dom.setAttribute('aria-label', wiki ? 'Link suggestions' : 'Slash commands');
    dom.addEventListener('mousedown', (event) => {
      if ((event.target as Element).closest('button')) event.preventDefault();
    });
    let choices: MenuEntry[] = [];
    let options: HTMLButtonElement[] = [];
    let selected = 0;
    let current: MenuQuery | undefined;
    let lookup: AbortController | undefined;

    function highlight(scroll = false) {
      options.forEach((option, index) => option.setAttribute('aria-selected', String(index === selected)));
      const option = options[selected];
      if (option) {
        view.contentDOM.setAttribute('aria-activedescendant', option.id);
        if (scroll) option.scrollIntoView({ block: 'nearest' });
      } else view.contentDOM.removeAttribute('aria-activedescendant');
    }

    function select(entry: MenuEntry) {
      const match = view.state.field(session);
      if (!match || match !== current || !choices.includes(entry)) return false;
      const actual = readMenuQuery(view.state, match.kind);
      if (actual?.from !== match.from || actual.to !== match.to || actual.query !== match.query) return false;
      view.dispatch({ effects: dismiss.of(null) });
      try { void Promise.resolve(entry.run(match)).catch(onerror); }
      catch (error) { onerror(error); }
      return true;
    }

    function showChoices(match: MenuQuery, entries: MenuEntry[], status?: string) {
      choices = entries;
      selected = 0;
      options = choices.map((entry, index) => {
        const button = dom.ownerDocument.createElement('button');
        button.type = 'button';
        button.id = `${id}-${index}`;
        button.tabIndex = -1;
        button.setAttribute('role', 'option');
        button.textContent = entry.title;
        if (wiki && entry.detail) {
          const detail = dom.ownerDocument.createElement('small');
          detail.textContent = entry.detail;
          button.append(detail);
        }
        button.onclick = () => select(entry);
        return button;
      });
      if (options.length) dom.replaceChildren(...options);
      else {
        const empty = dom.ownerDocument.createElement('p');
        empty.setAttribute('role', 'status');
        empty.textContent = status ?? (!wiki ? 'No matching commands' : match.query.split('|', 1)[0].includes('#') ? 'No matching headings' : 'No matching notes');
        dom.replaceChildren(empty);
      }
      dom.scrollTop = 0;
      highlight();
    }

    function render() {
      const match = view.state.field(session);
      if (!match || match === current) return;
      current = match;
      lookup?.abort();
      if (match.kind === 'slash') {
        showChoices(match, rankEntries(commands(view.state), match.query));
        return;
      }
      const signal = (lookup = new AbortController()).signal;
      showChoices(match, [], 'Searching…');
      void links(view, match, signal).then((entries) => {
        if (signal.aborted || view.state.field(session, false) !== match) return;
        showChoices(match, entries);
        repositionTooltips(view);
      }).catch((error) => {
        if (signal.aborted || view.state.field(session, false) !== match) return;
        showChoices(match, [], 'Link suggestions unavailable');
        repositionTooltips(view);
        onerror(error);
      });
    }

    menu = {
      step(offset) {
        if (!choices.length) return false;
        selected = (selected + offset + choices.length) % choices.length;
        highlight(true);
        return true;
      },
      choose: () => choices[selected] ? select(choices[selected]) : false,
    };
    view.contentDOM.setAttribute('aria-controls', id);
    render();
    return { dom, offset: { x: 0, y: 3 }, update: render, destroy() {
      lookup?.abort();
      menu = undefined;
      view.contentDOM.removeAttribute('aria-controls');
      view.contentDOM.removeAttribute('aria-activedescendant');
    } };
  }

  return [session, EditorView.focusChangeEffect.of((state, focused) =>
    !focused && state.field(session) ? dismiss.of(null) : null), Prec.highest(keymap.of([
    { key: 'ArrowDown', run: (view) => !view.composing && (menu?.step(1) ?? false) },
    { key: 'ArrowUp', run: (view) => !view.composing && (menu?.step(-1) ?? false) },
    { key: 'Enter', run: (view) => !view.compositionStarted && (menu?.choose() ?? false) },
    { key: 'Tab', run: (view) => view.state.field(session)?.kind === 'wiki' && !view.compositionStarted && (menu?.choose() ?? false) },
    { key: 'Escape', run: (view) => {
      if (!view.state.field(session) || view.compositionStarted) return false;
      view.dispatch({ effects: dismiss.of(null) });
      return true;
    } },
  ]))];
}
