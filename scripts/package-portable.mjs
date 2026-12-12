import { copyFile } from 'node:fs/promises';

const release = new URL('../src-tauri/target/release/', import.meta.url);
await copyFile(new URL('lode.exe', release), new URL('Lode-portable.exe', release));
