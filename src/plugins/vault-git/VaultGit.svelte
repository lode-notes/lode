<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { confirm } from '@tauri-apps/plugin-dialog';
  import GitBranch from '@lucide/svelte/icons/git-branch';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
  import { message, type Workspace } from '../../lib/workspace.svelte';
  import type { DesktopVault } from '../../lib/vault';
  import { git, type Commit, type CommitFile, type Diff, type DiffSource, type GitStatus } from './git';

  let { model, vault, onSync, notePath, initialMode }: {
    model: Workspace; vault: DesktopVault; onSync: () => Promise<void>;
    notePath?: string; initialMode?: 'changes' | 'history';
  } = $props();
  const root = $derived(vault.root);
  let mode = $state<'changes' | 'history'>(untrack(() => initialMode ?? 'changes'));
  let status = $state.raw<GitStatus | null>();
  let history = $state.raw<Commit[]>();
  let selectedCommit = $state.raw<Commit>();
  let files = $state.raw<CommitFile[]>([]);
  let selectedDiff = $state.raw<{ path: string; source: DiffSource; result: Diff }>();
  let pending = $state('');
  let error = $state('');
  let notice = $state('');
  let commitMessage = $state('');
  let more = $state(false);
  let disposed = false;
  const changes = $derived(status?.changes.filter((file) => !notePath || file.path === notePath) ?? []);
  const staged = $derived(changes.filter((file) => !file.conflict && file.index !== '.'));
  const working = $derived(changes.filter((file) => file.conflict || file.worktree !== '.'));
  const hasConflicts = $derived(status?.inProgress || status?.changes.some((file) => file.conflict));
  const canWrite = $derived(!!status && !status.detached && !hasConflicts && !model.busy && !pending);
  const syncBlocked = $derived(!status?.upstream ? 'Configure an upstream in Git to sync.'
    : status.changes.length ? 'Commit or set aside all project changes before syncing.' : '');
  const diffLines = $derived(selectedDiff?.result.text.split('\n', 3001) ?? []);
  const changeLabel: Record<string, string> = { A: 'Added', D: 'Deleted', M: 'Modified', T: 'Type changed', '?': 'Untracked' };

  onMount(() => {
    void refresh();
    return () => { disposed = true; };
  });

  async function run(label: string, action: () => Promise<void>) {
    if (pending) return;
    pending = label;
    error = '';
    try { await action(); }
    catch (failure) { error = message(failure); }
    finally { pending = ''; }
  }

  async function loadHistory(append = false) {
    const previous = append ? history ?? [] : [];
    const page = await git.history(root, previous.length, status?.head ?? undefined, notePath);
    history = [...previous, ...page];
    more = page.length === 50;
  }

  async function refreshStatus() {
    status = await git.status(root);
    selectedDiff = undefined;
    selectedCommit = undefined;
    files = [];
    history = undefined;
    if (!status) return;
    if (mode === 'history') await loadHistory();
    else if (notePath) await loadNoteDiff(notePath);
  }

  function refresh() {
    notice = '';
    return run('Refreshing Git status…', refreshStatus);
  }

  function init() {
    void run('Initializing Git…', async () => {
      await model.runGitOperation(vault, () => git.init(root));
      notice = 'Git repository initialized.';
      await refreshStatus();
    });
  }

  function stage(path: string, add: boolean) {
    void run(add ? 'Staging file…' : 'Unstaging file…', async () => {
      notice = '';
      await model.runGitOperation(vault, () => git.stage(root, path, add));
      await refreshStatus();
    });
  }

  function commit(event: SubmitEvent) {
    event.preventDefault();
    if (!status || !canWrite || !staged.length || !commitMessage.trim()) return;
    const indexKey = status.indexKey;
    void run('Creating commit…', async () => {
      notice = '';
      const id = await model.runGitOperation(vault, () => git.commit(root, commitMessage, indexKey));
      commitMessage = '';
      notice = `Created commit ${id}.`;
      await refreshStatus();
    });
  }

  function sync() {
    if (!canWrite || syncBlocked) return;
    void run('Checking upstream…', async () => {
      notice = '';
      const target = await git.syncTarget(root);
      if (disposed || !(await confirm(
        `Sync with ${target.upstream} at ${target.url}? Git will fetch the branch and either pull upstream changes or push your local commits.`,
        { title: 'Sync Git branch', kind: 'info', okLabel: 'Sync' },
      ))) return;
      pending = 'Syncing Git branch…';
      try {
        notice = await model.runGitOperation(vault, () => git.sync(root, target), true);
      } catch (failure) {
        await refreshStatus().catch(() => { status = undefined; });
        throw failure;
      } finally {
        await onSync();
      }
      await refreshStatus();
    });
  }

  function showMode(next: typeof mode) {
    mode = next;
    selectedDiff = undefined;
    if (next === 'history' && !history) void run('Loading history…', () => loadHistory());
    else if (next === 'changes' && notePath) {
      const path = notePath;
      void run('Loading diff…', () => loadNoteDiff(path));
    }
  }

  function selectCommit(commit: Commit) {
    void run('Loading commit files…', async () => {
      selectedDiff = undefined;
      if (notePath) {
        selectedCommit = commit;
        await loadDiff(notePath, { kind: 'commit', id: commit.id });
        return;
      }
      const next = await git.commitFiles(root, commit.id);
      selectedCommit = commit;
      files = next;
    });
  }

  function showDiff(path: string, source: DiffSource) {
    void run('Loading diff…', () => loadDiff(path, source));
  }

  async function loadDiff(path: string, source: DiffSource) {
    selectedDiff = undefined;
    selectedDiff = { path, source, result: await git.diff(root, source, path) };
  }

  async function loadNoteDiff(path: string) {
    if (working.length) await loadDiff(path, { kind: working[0].worktree === '?' ? 'untracked' : 'working' });
    else if (staged.length) await loadDiff(path, { kind: 'staged' });
  }

  function diffSelected(path: string, source: DiffSource['kind']) {
    return selectedDiff?.path === path && selectedDiff.source.kind === source;
  }
