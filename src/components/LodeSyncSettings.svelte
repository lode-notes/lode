<script lang="ts">
  import SettingsBackButton from './SettingsBackButton.svelte';
  import { invoke } from '@tauri-apps/api/core';
  import { onMount, tick, type Snippet } from 'svelte';
  import type { DesktopVault } from '../lib/vault';
  import DocsLink from './DocsLink.svelte';
  import LodeSyncProjects from './LodeSyncProjects.svelte';
  import { syncSignInLabel, type SyncRound } from '../lib/sync-activity';

  let { vault, issue = '', round, historyPath, inspectProject = false, mobile = false, editing = false, children, onopen, onsync, onbeforesignout }: {
    vault?: DesktopVault | null; issue?: string; inspectProject?: boolean; mobile?: boolean; editing?: boolean; children?: Snippet;
    round?: SyncRound; historyPath?: string;
    onopen?: (root: string) => Promise<void>;
    onsync?: () => void;
    onbeforesignout?: () => Promise<void>;
  } = $props();

  type Usage = {
    can_write: boolean;
    paid_until: string | null;
    trial_until?: string | null;
    retain_until?: string | null;
    bytes_used: number;
    bytes_limit: number;
    attachment_bytes_limit: number;
    storage_breakdown?: {
      current_bytes: number;
      history_bytes: number;
      backup_bytes: number;
      pending_upload_bytes: number;
      cleanup_bytes: number;
    };
  };
  type Account = { signedIn: boolean; email: string | null; usage: Usage | null };
  type Action =
    | { type: 'account' | 'refresh' | 'checkout' | 'portal' | 'sign_out' }
    | { type: 'send_code'; email: string }
    | { type: 'verify_code'; email: string; code: string };

  let account = $state.raw<Account>();
  let email = $state('');
  let sentTo = $state('');
  let code = $state('');
  let busy = $state(false);
  let error = $state('');
  let notice = $state('');
  let codeInput = $state<HTMLInputElement>();
  let emailInput = $state<HTMLInputElement>();
  const signInRequired = $derived(round?.signInRequired === true);

  $effect(() => {
    if (signInRequired) account = { signedIn: false, email: null, usage: null };
  });

  const units = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
  function size(bytes: number) {
    if (bytes === 250_000_000) return '250 MB';
    if (bytes >= 1024 ** 3) return `${units.format(bytes / 1024 ** 3)} GiB`;
    if (bytes >= 1024 ** 2) return `${units.format(bytes / 1024 ** 2)} MiB`;
    if (bytes >= 1024) return `${units.format(bytes / 1024)} KiB`;
    return `${units.format(bytes)} B`;
  }

  function request(action: Action) {
    return invoke<Account>('lode_sync_account', { action });
  }

  async function run(task: () => Promise<void>) {
    if (busy) return;
    busy = true;
    error = notice = '';
    try { await task(); }
    catch (failure) { error = typeof failure === 'string' ? failure : 'Lode Sync could not complete the request.'; }
    finally { busy = false; }
  }

  async function refresh() {
    account = await request({ type: 'refresh' });
    if (!account.signedIn) notice = 'Session ended. Sign in again.';
  }

  function openAccount() {
    return run(async () => {
      account = await request({ type: 'account' });
      if (account.signedIn && !mobile) await refresh();
    });
  }

  onMount(() => { void openAccount(); });

  async function sendCode() {
    const address = sentTo || email.trim();
    await run(async () => {
      await request({ type: 'send_code', email: address });
      sentTo = address;
      code = '';
      notice = `If ${address} can sign in, it’ll receive a code.`;
    });
    if (!error) { await tick(); codeInput?.focus(); }
  }

  async function changeEmail() {
    sentTo = code = error = notice = '';
    await tick();
    emailInput?.focus();
  }

  function verifyCode() {
    return run(async () => {
      account = await request({ type: 'verify_code', email: sentTo, code });
      if (account.signedIn) onsync?.();
      sentTo = code = email = '';
      if (!mobile) await refresh();
    });
  }

  function billing(type: 'checkout' | 'portal') {
    return run(async () => {
      account = await request({ type });
      notice = account.signedIn
        ? 'Finish in your browser, then refresh subscription status here.'
        : 'Session ended. Sign in again.';
    });
  }

  async function signOut() {
    await run(async () => {
      await onbeforesignout?.();
      account = await request({ type: 'sign_out' });
    });
    if (!error) { await tick(); emailInput?.focus(); }
  }
</script>

