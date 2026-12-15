import { spawn } from 'node:child_process';
import { watch } from 'node:fs';

let running = false;
let changed = false;
let timer;

function rebuild() {
  if (running) {
    changed = true;
    return;
  }
  running = true;
  changed = false;
  const child = spawn(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit' });
  child.on('error', (error) => console.error(error));
  child.on('close', () => {
    running = false;
    if (changed) rebuild();
  });
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(rebuild, 100);
}

watch('src', { recursive: true }, schedule);
watch('.', (_event, filename) => { if (filename === 'manifest.json') schedule(); });
rebuild();