</script>

<div class="git-panel">
  {#if error}<p class="modal-error git-error" role="alert">{error}</p>{/if}
  <div class="toolbar">
    {#if status}
      <div class="branch">
        <strong><GitBranch size={16} /> {status.detached ? 'Detached HEAD' : status.branch}</strong>
        {#if status.upstream}
          <span class="muted">{status.upstream} · {status.ahead} ahead · {status.behind} behind</span>
        {:else}
          <span class="muted">No upstream configured</span>
        {/if}
      </div>
    {/if}
    <div class="toolbar-actions">
      <button class="secondary" disabled={!!pending} onclick={refresh}><RefreshCw size={14} /> Refresh</button>
      {#if status && !notePath}
        <button class="secondary" disabled={!canWrite || !!syncBlocked} title={syncBlocked || 'Fetch, then pull or push'} onclick={sync}><ArrowLeftRight size={14} /> Sync</button>
      {/if}
    </div>
  </div>
  {#if pending}<p class="muted operation" role="status">{pending}</p>{/if}
  {#if notice}<p class="muted operation" role="status">{notice}</p>{/if}
  {#if status === null}
    <p class="muted">No Git repository in this project.</p>
    {#if !notePath}<div><button class="primary" disabled={!!pending || model.busy} onclick={init}>Initialize Git</button></div>{/if}
  {:else if status}
    {#if hasConflicts}
      <p class="muted">Finish the Git operation or resolve conflicts outside Lode, then refresh.</p>
    {:else if status.detached}
      <p class="muted">Switch to a branch in Git to stage, commit, or sync.</p>
    {:else if syncBlocked && status.upstream}
      <p class="muted">{syncBlocked}</p>
    {/if}
    <nav aria-label="Git views">
      <button class:primary={mode === 'changes'} class:secondary={mode !== 'changes'} disabled={!!pending} aria-pressed={mode === 'changes'} onclick={() => showMode('changes')}>Changes</button>
      <button class:primary={mode === 'history'} class:secondary={mode !== 'history'} disabled={!!pending} aria-pressed={mode === 'history'} onclick={() => showMode('history')}>History</button>
    </nav>
    {#if notePath}<p><strong>{notePath}</strong></p>{/if}
    <div class="git-columns">
      <div class="git-list">
        {#if mode === 'changes'}
          {#if !changes.length}<p class="muted">{notePath ? 'No changes to this note.' : 'No changes.'}</p>{/if}
          {#if working.length}
            <h3>Working tree <span>{working.length}</span></h3>
            <ul>
              {#each working as file (file.path)}
                {@const source = file.worktree === '?' ? 'untracked' : 'working'}
                <li class="change-row">
                  <button class="entry" disabled={!!pending} aria-pressed={diffSelected(file.path, source)} onclick={() => showDiff(file.path, { kind: source })}>
                    <span>{file.path}</span><small>{file.conflict ? 'Conflict' : changeLabel[file.worktree] ?? file.worktree}</small>
                  </button>
                  {#if !notePath && !file.submodule && !file.path.endsWith('/')}
                    <button class="secondary stage" disabled={!canWrite} aria-label={`Stage ${file.path}`} onclick={() => stage(file.path, true)}>Stage</button>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
          {#if staged.length}
            <h3>Staged <span>{staged.length}</span></h3>
            <ul>
              {#each staged as file (file.path)}
                <li class="change-row">
                  <button class="entry" disabled={!!pending} aria-pressed={diffSelected(file.path, 'staged')} onclick={() => showDiff(file.path, { kind: 'staged' })}>
                    <span>{file.path}</span><small>{changeLabel[file.index] ?? file.index}</small>
                  </button>
                  {#if !notePath && !file.submodule}
                    <button class="secondary stage" disabled={!canWrite} aria-label={`Unstage ${file.path}`} onclick={() => stage(file.path, false)}>Unstage</button>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
        {:else if history}
          {#if !history.length}<p class="muted">{notePath ? 'No commits for this note path on this branch.' : 'No commits on this branch.'}</p>{/if}
          <ul>
            {#each history as commit (commit.id)}
              <li>
                <button class="entry" disabled={!!pending} aria-pressed={selectedCommit?.id === commit.id} onclick={() => selectCommit(commit)}>
                  <span>{commit.subject || '(No subject)'}</span>
                  <small><code>{commit.shortId}</code> · {commit.author} · <time datetime={commit.date}>{new Date(commit.date).toLocaleDateString()}</time></small>
                </button>
              </li>
            {/each}
          </ul>
          {#if more}
            <button class="secondary older" disabled={!!pending} onclick={() => run('Loading older commits…', () => loadHistory(true))}>Load older commits</button>
          {/if}
        {/if}
      </div>
      <section class="git-inspect" aria-label="Diff preview">
        {#if mode === 'history' && selectedCommit}
          {@const commit = selectedCommit}
          <header>
            <h3>{commit.subject || '(No subject)'}</h3>
            <p class="muted"><code title={commit.id}>{commit.shortId}</code> · {commit.author} · <time datetime={commit.date}>{new Date(commit.date).toLocaleString()}</time></p>
          </header>
          {#if notePath}
            <!-- The note diff is shown below. -->
          {:else if files.length}
            <ul class="commit-files" aria-label="Files in commit">
              {#each files as file (file.path)}
                <li>
                  <button class="entry" disabled={!!pending} aria-pressed={diffSelected(file.path, 'commit')} onclick={() => showDiff(file.path, { kind: 'commit', id: commit.id })}>
                    <span>{file.path}</span><small>{changeLabel[file.status] ?? file.status}</small>
                  </button>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="muted">No files changed in this commit.</p>
          {/if}
        {/if}
        {#if selectedDiff}
          <h3 class="diff-title">{selectedDiff.path}</h3>
          {#if selectedDiff.result.text}
            <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll the diff.) -->
            <pre class="patch" tabindex="0" aria-label="Unified diff">{#each diffLines.slice(0, 3000) as line}<span
              class:add={line.startsWith('+') && !line.startsWith('+++')}
              class:remove={line.startsWith('-') && !line.startsWith('---')}
              class:hunk={line.startsWith('@@')}>{line}{'\n'}</span>{/each}</pre>
            {#if selectedDiff.result.truncated || diffLines.length > 3000}
              <p class="muted">Showing the start of a large diff.</p>
            {/if}
          {:else}
            <p class="muted">No text diff for this file.</p>
          {/if}
        {:else if !pending && (mode === 'changes' || !selectedCommit)}
          {#if !notePath || mode === 'history'}
            <p class="muted empty">{mode === 'changes' ? 'Select a file to see its diff.' : notePath ? 'Select a commit to see the note diff.' : 'Select a commit to see its files.'}</p>
          {/if}
        {/if}
      </section>
    </div>
    {#if !notePath && mode === 'changes' && staged.length}
      <form class="git-commit" onsubmit={commit}>
        <label for="git-commit-message">Commit message</label>
        <textarea id="git-commit-message" rows="2" maxlength="4000" bind:value={commitMessage} disabled={!canWrite} required></textarea>
        <div><button class="primary" type="submit" disabled={!canWrite || !commitMessage.trim()}>Commit {staged.length} {staged.length === 1 ? 'file' : 'files'}</button></div>
      </form>
    {/if}
  {/if}
</div>

<style>
  .git-panel { display: grid; gap: 12px; padding: 12px 16px 4px; }
  .git-panel :is(p, h3, ul) { margin: 0; }
  .git-error { white-space: pre-wrap; overflow-wrap: anywhere; }
  .toolbar, .toolbar-actions, .branch strong, nav { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .toolbar { justify-content: space-between; }
  .branch { display: grid; gap: 3px; min-width: 0; overflow-wrap: anywhere; }
  .branch > span, small, .operation { font-size: 0.83rem; }
  .git-columns { display: grid; grid-template-columns: minmax(190px, 1fr) minmax(0, 2fr); gap: 12px; }
  .git-list, .git-inspect { border: 1px solid var(--line); border-radius: var(--lode-control-radius); min-width: 0; }
  .git-list { padding: 8px; max-height: min(57vh, 540px); overflow: auto; }
  .git-inspect { display: grid; align-content: start; gap: 10px; min-height: 240px; padding: 10px; }
  .git-list h3 { display: flex; justify-content: space-between; margin: 6px; }
  h3 { font-size: 0.9rem; overflow-wrap: anywhere; }
  h3 span, small { color: var(--muted); font-weight: normal; }
  ul { list-style: none; padding: 0; }
  .entry { width: 100%; display: grid; gap: 2px; text-align: left; padding: 6px 8px; border-radius: var(--lode-control-radius); overflow-wrap: anywhere; }
  .entry[aria-pressed='true'], .entry:hover:not(:disabled) { background: var(--highlight); }
  .change-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 4px; }
  .stage { min-height: 26px; margin-inline-end: 4px; padding: 3px 6px; font-size: 0.78rem; }
  .git-commit { display: grid; gap: 6px; }
  .git-commit textarea { min-width: 0; padding: 8px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); background: var(--field); color: var(--text); resize: vertical; }
  .older { margin-top: 8px; }
  .commit-files { max-height: 150px; overflow: auto; border-block: 1px solid var(--line); }
  .patch { margin: 0; max-height: min(46vh, 440px); overflow: auto; padding: 8px 0; background: var(--field); border-radius: var(--lode-control-radius); font-size: 0.82rem; }
  .patch span { display: block; min-width: max-content; padding-inline: 8px; white-space: pre; }
  .patch .add { background: color-mix(in srgb, #26a65b 20%, var(--field)); }
  .patch .remove { background: color-mix(in srgb, #e55355 20%, var(--field)); }
  .patch .hunk { color: var(--accent); }
  .empty { padding: 8px; }
  @media (max-width: 620px) {
    .git-columns { grid-template-columns: minmax(0, 1fr); }
    .git-list { max-height: 190px; }
  }
</style>
