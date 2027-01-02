<script module lang="ts">
  import * as codeMirrorState from '@codemirror/state';
  import * as codeMirrorView from '@codemirror/view';
  import * as codeMirrorLanguage from '@codemirror/language';

  import { parseNoteMarkdown } from '../lib/markdown-syntax';
  import { renderedImageOffset } from '../lib/image-alignment';

  export const pluginCodeMirror = { state: codeMirrorState, view: codeMirrorView, language: codeMirrorLanguage, parseMarkdown: parseNoteMarkdown };
</script>

<script lang="ts">
  import { commandLabel } from '../lib/command-labels.svelte';
  import { t } from '../lib/i18n.svelte';
  import { flushSync, mount, onMount, unmount, untrack, type Snippet } from 'svelte';
  import { Compartment, EditorSelection, EditorState, Prec, StateEffect, StateField, Transaction, findClusterBreak } from '@codemirror/state';
  import type { Text, TransactionSpec } from '@codemirror/state';
  import { Decoration, Direction, EditorView, ViewPlugin, WidgetType, drawSelection, keymap, lineNumbers } from '@codemirror/view';
  import type { ViewUpdate } from '@codemirror/view';
  import { markdownSnapshot } from '../lib/editor-text';
  import { editorFoldMemory } from '../lib/editor-folds';
  import { clearAiReview, showAiReview } from '../lib/editor-ai-review';
  import { defaultKeymap, deleteLine, history, historyKeymap, insertNewline, isolateHistory, redo, redoDepth, selectAll, undo, undoDepth } from '@codemirror/commands';
  import { gotoLine, openSearchPanel, searchKeymap } from '@codemirror/search';
  import { lintKeymap, openLintPanel, setDiagnostics } from '@codemirror/lint';
  import { codeFolding, foldAll, foldCode, foldGutter, foldKeymap, foldedRanges, HighlightStyle, syntaxHighlighting, syntaxTree, unfoldAll, unfoldCode, unfoldEffect } from '@codemirror/language';
  import { tags } from '@lezer/highlight';
  import Asterisk from '@lucide/svelte/icons/asterisk';
  import ClipboardPaste from '@lucide/svelte/icons/clipboard-paste';
  import CodeXml from '@lucide/svelte/icons/code-xml';
  import Bold from '@lucide/svelte/icons/bold';
  import CaseUpper from '@lucide/svelte/icons/case-upper';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import Heading from '@lucide/svelte/icons/heading';
  import Highlighter from '@lucide/svelte/icons/highlighter';
  import IndentDecrease from '@lucide/svelte/icons/indent-decrease';
  import IndentIncrease from '@lucide/svelte/icons/indent-increase';
  import Italic from '@lucide/svelte/icons/italic';
  import FileText from '@lucide/svelte/icons/file-text';
  import Link2 from '@lucide/svelte/icons/link-2';
  import ListChecks from '@lucide/svelte/icons/list-checks';
  import List from '@lucide/svelte/icons/list';
  import ListOrdered from '@lucide/svelte/icons/list-ordered';
  import ListTree from '@lucide/svelte/icons/list-tree';
  import MessageSquareText from '@lucide/svelte/icons/message-square-text';
  import Quote from '@lucide/svelte/icons/quote';
  import Redo2 from '@lucide/svelte/icons/redo-2';
  import Search from '@lucide/svelte/icons/search';
  import Smile from '@lucide/svelte/icons/smile';
  import Strikethrough from '@lucide/svelte/icons/strikethrough';
  import Subscript from '@lucide/svelte/icons/subscript';
  import Superscript from '@lucide/svelte/icons/superscript';
  import Table2 from '@lucide/svelte/icons/table-2';
  import Type from '@lucide/svelte/icons/type';
  import Underline from '@lucide/svelte/icons/underline';
  import Undo2 from '@lucide/svelte/icons/undo-2';
  import type { PasteContext, PluginEditorRanges, PluginModule } from '@lode/plugin-sdk';
  import { editorPluginResults, pluginCompletion, pluginDecorations, pluginEditorMarks, pluginEditorTransaction, setPluginDecorations } from '../lib/plugin-editor';
  import type { PluginEditorHooks } from '../lib/plugin-editor';
  import NoteTitle from './NoteTitle.svelte';
  import type { ProjectIcon } from '../lib/project-icons';
  import PdfProgressIndicator from './PdfProgress.svelte';
  import { attachmentBlock, attachmentDragType, mediaKind } from '../lib/attachments';
  import type { AttachmentInput } from '../lib/attachments';
  import { characterCount } from '../lib/backup-settings';
  import type { PaletteEntry } from '../lib/commands';
  import { clipboardChoices, clipboardTableGrid, isStandaloneImage, preparePaste, readClipboard, transferClipboard } from '../lib/paste';
  import type { ClipboardChoice, ClipboardContent, ClipboardFormats, PasteMode } from '../lib/paste';
  import { escapeCellText, selectionTable } from '../lib/paste-text';
  import { preferredPasteFormat } from '../lib/paste-formats';
  import { pasteOptionsMenu } from '../lib/paste-options';
  import type { PasteOptions } from '../lib/paste-options';
  import { importPdfFile, isPdfFile, noPdfText } from '../lib/pdf-file';
  import type { PdfImportDetails, PdfProgress } from '../lib/pdf-file';
  import type { PdfOcrOptions } from '../lib/ocr-settings';
  import { contextLink, pointerContext, tagPageGesture } from '../lib/context-menu';
  import type { ContextMenuItem, ContextMenuMode, ContextSubmenu } from '../lib/context-menu';
  import type { CaretPreferences } from '../lib/editor-caret';
  import { headingShortcuts, pasteShortcuts, shortcutCatalog, shortcutLabel } from '../lib/keyboard';
  import type { EditorShortcutId, KeyboardSettings } from '../lib/keyboard';
  import { detachOrderedListItem, listContentHome, listItemOnLine, listNewline, listSelection, listSubtreeActions, listSubtreeEdit, preservePastedNumbers, startTypedOrderedList } from '../lib/list-subtree';
  import type { ListSubtreeAction } from '../lib/list-subtree';
  import type { Visibility, WritingContext, WritingFocus } from '../lib/layout';
  import { dimOutsideWritingFocus, limitWritingContext, typewriterScrolling } from '../lib/editor-writing';
  import { completeMarkdown, deleteMarkdownPair, markdownArrowEnd, markdownCompletionState } from '../lib/markdown-completion';
  import { blockStyleActive, changeHeadingStyle, formatMarkdownLines, headingStyle, inlineFootnoteAction, inlineStyleRange, insertCommandTable, insertMarkdownAction, markdownActions, orderedStyleActive, textStyleSelection, trimmedMarkdownSelection } from '../lib/editor-commands';
  import type { MarkdownAction } from '../lib/editor-commands';
  import { maxTextAttributeSize, textAttributeColor, textAttributeSource } from '../lib/markdown-text-attributes';
  import type { TextAttributes } from '../lib/markdown-text-attributes';
  import { markdownEditor, markdownWithPluginSyntax } from '../lib/markdown-syntax';
  import { emptyMarkdownSerializers, emptyMarkdownSyntax, withMarkdownSyntax } from '../lib/plugin-markdown';
  import type { MarkdownSerializer, MarkdownSyntaxRule } from '../lib/plugin-markdown';
  import { automaticFootnotes, editorFootnoteNotes, editorFootnotes, footnoteEditPrompt, liveFoldArrows, liveHeadingColors, liveListPattern, livePluginMarkdown, livePreview, registerLiveMarkdownCleanup, renderedTablePosition, setEditorTask } from '../lib/live-editor';
  import type { FootnotePlacement } from '../lib/footnote-placement';
  import type { NoteAnalysisClient } from '../lib/note-analysis-client';
  import { findInLiveTable, focusLiveTableCell, selectedTable, tableTransform, tableSelectionHistory } from '../lib/live-table';
  import { inlineDelimiter } from '../lib/editor-commands';
  import { lintMarkdown } from '../lib/markdown-quality';
  import type { MarkdownFormatOptions } from '../lib/markdown-format-options';
  import type { MarkdownIssue } from '../lib/markdown-quality';
  import { editBasicTaskStatus, editorTaskTarget, nextTaskStatus } from '../lib/markdown-tasks';
  import { defaultTableColumns, enterTable, leaveTable, navigateTable, planTablePaste, readClipboardTableRow, runTableCommand, tableAt, tableCommands, tablePasteTarget } from '../lib/markdown-tables';
  import type { Table, TableCellRange, TableCommand } from '../lib/markdown-tables';
  import { sanitizeMarkdown, stripMarkdownFormatting, wikiSyntax } from '../lib/markdown';
  import { displayMathAt, equationTooLong, inlineMathAt, renderEquation } from '../lib/markdown-math';
  import { MarkdownAttachments } from '../lib/markdown-attachments';
  import ImagePasteDialog from './ImagePasteDialog.svelte';
  import { imageType } from '../lib/vault';
  import type { WatchMarkdownNote } from '../lib/markdown-embeds';
  import { createMarkdownHydrator } from '../lib/markdown-hydration';
  import type { MarkdownPreviewOptions } from '../lib/markdown-hydration';
  import type { PluginTaskEdit } from '@lode/plugin-sdk';
  import type { VaultLink } from '../lib/paths';
  import type { HeadingJump, SectionChange } from '../lib/outline';
  import { editorMenu, matchesSlashQuery } from '../lib/slash-menu';
  import type { EditorPaletteEntry, SlashQuery } from '../lib/slash-menu';
  import type { RenderedTemplate } from '../lib/templates';
  import type { WikiSuggestion } from '../lib/wiki-completion';
  import { selectionCounts } from '../lib/writing-metrics';
  import type { selectionEditCommands } from '../lib/selection-transforms';
  import { applySmartReplacement, smartReplacement, smartTypography } from '../lib/smart-typography';
  import type { TypingPreferences } from '../lib/theme';
  import { vimClaimsShortcut, vimKeys } from '../lib/vim-keys';
  import type { VimMode } from '../lib/vim-keys';

  let {
    value, title, titleIcon, cover, readonly = false, fileChangePending, quietFileChange = false, live, showLineNumbers, showFoldArrows = false, toolbar, typewriter, distractionFree = false, writingContext, writingFocus = 'off',
    showInsert, insertMenuOpen, toolbarMenuOpen, oninsertmenu, ontoolbarmenu,
    path, resolver, vault, readNote, noteSource, saveBlockEmbed, heading, headingColors, caret, typography, keyboard, pdfOcr,
    rememberFoldedSections,
    markdownLint = false, autoCloseMarkdown = true, showPasteOptions = true, previewTablePastes = false, onpasteoptionschange, markdownFormatOptions, listPattern, pluginSyntax = emptyMarkdownSyntax, pluginSerializers = emptyMarkdownSerializers, searchEmbeds, baseEmbeds, canvasEmbeds, pluginRenderer, pluginEditor, taskEdit, trustedMarkdown,
    onchange, onrename, onselection, onnavigate, onwikisuggestions, oncreatelink, onpaste, onattach, allowAttachments = false, attachmentLink, imagePasteFolder, ontoggleoverwrite,
    oncommanderror, oncopy, oninserttemplate, slashTemplates = [], oninsertemoji, oninsertfootnote, onfindreplace, transform, analyzeFootnotes,
    newFootnotePlacement = 'document', showFootnotePrompt = true,
  }: MarkdownPreviewOptions & {
    value: string | Text;
    noteSource?: (path: string) => string | undefined;
    title?: string;
    titleIcon?: ProjectIcon;
    cover?: Snippet;
    readonly?: boolean;
    fileChangePending: boolean;
    quietFileChange?: boolean;
    live: boolean;
    showLineNumbers: boolean;
    showFoldArrows?: boolean;
    toolbar: Visibility;
    showInsert?: boolean;
    insertMenuOpen?: boolean;
    toolbarMenuOpen?: boolean;
    oninsertmenu?: (trigger: HTMLButtonElement) => void;
    ontoolbarmenu?: (event: MouseEvent) => void;
    typewriter: boolean;
    distractionFree?: boolean;
    writingContext?: WritingContext;
    writingFocus?: WritingFocus;
    heading?: HeadingJump;
    headingColors?: ReadonlyMap<number, string>;
    caret: CaretPreferences;
    typography: TypingPreferences;
    keyboard: KeyboardSettings;
    pdfOcr?: PdfOcrOptions;
    markdownLint?: boolean;
    showPasteOptions?: boolean;
    previewTablePastes?: boolean;
    autoCloseMarkdown?: boolean;
    rememberFoldedSections?: boolean;
    onpasteoptionschange: (enabled: boolean) => void;
    markdownFormatOptions?: MarkdownFormatOptions;
    pluginEditor?: PluginEditorHooks;
    pluginSyntax?: readonly MarkdownSyntaxRule[];
    pluginSerializers?: readonly MarkdownSerializer[];
    taskEdit?: PluginTaskEdit;
    onchange: (update: ViewUpdate, changedCharacters: number) => void;
    onrename?: (title: string) => Promise<void>;
    onselection: (position: number, counts: ReturnType<typeof selectionCounts>) => void;
    onnavigate: (link: VaultLink) => void;
    onwikisuggestions: (query: string, signal: AbortSignal) => Promise<WikiSuggestion[]>;
    oncreatelink: (path: string) => Promise<void>;
    onpaste: (source: PasteContext['source'] | 'pdf', details?: PdfImportDetails) => void;
    onattach: (files: AttachmentInput[], insert: (markdown: string) => boolean) => Promise<void>;
    allowAttachments?: boolean;
    attachmentLink?: (path: string) => string | undefined;
    imagePasteFolder?: string;
    ontoggleoverwrite: () => void;
    oncommanderror: (error: unknown) => void;
    onfindreplace: () => void;
    oncopy: (value: string) => Promise<void>;
    oninserttemplate: (slash?: SlashQuery, path?: string) => void | Promise<void>;
    slashTemplates?: readonly { path: string; shortcut: string }[];
    oninsertemoji: () => void;
    oninsertfootnote: () => void | Promise<void>;
    analyzeFootnotes?: NoteAnalysisClient['footnotes'];
    newFootnotePlacement?: FootnotePlacement;
    showFootnotePrompt?: boolean;
    transform?: PluginModule['paste'];
  } = $props();

  let canAttach = $derived(Boolean(vault || allowAttachments));

  let parent: HTMLDivElement;
  let editor = $state.raw<EditorView>();
  let tableState = $state.raw<EditorState>();
  const editorDoc = $derived(tableState?.doc);
  let footnotes = $state.raw<ReturnType<typeof editorFootnoteNotes>>([]);
  let lintResult = $state.raw<{ doc: Text; issues: (MarkdownIssue & { line: number })[] }>();
  let showWarnings = $state(false);
  let hasPluginFixes = $state(false);
  const updateWarnings = StateEffect.define<readonly MarkdownIssue[]>();
  const warnings = StateField.define({
    create: () => Decoration.none,
    update(previous, transaction) {
      const effect = transaction.effects.find((candidate) => candidate.is(updateWarnings));
      if (!effect) return previous.map(transaction.changes);
      return Decoration.set(effect.value.filter(({ from, to }) => from < to).map(({ from, to, message }) => Decoration.mark({
        class: 'cm-markdown-warning', attributes: { title: message },
      }).range(from, to)), true);
    },
    provide: (field) => EditorView.decorations.from(field),
  });
  let syncing = false;
  type PasteRange = { from: number; to: number };
  const pending = new Set<PasteRange>();
  const pasteMenu = pasteOptionsMenu(applyPasteChoice, () => showPasteOptions, (enabled) => onpasteoptionschange(enabled));
  let pasteRequest = 0;
  let imagePaste = $state.raw<{ image: AttachmentInput; folder: string; onchoose: (name?: string) => void }>();
  let lastPaste: { doc: EditorState['doc']; options: PasteOptions } | undefined;
  $effect(() => {
    if (editor && (readonly || fileChangePending)) {
      pasteMenu.dismiss(editor);
      clearAiReview(editor);
    }
  });
  let tablePasteDialog: HTMLDialogElement;
  let sizeDialog: HTMLDialogElement;
  let sizeSlash: SlashQuery | undefined;
  let size = $state({ columns: 3, rows: 3 });
  let tablePaste = $state.raw<{ view: EditorView; doc: EditorState['doc']; path: string; plan: ReturnType<typeof planTablePaste>; effects: TransactionSpec['effects'] }>();
  let tablePasteLimit = $state(40);
  let pdfJob: AbortController | undefined;
  let pdfProgress = $state.raw<PdfProgress>();
  const display = new Compartment();
  const access = new Compartment();
  const editorAccess = (locked: boolean) => [EditorState.readOnly.of(locked), EditorView.editable.of(!locked)];
  $effect(() => {
    const view = editor;
    if (view && view.state.readOnly !== readonly) view.dispatch({ effects: access.reconfigure(editorAccess(readonly)) });
  });
  const completion = new Compartment();
  const pluginAnalysis = new Compartment();
  const pluginKeys = new Compartment();
  const trustedExtensions = new Compartment();
  const pluginLanguage = new Compartment();
  const language = $derived(pluginSyntax.length ? markdownWithPluginSyntax(pluginSyntax) : markdownEditor);
  const markdownExtensions = $derived([language, livePluginMarkdown.of({ rules: pluginSyntax, serializers: pluginSerializers })]);
  const documentTitle = new Compartment();
  const colors = new Compartment();
  const vim = new Compartment();
  const vimEnabled = $derived(keyboard.vim && !readonly);
  const caretColor = $derived((vimEnabled ? caret.vimColor : undefined) ?? caret.color);
  let vimMode = $state<VimMode>();
  const vimBlocksTyping = $derived(vimMode !== undefined && vimMode !== 'Insert');

  export function claimsVimShortcut(event: KeyboardEvent) {
    return !!editor && vimClaimsShortcut(editor, event, keyboard.vimMappings);
  }
  const gutters = new Compartment();
  const writing = new Compartment();
  const numbering = lineNumbers();
  const folding = foldGutter({
    markerDOM(open) {
      const marker = document.createElement('span');
      marker.className = open ? 'fold-marker' : 'fold-marker is-folded';
      marker.title = open ? t('Fold line') : t('Unfold line');
      return marker;
    },
    domEventHandlers: {
      click: (_view, _line, event) => event.target instanceof Element && Boolean(event.target.closest('.cm-heading-gutter')),
    },
  });
  const foldArrows = [folding, liveFoldArrows.of(true)];
  const gutterExtensions = $derived([showLineNumbers ? numbering : [], showFoldArrows ? foldArrows : []]);
  const editorShortcuts = { find: openSearchPanel, undo, redo, fold: foldCode, unfold: unfoldCode, 'fold-all': foldAll, 'unfold-all': unfoldAll, 'delete-line': deleteLine };
  const remappedCommands = new Set(Object.values(editorShortcuts));
  const standardKeys = [...defaultKeymap, ...historyKeymap, ...searchKeymap, ...foldKeymap]
    .filter(({ run }) => !run || !remappedCommands.has(run));
  const attachments = new MarkdownAttachments();
  let hydrateLive: ((element: HTMLElement) => void) | undefined;
  const actionIcons = { Heading, Callout: MessageSquareText, List: ListChecks, Link: Link2, Block: CodeXml, Formatting: Type };
  function toolbarItems(icons: Record<string, typeof Bold>) {
    return Object.entries(icons).map(([id, icon]) => ({ id, icon, action: markdownActions.find((action) => action.id === id) }));
  }
  const inlineTools = toolbarItems({ 'insert-bold': Bold, 'insert-italic': Italic, 'insert-strikethrough': Strikethrough, 'insert-inline-code': CodeXml });
  const [boldTool, italicTool, strikeTool, codeTool] = inlineTools;
  const [highlightTool] = toolbarItems({ 'insert-highlight': Highlighter });
  const emojiShortcut = $derived(shortcutLabel(keyboard, 'insert-emoji'));
  const footnoteShortcut = $derived(shortcutLabel(keyboard, inlineFootnoteAction.id));
  const listTools = toolbarItems({ 'insert-bulleted-list': List, 'insert-numbered-list': ListOrdered, 'insert-task': ListChecks });
  listTools.splice(2, 0, { id: 'outline-list', icon: ListTree, action: listTools[1].action });
  const [quoteTool] = toolbarItems({ 'insert-quote': Quote });
  type ToolbarItem = (typeof inlineTools)[number];
  const highlightColors = [
    ['Yellow', '#facc1566'], ['Orange', '#fb923c66'], ['Red', '#ef444466'], ['Pink', '#ec489966'], ['Purple', '#a855f766'],
    ['Blue', '#3b82f666'], ['Cyan', '#06b6d466'], ['Green', '#22c55e66'], ['Lime', '#84cc1666'],
  ] as const;
  const textColors = [
    ['Yellow', 'yellow'], ['Orange', 'darkorange'], ['Red', 'red'], ['Pink', 'deeppink'], ['Purple', 'purple'],
    ['Blue', 'royalblue'], ['Cyan', 'cyan'], ['Green', 'green'], ['Lime', 'lime'], ['Teal', 'teal'],
  ] as const;
  const colorShades = [
    ['Gold', '#eab308'], ['Peach', '#fdba74'], ['Maroon', '#800000'], ['Brown', '#92400e'], ['Lavender', '#c4b5fd'],
    ['Navy', '#000080'], ['Sky blue', '#7dd3fc'], ['Forest green', '#166534'], ['Olive', '#808000'], ['Mint', '#86efac'],
  ] as const;
  const grayscaleColors = [
    ['White', '#ffffff', 'white'], ['Very light gray', '#eeeeee'], ['Light gray', '#d4d4d4'], ['Silver', '#c0c0c0'],
    ['Medium light gray', '#a3a3a3'], ['Gray', '#808080', 'gray'], ['Dark gray', '#666666'],
    ['Charcoal', '#444444'], ['Near black', '#222222'], ['Black', '#000000', 'black'],
  ] as const;
  const stylePalettes = {
    color: [
      { label: t("Colors"), swatches: [...textColors, ...colorShades] },
      { label: t("Grayscale"), swatches: grayscaleColors.map(([name, hex, keyword]) => [name, keyword ?? hex] as const) },
    ],
    backgroundColor: [
      { label: t("Colors"), swatches: [...highlightColors, ['Teal', '#14b8a666'] as const, ...colorShades.map(([name, hex]) => [name, `${hex}66`] as const)] },
      { label: t("Grayscale"), swatches: grayscaleColors.map(([name, hex]) => [name, `${hex}66`] as const) },
    ],
  };
  const styleLabels = $derived({ color: t('Text color'), backgroundColor: t('Highlight color'), fontSize: t('Font size') });
  type StyleField = keyof typeof styleLabels;
  let styleDialog = $state<HTMLDialogElement>();
  let styleTarget = $state.raw<{ field: StyleField; state: EditorState; selection: NonNullable<ReturnType<typeof textStyleSelection>> }>();
  let styleValue = $state('');
  let styleError = $state('');
  let colorContext: CanvasRenderingContext2D | null | undefined;
  let equationDialog: HTMLDialogElement;
  let equationTarget = $state.raw<{ doc: EditorState['doc']; path: string; from: number; markdown: string; display: boolean; text: string }>();
  let equationValue = $state('');
  let equationPreview = $derived.by(() => {
    const target = equationTarget;
    if (!target) return;
    const text = equationValue.trim();
    const start = target.markdown.indexOf(target.text, target.markdown.indexOf('$') + (target.display ? 2 : 1));
    const body = target.display && !target.markdown.includes('\n') && text.includes('\n') ? `\n${text}\n` : text;
    const markdown = target.markdown.slice(0, start) + body + target.markdown.slice(start + target.text.length);
    const parsed = target.display ? displayMathAt(markdown) : inlineMathAt(markdown);
    if (parsed?.raw !== markdown || parsed.text !== text) {
      return { error: target.display ? t('Enter an equation without the surrounding $$ delimiters.') : t('Enter a single-line equation without the surrounding $ delimiters.') };
    }
    try { return { markdown, html: sanitizeMarkdown(renderEquation(text, target.display)) }; }
    catch (error) {
      return { error: error instanceof Error && error.message === equationTooLong
        ? t('This equation is too long to render.') : String(error).slice(0, 300) };
    }
  });
  const controlsDisabled = $derived(fileChangePending && !quietFileChange);
  const toolbarDisabled = $derived(controlsDisabled || !tableState || tableState.selection.ranges.length !== 1);
  const scrollContext = $derived(distractionFree && typewriter ? writingContext : undefined);
  const styleSelection = $derived(tableState && toolbar !== 'hidden' ? textStyleSelection(tableState) : undefined);
  const activeAttributes = $derived(styleSelection?.attributes);
  const activeHeading = $derived(tableState && toolbar !== 'hidden' ? headingStyle(tableState) : undefined);
  const increaseLevel = $derived(levelEdit(tableState, 'indent'));
  const decreaseLevel = $derived(levelEdit(tableState, 'outdent'));
  const preview = livePreview(
    (element) => { if (element.isConnected) hydrateLive?.(element); },
    (link) => onnavigate(link),
    applyCheckbox,
    () => !readonly && !fileChangePending,
    pasteLiveTable,
    (number, returning) => returning ? t('Back to text for footnote {number}', { number }) : t('Footnote {number}', { number }),
    openEquation,
    (index) => `lode.table-layout.v1:${JSON.stringify([vault?.root ?? null, path, index])}`,
  );
  const autoFootnotes = automaticFootnotes(() => newFootnotePlacement, () => !readonly && !fileChangePending, () => showFootnotePrompt);
  const footnotePrompt = footnoteEditPrompt(() => t('Edit footnote'));

  $effect(() => {
    const view = editor;
    const extension = live ? [preview, autoFootnotes, headingMouseSelection, showFootnotePrompt ? footnotePrompt : [],
      listPattern ? liveListPattern.of(listPattern) : []] : [];
    view?.dispatch({ effects: display.reconfigure(extension) });
  });

  $effect(() => {
    const view = editor;
    if (!view) return;
    const enabled = vimEnabled;
    vimMode = enabled ? 'Normal' : undefined;
    view.dispatch({ effects: vim.reconfigure(enabled ? vimKeys(
      (mode) => vimMode = mode,
      () => keyboard.vimSystemClipboard === true && !readonly && !fileChangePending,
      (error) => oncommanderror(error),
    ) : []) });
  });

  $effect(() => {
    const extensions = gutterExtensions;
    editor?.dispatch({ effects: gutters.reconfigure(extensions) });
  });

  $effect(() => {
    const view = editor;
    if (!view) return;
    const effects = [writing.reconfigure([
      typewriter ? typewriterScrolling(!distractionFree) : [],
      scrollContext ? limitWritingContext(scrollContext) : [],
      !scrollContext && writingFocus !== 'off' ? dimOutsideWritingFocus(writingFocus) : [],
    ])];
    if (typewriter && !distractionFree) {
      effects.push(EditorView.scrollIntoView(view.state.selection.main.head, { y: 'center' }));
    }
    view.dispatch({ effects });
  });

  const watchNote: WatchMarkdownNote = (target, update) => {
    const snapshot = () => {
      const source = noteSource?.(target);
      if (source !== undefined || target !== path) return source;
      return typeof value === 'string' ? value : markdownSnapshot(value);
    };
    let source = untrack(snapshot);
    update(source);
    return $effect.root(() => {
      $effect(() => {
        const next = snapshot();
        if (next === source) return;
        source = next;
        untrack(() => update(next));
      });
    });
  };

  $effect(() => {
    const view = editor;
    if (!live || !view) return;
    const controller = new AbortController();
    const mount = createMarkdownHydrator(attachments, {
      path, resolver, vault, readNote, saveBlockEmbed: readonly ? undefined : saveBlockEmbed,
      searchEmbeds, baseEmbeds, canvasEmbeds, pluginRenderer,
      trustedMarkdown, pluginSyntax, pluginSerializers, listPattern, watchNote, signal: controller.signal, onLayout: () => view.requestMeasure(),
    });
    const hydrated = new WeakSet<HTMLElement>();
    hydrateLive = (root) => {
      if (hydrated.has(root)) return;
      hydrated.add(root);
      registerLiveMarkdownCleanup(root, () => {
        const cleanup = mount(root, 'live-preview');
        return () => { hydrated.delete(root); cleanup(); };
      });
    };
    untrack(() => {
      for (const block of view.contentDOM.querySelectorAll<HTMLElement>('.cm-live-block, .cm-live-asset, .cm-live-math, .cm-live-directive, .cm-live-table-value:has(*)')) hydrateLive?.(block);
    });
    return () => { controller.abort(); hydrateLive = undefined; };
  });

  $effect(() => {
    const values = headingColors;
    editor?.dispatch({ effects: colors.reconfigure(values ? liveHeadingColors.of(values) : []) });
  });

  $effect(() => {
    if (fileChangePending || readonly) cancelPdf();
  });

  $effect(() => {
    const view = editor;
    const target = value;
    if (!view || view.state.doc === target) return;
    const displayedText = markdownSnapshot(view.state.doc);
    const next = typeof target === 'string' ? target : markdownSnapshot(target);
    if (displayedText === next) return;
    let from = 0;
    let to = displayedText.length;
    let end = next.length;
    while (from < to && from < end && displayedText[from] === next[from]) from++;
    while (to > from && end > from && displayedText[to - 1] === next[end - 1]) { to--; end--; }
    syncing = true;
    try {
      view.dispatch({ changes: { from, to, insert: next.slice(from, end) }, annotations: Transaction.addToHistory.of(false) });
    } finally { syncing = false; }
  });

  $effect(() => {
    if (!heading || !editor) return;
    const anchor = Math.min(editor.state.doc.length, heading.from);
    revealRange(editor, anchor, heading.to);
  });

  $effect(() => {
    const view = editor;
    if (!view) return;
    if (!markdownLint || readonly) {
      lintResult = undefined;
      view.dispatch({ effects: updateWarnings.of([]) });
      return;
    }
    const doc = editorDoc;
    if (!doc) return;
    const syntax = pluginSyntax;
    const rules = markdownFormatOptions;
    const timer = setTimeout(() => {
      if (view.state.doc !== doc) return;
      const source = markdownSnapshot(doc);
      const issues = withMarkdownSyntax(syntax, () => lintMarkdown(source, rules))
        .map((issue) => ({ ...issue, line: view.state.doc.lineAt(issue.from).number }));
      lintResult = { doc, issues };
      view.dispatch({ effects: updateWarnings.of(issues) });
    }, 300);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    const view = editor;
    const complete = pluginEditor?.complete;
    const suggestions = pluginEditor?.suggestions;
    view?.dispatch({ effects: completion.reconfigure((complete || suggestions?.length) && !readonly && !fileChangePending
      ? pluginCompletion(path, complete, suggestions) : []) });
  });

  $effect(() => { editor?.dispatch({ effects: pluginLanguage.reconfigure(markdownExtensions) }); });

  $effect(() => {
    const view = editor;
    const analyze = pluginEditor?.analyze;
    const extensions = pluginEditor?.extensions ?? [];
    const effects = [
      pluginAnalysis.reconfigure(analyze ? [pluginDecorations, keymap.of(lintKeymap)] : []),
      pluginKeys.reconfigure([Prec.lowest(keymap.of(pluginEditor?.keybindings ?? [])), pluginEditorMarks(pluginEditor?.marks)]),
    ];
    try { view?.dispatch({ effects: [...effects, trustedExtensions.reconfigure(extensions)] }); }
    catch (error) {
      view?.dispatch({ effects: [...effects, trustedExtensions.reconfigure([])] });
      oncommanderror?.(t('Could not load a plugin editor extension: {reason}', { reason: String(error) }));
    }
  });

  $effect(() => {
    const view = editor;
    const analyze = pluginEditor?.analyze;
    const doc = editorDoc;
    const note = path;
    const pending = fileChangePending;
    if (!view || !analyze || pending || !doc || doc.length > 256 * 1024) return;
    const controller = new AbortController();
    let applied = false;
    const timer = setTimeout(() => {
      if (view.state.doc !== doc) return;
      const source = markdownSnapshot(doc);
      void analyze({ path: note, markdown: source }, controller.signal).then((results) => {
        if (controller.signal.aborted || view.state.doc !== doc) return;
        const { diagnostics, decorations } = editorPluginResults(source, results, (view) =>
          editor === view && view.dom.isConnected && !readonly && !fileChangePending && !view.state.readOnly && !view.compositionStarted);
        view.dispatch(setDiagnostics(view.state, diagnostics));
        view.dispatch({ effects: setPluginDecorations.of(decorations) });
        hasPluginFixes = diagnostics.some(({ actions }) => Boolean(actions?.length));
        applied = true;
      }).catch(() => { /* Failed hooks are recorded in the plugin log. */ });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
      if (applied && editor === view) {
        hasPluginFixes = false;
        view.dispatch(setDiagnostics(view.state, []));
        view.dispatch({ effects: setPluginDecorations.of([]) });
      }
    };
  });

  function revealRange(view: EditorView, anchor: number, to?: number) {
    const effects = [EditorView.scrollIntoView(anchor, { y: 'start', yMargin: 32 })];
    foldedRanges(view.state).between(anchor, anchor, (from, to) => {
      if (from < anchor && anchor <= to) effects.push(unfoldEffect.of({ from, to }));
    });
    const head = Math.min(view.state.doc.length, to ?? anchor);
    view.dispatch({ selection: { anchor, head }, effects });
    if (to !== undefined) view.focus();
  }

  function openWarning(issue: MarkdownIssue) {
    if (!editor || fileChangePending || lintResult?.doc !== editor.state.doc) return;
    // Reveal Live Preview syntax before selecting the exact warning range.
    editor.focus();
    revealRange(editor, issue.from, issue.to);
  }

  export function applySourceChange(change: SectionChange, source: string) {
    const { anchor, ...changes } = change;
    return applySourceEdits([changes], source, anchor);
  }

  export function sourceSelection() {
    if (!editor || readonly || fileChangePending || editor.compositionStarted || editor.state.selection.ranges.length !== 1) return;
    const { from, to } = editor.state.selection.main;
    return { note: markdownSnapshot(editor.state.doc), selection: { from, to }, inTable: Boolean(tableAt(editor.state, from)) };
  }

  export function footnoteNotes() {
    return footnotes;
  }

  export function insertMarkdownBlock(markdown: string, source: string, position: number, bodyStart: number) {
    if (!editor) return false;
    const { state } = editor;
    if (markdownSnapshot(state.doc) !== source) return false;
    const tree = syntaxTree(state);
    const at = Math.max(bodyStart, position);
    let node = tree.resolve(at, 1);
    if (!node.parent) node = tree.resolve(at, -1);
    while (node.parent?.parent) node = node.parent;
    const from = Math.max(bodyStart, state.doc.lineAt(node.parent ? node.from : at).from);
    const insert = attachmentBlock(markdown, source.slice(Math.max(0, from - 2), from), source.slice(from, from + 2));
    return applySourceEdits([{ from, insert }], source, from + insert.length);
  }

  export function pluginSelection() {
    const view = editor;
    if (!view?.dom.isConnected || readonly || fileChangePending || view.state.readOnly
        || view.compositionStarted || view.state.selection.ranges.length !== 1) return;
    const { doc, selection } = view.state;
    const { from, to } = selection.main;
    return {
      from, to,
      text: () => doc.sliceString(from, to),
      replace(markdown: string) {
        if (editor !== view || !view.dom.isConnected || readonly || fileChangePending || view.state.readOnly
            || view.compositionStarted || view.state.doc !== doc || !view.state.selection.eq(selection)) return false;
        const insert = view.state.toText(markdown);
        view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length },
          annotations: isolateHistory.of('full'), scrollIntoView: true, userEvent: 'input.plugin' });
        return true;
      },
    };
  }

  export function pluginSelections() {
    const view = editor;
    if (!view?.dom.isConnected || readonly || fileChangePending || view.state.readOnly || view.compositionStarted) return;
    const { doc, selection } = view.state;
    return {
      mainIndex: selection.mainIndex,
      ranges: selection.ranges,
      length: doc.length,
      text: (from: number, to: number) => doc.sliceString(from, to),
      transact(input: unknown, result?: PluginEditorRanges | null) {
        if (editor !== view || !view.dom.isConnected || readonly || fileChangePending || view.state.readOnly
            || view.compositionStarted || view.state.doc !== doc || !view.state.selection.eq(selection)) return false;
        const transaction = pluginEditorTransaction(view.state, input, result);
        view.dispatch({ ...transaction, scrollIntoView: true,
          annotations: transaction.changes.empty ? undefined : isolateHistory.of('full'),
          userEvent: transaction.changes.empty ? 'select.plugin' : 'input.plugin' });
        return true;
      },
    };
  }

  export function applySourceEdits(changes: { from: number; to?: number; insert: string }[], source: string, anchor?: number) {
    if (!editor?.dom.isConnected || readonly || fileChangePending || editor.compositionStarted || markdownSnapshot(editor.state.doc) !== source) return false;
    editor.dispatch({ changes, selection: anchor === undefined ? undefined : { anchor },
      annotations: isolateHistory.of('full'), scrollIntoView: anchor !== undefined });
    return true;
  }

  export function restoreOrder(redoChange: boolean) {
    return editor ? (redoChange ? redo : undo)(editor) : false;
  }

  export function shortcutTarget(id: EditorShortcutId, target: Element) {
    const view = editor;
    const tableHistory = (id === 'undo' || id === 'redo') && target.classList.contains('cm-live-table-input');
    return Boolean(view && view.dom.contains(target) &&
      (id === 'find' || (view.contentDOM.contains(target) && (tableHistory || !target.closest('input, button')))));
  }

  export function findInNote() {
    return editor && !editor.compositionStarted ? openSearchPanel(editor) : false;
  }

  export function cursorLine() {
    const state = tableState;
    return state?.doc.lineAt(state.selection.main.head).number;
  }

  export function goToLine() {
    if (editor && !editor.compositionStarted) gotoLine(editor);
  }

  export function runShortcut(id: EditorShortcutId, target: Element, repeat: boolean) {
    const view = editor;
    if (!view || view.compositionStarted || !shortcutTarget(id, target)) return false;
    if (id === 'find' && findInLiveTable(target)) return true;
    switch (id) {
      case 'overwrite':
        if (!repeat && !readonly && !fileChangePending) ontoggleoverwrite();
        break;
      case 'insert-emoji':
        if (!repeat && !readonly && !fileChangePending) oninsertemoji();
        break;
      case 'insert-inline-footnote':
        if (!repeat) insertAction(inlineFootnoteAction);
        break;
      case 'insert-named-footnote':
        if (!repeat && !readonly && !fileChangePending && view.state.selection.ranges.length === 1) void oninsertfootnote();
        break;
      case 'insert-bold':
      case 'insert-italic':
      case 'insert-highlight':
      case 'insert-strikethrough':
      case 'insert-inline-code':
      case 'insert-markdown-comment':
        if (!repeat) useToolbar({ id, action: markdownActions.find((action) => action.id === id) });
        break;
      case 'insert-link':
      case 'insert-wiki-link': {
        const action = markdownActions.find((action) => action.id === id);
        if (!repeat && action) insertAction(action);
        break;
      }
      case 'paste-normal':
      case 'paste-plain':
      case 'paste-html':
      case 'paste-table':
      case 'paste-code-block':
      case 'paste-quote':
      case 'paste-attachment': {
        const action = pasteShortcuts.find((shortcut) => shortcut.id === id);
        if (!repeat && action) void paste(view, action.mode).catch(oncommanderror);
        break;
      }
      case 'show-paste-options':
        if (!repeat) reopenPasteOptions(view);
        break;
      case 'set-heading-1':
      case 'set-heading-2':
      case 'set-heading-3':
      case 'set-heading-4':
      case 'set-heading-5':
      case 'set-heading-6':
        if (!repeat) setHeading(Number(id.at(-1)));
        break;
      default:
        editorShortcuts[id](view);
    }
    return true;
  }

  export function remeasure() {
    editor?.requestMeasure();
  }

  export function focus() {
    editor?.focus();
  }

  export function selectedRange() {
    const selection = editor?.state.selection;
    if (selection?.ranges.length === 1 && !selection.main.empty) {
      const { from, to } = selection.main;
      return { from, to };
    }
  }

  export function aiTarget() {
    const state = editor?.state;
    if (!state || state.selection.ranges.length !== 1) return;
    const { from, to } = state.selection.main;
    return { document: state.doc, from, to, selection: state.sliceDoc(from, to) };
  }

  export function aiSelectionIsCode() {
    const state = editor?.state;
    if (!state || state.selection.ranges.length !== 1 || state.selection.main.empty) return false;
    const { from, to } = state.selection.main;
    const start = syntaxTree(state).resolveInner(from, 1);
    for (let node: typeof start | null = start; node; node = node.parent) {
      if (node.to >= to && ['FencedCode', 'CodeBlock', 'InlineCode'].includes(node.name)) return true;
    }
    return false;
  }

  export function insertAiResult(target: NonNullable<ReturnType<typeof aiTarget>>, markdown: string, replaceSelection = false) {
    const view = editor;
    if (!view?.dom.isConnected || readonly || fileChangePending || view.state.readOnly ||
      view.compositionStarted || view.state.doc !== target.document) return false;
    if (replaceSelection && target.from === target.to) return false;
    const from = replaceSelection ? target.from : target.to;
    const insert = view.state.toText(markdown);
    view.dispatch({ changes: { from, to: target.to, insert }, selection: { anchor: from + insert.length },
      annotations: isolateHistory.of('full'), scrollIntoView: true, userEvent: 'input.ai' });
    return true;
  }

  export function reviewAiResult(target: NonNullable<ReturnType<typeof aiTarget>>, markdown: string, active: () => boolean) {
    const view = editor;
    if (!view?.dom.isConnected || readonly || fileChangePending || view.state.readOnly ||
      view.compositionStarted || view.state.doc !== target.document || target.from === target.to) return false;
    return showAiReview(view, target.from, target.to, view.state.toText(markdown).toString(), () => {
      if (active() && editor === view) insertAiResult(target, markdown, true);
    });
  }

  export function setTask(source: string, offset: number, checked: boolean) {
    const view = editor;
    return Boolean(view && markdownSnapshot(view.state.doc) === source && applyCheckbox(view, offset, checked));
  }

  function applyCheckbox(view: EditorView, offset: number, checked: boolean) {
    if (editor !== view || readonly || fileChangePending) return false;
    try { return setEditorTask(view, offset, checked, taskEdit); }
    catch (error) { oncommanderror(error); return false; }
  }

  export function taskCommandTarget() {
    return tableState?.selection.ranges.length === 1 ? editorTaskTarget(tableState) : undefined;
  }

  export function editTask(action: 'toggle' | 'cycle' | 'convert') {
    const view = editor;
    if (!view || readonly || fileChangePending || view.state.readOnly || view.compositionStarted || view.state.selection.ranges.length !== 1) return;
    const state = view.state;
    const target = editorTaskTarget(state);
    if (!target || target.checkbox === (action === 'convert')) return;
    try {
      const { content, status } = target;
      const next = action === 'cycle' ? nextTaskStatus(status) : action === 'toggle' && status !== 'done' ? 'done' : 'todo';
      let changes;
      const cycle: { label?: string } | undefined = action === 'cycle' ? {} : undefined;
      if (action === 'convert') changes = [{ from: content, insert: `${target.hasListSpacing ? '' : ' '}[ ] ` }];
      else {
        const source = markdownSnapshot(state.doc);
        const planned = taskEdit?.(source, content + 1, next, cycle);
        changes = planned ?? editBasicTaskStatus(state, target, next);
      }
      if (!changes.length) return;
      view.dispatch({ changes, annotations: isolateHistory.of('full'), scrollIntoView: true, userEvent: 'input.task' });
      view.focus();
      return cycle?.label ? { label: cycle.label } : next;
    } catch (error) { oncommanderror(error); }
  }

  export function insertionCommands(): EditorPaletteEntry[] {
    return tableState ? editorCommands(tableState) : [];
  }

  export function editingCommands(): PaletteEntry[] {
    const view = editor;
    const state = tableState;
    if (!view || !state || readonly || fileChangePending) return [];
    return shortcutCatalog.flatMap<PaletteEntry>((shortcut) => {
      const { id, title, group } = shortcut;
      if ('level' in shortcut && state.selection.ranges.length === 1) {
        return [{ id, title, detail: 'Editor', icon: Heading, run: () => { if (view === editor) setHeading(shortcut.level); } }];
      }
      if (id === 'insert-emoji' && state.selection.ranges.length === 1) {
        return [{ id, title, detail: 'Editor', icon: Smile, keywords: 'search emoji smiley emoticon', run: oninsertemoji }];
      }
      if (id === 'insert-named-footnote' && state.selection.ranges.length === 1) {
        return [{ id, title, detail: 'Editor', icon: Asterisk, keywords: 'add citation endnote reference definition', run: oninsertfootnote }];
      }
      if (group !== 'Editor' || (id !== 'overwrite' && !(id in editorShortcuts))) return [];
      const unavailable = id === 'undo' && !undoDepth(state) ? t('No edits to undo in the active note.')
        : id === 'redo' && !redoDepth(state) ? t('No edits to redo in the active note.') : undefined;
      return [{ id, title, detail: 'Editor', unavailable, icon: id === 'find' ? Search : FileText, run: () => {
        if (view !== editor || view.compositionStarted || readonly || fileChangePending) return;
        view.focus();
        runShortcut(id, view.contentDOM, false);
      } }];
    });
  }

  export function hasTableTransform(id: string) {
    return (id === 'trim' || tableTransform(id)) && !!selectedTable(editor);
  }

  export function trimTableSelection() {
    selectedTable(editor)?.format('trim');
  }

  export function transformSelection(edit: (typeof selectionEditCommands)[number]['edit'], id: string) {
    const view = editor;
    if (!view || readonly || fileChangePending || view.state.readOnly || view.compositionStarted) return;
    if (selectedTable(view)?.format(id)) return;
    const change = edit(view.state);
    if (change) view.dispatch({ ...change, annotations: isolateHistory.of('full'), scrollIntoView: true, userEvent: 'input.command' });
    view.focus();
  }

  export function pasteCommands(): PaletteEntry[] {
    const view = editor;
    if (!view || readonly || fileChangePending) return [];
    return [
      ...pasteShortcuts.filter(({ mode }) => mode !== 'attachment' || canAttach).map(({ mode, id, title, keywords }) => ({
        id, title, keywords, detail: 'Clipboard', icon: ClipboardPaste, run: () => {
          view.focus();
          return paste(view, mode);
        },
      })),
      { id: 'show-paste-options', title: 'Show paste options', detail: 'Clipboard', icon: ClipboardPaste,
        keywords: 'last paste format choose popup', run: () => { view.focus(); reopenPasteOptions(view); } },
    ];
  }

  function slashCommands(state: EditorState): EditorPaletteEntry[] {
    const entries = editorCommands(state);
    if (vault && entries.length) for (const { path, shortcut } of slashTemplates) {
      entries.push({ id: `template:${path}`, title: shortcut, detail: path, icon: FileText,
        run: slash => oninserttemplate(slash, path) });
    }
    return entries;
  }

  function editorCommands(state: EditorState): EditorPaletteEntry[] {
    if (readonly || fileChangePending || state.selection.ranges.length !== 1) return [];
    const entries = markdownActions.map((action): EditorPaletteEntry => ({
      id: action.id, title: commandLabel(action.title), detail: commandLabel(action.detail), keywords: action.keywords, icon: actionIcons[action.detail],
      run: (slash) => insertAction(action, slash),
    }));
    const table = tableEntries(state).find(({ id }) => id === 'table-insert');
    if (table) {
      entries.splice(3, 0, table);
      entries.push(...[2, 3, 4].map((columns): EditorPaletteEntry => ({
        id: `insert-table-${columns}`, title: t('Insert {columns}-column table', { columns }), detail: 'Markdown table', icon: Table2,
        keywords: `grid ${columns} columns`, run: (slash) => editTable('insert', slash, columns),
      })));
    }
    if (vault) entries.splice(5, 0, { id: 'insert-template', title: t('Insert template'), detail: 'Templates', icon: FileText,
      keywords: 'reuse markdown snippet', run: (slash) => oninserttemplate(slash) });
    return entries;
  }

  function insertAction(action: MarkdownAction, slash?: SlashQuery) {
    const view = editor;
    if (!view || readonly || fileChangePending || view.compositionStarted) return;
    if (!slash && selectedTable(view)?.format(action.id)) return;
    const change = insertMarkdownAction(view.state, action, language.language.parser, slash);
    if (change) {
      view.dispatch({ ...change, annotations: isolateHistory.of('full'), userEvent: 'input.command' });
      view.focus();
    }
  }

  export function insertTemplate({ markdown, cursor }: RenderedTemplate, target: NonNullable<ReturnType<typeof sourceSelection>>, slash?: SlashQuery) {
    const view = editor;
    if (!view?.dom.isConnected || readonly || fileChangePending || view.compositionStarted || markdownSnapshot(view.state.doc) !== target.note ||
      (slash && !matchesSlashQuery(view.state, slash))) return false;
    if (!markdown && !slash && cursor === undefined) return true;
    const { from, to } = slash ?? target.selection;
    const insert = view.state.toText(markdown);
    view.dispatch({
      changes: { from, to, insert }, selection: { anchor: from + (cursor ?? insert.length) },
      annotations: isolateHistory.of('full'), scrollIntoView: true, userEvent: 'input.template',
    });
    return true;
  }

  export function placeNoteCursor(cursor: number) {
    if (!editor?.dom.isConnected || readonly || fileChangePending || cursor > editor.state.doc.length) return;
    revealRange(editor, cursor);
    editor.focus();
  }

  export function tableActions() {
    return tableState ? tableEntries(tableState) : [];
  }

  function tableEntries(state: EditorState): EditorPaletteEntry[] {
    if (readonly || fileChangePending) return [];
    const commands = tableCommands(state);
    const entries: EditorPaletteEntry[] = commands.map(({ id, label }) => ({
      id: `table-${id}`, title: commandLabel(label), detail: 'Markdown table', icon: Table2, run: (slash) => editTable(id, slash),
    }));
    const { from, to: selectionEnd } = state.selection.main;
    const to = selectionEnd > from && state.doc.lineAt(selectionEnd).from === selectionEnd ? selectionEnd - 1 : selectionEnd;
    if (from !== to && commands.some(({ id }) => id === 'insert')) {
      const conversion = selectionTable(state.sliceDoc(from, to), t('Item'), t('Detail'));
      if (conversion) entries.push({
        id: 'table-convert', icon: Table2, detail: 'Markdown table',
        title: conversion.list ? t('Convert list to table') : t('Convert delimited text to table'),
        run: () => {
          const view = editor;
          if (!view || readonly || fileChangePending || view.state.doc !== state.doc) return;
          const before = state.doc.lineAt(from).from < from ? '\n\n' : '';
          const after = state.doc.lineAt(to).to > to ? '\n\n' : '';
          view.focus();
          view.dispatch({ changes: { from, to, insert: before + conversion.markdown + after },
            selection: { anchor: from + before.length + 2 }, annotations: isolateHistory.of('full'), userEvent: 'input.table' });
        },
      });
    }
    return entries;
  }

  function editTable(command: TableCommand, slash?: SlashQuery, columns?: number, height = 3) {
    const view = editor;
    if (!view || readonly || fileChangePending || view.compositionStarted) return;
    if (command === 'paste') return paste(view, 'table');
    if (command === 'insert' && !columns) {
      sizeSlash = slash;
      size = { columns: defaultTableColumns, rows: 3 };
      sizeDialog.showModal();
      sizeDialog.querySelectorAll('button')[18]?.focus();
      return;
    }
    const change = command === 'insert' ? insertCommandTable(view.state, columns ?? defaultTableColumns, slash, height) : runTableCommand(view.state, command);
    if (change === undefined) return;
    view.focus();
    if (typeof change === 'string') return oncopy(change);
    view.dispatch({ ...change, annotations: isolateHistory.of('full'), userEvent: 'input.table' });
    if (live && command !== 'leave-table') focusLiveTableCell(view);
  }

  function tableNavigation(direction: Parameters<typeof navigateTable>[1] | 'leave') {
    return (view: EditorView) => {
      if (fileChangePending || view.compositionStarted) return false;
      const change = direction === 'leave' ? leaveTable(view.state) : direction === 'row' ? enterTable(view.state) : navigateTable(view.state, direction);
      if (!change) return false;
      view.dispatch({ ...change, userEvent: 'input.table' });
      if (live && direction !== 'leave') focusLiveTableCell(view);
      return true;
    };
  }

  function canPaste(view: EditorView, range?: PasteRange) {
    return editor === view && view.dom.isConnected && !readonly && !fileChangePending && (!range || pending.has(range));
  }

  function previewTablePaste(view: EditorView, plan: ReturnType<typeof planTablePaste>) {
    if (tablePasteDialog.open) return;
    flushSync(() => {
      tablePaste = { view, doc: view.state.doc, path, plan, effects: selectedTable(view)?.selectionEffect() };
      tablePasteLimit = 40;
    });
    tablePasteDialog.showModal();
    tablePasteDialog.querySelector<HTMLButtonElement>('button[value="cancel"]')?.focus();
  }

  function pasteLiveTable(view: EditorView, input: ClipboardEvent | ClipboardContent, table: Table, row: number, column: number,
    range?: TableCellRange, mode?: 'values' | 'unformatted') {
    if (!canPaste(view)) return;
    const event = input instanceof ClipboardEvent ? input : undefined;
    if (event && (event.defaultPrevented || !event.clipboardData)) return;
    const contents = input instanceof ClipboardEvent ? transferClipboard(input.clipboardData!) : input;
    const source = mode === 'values' && contents.text ? { ...contents, html: '' } : contents;
    let grid = clipboardTableGrid(source) ?? (range && readClipboardTableRow(contents.text));
    if (!grid && range && contents.text) {
      const text = contents.text.replace(/\r\n?|\n/g, ' ');
      grid = [[mode === 'values' ? escapeCellText(text) : text]];
    }
    if (!grid) return;
    event?.preventDefault();
    if (mode) grid = grid.map(values => values.map(value =>
      value === null ? null : escapeCellText(stripMarkdownFormatting(value).replace(/\r\n?|\n/g, ' '))));
    const plan = planTablePaste(view.state, table, grid, row, column, range);
    if (!plan.cells.length) return;
    const fitsSelection = range && row + grid.length - 1 <= range.bottom && column + grid[0].length - 1 <= range.right &&
      !plan.addedRows && !plan.addedColumns;
    if (!plan.overwritten && (!previewTablePastes || fitsSelection)) {
      view.dispatch({ ...plan.change, effects: selectedTable(view)?.selectionEffect(), annotations: isolateHistory.of('full'), userEvent: 'input.paste' });
    } else previewTablePaste(view, plan);
  }

  function openEquation(view: EditorView, from: number, markdown: string, display: boolean) {
    if (view !== editableView() || view.state.sliceDoc(from, from + markdown.length) !== markdown) return;
    const equation = display ? displayMathAt(markdown) : inlineMathAt(markdown);
    if (!equation) return;
    flushSync(() => {
      equationTarget = { doc: view.state.doc, path, from, markdown, display, text: equation.text };
      equationValue = equation.text;
    });
    equationDialog.showModal();
  }

  function applyEquation() {
    const view = editableView();
    const target = equationTarget;
    const markdown = equationPreview?.markdown;
    if (!target || markdown === undefined) return;
    equationDialog.close();
    if (!view || view.state.doc !== target.doc || path !== target.path) {
      oncommanderror(new Error(t('The note changed. Reopen the equation to edit it.')));
      return;
    }
    if (markdown !== target.markdown) {
      view.dispatch({ changes: { from: target.from, to: target.from + target.markdown.length, insert: markdown },
        annotations: isolateHistory.of('full'), userEvent: 'input.equation' });
    }
    view.focus();
  }

  function applyTablePaste() {
    const target = tablePaste;
    if (!target) return;
    const { view, doc, plan } = target;
    if (!canPaste(view) || target.path !== path || view.state.doc !== doc) {
      tablePasteDialog.close();
      oncommanderror(new Error(t('The note changed. Paste again into the current table.')));
      return;
    }
    view.dispatch({ ...plan.change, effects: target.effects, annotations: isolateHistory.of('full'), userEvent: 'input.table' });
    tablePasteDialog.close();
    if (!view.dom.contains(document.activeElement)) view.focus();
  }

  function closeTablePaste() {
    if (tablePasteDialog.open) return;
    const target = tablePaste;
    tablePaste = undefined;
    if (target && target.path === path && canPaste(target.view) && !target.view.dom.contains(document.activeElement)) target.view.focus();
  }

  function insertPaste(view: EditorView, range: PasteRange, markdown: string, block: boolean,
    userEvent = 'input.paste', formats?: ClipboardFormats, format = 'normal') {
    if (!markdown || editor !== view || !view.dom.isConnected || readonly || !pending.has(range)) return false;
    let { from, to } = range;
    if (block) markdown = attachmentBlock(markdown, view.state.sliceDoc(Math.max(0, from - 2), from),
      view.state.sliceDoc(to, Math.min(view.state.doc.length, to + 2)));
    let insert = view.state.toText(markdown);
    if (live && userEvent === 'input.paste' && /^[ \t]*\d{1,9}[.)][ \t]/m.test(markdown)) {
      const line = view.state.doc.lineAt(from);
      // Replace the empty marker created by Enter instead of pasting "4. 1. ...".
      if (from === to && from === line.to && /^\d{1,9}[.)][ \t]/.test(markdown)
        && /^[ \t]*\d{1,9}[.)][ \t]+$/.test(line.text) && listItemOnLine(view.state, line.from)) {
        from = line.from + line.text.search(/\d/);
      }
      insert = preservePastedNumbers(view.state, from, to, insert, !!listPattern?.some((marker) => marker !== '1'));
    }
    const end = from + insert.length;
    view.dispatch({ changes: { from, to, insert }, selection: { anchor: end },
      annotations: userEvent === 'input.attach' ? isolateHistory.of('full') : undefined, scrollIntoView: true, userEvent });
    if (formats?.choices.length) lastPaste = { doc: view.state.doc, options: {
      ...formats, format, from, to: end, anchor: from + insert.toString().trimEnd().length,
    } };
    return true;
  }

  function reopenPasteOptions(view: EditorView) {
    if (!canPaste(view) || lastPaste?.doc !== view.state.doc || view.state.selection.main.head !== lastPaste.options.to) return;
    if (!pasteMenu.isOpen(view)) view.dispatch({ effects: [
      pasteMenu.setOptions.of(lastPaste.options),
      EditorView.announce.of(t('Paste options available. Use the arrow keys and Enter to choose, or Escape to dismiss.')),
    ] });
  }

  function openAutomaticPasteOptions(view: EditorView, request: number) {
    if (showPasteOptions && request === pasteRequest && view.hasFocus) reopenPasteOptions(view);
  }

  async function pasteAttachments(view: EditorView, range: PasteRange, files: AttachmentInput[], request?: number) {
    const restoreFocus = view.hasFocus;
    const folder = imagePasteFolder;
    const [image] = files;
    if (folder !== undefined && files.length === 1 && imageType(image.name)) {
      if (imagePaste) return;
      const target = path;
      const project = vault;
      const operation = pasteRequest;
      const name = await new Promise<string | undefined>((onchoose) => {
        imagePaste = { image, folder, onchoose };
      });
      imagePaste = undefined;
      if (!name || path !== target || vault !== project || imagePasteFolder !== folder
        || operation !== pasteRequest || !canPaste(view, range)) return;
      files = [{ ...image, name }];
    }
    await onattach(files, (markdown) => {
      if (request === undefined || request !== pasteRequest) return insertPaste(view, range, markdown, true);
      const parts = markdown.split('\n\n');
      const links = parts.map((part) => part.replace(/^!(?=\[)/, ''));
      const embeds = parts.map((part, index) => part.startsWith('[') && files[index] && mediaKind(files[index].name) ? `!${part}` : part).join('\n\n');
      const choices: ClipboardChoice[] = [
        { id: 'file-links', label: t("Attachment links"), markdown: links.join('\n\n'), block: true },
        { id: 'file-list', label: t("List attachment links"), markdown: links.map((link) => `- ${link}`).join('\n'), block: true, advanced: true },
      ];
      if (embeds !== links.join('\n\n')) choices.push({ id: 'file-embeds', label: t("Embed attachments"), markdown: embeds, block: true });
      const formats: ClipboardFormats = { kind: 'attachments', choices };
      const chosen = resolvePasteFormat(markdown, true, formats);
      return insertPaste(view, range, chosen.markdown, chosen.block, 'input.paste', formats, chosen.id);
    });
    // The editor becomes inert during the file write. Return focus so undo works right away.
    if (restoreFocus && canPaste(view, range) && view.dom.ownerDocument.activeElement === view.dom.ownerDocument.body) view.focus();
    if (request !== undefined) openAutomaticPasteOptions(view, request);
  }

  function applyPasteChoice(view: EditorView, target: PasteOptions, choice: ClipboardChoice) {
    if (!canPaste(view)) return;
    if ('template' in choice) {
      view.dispatch({ selection: { anchor: target.from, head: target.to } });
      void oninserttemplate();
      return;
    }
    const range = { from: target.from, to: target.to };
    pending.add(range);
    if ('files' in choice) {
      if (canAttach) {
        void pasteAttachments(view, range, choice.files).catch(oncommanderror).finally(() => pending.delete(range));
        return;
      }
    } else if (choice.block || view.state.sliceDoc(range.from, range.to) !== choice.markdown) {
      insertPaste(view, range, choice.markdown, choice.block ?? false, 'input.paste', target, choice.id);
    }
    pending.delete(range);
  }

  function resolvePasteFormat(markdown: string, block: boolean, formats: ClipboardFormats | undefined) {
    if (formats?.choices.length) formats.choices.unshift({ id: 'normal', label: t("Use normal format"), markdown, block });
    const preferred = formats && preferredPasteFormat(formats.kind);
    const choice = preferred ? formats?.choices.find((option) => option.id === preferred) : undefined;
    if (choice && 'markdown' in choice && (choice.markdown !== markdown || Boolean(choice.block) !== block)) {
      return { id: choice.id, markdown: choice.markdown, block: Boolean(choice.block) };
    }
    return { id: 'normal', markdown, block };
  }

  function clipboardWikiEmbed(text: string) {
    const source = text.trim();
    const match = wikiSyntax.exec(source);
    if (match?.[0] === source && !match[1] && resolver.resolve(path, { target: match[2].trim(), wiki: true })) return `!${source}`;
  }

  function describePaste(clipboard: ClipboardContent, selection = '') {
    try {
      return clipboardChoices(clipboard, selection, canAttach, clipboardWikiEmbed(clipboard.text), markdownFormatOptions, Boolean(vault));
    } catch { /* Keep normal paste available if alternate formats can't be prepared. */ }
  }

  async function paste(view: EditorView, mode: PasteMode, input?: ClipboardContent) {
    if (!canPaste(view)) return;
    const request = ++pasteRequest;
    lastPaste = undefined;
    pasteMenu.dismiss(view);
    const { from, to } = view.state.selection.main;
    const doc = view.state.doc;
    const table = mode === 'smart' || mode === 'table' ? tablePasteTarget(view.state) : undefined;
    const range = { from, to };
    pending.add(range);
    try {
      const clipboard = input ?? await readClipboard(mode);
      if (!canPaste(view, range)) return;
      if (table) {
        const grid = clipboardTableGrid(clipboard, mode === 'table');
        if (grid) {
          if (doc !== view.state.doc) throw new Error(t('The note changed. Paste again into the current table.'));
          const plan = planTablePaste(view.state, table, grid);
          if (plan.overwritten || mode === 'table' || previewTablePastes) previewTablePaste(view, plan);
          else view.dispatch({ ...plan.change, annotations: isolateHistory.of('full'), userEvent: 'input.paste' });
          return;
        }
        if (mode === 'table') throw new Error(t('No rectangular table on the clipboard.'));
      }
      if (mode === 'attachment') {
        if (!canAttach) throw new Error(t('Open a project to save an attachment.'));
        if (!clipboard.files.length) throw new Error(t('No files or images on the clipboard.'));
        await pasteAttachments(view, range, clipboard.files);
        return;
      }
      const selection = view.state.sliceDoc(range.from, range.to);
      const result = preparePaste(mode, clipboard, selection);
      if (mode === 'smart' && clipboard.files.length && !result?.preferText) {
        // Preserve a rich selection even if the clipboard also supplies a file representation.
        const richSelection = result?.data.source === 'html' && !isStandaloneImage(result.data.markdown);
        if (!richSelection) {
          const [{ file }] = clipboard.files;
          if (clipboard.files.length === 1 && isPdfFile(file)) return await pastePdf(view, clipboard.files[0], range, request);
          if (canAttach) {
            await pasteAttachments(view, range, clipboard.files, request);
            return;
          }
        }
      }
      if (!result?.data.markdown) {
        if (mode === 'table') throw new Error(t('No rectangular table on the clipboard.'));
        if (mode === 'html') throw new Error(t('No HTML on the clipboard.'));
        return;
      }
      const { data } = result;
      let markdown = data.markdown;
      if (mode === 'smart' && transform && !result.preferText) {
        try {
          const output = transform(data);
          markdown = typeof output === 'string' ? output : await output;
        }
        catch { /* Keep the original Markdown if the transform fails. */ }
      }
      if (!canPaste(view, range)) return;
      const block = result.block ?? (data.source === 'html' && /^(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|>\s?|```|~~~|\|.+\|$|<table\b)/m.test(markdown));
      const formats = mode === 'smart' && request === pasteRequest ? describePaste(clipboard, selection) : undefined;
      const chosen = resolvePasteFormat(markdown, block, formats);
      if (insertPaste(view, range, chosen.markdown, chosen.block, 'input.paste', formats, chosen.id)) {
        if (mode !== 'html' && chosen.id !== 'html') onpaste(data.source);
        openAutomaticPasteOptions(view, request);
      }
    } finally {
      pending.delete(range);
    }
  }

  function cancelPdf() {
    pdfJob?.abort();
    pdfJob = undefined;
    pdfProgress = undefined;
  }

  async function pastePdf(view: EditorView, attachment: AttachmentInput, range: PasteRange, request: number) {
    cancelPdf();
    const job = new AbortController();
    pdfJob = job;
    pdfProgress = { phase: 'open' };
    const ocr = pdfOcr;
    try {
      const { text, ...details } = await importPdfFile(attachment.file, job.signal, (progress) => {
        if (pdfJob === job) pdfProgress = progress;
      }, { ocr });
      if (pdfJob !== job || !canPaste(view, range)) return;
      if (!text) throw new Error(noPdfText(ocr));
      const formats = request === pasteRequest ? describePaste({ html: '', text, files: [attachment] }) : undefined;
      if (formats) formats.kind = 'PDFs';
      const chosen = resolvePasteFormat(text, true, formats);
      if (insertPaste(view, range, chosen.markdown, chosen.block, 'input.paste', formats, chosen.id)) {
        onpaste('pdf', details);
        openAutomaticPasteOptions(view, request);
      }
    } catch (error) {
      if (pdfJob === job) oncommanderror(error);
    } finally {
      if (pdfJob === job) cancelPdf();
    }
  }

  export function attachFiles(files: AttachmentInput[], position?: { x: number; y: number }) {
    const view = editor;
    if (!canAttach || readonly || fileChangePending || !view?.dom.isConnected) return false;
    const at = position && view.posAtCoords(position, false);
    const { from, to } = view.state.selection.main;
    const range = typeof at === 'number' ? { from: at, to: at } : { from, to };
    pending.add(range);
    void onattach(files, (markdown) => insertPaste(view, range, markdown, true, 'input.attach'))
      .finally(() => pending.delete(range));
    return true;
  }

  function sourceLink(view: EditorView, position: number): VaultLink | undefined {
    const { state } = view;
    const tree = syntaxTree(state);
    for (let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(position, -1); node; node = node.parent) {
      if (node.name === 'NoteTag') return { target: state.sliceDoc(node.from + 1, node.to).normalize('NFC'), wiki: false, tag: true };
      if (node.name === 'WikiLink') {
        const match = wikiSyntax.exec(state.sliceDoc(node.from, node.to));
        if (match) return { target: match[2].trim(), wiki: true };
      }
      if (node.name === 'Link' || node.name === 'Autolink') {
        const url = node.getChild('URL');
        if (url) return { target: state.sliceDoc(url.from, url.to).replace(/^<|>$/g, ''), wiki: false };
      }
    }
  }

  function openSourceTagPage(event: MouseEvent, view: EditorView) {
    if (live || !event.altKey || event.button > 1) return false;
    const at = view.posAtCoords({ x: event.clientX, y: event.clientY });
    const link = at === null ? undefined : sourceLink(view, at);
    if (!link?.tag) return false;
    event.preventDefault();
    onnavigate({ ...link, tagPage: tagPageGesture(event) });
    return true;
  }

  function formatSelection(view: EditorView, marker: string, placeholder: string) {
    if (editableView() !== view) return;
    const { anchor, head, empty } = view.state.selection.main;
    const { from, to, text: selected } = trimmedMarkdownSelection(view.state);
    if (!empty && !selected) return;
    if ((marker === '`' || marker === '%%') && view.state.doc.lineAt(from).number !== view.state.doc.lineAt(to).number) return;
    const backwards = head < anchor;
    const active = inlineStyleRange(view.state, marker);
    if (active) {
      const { from: start, to: end, bodyFrom, bodyTo } = active;
      const inside = (position: number) => start + Math.max(0, Math.min(position, bodyTo) - bodyFrom);
      view.dispatch({ changes: [{ from: start, to: bodyFrom }, { from: bodyTo, to: end }],
        selection: { anchor: inside(anchor), head: inside(head) },
        annotations: isolateHistory.of('full'), scrollIntoView: true, userEvent: 'input.format' });
      return;
    }
    const text = selected || placeholder;
    const delimiter = inlineDelimiter(marker, text);
    const padding = marker === '`' && /^`|`$/.test(text) ? ' ' : '';
    const prefix = delimiter + padding;
    const start = from + prefix.length;
    const end = start + text.length;
    view.dispatch({
      changes: { from, to, insert: prefix + text + padding + delimiter },
      selection: backwards ? { anchor: end, head: start } : { anchor: start, head: end },
      annotations: isolateHistory.of('full'), scrollIntoView: true, userEvent: 'input.format',
    });
  }

  function editableView() {
    const view = editor;
    if (!view || view.state.readOnly || readonly || fileChangePending || view.compositionStarted || view.state.selection.ranges.length !== 1) return;
    return view;
  }

  function toolbarPressed({ id, action }: ToolbarItem) {
    const state = tableState;
    if (!state || !action) return undefined;
    if (action.id === 'insert-numbered-list') return orderedStyleActive(state, id === 'outline-list' ? 'I' : '1', listPattern);
    if (action.block) return blockStyleActive(state, action.id);
    if (action.detail !== 'Formatting') return undefined;
    if (action.id === 'insert-bold' && activeAttributes?.bold || action.id === 'insert-italic' && activeAttributes?.italic ||
      action.id === 'insert-highlight' && activeAttributes?.backgroundColor) return true;
    return Boolean(inlineStyleRange(state, action.prefix));
  }

  function useToolbar({ id, action }: Pick<ToolbarItem, 'id' | 'action'>) {
    const view = editableView();
    if (!view) return;
    if (id === 'table-insert') return editTable('insert');
    if (selectedTable(view)?.format(id)) return;
    if (!action) return;
    if (action.detail === 'Formatting') {
      const attribute = id === 'insert-bold' ? 'bold' : id === 'insert-italic' ? 'italic' : id === 'insert-highlight' ? 'backgroundColor' : undefined;
      const target = attribute && textStyleSelection(view.state);
      if (attribute && target && target.attributes?.[attribute]) {
        applyTextAttributes(view, target, { ...target.attributes, [attribute]: undefined });
      } else {
        formatSelection(view, action.prefix, action.placeholder ?? '');
      }
    } else {
      const parser = language.language.parser;
      const change = action.block ? formatMarkdownLines(view.state, action, parser, id === 'outline-list' ? 'I' : '1', listPattern) : insertMarkdownAction(view.state, action, parser);
      if (change) view.dispatch({ ...change, annotations: isolateHistory.of('full'), userEvent: 'input.format' });
    }
    view.focus();
  }

  function levelEdit(state: EditorState | undefined, action: 'indent' | 'outdent') {
    if (!state || toolbar === 'hidden' || readonly || fileChangePending) return;
    const heading = changeHeadingStyle(state, action === 'indent' ? 1 : -1, true);
    if (heading) return heading;
    const line = state.doc.lineAt(state.selection.main.head);
    if (listItemOnLine(state, line.from)) return listSubtreeEdit(state, language.language.parser, action);
  }

  function applyLevel(action: 'indent' | 'outdent') {
    const view = editableView();
    if (!view) return;
    const change = levelEdit(view.state, action);
    if (change) view.dispatch({ ...change, annotations: isolateHistory.of('full'), userEvent: 'input.format' });
    view.focus();
  }

  function setHeading(level: number) {
    const view = editableView();
    if (!view) return false;
    const change = changeHeadingStyle(view.state, level);
    if (change) view.dispatch({ ...change, annotations: isolateHistory.of('full'), userEvent: 'input.format' });
    view.focus();
    return Boolean(change);
  }

  function applyHeading(event: Event & { currentTarget: HTMLSelectElement }) {
    const select = event.currentTarget;
    if (!setHeading(Number(select.value))) select.value = String(activeHeading ?? '');
  }

  function toggleTextAttribute(key: 'underline' | 'smallCaps' | 'script', value: true | 'sup' | 'sub') {
    const view = editableView();
    if (!view) return;
    const target = textStyleSelection(view.state);
    if (target) applyTextAttributes(view, target, { ...target.attributes, [key]: target.attributes?.[key] === value ? undefined : value });
    view.focus();
  }

  function openTextStyle(field: StyleField) {
    const view = editableView();
    if (!view || !styleDialog) return;
    const selection = textStyleSelection(view.state);
    if (!selection) return;
    flushSync(() => {
      styleTarget = { field, state: view.state, selection };
      styleValue = String(selection.attributes?.[field] ?? '');
      styleError = '';
    });
    styleDialog.showModal();
    styleDialog.querySelector<HTMLInputElement>('input[type="text"]')?.focus();
  }

  function pickerColor(input: string, fallback: string) {
    const color = input.trim().toLowerCase();
    if (!textAttributeColor(color) || color === 'transparent') return fallback;
    if (color.startsWith('#')) {
      if (color.length > 5) return color.slice(0, 7);
      return '#' + [...color.slice(1, 4)].map((digit) => digit.repeat(2)).join('');
    }
    colorContext ??= document.createElement('canvas').getContext('2d');
    if (!colorContext) return fallback;
    colorContext.fillStyle = color;
    return String(colorContext.fillStyle);
  }

  function applyStyleValue(input: string) {
    const view = editableView();
    if (!view || !styleTarget || view.state.doc !== styleTarget.state.doc) {
      styleError = t('The note changed. Reopen this control to apply the style.');
      return;
    }
    const { field, selection } = styleTarget;
    const value = input.trim().toLowerCase();
    if (field === 'fontSize' && value && (!/^\d+$/u.test(value) || +value < 1 || +value > maxTextAttributeSize)) {
      styleError = t('Enter a whole number from 1 to {max}.', { max: maxTextAttributeSize });
      return;
    }
    if (field !== 'fontSize' && value && !textAttributeColor(value)) {
      styleError = t('Enter a CSS color name or a hex color such as #FF5733.');
      return;
    }
    const next = value ? (field === 'fontSize' ? Number(value) : value) : undefined;
    if (selection.attributes?.[field] !== next) applyTextAttributes(view, selection, { ...selection.attributes, [field]: next });
    styleDialog?.close();
    view.focus();
  }

  function applyTextAttributes(view: EditorView, target: NonNullable<ReturnType<typeof textStyleSelection>>, attributes: TextAttributes) {
    const attrs = textAttributeSource(attributes);
    if (!attrs && !target.attributes) return;
    const { from, to, body, labelFrom, labelTo } = target;
    const unwrap = !attrs && labelFrom === 1 && labelTo === body.length - 1;
    const insert = attrs ? `${body}{${attrs}}` : unwrap ? body.slice(1, -1) : body;
    const offset = unwrap ? -1 : 0;
    view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + labelFrom + offset, head: from + labelTo + offset },
      annotations: isolateHistory.of('full'), scrollIntoView: true, userEvent: 'input.format' });
  }

  function highlightMenu(view: EditorView): ContextSubmenu | undefined {
    if (readonly || fileChangePending || view.compositionStarted) return;
    const { state } = view;
    const target = textStyleSelection(state);
    if (!target || target.from === target.to) return;
    const node = syntaxTree(state).resolveInner(target.from, 1);
    for (let current: typeof node | null = node; current; current = current.parent) {
      if (current.name === 'FencedCode' || current.name === 'CodeBlock' || (current.name === 'InlineCode' && target.from > current.from)) return;
    }
    const currentColor = target.attributes?.backgroundColor;
    const apply = (backgroundColor?: string) => {
      if (editor !== view || !view.dom.isConnected || view.state.doc !== state.doc || view.state.readOnly || readonly || fileChangePending ||
        view.compositionStarted || currentColor === backgroundColor) return;
      applyTextAttributes(view, target, { ...target.attributes, backgroundColor });
    };
    const actions = [...highlightColors, ['Gray', '#94a3b866'] as const].map(([label, swatch]) => ({ label: commandLabel(label), swatch, run: () => apply(swatch) }));
    return { label: t("Highlight color"), actions: [...actions, ...(currentColor ? [{ label: t("Remove highlight"), run: () => apply() }] : [])] };
  }

  function editListSubtree(view: EditorView, action: ListSubtreeAction) {
    if (readonly || fileChangePending || view.compositionStarted || vimBlocksTyping) return false;
    const change = listSubtreeEdit(view.state, language.language.parser, action);
    if (!change) return false;
    view.dispatch({ ...change, annotations: isolateHistory.of('full'), userEvent: 'input.list' });
    return true;
  }

  function continueList(view: EditorView, continuation = false) {
    if (readonly || fileChangePending || view.compositionStarted || vimEnabled) return false;
    const { state } = view;
    const { main, ranges } = state.selection;
    const line = state.doc.lineAt(main.head);
    if (!continuation && ranges.length === 1 && main.empty && main.head < line.to &&
      listItemOnLine(state, line.from)?.parent?.name === 'OrderedList') {
      // Otherwise CodeMirror's Markdown keymap inserts the next number when splitting the line.
      return insertNewline(view);
    }
    const change = listNewline(state, language.language.parser, continuation);
    if (!change) return false;
    view.dispatch({ ...change, userEvent: 'input.list' });
    return true;
  }

  function detachListItem(view: EditorView, forward = false) {
    if (readonly || fileChangePending || view.compositionStarted || vimBlocksTyping) return false;
    const change = detachOrderedListItem(view.state, live ? listPattern : undefined, forward);
    if (!change) return false;
    view.dispatch({ ...change, annotations: isolateHistory.of('full') });
    return true;
  }

  function selectList(view: EditorView) {
    if (view.compositionStarted || vimEnabled) return false;
    const change = listSelection(view.state);
    if (!change) return false;
    view.dispatch(change);
    return true;
  }

  function goToListContent(view: EditorView, extend = false) {
    if (view.compositionStarted || vimEnabled) return false;
    const change = listContentHome(view.state, extend);
    if (!change) return false;
    view.dispatch(change);
    return true;
  }

  function foldList(view: EditorView, command: typeof foldCode) {
    const { state } = view;
    return !vimEnabled && !view.compositionStarted && state.selection.main.empty && state.selection.ranges.length === 1 &&
      !!listItemOnLine(state, state.doc.lineAt(state.selection.main.head).from) && command(view);
  }

  function textPositionAtPointer(view: EditorView, event: MouseEvent, insideText = true) {
    const line = event.target instanceof Element ? event.target.closest('.cm-line') : null;
    if (!line || !view.contentDOM.contains(line)) return;
    const { clientX: x, clientY: y } = event;
    const doc = view.contentDOM.ownerDocument;
    const caret = doc.caretPositionFromPoint?.(x, y);
    // Older WebViews expose only the legacy range API.
    const legacyDocument: { caretRangeFromPoint?(x: number, y: number): Range | null } = doc;
    const fallback = caret ? null : legacyDocument.caretRangeFromPoint?.(x, y);
    const node = caret?.offsetNode ?? fallback?.startContainer;
    if (!node || !line.contains(node)) return;
    const element = node instanceof Element ? node : node.parentElement;
    if (element?.closest('[contenteditable="false"]')) return;
    if (insideText) {
      if (node.nodeType !== Node.TEXT_NODE) return;
      const range = doc.createRange();
      range.selectNodeContents(node);
      if (![...range.getClientRects()].some((rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)) return;
    }
    return view.posAtDOM(node, caret?.offset ?? fallback?.startOffset);
  }

  function headingPositionAtPointer(view: EditorView, event: MouseEvent, position: { pos: number; assoc: number }) {
    const heading = event.target instanceof Element ? event.target.closest('.cm-line.cm-live-heading') : null;
    if (!heading || !view.contentDOM.contains(heading)) return position;
    const line = view.state.doc.lineAt(view.posAtDOM(heading));
    if (position.pos >= line.from && position.pos <= line.to) return position;

    // The rendered line can be ahead of CodeMirror's height estimate.
    const text = textPositionAtPointer(view, event, false);
    if (text !== undefined) return { pos: text, assoc: text === line.to ? -1 : 1 };
    const start = view.coordsAtPos(line.from, 1);
    const beforeText = start &&
      (view.textDirectionAt(line.from) === Direction.LTR ? event.clientX <= start.left : event.clientX >= start.right);
    return beforeText ? { pos: line.from, assoc: 1 } : { pos: line.to, assoc: -1 };
  }

  const headingMouseSelection = EditorView.mouseSelectionStyle.of((view, event) => {
    if (event.button !== 0 || !(event.target instanceof Element) || !event.target.closest('.cm-live-heading')) return null;
    const estimate = view.posAndSideAtCoords({ x: event.clientX, y: event.clientY }, false);
    let start = headingPositionAtPointer(view, event, estimate);
    if (start === estimate) return null;
    let selection = view.state.selection;
    const clickCount = event.detail;
    const rangeAt = ({ pos, assoc }: { pos: number; assoc: number }) => {
      if (clickCount < 2) return EditorSelection.cursor(pos, assoc);
      const line = view.state.doc.lineAt(pos);
      if (clickCount > 2) return EditorSelection.undirectionalRange(line.from, Math.min(line.to + 1, view.state.doc.length));
      if (!line.length) return EditorSelection.cursor(pos, assoc);
      // Match CodeMirror's double click grouping for spaces and punctuation as well as words.
      const offset = pos - line.from;
      const before = offset > 0 && (assoc < 0 || offset === line.length);
      let from = before ? findClusterBreak(line.text, offset, false) : offset;
      let to = before ? offset : findClusterBreak(line.text, offset);
      const categorize = view.state.charCategorizer(pos);
      const category = categorize(line.text.slice(from, to));
      while (from > 0) {
        const previous = findClusterBreak(line.text, from, false);
        if (categorize(line.text.slice(previous, from)) !== category) break;
        from = previous;
      }
      while (to < line.length) {
        const next = findClusterBreak(line.text, to);
        if (categorize(line.text.slice(to, next)) !== category) break;
        to = next;
      }
      return EditorSelection.undirectionalRange(line.from + from, line.from + to);
    };
    return {
      update(update) {
        if (update.docChanged) {
          start = { pos: update.changes.mapPos(start.pos), assoc: start.assoc };
          selection = selection.map(update.changes);
        }
      },
      get(current, extend, multiple) {
        const end = current === event ? start : headingPositionAtPointer(view, current,
          view.posAndSideAtCoords({ x: current.clientX, y: current.clientY }, false));
        let range = rangeAt(end);
        if (extend) return selection.replaceRange(selection.main.extend(range.from, range.to, range.assoc));
        if (start.pos !== end.pos) {
          const initial = rangeAt(start);
          const from = Math.min(initial.from, range.from);
          const to = Math.max(initial.to, range.to);
          range = from < range.from ? EditorSelection.range(from, to, range.assoc) : EditorSelection.range(to, from, range.assoc);
        }
        if (!multiple) return EditorSelection.create([range]);
        if (clickCount < 2 && selection.ranges.length > 1) {
          const index = selection.ranges.findIndex(({ from, to }) => from <= end.pos && end.pos <= to);
          if (index !== -1) return EditorSelection.create(selection.ranges.filter((_, i) => i !== index));
        }
        return selection.addRange(range);
      },
    };
  });

  export function contextImageOffset(target: EventTarget | null) {
    const view = editableView();
    const offset = renderedImageOffset(target);
    const block = target instanceof Element ? target.closest('.cm-live-block') : null;
    if (view && offset !== undefined && block && view.contentDOM.contains(block)) return view.posAtDOM(block) + offset;
  }

  export function contextActions(event: MouseEvent, modKey: string, mode: ContextMenuMode, lookupEnabled = false) {
    const view = editor;
    if (!view) return;
    const pointer = pointerContext(event);
    // Rendered heading heights can shift CodeMirror's coordinate estimate.
    const textPosition = pointer && lookupEnabled ? textPositionAtPointer(view, event) : undefined;
    const position = pointer
      ? renderedTablePosition(view, event.target) ?? textPosition ?? view.posAtCoords({ x: event.clientX, y: event.clientY }, false)
      : null;
    const original = view.state.selection.main;
    if (position !== null && (position < original.from || position > original.to)) {
      view.dispatch({ selection: { anchor: position } });
    }
    const { from, to, head } = view.state.selection.main;
    const selection = view.state.sliceDoc(from, to);
    const doc = view.state.doc;
    const highlight = highlightMenu(view);
    const textStyles: ContextMenuItem[] = highlight ? [highlight] : [];
    if (editableView() && textStyleSelection(view.state)) {
      textStyles.push({ label: t("Font size…"), run: () => openTextStyle('fontSize') });
    }
    const groups: ContextMenuItem[][] = [
      [
        { label: t("Undo"), shortcut: shortcutLabel(keyboard, 'undo'), disabled: readonly || !undoDepth(view.state), run: () => undo(view) },
        { label: t("Redo"), shortcut: shortcutLabel(keyboard, 'redo'), disabled: readonly || !redoDepth(view.state), run: () => redo(view) },
      ],
      [
        { label: t("Cut"), shortcut: `${modKey}X`, disabled: readonly || from === to, run: async () => {
          await navigator.clipboard.writeText(selection);
          if (editor === view && view.dom.isConnected && !readonly && !fileChangePending && view.state.doc === doc) {
            view.dispatch({ changes: { from, to }, selection: { anchor: from }, userEvent: 'delete.cut' });
          }
        } },
        { label: t("Copy"), shortcut: `${modKey}C`, disabled: from === to, run: () => navigator.clipboard.writeText(selection) },
        { label: t("Paste"), shortcut: `${modKey}V`, disabled: readonly || fileChangePending, run: () => {
          view.focus();
          return paste(view, 'smart');
        } },
        { label: t("Select all"), shortcut: `${modKey}A`, disabled: !doc.length, run: () => selectAll(view) },
      ],
      textStyles,
      pasteShortcuts.filter(({ mode }) => mode !== 'smart').map(({ id, title, mode }) => ({ label: commandLabel(title), shortcut: shortcutLabel(keyboard, id),
        disabled: readonly || fileChangePending || (mode === 'attachment' && !canAttach), run: () => paste(view, mode) })),
    ];
    if (mode === 'advanced') groups.push([
      { label: t("Bold"), shortcut: shortcutLabel(keyboard, 'insert-bold'), disabled: readonly, run: () => formatSelection(view, '**', 'bold') },
      { label: t("Italic"), shortcut: shortcutLabel(keyboard, 'insert-italic'), disabled: readonly, run: () => formatSelection(view, '*', 'italic') },
      { label: t("Inline code"), shortcut: shortcutLabel(keyboard, 'insert-inline-code'), disabled: readonly || selection.trim().includes('\n'), run: () => formatSelection(view, '`', 'code') },
      { label: t("Find in note"), shortcut: shortcutLabel(keyboard, 'find'), run: () => openSearchPanel(view) },
    ]);
    const conversion = selection && tableEntries(view.state).find(entry => entry.id === 'table-convert');
    if (conversion) groups.push([{ label: conversion.title, run: () => conversion.run() }]);
    const subtree = listSubtreeActions.map(([action, label]) => ({ label: commandLabel(label),
      disabled: !listSubtreeEdit(view.state, language.language.parser, action),
      run: () => editListSubtree(view, action),
    }));
    if (subtree.some(({ disabled }) => !disabled)) groups.push(subtree);
    const link = contextLink(event.target) ?? ((!pointer || position !== null) ? sourceLink(view, position ?? head) : undefined);
    const bounds = pointer ? null : view.coordsAtPos(head);
    const word = from === to && textPosition !== undefined ? view.state.wordAt(textPosition) : undefined;
    return {
      groups, link, caret: bounds, position: position ?? head, table: !readonly && !fileChangePending && Boolean(tableAt(view.state)),
      lookupText: view.state.selection.ranges.length === 1 ? (word ? doc.sliceString(word.from, word.to) : selection) : '',
      restoreFocus: () => { if (editor === view) view.focus(); },
    };
  }

  const typingInput = EditorView.inputHandler.of((view, from, to, text, insert) => {
    const { state } = view;
    const { main, ranges } = state.selection;
    if (state.readOnly || fileChangePending || view.compositionStarted || ranges.length !== 1 || !text || /[\r\n]/.test(text)) return false;

    if (live && (vimEnabled || !caret.overwrite) && from === main.from && to === main.to) {
      const list = startTypedOrderedList(state, language.language.parser, from, to, text);
      if (list && insert().isUserEvent('input.type')) {
        view.dispatch(list);
        return true;
      }
    }

    let end = to;
    if (!vimEnabled && caret.overwrite && from === to && main.empty && from === main.head) {
      const line = state.doc.lineAt(from);
      let offset = from - line.from;
      for (let start = 0; start < text.length && offset < line.length; start = findClusterBreak(text, start)) {
        offset = findClusterBreak(line.text, offset);
      }
      end = line.from + offset;
    }
    const replacement = from === main.from && to === main.to ? smartReplacement(state, from, end, text, typography) : undefined;
    if (autoCloseMarkdown && !vimBlocksTyping && (vimEnabled || !caret.overwrite) && from === main.from && to === main.to
      && /^(?:[()[\]{}<>"'`*_~]|```)$/.test(text)) {
      const input = insert();
      if (input.isUserEvent('input.type') && !input.isUserEvent('input.type.compose')
        && completeMarkdown(view, text, text === '"' || text === "'" ? replacement?.insert : undefined)) return true;
    }
    if ((!replacement && end === to) || insert().isUserEvent('input.type.compose')) return false;
    if (replacement) {
      applySmartReplacement(view, replacement, autoCloseMarkdown && replacement.insert === '←' ? markdownArrowEnd(state, end) : end);
      return true;
    }
    view.dispatch({
      changes: { from, to: end, insert: text },
      selection: { anchor: from + text.length }, scrollIntoView: true, userEvent: 'input.type',
    });
    return true;
  });

  async function linkSuggestions(view: EditorView, match: SlashQuery, signal: AbortSignal) {
    if (fileChangePending) return [];
    const suggestions = await onwikisuggestions(match.query, signal);
    if (signal.aborted || fileChangePending) return [];
    return suggestions.map(({ title, detail, target, create }) => ({
      title, detail,
      run() {
        if (fileChangePending) return;
        const content = tableAt(view.state, match.from) ? target.replaceAll('|', '\\|') : target;
        const insert = `[[${content}]]`;
        view.dispatch({ changes: { from: match.from, to: match.to, insert }, selection: { anchor: match.from + insert.length }, userEvent: 'input.complete' });
        if (create) return oncreatelink(create);
      },
    }));
  }

  class DocumentTitle extends WidgetType {
    private component?: ReturnType<typeof NoteTitle>;

    toDOM() {
      const element = document.createElement('div');
      element.className = 'cm-document-title';
      this.component = mount(NoteTitle, { target: element, props: {
        get title() { return title ?? ''; },
        get titleIcon() { return titleIcon; },
        get cover() { return cover; },
        get onrename() { return readonly ? undefined : onrename; },
        get disabled() { return controlsDisabled; },
      } });
      return element;
    }

    destroy() {
      if (this.component) void unmount(this.component);
    }
  }

  const hasDocumentTitle = $derived(Boolean(title));
  $effect(() => {
    const decorations = hasDocumentTitle
      ? Decoration.set(Decoration.widget({ widget: new DocumentTitle(), block: true, side: -1 }).range(0))
      : Decoration.none;
    editor?.dispatch({ effects: documentTitle.reconfigure(EditorView.decorations.of(decorations)) });
  });

  const autoDirection = Decoration.line({ attributes: { dir: 'auto' } });
  const codeDirection = Decoration.line({ attributes: { dir: 'ltr' } });
  function directionDecorations(view: EditorView) {
    const { doc } = view.state;
    const tree = syntaxTree(view.state);
    const ranges = [];
    let lastLine = 0;
    for (const { from, to } of view.visibleRanges) {
      const endLine = doc.lineAt(to).number;
      for (let number = Math.max(lastLine + 1, doc.lineAt(from).number); number <= endLine; number++) {
        const line = doc.line(number);
        let node = tree.resolveInner(line.from + (line.text.match(/^\s*/)?.[0].length ?? 0), 1);
        while (node.parent && node.name !== 'FencedCode' && node.name !== 'CodeBlock') node = node.parent;
        const direction = node.name === 'FencedCode' || node.name === 'CodeBlock' ? codeDirection : autoDirection;
        ranges.push(direction.range(line.from));
        lastLine = number;
      }
    }
    return Decoration.set(ranges);
  }
  const noteLineDirection = ViewPlugin.fromClass(class {
    decorations;
    constructor(view: EditorView) { this.decorations = directionDecorations(view); }
    update({ view, startState, state, viewportChanged, docChanged }: ViewUpdate) {
      if (docChanged || viewportChanged || syntaxTree(startState) !== syntaxTree(state)) this.decorations = directionDecorations(view);
    }
  }, { decorations: (plugin) => plugin.decorations });

  onMount(() => {
    const foldMemory = editorFoldMemory(() => rememberFoldedSections
      ? `lode.editor-folds.v1:${JSON.stringify([vault?.root ?? null, path])}` : undefined);
    const view = new EditorView({
      parent,
      state: foldMemory.restore(EditorState.create({ doc: value, extensions: [
        EditorState.allowMultipleSelections.of(true),
        access.of(editorAccess(readonly)),
        EditorState.transactionFilter.of(tr => tr.docChanged && tr.startState.readOnly && !syncing ? [] : tr),
        EditorView.editorAttributes.of({ dir: 'ltr' }),
        EditorView.contentAttributes.of({ 'aria-label': t('Markdown editor'), 'spellcheck': 'true' }),
        EditorView.perLineTextDirection.of(true), noteLineDirection,
         documentTitle.of([]),
         completion.of([]), pluginAnalysis.of([]), pluginKeys.of([]), trustedExtensions.of([]),
        EditorView.lineWrapping, pluginLanguage.of(markdownExtensions), warnings, drawSelection({ cursorBlinkRate: 1000 }), history(), tableSelectionHistory,
        analyzeFootnotes ? editorFootnotes(analyzeFootnotes) : [],
        EditorState.transactionExtender.of((transaction) => transaction.docChanged && transaction.isUserEvent('input.paste')
          ? { annotations: isolateHistory.of('full') } : null),
        display.of([]), colors.of([]), gutters.of(gutterExtensions), vim.of([]), writing.of([]), codeFolding(), typingInput, smartTypography, markdownCompletionState,
        pasteMenu.extension, editorMenu(slashCommands, linkSuggestions, (error) => oncommanderror(error)),
        Prec.highest(keymap.of([
          { key: 'Tab', run: (view) => tableNavigation('next')(view) || editListSubtree(view, 'indent'),
            shift: (view) => tableNavigation('previous')(view) || editListSubtree(view, 'outdent') },
          { key: 'Enter', run: (view) => tableNavigation('row')(view) || continueList(view),
            shift: (view) => tableNavigation('leave')(view) || continueList(view, true) },
          { key: 'Backspace', run: (view) => detachListItem(view) || (autoCloseMarkdown && !readonly && !fileChangePending
            && !vimBlocksTyping && !view.compositionStarted && deleteMarkdownPair(view)) },
          { key: 'Delete', run: (view) => detachListItem(view, true) },
          { key: 'Mod-a', run: selectList },
          { key: 'Home', run: goToListContent, shift: (view) => goToListContent(view, true) },
          { key: 'Mod-ArrowUp', run: (view) => foldList(view, foldCode) },
          { key: 'Mod-ArrowDown', run: (view) => foldList(view, unfoldCode) },
          { key: 'Mod-Shift-ArrowUp', run: (view) => editListSubtree(view, 'up') },
          { key: 'Mod-Shift-ArrowDown', run: (view) => editListSubtree(view, 'down') },
        ])),
        keymap.of(standardKeys),
        syntaxHighlighting(HighlightStyle.define([
          { tag: [tags.heading1, tags.heading2, tags.heading3, tags.heading4, tags.heading5, tags.heading6], color: 'var(--heading-override, var(--heading-color, var(--accent)))', fontWeight: '650' },
          { tag: [tags.link, tags.url], color: 'var(--lode-inline-link-color, var(--link))' },
          { tag: tags.emphasis, fontStyle: 'italic' },
          { tag: tags.strong, fontWeight: '700' },
          { tag: tags.strikethrough, textDecoration: 'line-through' },
          { tag: tags.monospace, class: 'editor-inline-code' },
          { tag: [tags.processingInstruction, tags.meta], color: 'var(--muted)' },
        ])),
        EditorView.updateListener.of((update) => {
          foldMemory.update(update);
          footnotes = editorFootnoteNotes(update.state);
          if (update.docChanged || update.selectionSet || (update.focusChanged && update.view.hasFocus)) {
            tableState = update.state;
            const { selection } = update.state;
            const selected = selection.ranges.filter(({ empty }) => !empty).map(({ from, to }) => update.state.sliceDoc(from, to));
            onselection(selection.main.head, selectionCounts(selected));
          }
          if (!update.docChanged) return;
          lastPaste = undefined;
          for (const range of pending) {
            const collapsed = range.from === range.to;
            range.from = update.changes.mapPos(range.from, 1);
            range.to = collapsed ? range.from : Math.max(range.from, update.changes.mapPos(range.to, -1));
          }
          if (syncing) return;
          let changedCharacters = 0;
          update.changes.iterChanges((from, to, _fromNew, _toNew, inserted) => {
            changedCharacters += characterCount(update.startState.sliceDoc(from, to)) + characterCount(inserted.toString());
          });
          onchange(update, changedCharacters);
        }),
        EditorView.domEventHandlers({
          click: openSourceTagPage,
          auxclick: openSourceTagPage,
          dragover(event) {
            if (!event.dataTransfer?.types.includes(attachmentDragType) || !attachmentLink || readonly || fileChangePending) return false;
            event.dataTransfer.dropEffect = 'copy';
            return true;
          },
          drop(event, view) {
            const transfer = event.dataTransfer;
            if (!transfer?.types.includes(attachmentDragType)) return false;
            if (readonly || fileChangePending) return true;
            const markdown = attachmentLink?.(transfer.getData(attachmentDragType));
            const from = renderedTablePosition(view, event.target) ?? view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
            if (markdown && from !== null) {
              view.dispatch({ changes: { from, insert: markdown }, selection: { anchor: from + markdown.length },
                annotations: isolateHistory.of('full'), scrollIntoView: true, userEvent: 'input.drop' });
              view.focus();
            }
            return true;
          },
          paste(event, view) {
            const clipboard = event.clipboardData;
            if (readonly || fileChangePending) return true;
            if (!clipboard) return false;
            const contents = transferClipboard(clipboard);
            if (!contents.html && !contents.text && !contents.files.length && !contents.cells) return false;
            event.preventDefault();
            void paste(view, 'smart', contents).catch(oncommanderror);
            return true;
          },
        }),
      ] })),
    });
    window.addEventListener('pagehide', foldMemory.flush);
    editor = view;
    tableState = view.state;
    onselection(view.state.selection.main.head, undefined);
    return () => {
      window.removeEventListener('pagehide', foldMemory.flush);
      foldMemory.flush();
      cancelPdf();
      pending.clear();
      view.destroy();
      attachments.destroy();
    };
  });
</script>

{#snippet formatButton(item: ToolbarItem)}
  {@const label = item.id === 'outline-list' ? t('Outline (I. → A. → 1. → a. → i.)') : item.action ? commandLabel(item.action.title) : t('Insert table')}
  {@const shortcut = shortcutLabel(keyboard, item.id)}
  <button class="icon-button small" type="button" title={shortcut ? `${label} (${shortcut})` : label} aria-label={label} aria-pressed={toolbarPressed(item)}
    disabled={toolbarDisabled} onclick={() => useToolbar(item)}><item.icon size={16} /></button>
{/snippet}

{#if toolbar !== 'hidden' && !readonly}
  <div class="format-toolbar" class:auto-hide={toolbar === 'auto'} class:revealed={toolbarMenuOpen}
    data-lode-part="format-toolbar" role="group" aria-label={t('Markdown formatting')} oncontextmenu={ontoolbarmenu}>
    <div class="format-tools">
      <div class="format-group" role="group" aria-label={t('History')}>
        <button class="icon-button small" type="button" title={t('Undo')} aria-label={t('Undo')}
          disabled={controlsDisabled || !tableState || !undoDepth(tableState)} onclick={() => { if (editor) { undo(editor); editor.focus(); } }}>
          <Undo2 size={17} />
        </button>
        <button class="icon-button small" type="button" title={t('Redo')} aria-label={t('Redo')}
          disabled={controlsDisabled || !tableState || !redoDepth(tableState)} onclick={() => { if (editor) { redo(editor); editor.focus(); } }}>
          <Redo2 size={17} />
        </button>
      </div>

      <div class="format-group" role="group" aria-label={t('Font')}>
        {@render formatButton(boldTool)}
        {@render formatButton(italicTool)}
        <button class="icon-button small" type="button" title={t('Underline')} aria-label={t('Underline')} aria-pressed={!!activeAttributes?.underline}
          disabled={toolbarDisabled || !styleSelection} onclick={() => toggleTextAttribute('underline', true)}><Underline size={16} /></button>
        {@render formatButton(strikeTool)}
        <button class="icon-button small" type="button" title={t('Subscript')} aria-label={t('Subscript')} aria-pressed={activeAttributes?.script === 'sub'}
          disabled={toolbarDisabled || !styleSelection} onclick={() => toggleTextAttribute('script', 'sub')}><Subscript size={16} /></button>
        <button class="icon-button small" type="button" title={t('Superscript')} aria-label={t('Superscript')} aria-pressed={activeAttributes?.script === 'sup'}
          disabled={toolbarDisabled || !styleSelection} onclick={() => toggleTextAttribute('script', 'sup')}><Superscript size={16} /></button>
        <button class="icon-button small" type="button" title={t('Small caps')} aria-label={t('Small caps')} aria-pressed={!!activeAttributes?.smallCaps}
          disabled={toolbarDisabled || !styleSelection} onclick={() => toggleTextAttribute('smallCaps', true)}><CaseUpper size={17} /></button>
        <button class="format-value" type="button" title={activeAttributes?.color ? t('Text color ({color})', { color: activeAttributes.color }) : t('Text color') }
          aria-label={t('Text color')} aria-haspopup="dialog"
          class:format-active={!!activeAttributes?.color} disabled={toolbarDisabled || !styleSelection} onclick={() => openTextStyle('color')}>
          <span class="format-color" style:--format-swatch={activeAttributes?.color ?? 'var(--accent)'}><Type size={16} /></span>
          <ChevronDown size={12} />
        </button>
        <div class="format-split">
          {@render formatButton(highlightTool)}
          <button class="icon-button small format-arrow" type="button"
            title={activeAttributes?.backgroundColor ? t('Highlight color ({color})', { color: activeAttributes.backgroundColor }) : t('Highlight color') }
            aria-label={t('Highlight color')} aria-haspopup="dialog"
            class:format-active={!!activeAttributes?.backgroundColor}
            style:--format-swatch={activeAttributes?.backgroundColor} disabled={toolbarDisabled || !styleSelection}
            onclick={() => openTextStyle('backgroundColor')}><ChevronDown size={12} /></button>
        </div>
        {@render formatButton(codeTool)}
      </div>
    </div>

    <div class="format-tools">
      <div class="format-group" role="group" aria-label={t('Paragraph')}>
        {#each listTools as item (item.id)}{@render formatButton(item)}{/each}
        <button class="icon-button small" type="button" title={t('Decrease level (outdent or raise heading)')} aria-label={t('Decrease level')}
          disabled={toolbarDisabled || !decreaseLevel} onclick={() => applyLevel('outdent')}><IndentDecrease size={17} /></button>
        <button class="icon-button small" type="button" title={t('Increase level (indent or deepen heading)')} aria-label={t('Increase level')}
          disabled={toolbarDisabled || !increaseLevel} onclick={() => applyLevel('indent')}><IndentIncrease size={17} /></button>
        {@render formatButton(quoteTool)}
      </div>

      <div class="format-group" role="group" aria-label={t('Styles')}>
        <select class="format-style" title={t('Paragraph style')} aria-label={t('Paragraph style')} value={activeHeading ?? ''}
          disabled={toolbarDisabled} onchange={applyHeading}>
          <option value="" disabled>{t('Mixed styles')}</option>
          <option value={0}>{t('Normal')}</option>
          {#each headingShortcuts as { level } (level)}
            <option value={level}>{t("Heading")} {level}</option>
          {/each}
        </select>
      </div>

      <div class="format-group" role="group" aria-label={t('Insert')}>
        {#if showInsert}
          <button class="format-value" type="button" aria-haspopup="menu" aria-expanded={insertMenuOpen}
            disabled={toolbarDisabled} onclick={(event) => oninsertmenu?.(event.currentTarget)}>{t('Insert')} <ChevronDown size={12} /></button>
        {/if}
        <button class="icon-button small" type="button" title={emojiShortcut ? t('Insert emoji ({shortcut})', { shortcut: emojiShortcut }) : t('Insert emoji') }
          aria-label={t('Insert emoji')} aria-haspopup="dialog" disabled={toolbarDisabled} onclick={oninsertemoji}><Smile size={16} /></button>
        <button class="icon-button small" type="button" title={footnoteShortcut ? t('Add footnote ({shortcut})', { shortcut: footnoteShortcut }) : t('Add footnote') }
          aria-label={t('Add footnote')} disabled={toolbarDisabled} onclick={() => insertAction(inlineFootnoteAction)}><Asterisk size={16} /></button>
      </div>

      <div class="format-group format-editing" role="group" aria-label={t('Editing')}>
        <button class="format-value" type="button" aria-haspopup="dialog" disabled={controlsDisabled} onclick={onfindreplace}>
          <Search size={16} /> {t('Find and Replace')}
        </button>
      </div>
    </div>
  </div>
{/if}
{#if imagePaste}<ImagePasteDialog {...imagePaste} />{/if}
<dialog bind:this={sizeDialog} aria-label={t('Insert table')} oncancel={() => editor?.focus()}>
  <strong>{t('Insert table')}</strong>
  <p aria-live="polite">{t('{columns} columns × {rows} rows, including header', size)}</p>
  <div class="size-grid">
    {#each Array(64) as _, i}
      {@const columns = i % 8 + 1}
      {@const rows = Math.floor(i / 8) + 1}
      <button type="button" class:chosen={columns <= size.columns && rows <= size.rows}
        aria-label={t('{columns} columns × {rows} rows', { columns, rows })}
        onpointerenter={() => size = { columns, rows }}
        onfocus={() => size = { columns, rows }}
        onclick={() => { sizeDialog.close(); editTable('insert', sizeSlash, columns, rows); }}></button>
    {/each}
  </div>
  <button type="button" onclick={() => { sizeDialog.close(); editor?.focus(); }}>{t('Cancel')}</button>
</dialog>

<dialog class="table-paste-dialog" bind:this={tablePasteDialog} aria-label={t("Paste into table")} onclose={closeTablePaste}>
  {#if tablePaste}
    {@const { cells, overwritten, addedRows, addedColumns } = tablePaste.plan}
    <header class="modal-heading"><h2>{t("Paste into table")}</h2></header>
    <div class="modal-form">
      <p>{overwritten} {overwritten === 1 ? 'cell' : 'cells'} {t("to overwrite ·")} {addedRows} {t("new")} {addedRows === 1 ? 'row' : 'rows'} · {addedColumns} {t("new")} {addedColumns === 1 ? 'column' : 'columns'}</p>
      <div class="table-paste-scroll">
        <table>
          <thead><tr><th scope="col">{t("Cell")}</th><th scope="col">{t("Current")}</th><th scope="col">{t("After paste")}</th></tr></thead>
          <tbody>
            {#each cells.slice(0, tablePasteLimit) as { row, column, before, after }}
              <tr>
                <th scope="row">{row ? t('Row {row}, column {column}', { row, column: column + 1 }) : t('Header, column {column}', { column: column + 1 })}</th>
                <td>{before === undefined ? t('New cell') : before || t('Empty')}</td>
                <td>{after || t('Empty')}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      {#if cells.length > tablePasteLimit}
        <button type="button" class="secondary" onclick={() => tablePasteLimit += 40}>{t("Show more cells (")}{cells.length - tablePasteLimit} {t("remaining)")}</button>
      {/if}
      <form method="dialog" class="modal-actions">
        <button value="cancel" class="secondary">{t("Cancel")}</button>
        <button type="button" class="primary" onclick={applyTablePaste}>{t("Apply paste")}</button>
      </form>
    </div>
  {/if}
</dialog>
<dialog class="equation-dialog" bind:this={equationDialog} aria-label={t('Edit equation')}
  onclose={() => { if (!equationDialog.open) equationTarget = undefined; }}>
  {#if equationTarget}
    <header class="modal-heading"><h2>{t('Edit equation')}</h2></header>
    <div class="modal-form">
      <label>{t('LaTeX')}<textarea bind:value={equationValue} rows={equationTarget.display ? 5 : 2} dir="ltr"></textarea></label>
      <div class="markdown-body equation-preview" aria-label={t('Equation preview')}>
        {#if equationPreview?.error}
          <p role="status">{equationPreview.error}</p>
        {:else if equationPreview?.html}
          {@html equationPreview.html}
        {/if}
      </div>
      <form method="dialog" class="modal-actions">
        <button value="cancel" class="secondary">{t('Cancel')}</button>
        <button type="button" class="primary" onclick={applyEquation} disabled={!equationPreview?.markdown}>{t('Apply equation')}</button>
      </form>
    </div>
  {/if}
</dialog>
{#if !readonly}
  <dialog class="format-style-dialog" bind:this={styleDialog} aria-label={styleTarget && styleLabels[styleTarget.field]}
    onclose={() => { if (!styleDialog?.open) styleTarget = undefined; }}>
    {#if styleTarget}
      {@const field = styleTarget.field}
      <header class="modal-heading"><h2>{styleLabels[field]}</h2></header>
      <form class="modal-form" onsubmit={(event) => { event.preventDefault(); applyStyleValue(styleValue); }}>
        {#if field === 'fontSize'}
          <label>
            {t("Font size (px)")}
            <input type="text" inputmode="numeric" bind:value={styleValue} placeholder="18" spellcheck="false" />
          </label>
        {:else}
          {#each stylePalettes[field] as { label, swatches } (label)}
            <fieldset class="format-palette">
              <legend>{label}</legend>
              <div class="format-swatches">
                {#each swatches as [name, swatch] (name)}
                  <button type="button" title={commandLabel(name)} aria-label={commandLabel(name)} style:--format-swatch={swatch}
                    aria-pressed={styleTarget.selection.attributes?.[field] === swatch} onclick={() => applyStyleValue(swatch)}></button>
                {/each}
              </div>
            </fieldset>
          {/each}
          <div class="format-custom-color">
            <label>
              {t("Custom color")}
              <input type="text" bind:value={styleValue} placeholder={t("green or #FF5733")} spellcheck="false"
                oninput={() => { styleError = ''; }} />
            </label>
            <input class="format-color-picker" type="color" aria-label={t("Color picker")} title={t("Open color picker")}
              value={pickerColor(styleValue, field === 'color' ? '#000000' : '#ffff00')}
              oninput={(event) => { styleValue = event.currentTarget.value; styleError = ''; }} />
          </div>
        {/if}
        {#if styleError}<p class="modal-error" role="alert">{styleError}</p>{/if}
        <footer class="format-style-actions">
          <button class="secondary" type="button" onclick={() => styleDialog?.close()}>{t("Cancel")}</button>
          <button class="secondary" type="button" disabled={styleTarget.selection.attributes?.[field] === undefined} onclick={() => applyStyleValue('')}>{t("Reset")}</button>
          <button class="primary" type="submit">{t("Apply")}</button>
        </footer>
      </form>
    {/if}
  </dialog>
{/if}
{#if pdfProgress}
  <div class="editor-pdf-progress">
    <PdfProgressIndicator progress={pdfProgress} />
    <button type="button" class="secondary" onclick={() => { cancelPdf(); editor?.focus(); }}>{t("Cancel import")}</button>
  </div>
{/if}
<div class="source-editor" data-lode-part={live ? 'live-editor' : 'source-editor'} class:live-editor={live} class:steady-caret={!caret.blink}
  class:typewriter class:writing-context={!!scrollContext}
  style:--editor-caret={caretColor} data-custom-caret-color={caretColor ? '' : undefined}
  data-caret-shape={!vimEnabled && caret.overwrite ? 'block' : caret.shape} bind:this={parent}></div>
{#if hasPluginFixes && !readonly && !distractionFree}
  <div class="markdown-lint">
    <button type="button" disabled={controlsDisabled} onclick={() => { if (editor) openLintPanel(editor); }}>{t("Plugin quick fixes")}</button>
  </div>
{/if}
{#if markdownLint && !readonly && !distractionFree}
  <details class="markdown-lint" bind:open={showWarnings}>
    <summary>{lintResult ? (lintResult.issues.length === 1 ? t('Markdown lint · 1 issue') : t('Markdown lint · {count} issues', { count: lintResult.issues.length })) : t('Markdown lint · Checking…')}</summary>
    {#if showWarnings && lintResult?.issues.length}
      <ul aria-label={t("Markdown issues")}>
        {#each lintResult.issues as issue}
          <li><button type="button" disabled={controlsDisabled || lintResult.doc !== editorDoc} onclick={() => openWarning(issue)}>
            <span>{t("Line")} {issue.line}</span> {issue.message}
          </button></li>
        {/each}
      </ul>
    {:else if showWarnings && lintResult}
      <p class="muted">{t("No Markdown issues.")}</p>
    {/if}
  </details>
{/if}
{#if vimMode}<output class="vim-mode" aria-label={t("Vim editing mode")}>{vimMode}</output>{/if}

<style>
  .size-grid { display: grid; grid-template-columns: repeat(8, 1fr); gap: 3px; margin-block: 12px; width: min(72vw, 280px); }
  .size-grid button { aspect-ratio: 1; padding: 0; border: 1px solid currentColor; border-radius: 3px; }
  .size-grid button.chosen { background: var(--accent); }
  .format-style-dialog { width: min(390px, calc(100vw - 36px)); }
  .equation-dialog { width: min(540px, calc(100vw - 36px)); }
  .equation-dialog textarea { display: block; width: 100%; resize: vertical; font-family: var(--mono); }
  .equation-preview { min-height: 3em; overflow: auto; }
  .table-paste-dialog { width: min(640px, calc(100vw - 36px)); }
  .table-paste-scroll { max-height: 50vh; overflow: auto; }
  .table-paste-scroll table { width: 100%; border-collapse: collapse; }
  .table-paste-scroll :is(th, td) { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
  .table-paste-scroll thead { position: sticky; top: 0; background: var(--panel); }
  .format-palette { min-width: 0; border: 0; margin: 0; padding: 0; }
  .format-palette legend { padding: 0 0 5px; }
  .format-swatches { display: grid; grid-template-columns: repeat(10, minmax(0, 1fr)); gap: 5px; }
  .format-style-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
  .format-swatches button {
    width: 100%; height: 28px; padding: 0; border: 1px solid var(--lode-divider);
    border-radius: 4px; background: var(--format-swatch);
  }
  .format-swatches button:is(:hover, :focus-visible, [aria-pressed="true"]) { outline: 2px solid var(--accent); outline-offset: 0; }
  .format-custom-color { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: 8px; }
  .format-custom-color label { display: grid; gap: 5px; }
  .format-color-picker {
    width: 42px; height: 36px; padding: 3px; cursor: pointer;
    border: 1px solid var(--line); border-radius: var(--lode-control-radius); background: var(--field);
  }
  :global(.cm-markdown-warning) { text-decoration: underline wavy var(--warning); text-underline-offset: .2em; }
  .markdown-lint { border-top: 1px solid var(--line); padding: 4px 10px; font-size: .85rem; }
  summary { cursor: pointer; color: var(--muted); }
  .markdown-lint p { margin: .25rem 0; }
  .markdown-lint ul { max-height: 9rem; overflow: auto; padding: 0; margin: .25rem 0 0; list-style: none; }
  .markdown-lint button { width: 100%; text-align: start; padding: 3px 6px; }
  .markdown-lint button:hover { background: var(--highlight); }
  .markdown-lint button span { color: var(--warning); margin-inline-end: .35em; }
</style>
