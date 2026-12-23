import parse from 'postcss/lib/parse';
import { colorTokens } from './theme-fields';

const modeSelector = /^:root\[data-theme=(?:"(dark|light)"|'(dark|light)'|(dark|light))\]$/;

export function sanitizeThemePalette(css: unknown) {
  if (typeof css !== 'string' || new TextEncoder().encode(css).length > 8192 || css.includes('\0')) {
    throw new Error('A sanitized theme must contain a palette stylesheet under 8 KB.');
  }
  const palettes: string[] = [];
  for (const rule of parse(css, { from: undefined }).nodes) {
    if (rule.type === 'comment') continue;
    const mode = rule.type === 'rule' ? modeSelector.exec(rule.selector) : null;
    if (rule.type !== 'rule' || (rule.selector !== ':root' && !mode)) {
      throw new Error('Sanitized themes can only set colors on :root or its light and dark variants.');
    }
    const selector = mode ? `:root[data-theme="${mode[1] ?? mode[2] ?? mode[3]}"]` : ':root';
    // Keep rule order so the cascade stays the same when a selector is repeated.
    const declarations = new Map<string, string>();
    for (const decl of rule.nodes) {
      if (decl.type === 'comment') continue;
      if (decl.type !== 'decl' || decl.important || !colorTokens.has(decl.prop) || !/^#[a-f\d]{6}$/i.test(decl.value)) {
        throw new Error('Sanitized themes only accept Lode color tokens with six-digit hex values.');
      }
      declarations.set(decl.prop, decl.value.toLowerCase());
    }
    if (declarations.size) {
      const values = [...declarations].map(([prop, value]) => `${prop}: ${value};`).join(' ');
      palettes.push(`${selector} { ${values} }`);
    }
  }
  if (!palettes.length) throw new Error('A sanitized theme must set at least one color.');
  return palettes.join('\n');
}
