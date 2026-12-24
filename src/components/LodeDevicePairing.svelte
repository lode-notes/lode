<script lang="ts">import { t } from '../lib/i18n.svelte';

  import { onDestroy, tick } from 'svelte';
  import type { DevicePairing, DevicePairingReply } from '../lib/mobile-sync';
  import SyncPairingQrScanner from './SyncPairingQrScanner.svelte';

  let { unlocked, disabled = false, request, onaccepted }: {
    unlocked: boolean;
    disabled?: boolean;
    request: (pairing: DevicePairing) => Promise<DevicePairingReply>;
    onaccepted: (name?: string | null) => void | Promise<void>;
  } = $props();

  let outgoing = $state<DevicePairingReply>();
  let incoming = $state('');
  let fingerprint = $state('');
  let busy = $state(false);
  let error = $state('');
  let copied = $state(false);
  let open = $state(false);
  let transfer = $state<'qr' | 'text'>('text');
  let now = $state(Date.now());
  let verificationInput = $state<HTMLInputElement>();
  let mounted = true;
  let remaining = $derived(outgoing?.expiresAt === undefined ? undefined : Math.max(0, Math.ceil((outgoing.expiresAt - now) / 1000)));
  let expired = $derived(remaining === 0);
  let expectedCode = $derived(unlocked ? 'request' : 'approval');
  let sentCode = $derived(unlocked ? 'approval' : 'request');

  onDestroy(() => { mounted = false; });

  $effect(() => {
    if (!open || outgoing?.expiresAt === undefined) return;
    now = Date.now();
    const timer = setInterval(() => { now = Date.now(); }, 1000);
    return () => clearInterval(timer);
  });

  function expiresNow() {
    now = Date.now();
    return outgoing?.expiresAt !== undefined && outgoing.expiresAt <= now;
  }

  async function run(step: 'request' | 'approve' | 'accept') {
    if (busy || disabled || (step !== 'request' && expiresNow())) return;
    busy = true;
    error = '';
    copied = false;
    try {
      const result = await request(step === 'request' ? { step } : { step, code: incoming, fingerprint });
      if (!mounted) return;
      incoming = fingerprint = '';
      if (step === 'accept') {
        outgoing = undefined;
        await onaccepted(result.name);
      } else {
        now = Date.now();
        outgoing = result;
      }
    } catch (failure) {
      error = typeof failure === 'string' ? failure : 'Could not pair the devices.';
    } finally { busy = false; }
  }

  async function copy() {
    const current = outgoing;
    if (!current?.code || expiresNow()) return;
    try {
      await navigator.clipboard.writeText(current.code);
      if (outgoing === current && !expiresNow()) copied = true;
    } catch {
      if (outgoing === current) error = 'Select the code to copy it manually.';
    }
  }

  function restart() {
    if (busy || disabled) return;
    outgoing = undefined;
    incoming = fingerprint = error = '';
    copied = false;
    if (!unlocked) void run('request');
  }

  async function scanned(value: string) {
    if (busy || disabled || expiresNow()) return;
    const pattern = unlocked ? /^lode-device1-[A-Za-z0-9_-]{1,1024}$/ : /^lode-approve1-[A-Za-z0-9_-]{1,1024}$/;
    fingerprint = '';
    if (!pattern.test(value)) {
      incoming = '';
      error = `That QR code isn’t a Lode device ${expectedCode}. Scan the code shown in Sync on the other device.`;
      return;
    }
    error = '';
    incoming = value;
    await tick();
    verificationInput?.focus();
  }
</script>

