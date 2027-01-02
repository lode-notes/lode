<script lang="ts">
  import { t } from '../lib/i18n.svelte';

  import SettingsBackButton from './SettingsBackButton.svelte';
  import { invoke, isTauri } from '@tauri-apps/api/core';
  import { openUrl } from '@tauri-apps/plugin-opener';
  import { onMount, tick, type Snippet } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import type { DesktopVault } from '../lib/vault';
  import DocsLink from './DocsLink.svelte';
  import LodeSyncProjects from './LodeSyncProjects.svelte';
  import SyncStatusCard from './SyncStatusCard.svelte';
  import { mobileSync, mobileSyncProjectName, type MobileDeviceExport, type MobileLocalChanges } from '../lib/mobile-sync';
  import { syncSignInLabel, type SyncAccess, type SyncRound } from '../lib/sync-activity';
  import { syncErrorCategory, syncSupportReport } from '../lib/sync-support';
  import type { AccountPreferences } from '../lib/account-preferences.svelte';
  import { noteViews, type NoteView } from '../lib/layout';

  let { vault, issue = '', round, historyPath, inspectProject = false, mobile = false, editing = false, children,
    writingDefaults, deviceNoteView, deviceMarkdownLint, onopen, onrename, onsync, onaccess, onreviewsignout, onbeforesignout }: {
    vault?: DesktopVault | null; issue?: string; inspectProject?: boolean; mobile?: boolean; editing?: boolean; children?: Snippet;
    round?: SyncRound; historyPath?: string;
    writingDefaults?: AccountPreferences; deviceNoteView?: NoteView; deviceMarkdownLint?: boolean;
    onopen?: (root: string) => Promise<void>;
    onrename?: (path: string, kind: 'folder' | 'note' | 'attachment') => void;
    onsync?: () => void;
    onaccess?: (access: SyncAccess | undefined) => void;
    onreviewsignout?: () => Promise<void>;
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
  type BillingStatus = {
    access_rechecked?: boolean;
    state: 'none' | 'active' | 'payment_due' | 'canceling' | 'canceled';
    checkout: 'trial' | 'paid' | null;
    annual_checkout?: boolean;
    monthly_amount?: number | null;
    next_charge_at?: string | null;
    cancellation_at?: string | null;
  };
  type Account = { signedIn: boolean; email: string | null; usage: Usage | null; billing?: BillingStatus };
  type BillingAction = 'checkout' | 'checkout_annual' | 'portal' | 'update_payment_method';
  type Action =
    | { type: 'account' | 'refresh' | 'billing_status' | 'sign_out' | BillingAction }
    | { type: 'sign_in_password'; email: string; password: string }
    | { type: 'send_code'; email: string }
    | { type: 'verify_code'; email: string; code: string };

  const resendDelay = 60_000;
  const requestHelp = {
    account: ['Saved sign-in', 'Couldn’t check your saved sign-in. Select Retry.'],
    refresh: ['Sync status', 'Couldn’t refresh Sync status. Select Refresh subscription status to try again.'],
    send: ['Code delivery', 'Couldn’t send a code. Check the email address and try again.'],
    verify: ['Code verification', 'Couldn’t verify the code. Enter the latest code or request a new one.'],
    billing: ['Billing', 'Couldn’t open billing. Refresh subscription status and try again.'],
    signOut: ['Sign-out', 'Couldn’t sign out. Try signing out on this device again.'],
    export: ['Device export', 'Couldn’t export this project. Try saving the local ZIP again.'],
  } as const;

  let account = $state.raw<Account>();
  let subscription = $state.raw<BillingStatus | null>();
  let billingReturn = $state<'portal' | 'payment' | 'waiting' | 'ready' | null>(null);
  let refreshOnReturn = $state(false);
  let pollUntil = $state(0);
  let email = $state('');
  let sentTo = $state('');
  let editingEmail = $state(false);
  let code = $state('');
  let password = $state('');
  let busy = $state(false);
  let error = $state('');
  let notice = $state('');
  let codeInput = $state<HTMLInputElement>();
  let emailInput = $state<HTMLInputElement>();
  let projects = $state<LodeSyncProjects>();
  let accountDetails = $state<HTMLDetailsElement>();
  let signOutReview = $state.raw<{ projects?: MobileLocalChanges[]; issue?: string }>();
  let signOutHeading = $state<HTMLHeadingElement>();
  let localChanges = $derived(signOutReview?.projects?.reduce((total, project) => total + project.changes, 0));
  const resendDeadlines = new SvelteMap<string, number>();
  let resendSeconds = $state(0);
  const showCode = $derived(!!sentTo && !editingEmail);
  const codeAddress = $derived((showCode ? sentTo : email.trim()).toLowerCase());
  const supportErrors = new Set<string>();
  const viewOptions = $derived({ live: t('Live Preview'), source: t('Source'), split: t('Source and preview'), read: t('Read') });
  let report = $state('');
  let reportInput = $state<HTMLTextAreaElement>();
  let reportNotice = $state('');
  const signInRequired = $derived(round?.signInRequired === true);
  const access = $derived<SyncAccess | undefined>(
    account?.signedIn && account.usage?.can_write === false
      ? subscription?.state === 'payment_due' ? 'payment-required' : 'subscription-required'
      : undefined
  );

  $effect(() => {
    if (signInRequired) {
      account = { signedIn: false, email: null, usage: null };
      clearBillingReturn();
    }
  });
  $effect(() => {
    if (account && !busy) onaccess?.(access);
  });
  $effect(() => {
    if (busy || !account?.signedIn) return;
    if (refreshOnReturn) {
      const timer = window.setTimeout(checkBilling, 0);
      return () => window.clearTimeout(timer);
    }
    if (billingReturn === 'waiting' && Date.now() < pollUntil) {
      const timer = window.setTimeout(() => {
        if (!document.hidden) void run(() => refresh(false), 'refresh');
      }, 3_000);
      return () => window.clearTimeout(timer);
    }
  });
  $effect(() => {
    const deadline = resendDeadlines.get(codeAddress) ?? 0;
    const remaining = () => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    const seconds = remaining();
    resendSeconds = seconds;
    if (seconds === 0) return;
    const timer = window.setInterval(() => {
      const seconds = remaining();
      resendSeconds = seconds;
      if (seconds === 0) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  });

  const units = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
  const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
  const dateTimes = new Intl.DateTimeFormat(undefined, {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
  });
  function formatDate(value: string | null | undefined, format: Intl.DateTimeFormat) {
    const time = Date.parse(value ?? '');
    return Number.isFinite(time) ? format.format(time) : '';
  }
  const nextCharge = $derived(formatDate(subscription?.next_charge_at, dates));
  const cancellation = $derived(formatDate(subscription?.cancellation_at, dates));
  const exportDeadline = $derived(formatDate(account?.usage?.retain_until, dateTimes));
  const portalLabel = $derived(subscription?.state === 'active' || subscription?.state === 'payment_due'
    ? t('Manage or cancel subscription') : t('Manage subscription'));

  function accessSummary(usage: Usage) {
    const paid = Date.parse(usage.paid_until ?? '') || 0;
    const trial = Date.parse(usage.trial_until ?? '') || 0;
    const retain = Date.parse(usage.retain_until ?? '') || 0;
    const now = Date.now();
    if (usage.can_write) {
      if (paid > now && paid >= trial) return t('Paid access through {date}.', { date: dates.format(paid) });
      if (trial > now) return t('Trial access through {date}.', { date: dates.format(trial) });
      return t('Sync access is active.');
    }
    return retain > now ? t('Cloud copies are read-only.') : t('No active Sync access.');
  }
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

  function showFailure(failure: unknown, action: keyof typeof requestHelp) {
    const [category, nextStep] = requestHelp[action];
    const message = typeof failure === 'string' ? failure : '';
    supportErrors.add(syncErrorCategory(message, category));
    if (!message || message.startsWith('Lode Sync could not complete the request')) error = nextStep;
    else if (message === 'checkout_plan_in_progress') error = t('Checkout is already open for another plan. Continue with that plan or wait for the session to expire before switching.');
    else if (message === 'billing_plan_unavailable') error = t('That billing plan is unavailable. Refresh subscription status to see your options.');
    else if (message === "Checkout isn't open for this account right now.") error = `${message} Contact support if you expected access.`;
    else error = message;
  }

  async function run(task: () => Promise<void>, action: keyof typeof requestHelp) {
    if (busy) return;
    busy = true;
    error = notice = '';
    try { await task(); }
    catch (failure) { showFailure(failure, action); }
    finally { busy = false; }
  }

  async function refresh(includeBilling = true) {
    try {
      account = await request({ type: 'refresh' });
      if (!account.signedIn) notice = t('Session ended. Sign in again.');
    } finally {
      if (account?.signedIn && (includeBilling || account.usage?.can_write)) await refreshBilling();
    }
    if (!account.signedIn || (billingReturn === 'ready' && !account.usage?.can_write)) clearBillingReturn();
    if (account.usage?.can_write) {
      if (billingReturn === 'waiting') {
        clearBillingReturn();
        billingReturn = 'ready';
      }
      onsync?.();
    }
  }

  function clearBillingReturn() {
    billingReturn = null;
    refreshOnReturn = false;
    pollUntil = 0;
  }

  function returnedFromBrowser() {
    if (!document.hidden && (billingReturn === 'payment' || billingReturn === 'portal' || billingReturn === 'waiting')) {
      refreshOnReturn = true;
    }
  }

  function checkBilling() {
    if (busy) return;
    refreshOnReturn = false;
    if (billingReturn === 'payment' || billingReturn === 'waiting') {
      billingReturn = 'waiting';
      pollUntil = Date.now() + 60_000;
    } else if (billingReturn === 'portal') {
      billingReturn = null;
    }
    return run(() => refresh(), 'refresh');
  }

  function continueSetup() {
    clearBillingReturn();
    void projects?.continueSetup();
  }

  function returnToBillingOptions() {
    clearBillingReturn();
    if (accountDetails) {
      accountDetails.open = true;
      accountDetails.querySelector('summary')?.focus();
    }
  }

  async function refreshBilling() {
    try {
      const result = await request({ type: 'billing_status' });
      if (!result.signedIn) {
        account = result;
        notice = t('Session ended. Sign in again.');
      }
      subscription = result.billing ?? null;
      if (subscription?.access_rechecked && !account?.usage?.can_write) {
        account = await request({ type: 'refresh' });
        if (!account.signedIn) notice = t('Session ended. Sign in again.');
      }
    } catch (failure) {
      supportErrors.add(syncErrorCategory(typeof failure === 'string' ? failure : '', 'Billing status'));
      subscription = null;
    }
  }

  function openAccount() {
    return run(async () => {
      account = await request({ type: 'account' });
      if (account.signedIn && !mobile) await refresh().catch((failure) => showFailure(failure, 'refresh'));
    }, 'account');
  }

  onMount(() => { void openAccount(); });

  async function sendCode() {
    if (busy || Date.now() < (resendDeadlines.get(codeAddress) ?? 0)) return;
    const address = showCode ? sentTo : email.trim();
    const destination = codeAddress;
    await run(async () => {
      try {
        await request({ type: 'send_code', email: address });
      } catch (failure) {
        if (typeof failure === 'string' && syncErrorCategory(failure, '') === 'Rate limit') {
          resendDeadlines.set(destination, Date.now() + resendDelay);
        }
        throw failure;
      }
      resendDeadlines.set(destination, Date.now() + resendDelay);
      sentTo = address;
      editingEmail = false;
      code = '';
      notice = t('Check your inbox and spam folder for an email from Lode.');
    }, 'send');
    if (!error) { await tick(); codeInput?.focus(); }
  }

  async function changeEmail() {
    editingEmail = true;
    code = error = notice = '';
    await tick();
    emailInput?.focus();
  }

  async function backToCode() {
    editingEmail = false;
    error = notice = '';
    await tick();
    codeInput?.focus();
  }

  function pasteCode(event: ClipboardEvent) {
    event.preventDefault();
    const text = event.clipboardData?.getData('text').trim() ?? '';
    const digits = text.replace(/[\s-]/g, '');
    const matches = /^\d{6}$/.test(digits) ? [digits] : text.match(/\b\d{6}\b/g);
    if (matches?.length === 1) {
      code = matches[0];
      error = notice = '';
    } else {
      notice = '';
      error = t('Copy just the six-digit code from your latest Lode email and paste it again.');
    }
  }

  async function openAccountDeletion(event: MouseEvent) {
    if (!isTauri()) return;
    event.preventDefault();
    try { await openUrl('https://lodenotes.com/privacy/#delete-account'); }
    catch { error = t('Could not open account deletion. Visit lodenotes.com/privacy/#delete-account in your browser.'); }
  }

  function signInPassword() {
    return run(async () => {
      try {
        account = await request({ type: 'sign_in_password', email: email.trim(), password });
        if (account.signedIn) onsync?.();
        sentTo = code = email = '';
        if (!mobile) await refresh().catch((failure) => showFailure(failure, 'refresh'));
      } finally {
        password = '';
      }
    }, 'verify');
  }

  function verifyCode() {
    return run(async () => {
      account = await request({ type: 'verify_code', email: sentTo, code });
      if (account.signedIn) onsync?.();
      sentTo = code = email = '';
      if (!mobile) await refresh().catch((failure) => showFailure(failure, 'refresh'));
    }, 'verify');
  }

  function billing(type: BillingAction) {
    const isCheckout = type === 'checkout' || type === 'checkout_annual';
    return run(async () => {
      clearBillingReturn();
      billingReturn = isCheckout || (type === 'update_payment_method' && !account?.usage?.can_write)
        ? 'payment' : 'portal';
      try {
        account = await request({ type });
      } catch (failure) {
        clearBillingReturn();
        // The subscription may have changed in Stripe since these controls loaded.
        if (isCheckout) await refresh().catch(() => undefined);
        throw failure;
      }
      if (!account.signedIn) {
        clearBillingReturn();
        notice = t('Session ended. Sign in again.');
      }
    }, 'billing');
  }

  async function reviewSignOut() {
    await run(async () => {
      await onreviewsignout?.();
      try {
        signOutReview = { projects: await mobileSync<MobileLocalChanges[]>({ type: 'local_changes' }) };
      } catch (failure) {
        signOutReview = { issue: typeof failure === 'string' ? failure : 'Local storage could not be read.' };
      }
    }, 'signOut');
    await tick();
    signOutHeading?.focus();
  }

  function exportBeforeSignOut(project: MobileLocalChanges) {
    return run(async () => {
      const result = await mobileSync<MobileDeviceExport | null>({
        type: 'export_project', project: project.id, name: mobileSyncProjectName(project.id, project.name),
      });
      if (!result) return;
      const report = result.unavailableAttachments.length || result.attachmentWarnings.length
        ? ' See the ZIP’s attachment report for files that couldn’t be included.' : '';
      notice = result.saved + report;
    }, 'export');
  }

  async function signOut() {
    await run(async () => {
      await onbeforesignout?.();
      account = await request({ type: 'sign_out' });
      writingDefaults?.disable();
      signOutReview = undefined;
      subscription = undefined;
      clearBillingReturn();
    }, 'signOut');
    if (!error) { await tick(); emailInput?.focus(); }
  }

  function previewReport(event: Event) {
    if (!(event.currentTarget as HTMLDetailsElement).open) return;
    const errors = new Set(supportErrors);
    const syncIssue = issue || round?.issue;
    if (syncIssue) errors.add(syncErrorCategory(syncIssue, 'Project sync'));
    if (signInRequired) errors.add('Sign-in required');
    report = syncSupportReport(projects ? projects.supportActivity() : round?.activity, errors);
    reportNotice = '';
  }

  async function copyReport() {
    try {
      await navigator.clipboard.writeText(report);
      reportNotice = 'Report copied.';
    } catch {
      reportInput?.focus();
      reportInput?.select();
      reportNotice = 'Automatic copy failed. Copy the selected report using your device’s copy command.';
    }
  }

  async function emailSupport(event: MouseEvent & { currentTarget: HTMLAnchorElement }) {
    if (!isTauri()) return;
    event.preventDefault();
    try {
      await openUrl(event.currentTarget.href);
    } catch {
      reportNotice = 'Couldn’t open your email app. Send your report to support@lodenotes.com.';
    }
  }
</script>

<svelte:window onfocus={returnedFromBrowser} />
<svelte:document onvisibilitychange={returnedFromBrowser} />

{#snippet cancellationDetails()}
  <p class="muted">{t('Canceling stops renewal for every device on this account. Sync continues through your current trial or paid period. Cloud copies then become read-only until the export deadline. Notes and attachments already saved on your devices stay there.')}</p>
  <p class="muted">{t('If you resubscribe before the deadline, approved folders can upload again. After the deadline, set up Sync and review uploads again.')}</p>
{/snippet}

{#snippet checkoutActions(variant: 'primary' | 'secondary')}
  {@const trial = subscription?.checkout === 'trial'}
  {#if subscription?.annual_checkout}
    {@const price = ((subscription.monthly_amount ?? 249) / 100).toFixed(2)}
    <button class={variant} disabled={busy} onclick={() => billing('checkout')}>
      {trial ? t('Start trial · ${price} USD/month', { price }) : t('Resubscribe · ${price} USD/month', { price })}
    </button>
    <button class="secondary" disabled={busy} onclick={() => billing('checkout_annual')}>
      {trial ? t('Start trial · $25 USD/year') : t('Resubscribe · $25 USD/year')}
    </button>
  {:else}
    <button class={variant} disabled={busy} onclick={() => billing('checkout')}>{trial ? t('Start trial') : t('Resubscribe')}</button>
  {/if}
{/snippet}

{#snippet nextBillingAction()}
  {#if billingReturn === null}
    {#if subscription?.state === 'payment_due'}
      <button class="primary" disabled={busy} onclick={() => billing('update_payment_method')}>{t("Update payment method")}</button>
    {:else if subscription?.checkout}
      <div class="sync-actions">{@render checkoutActions('primary')}</div>
    {:else if subscription && subscription.state !== 'none'}
      <div class="sync-billing-return">
        {@render cancellationDetails()}
        <div class="sync-actions"><button class="primary" disabled={busy} onclick={() => billing('portal')}>{portalLabel}</button></div>
      </div>
    {:else}
      <button class="primary" disabled={busy} onclick={checkBilling}>{t("Refresh subscription status")}</button>
    {/if}
  {/if}
{/snippet}

<div class="modal-form sync-home" aria-busy={busy}>
  {#if !account?.signedIn && !signOutReview}
    <SyncStatusCard label={signInRequired ? syncSignInLabel : t('Saved on this device')} project={vault?.name}
      detail={account ? (issue && !signInRequired ? issue : showCode ? undefined : t('Sign in or create an account')) : busy ? t('Checking this device…') : undefined}>
      {#if account && !showCode}
        <button class="primary" disabled={busy} onclick={() => emailInput?.focus()}>{signInRequired ? t('Sign in again') : t('Sign in')}</button>
      {:else if !account && error}
        <button class="primary" onclick={openAccount}>{t("Retry")}</button>
      {/if}
    </SyncStatusCard>
  {/if}

  {#if signOutReview}
    <h3 bind:this={signOutHeading} tabindex="-1">{t("Before you sign out")}</h3>
    {#if localChanges !== undefined}
      <p><strong>{localChanges === 1 ? t('1 change exists only on this phone.') : t('{count} changes exist only on this phone.', { count: localChanges })}</strong></p>
    {:else}
      <p role="alert">{t("Lode couldn’t count the changes only on this phone.")} {signOutReview.issue}</p>
    {/if}
    <p class="muted">{t('Signing out hides this account’s offline projects. Sign in with the same account to see them again. Clearing app storage or uninstalling removes anything that hasn’t synced.')}</p>
    {#if signOutReview.projects?.length}
      <p class="muted">{t('Save a local ZIP to keep a copy you can open after signing out. You can do this without internet.')}</p>
      <ul class="sign-out-exports">
        {#each signOutReview.projects as project (project.id)}
          {@const name = mobileSyncProjectName(project.id, project.name)}
          <li>
            <span>{name} · {project.changes === 1 ? t('1 local change') : t('{count} local changes', { count: project.changes })}</span>
            <button class="secondary" disabled={busy} aria-label={t('Export local ZIP for {name}', { name })} onclick={() => exportBeforeSignOut(project)}>{t("Export local ZIP")}</button>
          </li>
        {/each}
      </ul>
    {/if}
    <div class="sync-actions">
      <button class="primary" disabled={busy} onclick={signOut}>{t("Sign out")}</button>
      <SettingsBackButton label={t("Cancel sign-out")} disabled={busy} onclick={() => { signOutReview = undefined; error = notice = ''; }} />
    </div>
  {:else if account?.signedIn}
    {#if writingDefaults && deviceNoteView !== undefined && deviceMarkdownLint !== undefined}
      <fieldset>
        <legend>{t('Writing defaults')}</legend>
        <label>
          <input type="checkbox" checked={writingDefaults.enabled} disabled={busy || (!writingDefaults.enabled && writingDefaults.busy)}
            onchange={(event) => {
              if (event.currentTarget.checked) {
                event.currentTarget.checked = false;
                void writingDefaults.enable({ noteView: deviceNoteView, markdownLint: deviceMarkdownLint });
              }
              else writingDefaults.disable();
            }} />
          {t('Sync writing defaults on this device')}
        </label>
        <p class="muted">{t('Share the default note view and Markdown linting with other devices where you turn this on. Lode Sync stores these two settings as account data.')}</p>
        {#if writingDefaults.enabled}
          <label>
            {t('Default view for new note tabs')}
            <select value={writingDefaults.noteView ?? deviceNoteView}
              onchange={(event) => writingDefaults.edit('noteView', event.currentTarget.value as NoteView)}>
              {#each noteViews as mode}
                <option value={mode}>{viewOptions[mode]}</option>
              {/each}
            </select>
          </label>
          <label>
            <input type="checkbox" checked={writingDefaults.markdownLint ?? deviceMarkdownLint}
              onchange={(event) => writingDefaults.edit('markdownLint', event.currentTarget.checked)} />
            {t('Markdown linting')}
          </label>
        {/if}
        {#if writingDefaults.failed}
          <p role="status">{t('Couldn’t sync writing defaults. Try again when you’re online.')}</p>
          {#if writingDefaults.enabled}
            <button class="secondary" disabled={writingDefaults.busy} onclick={() => writingDefaults.refresh(true)}>{t('Retry')}</button>
          {/if}
        {:else if writingDefaults.busy || writingDefaults.pending}
          <p role="status">{t('Writing defaults are waiting to sync.')}</p>
        {:else if writingDefaults.conflict}
          <p role="status">{t('Another device already updated a writing default. You can change it again here.')}</p>
        {/if}
      </fieldset>
    {/if}
    {#if mobile}
      {@render children?.()}
      <p class="muted">{t('Set up synced projects and manage your subscription on desktop.')}</p>
      <p class="muted">{account.email ? t('Signed in as {email}', { email: account.email }) : t('Account saved on this device.')}</p>
      <div class="sync-actions">
        <button class="secondary" disabled={busy || editing} onclick={reviewSignOut}>{t("Sign out on this device")}</button>
      </div>
    {:else}
      <p class="sync-email">{account.email ? t('Signed in as {email}', { email: account.email }) : t('Account saved on this device.')}</p>
      {#if nextCharge || cancellation || exportDeadline}
        <dl class="sync-dates">
          {#if nextCharge}<dt>{t("Next charge")}</dt><dd><time datetime={subscription?.next_charge_at}>{nextCharge}</time></dd>{/if}
          {#if cancellation}<dt>{t("Cancellation date")}</dt><dd><time datetime={subscription?.cancellation_at}>{cancellation}</time></dd>{/if}
          {#if exportDeadline}<dt>{t("Cloud export deadline")}</dt><dd><time datetime={account.usage?.retain_until}>{exportDeadline}</time></dd>{/if}
        </dl>
      {/if}
      {#if billingReturn}
        <div class="sync-billing-return">
          <p role="status">
            {#if billingReturn === 'waiting'}{t("Waiting for payment confirmation")}
            {:else if billingReturn === 'ready'}{t("Sync access is ready.")}
            {:else}{t("Finish in your browser, then return to Lode.")}
            {/if}
          </p>
          <div class="sync-actions">
            {#if billingReturn === 'ready'}
              {#if onopen}<button class="primary" disabled={busy || !projects} onclick={continueSetup}>{t("Continue setup")}</button>{/if}
            {:else}
              <button class="secondary" disabled={busy} onclick={checkBilling}>{t("Check status now")}</button>
              <button class="secondary" disabled={busy} onclick={returnToBillingOptions}>{t("Back to billing options")}</button>
            {/if}
          </div>
        </div>
      {/if}
      {#key vault?.root}
        {#if onopen}<LodeSyncProjects bind:this={projects} {vault} disabled={busy} canEnroll={account.usage?.can_write ?? false} {access} billingAction={nextBillingAction} {inspectProject} {onopen} {onrename} {onsync} {round} {issue} {historyPath} />{/if}
      {/key}
      <details bind:this={accountDetails} class="sync-account">
      <summary>{t('Account and subscription')}</summary>
      {#if subscription?.state === 'payment_due'}<p>{t("Payment needs attention.")}</p>{/if}
      {#if account.usage || subscription?.state === 'canceled' || subscription?.state === 'canceling'}
        <p>{subscription?.state === 'canceling' ? t('Cancellation scheduled. ') : subscription?.state === 'canceled' ? t('Canceled. ') : ''}{account.usage ? accessSummary(account.usage) : ''}</p>
      {/if}
      {#if subscription === null}<p class="muted">{t("Billing status is unavailable. Refresh subscription status to try again.")}</p>{/if}
      {#if subscription?.checkout === null && (subscription.state === 'none' || subscription.state === 'canceled')}
        <p class="muted">{t('Checkout isn’t open for this account right now.')}</p>
      {/if}
      {#if account.usage}
        {@const storage = account.usage.storage_breakdown}
        <p class="muted">{t("Cloud usage:")} {size(account.usage.bytes_used)} {t("of")} {size(account.usage.bytes_limit)}{t(". Encrypted attachment limit:")} {size(account.usage.attachment_bytes_limit)}.</p>
        {#if storage}
          <dl class="sync-storage" aria-label={t('Cloud storage breakdown')}>
            <dt>{t("Current files")}</dt><dd>{size(storage.current_bytes)}</dd>
            <dt>{t("File history")}</dt><dd>{size(storage.history_bytes)}</dd>
            <dt>{t("Project backups")}</dt><dd>{size(storage.backup_bytes)}</dd>
            <dt>{t("Pending uploads")}</dt><dd>{size(storage.pending_upload_bytes)}</dd>
            {#if storage.cleanup_bytes > 0}
              <dt>{t("Awaiting cleanup")}</dt><dd>{size(storage.cleanup_bytes)}</dd>
            {/if}
          </dl>
          <p class="muted">{t('Deleting a file moves its cloud copy into history. History can keep it for up to 30 days and a daily project backup can keep it for up to 7 days from capture. Space becomes available after cleanup removes data that no current file, history entry, or backup still uses.')}</p>
          <p class="muted">{t("A pending attachment reserves")} {size(account.usage.attachment_bytes_limit)} {t("until it finishes uploading or its reservation expires after 24 hours and is cleaned up.")}</p>
        {/if}
      {/if}
      {#if subscription && subscription.state !== 'none'}{@render cancellationDetails()}{/if}
      <DocsLink path="/settings/sync/#understand-encryption-pausing-and-cancellation">{t('Cloud retention policy')}</DocsLink>
      <div class="sync-actions">
        {#if subscription?.state === 'payment_due'}
          <button class="secondary" disabled={busy} onclick={() => billing('update_payment_method')}>{t("Update payment method")}</button>
        {:else if subscription?.checkout}
          {@render checkoutActions('secondary')}
        {/if}
        {#if subscription && subscription.state !== 'none'}
          <button class="secondary" disabled={busy} onclick={() => billing('portal')}>{portalLabel}</button>
        {/if}
        <button class="secondary" disabled={busy} onclick={checkBilling}>{t("Refresh subscription status")}</button>
        <button class="secondary" disabled={busy} onclick={signOut}>{t("Sign out on this device")}</button>
      </div>
      </details>
    {/if}
  {:else if account && showCode}
    <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void verifyCode(); }}>
      <p id="lode-sync-code-destination" class="muted sync-email">{t("Enter the code sent to")} <strong>{sentTo}</strong>{t(". You’ll unlock each project separately.")}</p>
      <label>{t("Six-digit code")}
        <input bind:this={codeInput} bind:value={code} type="text" inputmode="numeric" autocomplete="one-time-code" pattern={'[0-9]{6}'} maxlength="6" required disabled={busy} aria-describedby="lode-sync-code-destination" onpaste={pasteCode} />
      </label>
      <div class="sync-actions">
        <button type="submit" class="primary" disabled={busy}>{t("Verify and continue")}</button>
        <button type="button" class="secondary" disabled={busy || resendSeconds > 0} onclick={sendCode}>{resendSeconds ? t('Resend in {seconds}s', { seconds: resendSeconds }) : t('Resend code')}</button>
        <SettingsBackButton label={t("Use another email")} disabled={busy} onclick={changeEmail} />
      </div>
    </form>
  {:else if account}
    <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void sendCode(); }}>
      <p class="muted">{t('Lode emails you a one-time code to sign in to Sync.')}</p>
      <label>{t("Email address")}
        <input bind:this={emailInput} bind:value={email} type="email" autocomplete="email" maxlength="254" required disabled={busy} />
      </label>
      <div class="sync-actions">
        <button type="submit" class="primary" disabled={busy || resendSeconds > 0}>{resendSeconds ? t('Send again in {seconds}s', { seconds: resendSeconds }) : t('Email me a code')}</button>
        {#if sentTo}<button type="button" class="secondary" disabled={busy} onclick={backToCode}>{t("Back to code")}</button>{/if}
      </div>
    </form>
    <details>
      <summary>{t('Password')}</summary>
      <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void signInPassword(); }}>
        <label>{t('Email address')}
          <input bind:value={email} type="email" autocomplete="username" maxlength="254" required disabled={busy} />
        </label>
        <label>{t('Password')}
          <input bind:value={password} type="password" autocomplete="current-password" maxlength="100" required disabled={busy} />
        </label>
        <button type="submit" class="secondary" disabled={busy}>{t('Sign in')}</button>
      </form>
    </details>
  {:else if error}
    <div class="sync-actions">
      <button class="secondary" disabled={busy} onclick={mobile ? reviewSignOut : signOut}>{t("Clear sign-in on this device")}</button>
    </div>
  {/if}

  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if notice}<p class="muted" role="status">{notice}</p>{/if}
  <p><a href="https://lodenotes.com/privacy/#delete-account" target="_blank" rel="noopener noreferrer" onclick={openAccountDeletion}>{t('Delete account and cloud data')}</a></p>
  <details class="sync-support" ontoggle={previewReport}>
    <summary>{t('Preview support report')}</summary>
    <p class="muted">{t('Review the report before sharing it with Lode Support. It contains only version, platform, queue counts, and error categories.')}</p>
    <textarea aria-label={t('Sync support report')} bind:this={reportInput} value={report} readonly rows="7"></textarea>
    <div class="sync-actions">
      <button type="button" class="secondary" disabled={!report} onclick={copyReport}>{t("Copy report")}</button>
      <a href="mailto:support@lodenotes.com" onclick={emailSupport}>{t("Email Lode Support")}</a>
    </div>
    {#if reportNotice}<p class="muted" role="status">{reportNotice}</p>{/if}
  </details>
</div>

<style>
  .sync-home, .sync-home > form { padding: 0; }
  .sync-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  .sign-out-exports { display: grid; gap: 0.75rem; padding: 0; margin: 0; list-style: none; }
  .sign-out-exports li { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; overflow-wrap: anywhere; }
  .sync-account, .sync-support { border-top: 1px solid var(--line); padding-top: 0.5rem; }
  :is(.sync-account, .sync-support) summary { cursor: pointer; }
  :is(.sync-account, .sync-support)[open] > :not(summary) { margin-top: 0.6rem; }
  .sync-email { overflow-wrap: anywhere; }
  .sync-dates { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 0.25rem 0.75rem; }
  .sync-dates dd { margin: 0; }
  .sync-billing-return { display: grid; gap: 0.5rem; }
  .sync-storage { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0.25rem 1rem; }
  .sync-storage dd { margin: 0; text-align: end; font-variant-numeric: tabular-nums; }
</style>
