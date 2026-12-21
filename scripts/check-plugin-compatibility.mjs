import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const [bundle, invocations] = process.argv.slice(2);

function run(command, args, cwd, env = process.env) {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with ${result.status ?? result.signal}.`);
}

function checkPackage(bundlePath, fixture) {
  const env = { ...process.env, LODE_TEST_PLUGIN_PACKAGE: bundlePath };
  if (fixture) env.LODE_TEST_PLUGIN_INVOCATIONS = fixture;
  else delete env.LODE_TEST_PLUGIN_INVOCATIONS;
  run('cargo', ['test', '--locked', '--manifest-path', 'src-tauri/Cargo.toml',
    'package_compatibility_harness', '--', '--nocapture'], root, env);
}

function checkPorts() {
  run(process.execPath, ['--test', 'scripts/check-plugin-editor.mjs'], root);
  const starter = join(root, 'templates', 'github-plugin');
  const ports = join(starter, 'src', 'examples', 'ports');
  const tempRoot = realpathSync(tmpdir());
  const temp = mkdtempSync(join(tempRoot, 'lode-plugin-ports-'));
  const fixtureEnv = { ...process.env };
  // The app's release tag does not version the example plugin packages.
  delete fixtureEnv.GITHUB_REF_TYPE;
  delete fixtureEnv.GITHUB_REF_NAME;
  try {
    const source = join(temp, 'src');
    mkdirSync(source);
    for (const name of ['title-sync', 'case-formatter']) {
      const port = join(ports, name);
      const manifest = join(port, 'manifest.json');
      copyFileSync(manifest, join(temp, 'manifest.json'));
      const entry = join(port, 'index.ts').replaceAll('\\', '/');
      writeFileSync(join(source, 'index.ts'), `export { default } from ${JSON.stringify(entry)};\n`);
      run(process.execPath, [join(starter, 'scripts', 'build.mjs')], temp, fixtureEnv);
      const { id, version } = JSON.parse(readFileSync(manifest, 'utf8'));
      checkPackage(join(temp, 'dist', `${id}-${version}.lode-plugin`), join(port, 'invocations.json'));
    }
  } finally {
    if (dirname(realpathSync(temp)) === tempRoot) rmSync(temp, { recursive: true });
  }
}

try {
  if (bundle === '--ports') checkPorts();
  else if (bundle) checkPackage(resolve(bundle), invocations && resolve(invocations));
  else throw new Error('Usage: npm run check:plugin -- [--ports | path/to/package.lode-plugin [invocations.json]]');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
