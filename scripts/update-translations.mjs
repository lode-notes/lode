import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'svelte/compiler';
import ts from 'typescript';
import { nativeInterfaceMessages, shareInterfaceMessages } from './native-interface-messages.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const sourceDir = join(root, 'src');
const catalogDir = join(sourceDir, 'lib', 'locales');

function extractMessages() {
  const messages = new Set([...nativeInterfaceMessages(), ...shareInterfaceMessages()]);
  for (const entry of readdirSync(sourceDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.(svelte|ts)$/.test(entry.name)) continue;
    const file = join(entry.parentPath, entry.name);
    const source = readFileSync(file, 'utf8');
    if (entry.name !== 'i18n.svelte.ts' && !source.includes('/i18n.svelte')) continue;

    function add(message, position) {
      if (message?.trim()) messages.add(message);
      else throw new Error(`${relative(root, file)}:${source.slice(0, position).split('\n').length} Use an English string literal as the first argument to t().`);
    }

    if (entry.name.endsWith('.svelte')) {
      function visit(node) {
        if (!node || typeof node !== 'object') return;
        if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 't') {
          const message = node.arguments[0];
          add(message?.type === 'Literal' && typeof message.value === 'string' ? message.value : undefined, node.start);
        }
        for (const [key, child] of Object.entries(node)) {
          if (!['parent', 'metadata', 'loc'].includes(key)) visit(child);
        }
      }
      visit(parse(source, { filename: file, modern: true }));
    } else {
      const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
      function visit(node) {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 't') {
          const message = node.arguments[0];
          add(message && ts.isStringLiteral(message) ? message.text : undefined, node.getStart(ast));
        }
        ts.forEachChild(node, visit);
      }
      visit(ast);
    }
  }
  return [...messages].sort();
}

function placeholders(message) {
  return (message.match(/\{[a-zA-Z]\w*\}/g) ?? []).sort().join(' ');
}

function validTranslation(source, translation) {
  return typeof translation === 'string' && Boolean(translation.trim()) && placeholders(source) === placeholders(translation);
}

function maskPlaceholders(message) {
  let prefix = 'ZXQLODE';
  while (message.toUpperCase().includes(prefix)) prefix += 'Q';
  const values = [];
  const masked = message.replace(/\{[a-zA-Z]\w*\}/g, (placeholder) => {
    values.push(placeholder);
    return `${prefix}${values.length - 1}QXZ`;
  });
  const token = new RegExp(`${prefix}(\\d+)QXZ`, 'gi');
  return {
    masked,
    restore(translation) {
      const restored = translation?.replace(token, (match, index) => values[Number(index)] ?? match);
      return restored?.toUpperCase().includes(prefix) ? undefined : restored;
    },
  };
}

