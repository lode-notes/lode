<script lang="ts">
  import type { DevicePairing, DevicePairingReply } from '../lib/mobile-sync';

  let { unlocked, disabled = false, request, onaccepted, oncopy }: {
    unlocked: boolean;
    disabled?: boolean;
    request: (pairing: DevicePairing) => Promise<DevicePairingReply>;
    onaccepted: (name?: string | null) => void | Promise<void>;
    oncopy?: (value: string) => Promise<void>;
  } = $props();

  let outgoing = $state<DevicePairingReply>();
  let incoming = $state('');
  let fingerprint = $state('');
  let busy = $state(false);
  let error = $state('');
  let copied = $state(false);

  async function run(step: 'request' | 'approve' | 'accept') {
    if (busy || disabled) return;
    busy = true;
    error = '';
    copied = false;
    try {
      outgoing = await request(step === 'request' ? { step } : { step, code: incoming, fingerprint });
      incoming = fingerprint = '';
      if (step === 'accept') {
        const name = outgoing.name;
        outgoing = undefined;
        await onaccepted(name);
      }
    } catch (failure) {
      error = typeof failure === 'string' ? failure : 'Could not pair the devices.';
    } finally { busy = false; }
  }

  async function copy() {
    if (!outgoing?.code) return;
    try {
      await (oncopy?.(outgoing.code) ?? navigator.clipboard.writeText(outgoing.code));
      copied = true;
    } catch {
      error = 'Select the code to copy it manually.';
    }
  }
</script>

<details>
  <summary>{unlocked ? 'Approve a new device' : 'Unlock with another device'}</summary>
  {#if unlocked || outgoing}
    <p>Paste the {unlocked ? 'request' : 'approval'} code from your other device. Enter the verification code shown on that device.</p>
    <label>{unlocked ? 'Request code' : 'Approval code'}
      <textarea bind:value={incoming} rows="2" maxlength="1100" spellcheck="false" autocomplete="off" disabled={busy || disabled}></textarea>
    </label>
    <label>Verification code from the other device
      <input bind:value={fingerprint} maxlength="14" spellcheck="false" autocomplete="off" disabled={busy || disabled} />
    </label>
    <button type="button" class="secondary" disabled={busy || disabled || !incoming.trim() || !fingerprint.trim()}
      onclick={() => run(unlocked ? 'approve' : 'accept')}>{unlocked ? 'Create approval code' : 'Unlock this device'}</button>
  {:else}
    <p>On your other device, open Sync settings for this project and choose Approve a new device.</p>
    <button type="button" class="secondary" disabled={busy || disabled} onclick={() => run('request')}>Create device request</button>
  {/if}
  {#if outgoing?.code}
    <label>{unlocked ? 'Send this approval to the new device' : 'Send this request to your unlocked device'}
      <textarea rows="2" readonly value={outgoing.code} spellcheck="false"></textarea>
    </label>
    <p>Verification code <strong>{outgoing.fingerprint}</strong>{#if !unlocked} · Expires in ten minutes{/if}</p>
    <button type="button" class="secondary" onclick={copy}>{copied ? 'Copied' : 'Copy code'}</button>
  {/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
</details>
