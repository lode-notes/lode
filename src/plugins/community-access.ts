import type { PluginEventV14, PluginPermissionV11 } from '@lode/plugin-sdk';
import type { InstalledManifest } from './community.svelte';

export interface PluginAccessRow {
  id: string;
  action: string;
  scope: string;
  permission?: PluginPermissionV11;
  requires?: readonly PluginPermissionV11[];
}

const permissions = {
  'app:trusted': ['Run with Lode’s app-window privileges', 'The app interface, open projects, and APIs available to this app window. Approval applies to this exact release.'],
  'vault:read': ['Read, search, and open notes', 'Notes, frontmatter, project file listings and metadata, links, graph, Bases, change history, and workspace context in this project.'],
  'vault:write': ['Create notes', 'New Markdown notes in this project.'],
  'vault:modify': ['Edit notes and manage project files', 'Existing notes and frontmatter, including batch edits and project undo/redo. Moving, trashing, or restoring attachments or folders also requires their write permission.'],
  'editor:read': ['Read the active editor', 'Text, selections, and cursor positions in the active Markdown editor.'],
  'editor:write': ['Change text and selections in the active editor', 'The active Markdown editor, including edits to multiple ranges.'],
  'storage:project': ['Read, save, and delete plugin data', 'This plugin’s local storage for the current project, including saved panel state.'],
  'ai:ask': ['Open Lode’s AI dialog', 'Eligible project notes or selections. You choose what to send.'],
  'terminal:open': ['Open a local shell', 'Starts in this project with your operating system account’s permissions.'],
  'vault:background-write': ['Make project changes from event hooks', 'Notes, folders, and attachments in this project, limited by the plugin’s other write grants.'],
  'folders:write': ['Create and move folders', 'Project folders, their contents, and affected links.'],
  'attachments:read': ['Read and search attachments', 'Attachment listings and contents in this project. Searching indexed passages also requires project read access.'],
  'attachments:write': ['Create, replace, and move attachments', 'Attachments in this project, including file transfers and affected links.'],
  'editor:quick-fix': ['Offer edits from Markdown lint warnings', 'Changes you choose to apply in the editor.'],
  'plugins:call': ['Find and call other plugins’ services', 'Enabled plugins in this project. Can send data to their exposed services and read responses.'],
  'sync:events': ['Receive Sync status updates', 'Sync completion or error and whether this project changed. Also requires project read access.'],
  'views:html': ['Render HTML and CSS', 'This plugin’s isolated panels with HTML enabled.'],
  'editor:extensions': ['Extend Markdown syntax, editor shortcuts, and styling', 'This project’s Markdown, editor marks, and namespaced inline or block syntax.'],
  'markdown:postprocess': ['Read and modify rendered Markdown', 'Rendered HTML and its note path in this project.'],
  'workspace:layout': ['Inspect and change workspace layout', 'Panes and tabs in this project. Access to project file paths also requires project read access.'],
  'process:run': ['Keep plugin state and schedule hooks', 'This project while open, including timers and persistent jobs that resume after reopening.'],
  'network:request': ['Send HTTPS requests', ''],
  'jobs:os': ['Schedule jobs that can open Lode', 'Windows Task Scheduler, with approval for each job in this project.'],
  'folders:external': ['Read folders outside the project', 'Folders you select on Android or iPhone for the current session.'],
  'secrets:device': ['Read, save, and delete credentials', 'This plugin’s entries for the current project in the device credential store.'],
  'cli:hook': ['Receive desktop command-line requests', 'Command arguments passed to declared handlers after approval.'],
  'protocol:global': ['Receive desktop system links', 'URLs passed to declared handlers after approval.'],
} satisfies Record<PluginPermissionV11, [string, string]>;

const eventLabels = {
  'project-open': 'project opens',
  'project-close': 'project closes',
  'note-open': 'opened note paths',
  'note-save': 'saved note paths',
  'note-rename': 'old and new note paths',
  'note-trash': 'trashed note paths',
  'file-create': 'created file paths and types',
  'file-restore': 'restored file paths and types',
  'metadata-change': 'paths with metadata changes',
  'link-change': 'paths with link changes',
  'external-edit': 'external file changes and paths',
  'query-change': 'live search results',
  'files-changed': 'file change notifications',
  'workspace-change': 'open paths, editor mode, and focused pane',
  'index-ready': 'index readiness',
  'vault-change': 'file change journal entries',
  'note-cache-change': 'paths and origins of Markdown changes',
} satisfies Record<Exclude<PluginEventV14['type'], 'sync' | 'timer' | 'job'>, string>;