async function translate(messages, locale, key) {
  const response = await fetch('https://translation.googleapis.com/language/translate/v2', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
    body: JSON.stringify({ q: messages, source: 'en', target: locale, format: 'text' }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    const { error } = await response.json().catch(() => ({}));
    const reason = error?.details?.find((detail) => detail['@type'] === 'type.googleapis.com/google.rpc.ErrorInfo')?.reason
      ?? error?.errors?.[0]?.reason;
    const diagnostic = typeof reason === 'string' && /^[a-z][a-z0-9_]{0,79}$/i.test(reason) ? ` (${reason})` : '';
    throw new Error(`Google Cloud Translation returned HTTP ${response.status} for ${locale}${diagnostic}.`);
  }
  const { data } = await response.json();
  if (data?.translations?.length !== messages.length) throw new Error(`Incomplete translation response for ${locale}.`);
  return data.translations.map(({ translatedText }) => translatedText);
}

const catalogFiles = readdirSync(catalogDir).filter((name) => name.endsWith('.json'));
const missingOption = process.argv.indexOf('--missing');
const missingFile = missingOption === -1 ? undefined : `${process.argv[missingOption + 1]}.json`;
if (missingFile && !catalogFiles.includes(missingFile)) {
  console.error('Usage: node scripts/update-translations.mjs --missing <locale> (for example, es)');
  process.exit(1);
}

const messages = extractMessages();
if (!messages.length) throw new Error('No interface messages were extracted.');
if (missingFile || process.argv.includes('--messages')) {
  let output = messages;
  if (missingFile) {
    const catalog = JSON.parse(readFileSync(join(catalogDir, missingFile), 'utf8'));
    const missing = messages.filter((source) => !Object.hasOwn(catalog, source));
    output = Object.fromEntries(missing.map((source) => [source, '']));
  }
  await new Promise((resolve) => process.stdout.write(JSON.stringify(output, null, 2) + '\n', resolve));
  process.exit(0);
}

const check = process.argv.includes('--check');
const cacheRef = process.env.LODE_TRANSLATION_CACHE_REF;
const cachedFiles = !check && cacheRef ? new Set(execFileSync('git', [
  'ls-tree', '-r', '--name-only', cacheRef, '--', 'src/lib/locales/',
], { cwd: root, encoding: 'utf8' }).trim().split('\n')) : new Set();
let failed = false;

for (const file of catalogFiles) {
  const locale = file.slice(0, -5);
  const path = join(catalogDir, file);
  const original = readFileSync(path, 'utf8');
  const catalog = JSON.parse(original);
  for (const [source, translation] of Object.entries(catalog)) {
    if (!validTranslation(source, translation)) throw new Error(`${locale} has an invalid translation for "${source}".`);
  }
  const catalogFile = `src/lib/locales/${file}`;
  const cached = cachedFiles.has(catalogFile) ? JSON.parse(execFileSync('git', [
    'show', `${cacheRef}:${catalogFile}`,
  ], { cwd: root, encoding: 'utf8' })) : {};
  const missing = messages.filter((source) => !Object.hasOwn(catalog, source));
  console.log(`${locale}: ${missing.length} missing of ${messages.length} interface strings.`);
  if (check) continue;

  const accepted = new Map();
  for (const source of missing) {
    if (Object.hasOwn(cached, source) && validTranslation(source, cached[source])) accepted.set(source, cached[source]);
  }
  const pending = missing.filter((source) => !accepted.has(source));
  const key = process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY;
  if (pending.length && !key) throw new Error('Set GOOGLE_CLOUD_TRANSLATE_API_KEY to update translations.');
  for (let start = 0; start < pending.length; start += 32) {
    const batch = pending.slice(start, start + 32);
    const translated = await translate(batch, locale, key);
    const retry = [];
    for (const [index, source] of batch.entries()) {
      const translation = translated[index];
      if (validTranslation(source, translation)) accepted.set(source, translation);
      else retry.push({ source, ...maskPlaceholders(source) });
    }
    if (!retry.length) continue;
    const retried = await translate(retry.map(({ masked }) => masked), locale, key);
    for (const [index, { source, restore }] of retry.entries()) {
      const translation = restore(retried[index]);
      if (validTranslation(source, translation)) accepted.set(source, translation);
      else {
        failed = true;
        console.error(`${locale}: translation needs review for "${source}" (missing or altered placeholders).`);
      }
    }
  }
  // Keep translations for temporarily unused source strings to avoid paying for them again.
  const retained = new Map([
    ...Object.entries(cached).filter(([source, translation]) => validTranslation(source, translation)),
    ...Object.entries(catalog),
    ...accepted,
  ]);
  const updated = Object.fromEntries([...retained].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0));
  const contents = JSON.stringify(updated, null, 2) + '\n';
  if (contents !== original) {
    writeFileSync(`${path}.tmp`, contents);
    renameSync(`${path}.tmp`, path);
  }
}

// Publish valid strings even if a provider response needs manual review.
if (failed) process.exitCode = 2;