<details bind:open>
  <summary>{unlocked ? t('Approve a new device') : t('Unlock with another device')}</summary>
  {#if open}
    <p>{t('Sign in to the same Sync account and choose the same project on both devices.')}</p>
    <fieldset disabled={busy || disabled}>
      <legend>{t('How to transfer device codes')}</legend>
      <label class="choice"><input type="radio" bind:group={transfer} value="qr" /> {t("Scan a QR code")}</label>
      <label class="choice"><input type="radio" bind:group={transfer} value="text" /> {t("Copy and paste")}</label>
    </fieldset>
    {#if expired}
      <p role="status">{t("Device setup expired.")} {unlocked ? 'Ask the new device to restart and send you a fresh request.' : 'Restart to create a fresh request, then ask your other device to approve it.'}</p>
    {:else}
      {#if !unlocked && !outgoing}
        <p>{t('On the device where this project is already unlocked, open Sync and choose')} <strong>{t('Approve a new device')}</strong>{t('. Then create a request here.')}</p>
        <button type="button" class="secondary" disabled={busy || disabled} onclick={() => run('request')}>{t("Create device request")}</button>
      {/if}
      {#if outgoing?.code}
        <h4>{unlocked ? '2. Return the approval to the new device' : '1. Send the request to your unlocked device'}</h4>
        {#if transfer === 'qr'}
          <p>{t("On the other device, choose")} <strong>{t("Scan a QR code")}</strong> {t("and scan this")} {sentCode}.</p>
          {#await import('qr')}
            <p role="status">{t('Creating the QR code…')}</p>
          {:then { default: encode }}
            <img class="pairing-qr" alt={`Device ${sentCode} QR code`} src={encode(outgoing.code, 'data-url', { border: 4, scale: 5 })} />
          {:catch}
            <p class="modal-error" role="alert">{t('Could not show a QR code. Choose Copy and paste instead.')}</p>
          {/await}
        {:else}
          <p>{t("Copy this")} {sentCode} {t("and paste it into Sync on the other device.")}</p>
          <label>{unlocked ? 'Approval code to send' : 'Request code to send'}
            <textarea rows="2" readonly value={outgoing.code} spellcheck="false"></textarea>
          </label>
          <button type="button" class="secondary" disabled={busy || disabled} onclick={copy}>{copied ? 'Copied' : 'Copy code'}</button>
        {/if}
        <p>{t("Verification code to enter on the other device:")} <strong>{outgoing.fingerprint}</strong></p>
        {#if remaining !== undefined}
          <p role="timer">{t("Expires in")} {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}</p>
        {/if}
      {/if}
      {#if unlocked ? !outgoing : !!outgoing}
        <h4>{unlocked ? '1. Receive the request from the new device' : '2. Receive the approval from your unlocked device'}</h4>
        {#if transfer === 'qr'}
          {#if incoming}
            <p role="status">{t("Device")} {expectedCode} {t("read. Enter the verification code to continue.")}</p>
            <button type="button" class="secondary" disabled={busy || disabled}
              onclick={() => { incoming = fingerprint = error = ''; }}>{t("Scan a different code")}</button>
          {:else}
            <p>{t("Scan the")} {expectedCode} {t("QR shown in Sync on the other device.")}</p>
            <SyncPairingQrScanner disabled={busy || disabled} onscan={scanned} />
          {/if}
        {:else}
          <label>{unlocked ? 'Request code' : 'Approval code'}
            <textarea bind:value={incoming} rows="2" maxlength="1100" spellcheck="false" autocomplete="off" disabled={busy || disabled}
              oninput={() => { fingerprint = ''; }}></textarea>
          </label>
        {/if}
        <label>{t("Verification code from the other device")}
          <input bind:this={verificationInput} bind:value={fingerprint} maxlength="14" spellcheck="false" autocomplete="off"
            autocapitalize="characters" disabled={busy || disabled || !incoming.trim()} />
        </label>
        <p class="muted">{t('Read this short code directly from the other device’s Sync screen. It’s different from the code you received by email.')}</p>
        <button type="button" class="secondary" disabled={busy || disabled || !incoming.trim() || !fingerprint.trim()}
          onclick={() => run(unlocked ? 'approve' : 'accept')}>{unlocked ? 'Create approval code' : 'Unlock this device'}</button>
      {/if}
    {/if}
    {#if outgoing || incoming}
      <div class="pairing-actions">
        <button type="button" class="secondary" disabled={busy || disabled} onclick={restart}>{t("Restart device setup")}</button>
      </div>
    {/if}
    {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {/if}
</details>

<style>
  details { min-width: 0; overflow-wrap: anywhere; }
  summary { cursor: pointer; }
  h4 { margin-block-end: 0; }
  label { display: grid; gap: 0.25rem; margin-block: 0.5rem; }
  fieldset { min-width: 0; }
  .choice { display: flex; align-items: baseline; gap: 0.5rem; }
  .choice input { width: auto; min-width: 0; }
  textarea { width: 100%; resize: vertical; }
  .pairing-qr { display: block; width: min(100%, 20rem); height: auto; background: white; image-rendering: pixelated; }
  .pairing-actions { margin-block-start: 0.75rem; }
</style>
