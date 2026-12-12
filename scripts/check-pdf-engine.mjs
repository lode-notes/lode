import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pins = JSON.parse(readFileSync(new URL('../src-tauri/pdf-engine.json', import.meta.url), 'utf8'));
assert.equal(pins.version, require('pdfjs-dist/package.json').version, 'PDF.js pins and npm package versions must match');
for (const [kind, name] of [['module', 'pdf.min.mjs'], ['worker', 'pdf.worker.min.mjs']]) {
  const data = readFileSync(require.resolve(`pdfjs-dist/legacy/build/${name}`));
  assert.equal(data.length, pins[kind].bytes, `${name} size`);
  assert.equal(createHash('sha256').update(data).digest('hex'), pins[kind].sha256, `${name} SHA-256`);
}
console.log(`PDF.js ${pins.version} pins match the bundled npm assets.`);
