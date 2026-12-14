export type VaultPermission = 'vault:read' | 'vault:write';
export type PluginPermission = VaultPermission | 'ai:ask' | 'terminal:open';
export type AiScope = 'auto' | 'selection' | 'note' | 'selected-notes' | 'project-search';

export interface NoteInfo {
  /** Vault-relative path with forward slashes and the .md extension. */
  path: string;
  title: string;
}

export interface NoteOperations {
  list(): Promise<readonly NoteInfo[]>;
  read(path: string): Promise<string>;
  /** Create a note without replacing an existing file. */
  create(path: string, markdown: string): Promise<NoteInfo>;
  open(path: string): Promise<void>;
}

export interface CommandContext {
  /** Each operation checks the permission granted for the active vault. */
  notes: NoteOperations;
}

export interface PasteContext {
  markdown: string;
  source: 'html' | 'text';
}

export interface PluginModule {
  commands?: Record<string, (context: CommandContext) => Promise<void> | void>;
  paste?: (input: PasteContext) => Promise<string> | string;
}

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  apiVersion: 1;
  permissions: readonly PluginPermission[];
  commands?: readonly { id: string; title: string; noteMenu?: boolean }[];
  pasteTransform?: boolean;
}

export type PluginSettingValue = string | boolean;
export type PluginSettings = Readonly<Partial<Record<string, PluginSettingValue>>>;

/** A field rendered by Lode in the plugin's settings page. Use a stable lowercase slug for id. */
export type PluginSetting = { id: string; label: string; description?: string } & (
  | { type: 'text'; default: string }
  | { type: 'toggle'; default: boolean }
  | { type: 'select'; default: string; options: readonly string[] }
);

/** Host-owned, per-project access; each method can reject. */
export interface CommunityCommandContext extends CommandContext {
  /** Read-only snapshot of this plugin's profile settings, including defaults. */
  settings: PluginSettings;
  /** Show a short, plain-text notice in Lode. No project permission is needed. */
  notice(message: string): Promise<void>;
  /** Open Lode's AI dialog. No note text, credentials, or response are returned to the plugin. */
  ai: { open(scope: AiScope): Promise<void> };
}

export interface CommunityPasteContext extends PasteContext {
  /** Read-only snapshot of this plugin's profile settings, including defaults. */
  settings: PluginSettings;
}

export type PluginPanelBlock =
  | { type: 'heading'; text: string }
  | { type: 'text'; text: string }
  | { type: 'button'; label: string; action: string };

export interface PluginPanelView {
  blocks: readonly PluginPanelBlock[];
  /** Opaque state for the next action in this open panel. Up to 16 KiB of UTF-8. */
  state?: string;
}

export interface CommunityPanelContext extends CommandContext {
  settings: PluginSettings;
  /** The clicked button's action, or null when opening the panel. */
  action: string | null;
  /** State returned by the previous view, or null if absent. */
  state: string | null;
}

/** Default export for a Lode community bundle. Each invocation starts with fresh state. */
export interface CommunityPluginModule {
  commands?: Record<string, (context: CommunityCommandContext) => Promise<void> | void>;
  paste?: (input: CommunityPasteContext) => Promise<string> | string;
  panels?: Record<string, (context: CommunityPanelContext) => Promise<PluginPanelView> | PluginPanelView>;
}

export interface CommunityPluginManifest extends PluginManifest {
  author: string;
  description: string;
  panels?: readonly { id: string; title: string }[];
  settings?: readonly PluginSetting[];
}