<div class="modal-form" aria-busy={busy}>
  {#if mobile}
    <p class="muted">Open your project and work offline. Saved changes sync when Lode is open and connected.</p>
    <p class="muted">Set up synced projects and manage your subscription on desktop.</p>
  {:else}
    <p class="muted">Changes sync automatically while a synced project is open. <DocsLink path="/settings/sync/#sync-a-project-and-link-a-second-device">Set up another device</DocsLink>.</p>
  {/if}
  {#if signInRequired && !account?.signedIn}<p role="status">{syncSignInLabel}</p>
  {:else if issue && account && !account.signedIn}<p role="status">{issue}</p>{/if}

  {#if account?.signedIn}
    {#if mobile}
      {@render children?.()}
      <p class="muted">{account.email ? `Signed in as ${account.email}` : 'Account saved on this device.'}</p>
      <div class="sync-actions">
        <button class="secondary" disabled={busy || editing} onclick={signOut}>Sign out on this device</button>
      </div>
    {:else}
      {#key vault?.root}
        {#if onopen}<LodeSyncProjects {vault} disabled={busy} canEnroll={account.usage?.can_write ?? false} subscriptionKnown={!!account.usage} {inspectProject} {onopen} {onsync} {round} {issue} {historyPath} />{/if}
      {/key}
      {#if account.usage && !account.usage.can_write}
        <button class="primary" disabled={busy} onclick={() => billing('checkout')}>Set up a Sync subscription</button>
      {/if}
      <details class="sync-account">
      <summary>Account and subscription</summary>
      <p>{account.email ? `Signed in as ${account.email}` : 'Account saved on this device.'}</p>
      {#if account.usage}
        {@const storage = account.usage.storage_breakdown}
        <p>{account.usage.can_write ? (account.usage.paid_until ? 'Subscription active.' : 'Free trial active.') : 'No active Sync subscription.'}
          {#if account.usage.can_write && account.usage.paid_until} Access paid through {new Date(account.usage.paid_until).toLocaleString()}.
          {:else if account.usage.can_write && account.usage.trial_until} Trial ends {new Date(account.usage.trial_until).toLocaleString()}.
          {:else if account.usage.retain_until && Date.parse(account.usage.retain_until) > Date.now()} Cloud copies are read-only until {new Date(account.usage.retain_until).toLocaleString()}.
          {/if}</p>
        <p class="muted">Cloud usage: {size(account.usage.bytes_used)} of {size(account.usage.bytes_limit)}. Encrypted attachment limit: {size(account.usage.attachment_bytes_limit)}.</p>
        {#if storage}
          <dl class="sync-storage" aria-label="Cloud storage breakdown">
            <dt>Current files</dt><dd>{size(storage.current_bytes)}</dd>
            <dt>File history</dt><dd>{size(storage.history_bytes)}</dd>
            <dt>Project backups</dt><dd>{size(storage.backup_bytes)}</dd>
            <dt>Pending uploads</dt><dd>{size(storage.pending_upload_bytes)}</dd>
            {#if storage.cleanup_bytes > 0}
              <dt>Awaiting cleanup</dt><dd>{size(storage.cleanup_bytes)}</dd>
            {/if}
          </dl>
          <p class="muted">Deleting a file moves its cloud copy into history. History can keep it for up to 30 days and a daily project backup can keep it for up to 7 days from capture. Space becomes available after cleanup removes data that no current file, history entry, or backup still uses.</p>
          <p class="muted">A pending attachment reserves {size(account.usage.attachment_bytes_limit)} until it finishes uploading or its reservation expires after 24 hours and is cleaned up.</p>
        {/if}
      {/if}
      <p class="muted">Cloud copies expire after a trial or paid access ends. Local notes and attachments stay on this device. Read the <DocsLink path="/settings/sync/#understand-encryption-pausing-and-cancellation">cloud retention policy</DocsLink>.</p>
      <div class="sync-actions">
        <button class="secondary" disabled={busy} onclick={() => billing('portal')}>Manage subscription</button>
        <button class="secondary" disabled={busy} onclick={() => run(refresh)}>Refresh subscription status</button>
        <button class="secondary" disabled={busy} onclick={signOut}>Sign out on this device</button>
      </div>
      </details>
    {/if}
  {:else if account && sentTo}
    <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void verifyCode(); }}>
      <label>Six-digit code
        <input bind:this={codeInput} bind:value={code} type="text" inputmode="numeric" autocomplete="one-time-code" pattern={'[0-9]{6}'} maxlength="6" required disabled={busy} />
      </label>
      <div class="sync-actions">
        <button type="submit" class="primary" disabled={busy}>Verify and continue</button>
        <button type="button" class="secondary" disabled={busy} onclick={sendCode}>Send a new code</button>
        <SettingsBackButton label="Back to email" disabled={busy} onclick={changeEmail} />
      </div>
    </form>
  {:else if account}
    <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void sendCode(); }}>
      <strong>Sign in or create an account</strong>
      <label>Email address
        <input bind:this={emailInput} bind:value={email} type="email" autocomplete="email" maxlength="254" required disabled={busy} />
      </label>
      <div class="sync-actions"><button type="submit" class="primary" disabled={busy}>Email me a code</button></div>
    </form>
  {:else if busy}
    <p role="status">Checking this device…</p>
  {:else if error}
    <div class="sync-actions">
      <button class="secondary" onclick={openAccount}>Retry</button>
      <button class="secondary" onclick={signOut}>Clear sign-in on this device</button>
    </div>
  {/if}

  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if notice}<p class="muted" role="status">{notice}</p>{/if}
</div>

<style>
  .sync-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  .sync-account { border-top: 1px solid var(--line); padding-top: 0.5rem; }
  .sync-account summary { cursor: pointer; }
  .sync-account[open] > :not(summary) { margin-top: 0.6rem; }
  .sync-storage { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0.25rem 1rem; }
  .sync-storage dd { margin: 0; text-align: end; font-variant-numeric: tabular-nums; }
</style>
