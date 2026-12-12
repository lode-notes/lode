import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const pin = JSON.parse(readFileSync(new URL('../src-tauri/mermaid-engine.json', import.meta.url), 'utf8'));
const url = `https://cdn.jsdelivr.net/npm/mermaid@${pin.version}/dist/mermaid.min.js`;
const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60_000) });
assert.ok(response.ok, `Mermaid download returned HTTP ${response.status}`);
const script = Buffer.from(await response.arrayBuffer());
assert.equal(script.length, pin.bytes, 'Mermaid script size');
assert.equal(createHash('sha256').update(script).digest('hex'), pin.sha256, 'Mermaid script SHA-256');
console.log(`Mermaid ${pin.version} download matches the pinned ${script.length} bytes.`);
