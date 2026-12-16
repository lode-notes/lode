import { invoke, isTauri } from '@tauri-apps/api/core';
import { referenceThemes } from './reference-themes';
import { decodeLocalStyle, emptyLibrary, installStyle, pickStyleFile, readStyleFile, readStyleLibrary, writeStyleLibrary } from './style-library';
import type { StyleLibrary, StylePackage, StyleRelease } from './style-library';
import type { ThemeMode, ThemePreferences } from './theme';

const suspensionKey = 'lode.css-appearance-suspended';
const libraryChangeKey = 'lode.style-library-change';
function suspended() {
  try { return localStorage.getItem(suspensionKey) === 'true'; } catch { return false; }
}

export class StyleManager {
  library = $state.raw<StyleLibrary>(emptyLibrary);
  ready = $state(false);
  busy = $state(false);
  error = $state('');
  status = $state('');
  safe = $state(false);
  suspended = $state(suspended());
  watch = $state.raw<{ path: string; name: string; theme: StylePackage }>();
  watchError = $state('');
  #watchTimer: ReturnType<typeof setInterval> | undefined;
  #lastSource = '';
  #reading = false;
  #generation = 0;

  async load() {
    try {
      this.safe = isTauri() && (await invoke<{ safeMode: boolean }>('community_settings')).safeMode;
      this.library = await readStyleLibrary();
    } catch (error) { this.error = String(error); }
    finally { this.ready = true; }
  }

  active(theme: ThemePreferences) {
    if (!this.ready || this.safe) return;
    if (this.watch?.theme.modes.includes(theme.mode)) return this.watch.theme;
    if (this.suspended) return;
    return this.selectedTheme(theme.styles[theme.mode], theme.mode);
  }

  selectedTheme(id: string | undefined, mode: ThemeMode) {
    if (!id) return;
    return this.library.installed.find(({ current }) => current.theme.id === id && current.theme.modes.includes(mode))?.current.theme
      ?? referenceThemes.find((theme) => theme.id === id && theme.modes.includes(mode));
  }

  snippets() {
    return this.ready && !this.safe && !this.suspended ? this.library.snippets.filter(({ enabled }) => enabled).map(({ css }) => css) : [];
  }

  async action(work: () => Promise<void>) {
    if (!this.ready || this.busy) return;
    this.busy = true;
    this.error = this.status = '';
    try { await work(); }
    catch (error) { this.error = error instanceof Error ? error.message : String(error); }
    finally { this.busy = false; }
  }

  async save(library: StyleLibrary) {
    await writeStyleLibrary(library);
    this.library = library;
    try { localStorage.setItem(libraryChangeKey, crypto.randomUUID()); } catch { /* Notify other windows when storage is available. */ }
  }

  syncStorage(key: string | null) {
    if (key === suspensionKey) this.suspended = suspended();
    if (key === libraryChangeKey) void this.refreshLibrary();
  }

  async refreshLibrary() {
    try { this.library = await readStyleLibrary(); }
    catch (error) { this.error = String(error); }
  }

  async install(release: StyleRelease) {
    await this.save(installStyle(this.library, release));
    this.status = `${release.theme.name} ${release.theme.version} installed.`;
  }

  stopWatch() {
    clearInterval(this.#watchTimer);
    this.#generation++;
    this.watch = undefined;
    this.watchError = '';
  }

  async startWatch() {
    if (this.safe || !isTauri()) return;
    const generation = this.#generation;
    const file = await pickStyleFile('watch');
    if (!file?.path || generation !== this.#generation) return;
    const theme = decodeLocalStyle(file.name, file.text);
    this.stopWatch();
    this.watch = { path: file.path, name: file.name, theme };
    this.#lastSource = file.text;
    this.#watchTimer = setInterval(() => void this.reloadWatch(), 1200);
  }

  async reloadWatch(force = false) {
    const watch = this.watch;
    if (!watch || this.#reading || (document.hidden && !force)) return;
    const generation = this.#generation;
    this.#reading = true;
    try {
      const css = await readStyleFile(watch.path);
      if (generation !== this.#generation) return;
      if (force || css !== this.#lastSource) {
        const theme = decodeLocalStyle(watch.name, css);
        this.watch = { ...watch, theme };
        this.#lastSource = css;
      }
      this.watchError = '';
    } catch (error) {
      if (generation === this.#generation) this.watchError = `${error instanceof Error ? error.message : String(error)} Keeping the last working stylesheet.`;
    } finally { this.#reading = false; }
  }

  reset() {
    this.stopWatch();
    this.suspended = true;
    try { localStorage.setItem(suspensionKey, 'true'); } catch { /* Session-only recovery. */ }
  }

  resume() {
    this.suspended = false;
    try { localStorage.removeItem(suspensionKey); } catch { /* Session-only change. */ }
  }

  destroy() { this.stopWatch(); }
}
