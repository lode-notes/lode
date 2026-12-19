import { openUrl } from '@tauri-apps/plugin-opener';
import type { PluginPermission } from '@lode/plugin-sdk';
import { frontmatter, frontmatterMetadata, noteProperties } from './frontmatter';
import { headingId, renderMarkdown } from './markdown';
import { attachmentImage } from './markdown-attachments';
import { MarkdownEmbeds } from './markdown-embeds';
import type { ReadMarkdownNote } from './markdown-embeds';
import { escape } from './markdown-obsidian';
import { markdownEditor } from './markdown-syntax';
import { parseTextAttributes, textAttributeAppearance, textAttributeSuffixAt } from './markdown-text-attributes';
import { saveMobileExport } from './mobile';
import { externalUrl, fileName, isMarkdown, linkFragment, noteTitle, parentPath } from './paths';
import type { VaultLink } from './paths';
import { normalizeLineEndings } from './text-cleanup';
import type { ExportLayout, ExportSource } from './document-export';
import type { DesktopVault } from './vault';
import type { Workspace } from './workspace.svelte';

function textStyleRanges(markdown: string) {
  const source = normalizeLineEndings(markdown);
  const ranges: { from: number; to: number; appearance: string; attributes: NonNullable<ReturnType<typeof parseTextAttributes>>;
    link?: { from: number; to: number } }[] = [];
  markdownEditor.language.parser.parse(source).iterate({ enter(ref) {
    if (ref.name !== 'TextAttributes') return;
    const node = ref.node;
    const suffix = node.getChild('TextAttributeSuffix');
    if (!suffix) return;
    const attributes = textAttributeSuffixAt(source, suffix.from)?.attributes;
    if (!attributes) return;
    const link = node.getChild('Link');
    const [open, close] = link?.getChildren('LinkMark') ?? [];
    if (link && (!open || !close)) return;
    ranges.push({ from: suffix.from, to: suffix.to, attributes, appearance: textAttributeAppearance(attributes).style,
      link: open && close ? { from: open.to, to: close.from } : undefined });
  } });
  return { source, ranges };
}

/** Internal bridge for the two official export packages. */
export function officialExportAccess(vault: DesktopVault, model: Workspace, active: () => boolean,
  grants: readonly PluginPermission[], notify: (status: string) => void,
  snapshot: (path: string) => Omit<ExportSource, 'markdown'> & { markdown?: string }) {
  const check = (attachments = false) => {
    if (!active() || !grants.includes('vault:read') || (attachments && !grants.includes('attachments:read'))) {
      throw new Error('Allow reading notes and attachments in this project before exporting.');
    }
  };
  return {
    publish: {
      projectName: vault.name,
      async flush() {
        check();
        if (!await model.flush()) throw new Error('Resolve unsaved note changes before preparing the export.');
        check();
      },
      inspect(markdown: string) {
        const { fields, error } = noteProperties(markdown);
        const header = frontmatter(markdown);
        return {
          invalid: !!error,
          properties: fields.map(({ name, data }) => ({ name, data })),
          aliases: header ? frontmatterMetadata(header.text).aliases : [],
        };
      },
      textStyle(value: string) {
        const attributes = parseTextAttributes(value);
        return attributes ? textAttributeAppearance(attributes).style : '';
      },
      render: (markdown: string) => renderMarkdown(markdown),
      expand(root: HTMLElement, path: string, readNote: ReadMarkdownNote, signal: AbortSignal) {
        check();
        return new MarkdownEmbeds(path, model.resolver, readNote, signal).expand(root);
      },
      resolve(from: string, link: VaultLink) { check(); return model.resolver.resolve(from, link); },
      attachmentImage, escape, externalUrl, fileName, headingId, isMarkdown, linkFragment, noteTitle, parentPath,
      async saveArchive(name: string, files: [string, string][], attachments: [string, string][]) {
        check(attachments.length > 0);
        return saveMobileExport({ type: 'archive', project: vault.name, name, files, attachments });
      },
    },
    document: {
      async source(path: string) {
        check(true);
        const source = snapshot(path);
        const markdown = source.markdown ?? await source.readNote?.(path);
        check(true);
        if (markdown === undefined) throw new Error('The note is unavailable.');
        const header = frontmatter(markdown);
        const { exportFileName, renderDocumentContent } = await import('./document-export');
        return {
          title: source.title, name: exportFileName(source.title), markdown, header,
          render: (layout: ExportLayout, addTitle: boolean) => {
            check(true);
            return renderDocumentContent({ ...source, markdown }, layout, addTitle);
          },
        };
      },
      textStyleRanges,
      openLink(url: string) {
        check();
        const destination = new URL(url);
        if (destination.protocol !== 'https:' || destination.username || destination.password) {
          throw new Error('Choose a secure external link.');
        }
        return openUrl(destination.href);
      },
      notify: (status: string) => { if (active()) notify(status); },
    },
  };
}

export type OfficialExportAccess = ReturnType<typeof officialExportAccess>;
