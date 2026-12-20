import { writeFile } from 'node:fs/promises';

const path = process.argv[2];
const pubkey = process.env.LODE_UPDATER_PUBLIC_KEY?.trim();
if (!path || !pubkey || !process.env.TAURI_SIGNING_PRIVATE_KEY?.trim()) {
  throw new Error('Set LODE_UPDATER_PUBLIC_KEY and TAURI_SIGNING_PRIVATE_KEY and provide an output path.');
}

const config = {
  bundle: { createUpdaterArtifacts: true },
  plugins: {
    updater: {
      pubkey,
      requireSignedVersion: true,
      endpoints: ['https://github.com/lode-notes/lode/releases/latest/download/latest.json'],
      windows: { installMode: 'passive' },
    },
  },
};
await writeFile(path, JSON.stringify(config));
