import { HighlightStyle, StreamLanguage } from '@codemirror/language';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { xml } from '@codemirror/lang-xml';
import { yaml } from '@codemirror/lang-yaml';
import { c, cpp, csharp, java } from '@codemirror/legacy-modes/mode/clike';
import { css } from '@codemirror/legacy-modes/mode/css';
import { go } from '@codemirror/legacy-modes/mode/go';
import { properties } from '@codemirror/legacy-modes/mode/properties';
import { python } from '@codemirror/legacy-modes/mode/python';
import { ruby } from '@codemirror/legacy-modes/mode/ruby';
import { rust } from '@codemirror/legacy-modes/mode/rust';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { standardSQL } from '@codemirror/legacy-modes/mode/sql';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { tags } from '@lezer/highlight';

const sourceModes = new Map([
  ['c', c], ['h', c], ['cpp', cpp], ['cc', cpp], ['hpp', cpp], ['cs', csharp], ['java', java],
  ['css', css], ['go', go], ['ini', properties], ['properties', properties], ['cfg', properties], ['conf', properties],
  ['py', python], ['rb', ruby], ['rs', rust], ['sh', shell], ['bash', shell], ['zsh', shell],
  ['sql', standardSQL], ['toml', toml],
]);

export function textPreviewLanguage(extension: string) {
  switch (extension) {
    case 'json': return json();
    case 'yaml': case 'yml': return yaml();
    case 'xml': case 'html': case 'htm': case 'xhtml': return xml();
    case 'js': case 'mjs': case 'cjs': return javascript();
    case 'jsx': return javascript({ jsx: true });
    case 'ts': case 'mts': case 'cts': return javascript({ typescript: true });
    case 'tsx': return javascript({ typescript: true, jsx: true });
  }
  const mode = sourceModes.get(extension);
  return mode ? StreamLanguage.define(mode) : [];
}

export const textPreviewHighlight = HighlightStyle.define([
  { tag: tags.comment, color: 'var(--muted)', fontStyle: 'italic' },
  { tag: [tags.keyword, tags.meta, tags.heading], color: 'light-dark(#7b308f, #e1a8ec)' },
  { tag: [tags.string, tags.regexp, tags.quote], color: 'light-dark(#34651f, #b5d88a)' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'light-dark(#a34120, #ffc19f)' },
  { tag: [tags.definition(tags.variableName), tags.typeName, tags.tagName, tags.propertyName, tags.attributeName],
    color: 'light-dark(#205e9b, #9bcbff)' },
]);