const prerequisites: Partial<Record<PluginPermissionV11, PluginPermissionV11[]>> = {
  'editor:quick-fix': ['editor:read'],
  'sync:events': ['vault:read'],
  'jobs:os': ['app:trusted'],
  'folders:external': ['app:trusted'],
  'secrets:device': ['app:trusted'],
  'cli:hook': ['app:trusted'],
  'protocol:global': ['app:trusted'],
};

export function pluginAccessRows(manifest: InstalledManifest): PluginAccessRow[] {
  const { apiVersion, events = [] } = manifest;
  const rows: PluginAccessRow[] = manifest.permissions.map((permission) => {
    const [action, scope] = permissions[permission];
    return { id: permission, action, scope, permission, requires: prerequisites[permission] };
  });
  const setScope = (permission: PluginPermissionV11, scope: string) => {
    const row = rows.find((entry) => entry.permission === permission);
    if (row) row.scope = scope;
  };
  const trusted = rows.findIndex(({ permission }) => permission === 'app:trusted');
  if (trusted > 0) rows.unshift(...rows.splice(trusted, 1));
  setScope('network:request', manifest.networkOrigins?.length ? manifest.networkOrigins.join(', ') : 'No HTTPS origins declared.');
  if (apiVersion < 12) {
    setScope('editor:read', 'The active Markdown editor’s selections and the text passed to declared editor hooks.');
    setScope('editor:write', 'Text changes in the active Markdown editor.');
  }

  // Some hooks receive data directly from Lode, without making a host API call.
  if (manifest.pasteTransform) rows.push({ id: 'paste', action: 'Process and transform pasted text', scope: 'Markdown from text or HTML passed to its paste hook, including the source type.' });
  if (manifest.settings?.length) rows.push({ id: 'settings', action: 'Read its plugin settings',
    scope: 'Values saved for this plugin in the app profile, shared by projects that use it.' });
  if (manifest.panels?.length) rows.push({ id: 'panels', action: 'Show plugin panels and process their inputs',
    scope: 'Actions, form values, and panel state in this plugin’s panels.' });
  if (manifest.services?.length) rows.push({ id: 'services', action: 'Receive calls from other plugins',
    scope: `Caller IDs and data sent to its services (${manifest.services.join(', ')}).` });
  if (manifest.editor?.length) rows.push({ id: 'editor-hooks', action: 'Analyze notes or suggest editor completions',
    scope: 'The note’s path and Markdown sent to editor hooks, plus cursor position and typed prefix for completion.', requires: ['editor:read'] });
  if (manifest.renderers?.length) rows.push({ id: 'renderers', action: 'Render Markdown blocks or embeds',
    scope: 'Note paths, the source text passed to its renderers, and interactions in those rendered views.', requires: ['vault:read'] });
  if (manifest.fileViews?.length) rows.push({ id: 'file-views', action: 'Open attachments in plugin views',
    scope: `Attachments with these extensions: ${manifest.fileViews.map(({ extension }) => `.${extension}`).join(', ')}.`,
    requires: ['vault:read', 'attachments:read'] });
  if (manifest.baseViews?.length || manifest.graphPanels?.length) rows.push({ id: 'data-views', action: 'Show Bases views or graph panels',
    scope: 'Declared views and panels for this project’s Bases and note graph.', requires: ['vault:read'] });

  const projectEvents = events.flatMap((event) => event === 'sync' || event === 'timer' || event === 'job' ? [] : [eventLabels[event]]);
  if (projectEvents.length) rows.push({ id: 'project-events', action: 'React to project activity automatically',
    scope: `Project event data such as ${projectEvents.join(', ')}.`, requires: ['vault:read'] });
  if (events.includes('timer') || events.includes('job')) rows.push({ id: 'scheduled-hooks', action: 'Run timer or job hooks',
    scope: 'Declared timers and jobs, including timer IDs and job payloads and attempts.', requires: ['process:run'] });
  return rows;
}
