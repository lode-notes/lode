import { styleTokens } from './theme-fields';
import { parseManifest, styleRecord, type StyleManifest } from './theme-manifest';
import { maxThemeBytes, validateThemeCss } from './theme-css';
import { sanitizeThemePalette } from './sanitized-theme';

export type StylePackage = StyleManifest & { css: string; image?: string };
export type ThemeTier = 'sanitized' | 'advanced';

export function decodeStylePackage(text: string, tier?: ThemeTier): StylePackage {
  if (new TextEncoder().encode(text).length > maxThemeBytes) throw new Error('Theme packages are limited to 4 MB.');
  const record = styleRecord(JSON.parse(text));
  const { format, manifest, css, image } = record;
  if (format !== 1) throw new Error('This theme package requires a different Lode theme API.');
  const metadata = parseManifest(manifest);
  if (tier && (Object.keys(record).some((key) => !['format', 'manifest', 'css', 'image'].includes(key)) ||
      Object.keys(styleRecord(manifest)).some((key) => !['id', 'name', 'author', 'description', 'version', 'modes', 'layout'].includes(key)))) {
    throw new Error('Community theme packages only support the documented theme fields.');
  }
  if (tier === 'sanitized') {
    if (metadata.layout || Object.hasOwn(record, 'image')) {
      throw new Error('Sanitized themes contain only a manifest and palette CSS.');
    }
    return { ...metadata, css: sanitizeThemePalette(css) };
  }
  if (image !== undefined && (typeof image !== 'string' || image.length > 1024 * 1024 || !/^data:image\/(?:png|jpeg|webp);base64,[a-z\d+/]+={0,2}$/i.test(image))) {
    throw new Error('The screenshot must be a bundled PNG, JPEG, or WebP image under 1 MB encoded.');
  }
  return { ...metadata, css: validateThemeCss(css, maxThemeBytes, styleTokens), image };
}

export function compareStyleVersions(a: string, b: string) {
  const av = a.split('.').map(Number), bv = b.split('.').map(Number);
  return av[0] - bv[0] || av[1] - bv[1] || av[2] - bv[2];
}
