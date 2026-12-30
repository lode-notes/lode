import { invoke } from '@tauri-apps/api/core';
import { noteViews, type NoteView } from './layout';

type Values = { noteView: NoteView; markdownLint: boolean };
type Field<T> = { value: T | null; revision: number };
type Edit<T> = { value: T; revision: number };
type Preference<T> = Field<T> & { edit?: Edit<T> };
type Saved = {
  id: string;
  consent: string;
  noteView: Preference<NoteView>;
  markdownLint: Preference<boolean>;
};
type Reply = { preferences?: { id: string; values: { [K in keyof Values]: Field<Values[K]> } } };

export const accountPreferencesKey = 'lode.sync.account-preferences.v1';
export const accountPreferencesInterval = 5 * 60_000;

function validRevision(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}

function readField<T>(field: Preference<T> | undefined, valid: (value: T) => boolean) {
  if (!field || !validRevision(field.revision) || (field.value !== null && !valid(field.value))) return;
  if (field.edit && (!validRevision(field.edit.revision) || !valid(field.edit.value))) return;
  return field;
}

function load(): Saved | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(accountPreferencesKey) ?? 'null') as Saved | null;
    if (!saved || typeof saved.id !== 'string' || typeof saved.consent !== 'string') return;
    const noteView = readField(saved.noteView, (value) => noteViews.includes(value));
    const markdownLint = readField(saved.markdownLint, (value) => typeof value === 'boolean');
    if (noteView && markdownLint) return { id: saved.id, consent: saved.consent, noteView, markdownLint };
  } catch { /* An unreadable cache falls back to device preferences. */ }
}

function accept<T>(current: Preference<T>, sent: Edit<T> | undefined, remote: Field<T>): Preference<T> {
  if (remote.revision < current.revision) return current;
  const edit = current.edit;
  if (!edit || (sent?.value === edit.value && sent.revision === edit.revision)) return remote;
  // A newer local edit arrived during this request. Advance its base only when
  // the reply confirms our preceding edit, rather than replacing another device's edit.
  const confirmed = sent && remote.value === sent.value && remote.revision === sent.revision + 1;
  return { ...remote, edit: confirmed && edit.revision === sent.revision ? { ...edit, revision: remote.revision } : edit };
}

export class AccountPreferences {
  private saved = $state.raw(load());
  private attempted = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private generation = 0;
  busy = $state(false);
  failed = $state(false);
  conflict = $state(false);
  get enabled() { return Boolean(this.saved); }
  get pending() { return Boolean(this.saved?.noteView.edit || this.saved?.markdownLint.edit); }
  get noteView() { return this.saved?.noteView.edit?.value ?? this.saved?.noteView.value ?? undefined; }
  get markdownLint() { return this.saved?.markdownLint.edit?.value ?? this.saved?.markdownLint.value ?? undefined; }

  reload() {
    this.saved = load();
  }

  private save(saved: Saved) {
    localStorage.setItem(accountPreferencesKey, JSON.stringify(saved));
    this.saved = saved;
  }

  private request(saved?: Saved) {
    return invoke<Reply>('lode_sync_account', { action: {
      type: 'preferences', account_id: saved?.id,
      note_view: saved?.noteView.edit, markdown_lint: saved?.markdownLint.edit,
    } });
  }

  async enable(defaults: Values) {
    if (this.busy || this.enabled) return;
    const generation = this.generation;
    this.busy = true;
    this.failed = false;
    this.conflict = false;
    try {
      const { preferences } = await this.request();
      if (generation !== this.generation) return;
      if (!preferences) throw new Error();
      const { id, values: { noteView, markdownLint } } = preferences;
      // Another window may have enabled Sync while this request was in flight.
      const existing = load();
      if (existing?.id === id) {
        this.saved = existing;
        return;
      }
      this.save({
        id,
        consent: crypto.randomUUID(),
        noteView: noteView.value === null ? { ...noteView, edit: { value: defaults.noteView, revision: 0 } } : noteView,
        markdownLint: markdownLint.value === null ? { ...markdownLint, edit: { value: defaults.markdownLint, revision: 0 } } : markdownLint,
      });
    } catch {
      if (generation === this.generation) this.failed = true;
    } finally {
      this.busy = false;
    }
    if (this.pending) await this.refresh(true);
  }

  disable() {
    this.generation++;
    clearTimeout(this.timer);
    this.saved = undefined;
    this.failed = false;
    this.conflict = false;
    try { localStorage.removeItem(accountPreferencesKey); }
    catch { this.failed = true; }
  }

  edit<K extends keyof Values>(key: K, value: Values[K]) {
    const saved = load();
    if (!saved) return;
    const field = saved[key];
    try {
      this.save({ ...saved, [key]: { ...field, edit: { value, revision: field.edit?.revision ?? field.revision } } });
      this.conflict = false;
    } catch {
      this.failed = true;
      return;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.refresh(true), 500);
  }

  async refresh(force = false) {
    if (this.busy || !this.enabled || (!force && Date.now() - this.attempted < accountPreferencesInterval)) return;
    const generation = this.generation;
    this.busy = true;
    try {
      let sent = load();
      while (sent && generation === this.generation) {
        this.attempted = Date.now();
        const { preferences } = await this.request(sent);
        const current = load();
        if (generation !== this.generation || current?.consent !== sent.consent) return;
        if (!preferences || preferences.id !== current.id) {
          this.disable();
          return;
        }
        const { noteView, markdownLint } = preferences.values;
        this.conflict ||= Boolean(
          (sent.noteView.edit && noteView.value !== sent.noteView.edit.value)
          || (sent.markdownLint.edit && markdownLint.value !== sent.markdownLint.edit.value),
        );
        this.save({
          ...current,
          noteView: accept(current.noteView, sent.noteView.edit, noteView),
          markdownLint: accept(current.markdownLint, sent.markdownLint.edit, markdownLint),
        });
        this.failed = false;
        sent = this.pending ? this.saved : undefined;
      }
    } catch {
      if (generation === this.generation) this.failed = true;
    } finally {
      this.busy = false;
    }
  }
}
