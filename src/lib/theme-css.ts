import parse from 'postcss/lib/parse';
import { tokenize, tokenTypes as T, ident, string, url } from 'css-tree';

export const maxThemeBytes = 4 * 1024 * 1024;
export const maxSnippetBytes = 256 * 1024;
export const assetTypes = Object.freeze({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', svg: 'image/svg+xml',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf' });
const mime = new Set<string>(Object.values(assetTypes));
const atRules = new Set(['media', 'supports', 'container', 'scope', 'layer', 'font-face', 'font-feature-values', 'font-palette-values',
  'keyframes', '-webkit-keyframes', 'starting-style', 'counter-style', 'page', 'position-try']);
const urlFunctions = new Set(['url', 'src']);
const imageFunctions = new Set(['image', 'image-set', '-webkit-image-set']);

export function isEmbeddedAsset(value: string) {
  const match = /^data:([^;,]+);base64,([a-z0-9+/]+={0,2})$/i.exec(value);
  return !!match && mime.has(match[1].toLowerCase()) && match[2].length % 4 === 0;
}

// Use CSS tokens rather than scanning text for url(), so comments, strings,
// escaping, and nested functions don't accidentally become network requests.
export function cssAssets(css: string) {
  const stack: { close: number; name?: string; quoted?: boolean }[] = [];
  const assets: { value: string; start: number; end: number; quoted: boolean }[] = [];
  const add = (value: string, start: number, end: number, quoted = false) => assets.push({ value, start, end, quoted });
  tokenize(css, (type, start, end) => {
    const parent = stack.at(-1);
    if (type === T.BadUrl || type === T.BadString) throw new Error('Malformed URL or string in theme CSS.');
    if (type === T.AtKeyword && !atRules.has(ident.decode(css.slice(start + 1, end)).toLowerCase())) {
      throw new Error(`Unsupported CSS at-rule: ${css.slice(start, end)}. Bundle assets instead of using @import.`);
    }
    if (type === T.Function) {
      const raw = css.slice(start, end - 1);
      const name = ident.decode(raw).toLowerCase();
      if (urlFunctions.has(name) && raw.includes('\\')) throw new Error('Use an unescaped url() or src() function.');
      if (parent?.name && (urlFunctions.has(parent.name) || (imageFunctions.has(parent.name) && ['var', 'attr', 'env'].includes(name)))) {
        throw new Error('Asset URLs must be literal. Put the whole image value in a custom property instead.');
      }
      stack.push({ close: T.RightParenthesis, name, quoted: false });
    } else if (type === T.LeftParenthesis || type === T.LeftSquareBracket || type === T.LeftCurlyBracket) {
      stack.push({ close: type === T.LeftParenthesis ? T.RightParenthesis : type === T.LeftSquareBracket ? T.RightSquareBracket : T.RightCurlyBracket });
    } else if (type === T.RightParenthesis || type === T.RightSquareBracket || type === T.RightCurlyBracket) {
      if (stack.pop()?.close !== type) throw new Error('Unbalanced CSS brackets.');
      if (parent?.name && urlFunctions.has(parent.name) && !parent.quoted) throw new Error('Expected a literal URL.');
    } else if (type === T.Url) {
      add(url.decode(css.slice(start, end)), start, end);
    } else if (type === T.String && parent?.name && (urlFunctions.has(parent.name) || imageFunctions.has(parent.name))) {
      parent.quoted = true;
      add(string.decode(css.slice(start, end)), start, end, true);
    }
  });
  if (stack.length) throw new Error('Unbalanced CSS brackets.');
  return assets;
}

export function validateThemeCss(css: unknown, limit = maxThemeBytes, protectedTokens?: ReadonlySet<string>) {
  if (typeof css !== 'string' || new TextEncoder().encode(css).length > limit) throw new Error('The stylesheet exceeds the size limit.');
  if (css.includes('\0')) throw new Error('The stylesheet contains an invalid null character.');
  const source = css.replace(/^\uFEFF/, '').replace(/^@charset\s+"utf-8"\s*;/i, '');
  const ast = parse(source, { from: undefined });
  for (const { value } of cssAssets(source)) {
    if (!isEmbeddedAsset(value) && !/^#[\w.-]+$/.test(value)) {
      throw new Error('External asset URLs are not supported. Bundle images and fonts with npm run pack:theme.');
    }
  }
  ast.walkDecls((decl) => {
    if (decl.important && protectedTokens?.has(ident.decode(decl.prop))) {
      throw new Error(`Remove !important from ${decl.prop} on line ${decl.source?.start?.line} so Appearance can override it.`);
    }
  });
  return source;
}
