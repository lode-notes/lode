<script lang="ts">
  import { onDestroy } from 'svelte';
  import { t } from '../lib/i18n.svelte';
  import type { DecodeQR } from 'qr/decode.js';

  let { disabled, onscan }: { disabled: boolean; onscan: (code: string) => void } = $props();
  let player = $state<HTMLVideoElement>();
  let cameraOpen = $state(false);
  let readingImage = $state(false);
  let error = $state('');
  let camera: AbortController | undefined;
  let stream: MediaStream | undefined;
  let frames: ReturnType<typeof setInterval> | undefined;
  let mounted = true;
  const canUseCamera = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

  function stopCamera() {
    camera?.abort();
    camera = undefined;
    clearInterval(frames);
    stream?.getTracks().forEach((track) => track.stop());
    stream = undefined;
    if (player) player.srcObject = null;
    cameraOpen = false;
  }

  function stopWhenHidden() {
    if (document.hidden) stopCamera();
  }

  onDestroy(() => {
    mounted = false;
    stopCamera();
  });

  $effect(() => {
    if (disabled) stopCamera();
  });

  function readPixels(
    context: CanvasRenderingContext2D, source: CanvasImageSource,
    width: number, height: number, limit: number, decode: DecodeQR,
  ) {
    const scale = Math.min(1, limit / Math.max(width, height));
    const canvas = context.canvas;
    const scaledWidth = Math.max(1, Math.round(width * scale));
    const scaledHeight = Math.max(1, Math.round(height * scale));
    if (canvas.width !== scaledWidth) canvas.width = scaledWidth;
    if (canvas.height !== scaledHeight) canvas.height = scaledHeight;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    return decode(context.getImageData(0, 0, canvas.width, canvas.height), { effort: limit <= 960 ? 1 : undefined });
  }

  async function startCamera() {
    if (disabled || cameraOpen || readingImage || !player) return;
    const video = player;
    const { signal } = camera = new AbortController();
    for (let ancestor = video.parentElement; ancestor; ancestor = ancestor.parentElement) {
      if (ancestor instanceof HTMLDetailsElement) {
        const details = ancestor;
        details.addEventListener('toggle', () => { if (!details.open) stopCamera(); }, { signal });
      }
    }
    error = '';
    cameraOpen = true;
    try {
      const opened = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      if (signal.aborted) {
        opened.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = opened;
      video.srcObject = opened;
      const [{ default: decode }] = await Promise.all([import('qr/decode.js'), video.play()]);
      if (signal.aborted) return;
      const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error(t('Could not read camera frames.'));
      frames = setInterval(() => {
        if (!video.videoWidth || !video.videoHeight || video.readyState < 2) return;
        let code: string;
        try {
          code = readPixels(context, video, video.videoWidth, video.videoHeight, 960, decode);
        } catch {
          return; // No readable QR in this frame. Keep scanning.
        }
        stopCamera();
        onscan(code);
      }, 250);
    } catch {
      if (signal.aborted) return;
      stopCamera();
      error = t('Could not open the camera. Scan a photo instead, or use Copy and paste.');
    }
  }

  async function readImage(file: File) {
    if (disabled || readingImage) return;
    stopCamera();
    error = '';
    if (file.size > 25 * 1024 * 1024) {
      error = t('Choose an image no larger than 25 MiB.');
      return;
    }
    readingImage = true;
    try {
      const { default: decode } = await import('qr/decode.js');
      const image = await createImageBitmap(file);
      try {
        if (!mounted || disabled) return;
        const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error(t('Could not read the image.'));
        const code = readPixels(context, image, image.width, image.height, 2048, decode);
        onscan(code);
      } finally {
        image.close();
      }
    } catch {
      if (mounted) error = t('No readable QR code found. Choose a clear photo of the whole code, or use Copy and paste.');
    } finally {
      readingImage = false;
    }
  }
</script>

<svelte:document onvisibilitychange={stopWhenHidden} />

{#if canUseCamera}
  <div>
    {#if cameraOpen}
      <p>{t('Hold the other device’s QR code in view until Lode reads it.')}</p>
      <button type="button" class="secondary" onclick={stopCamera}>{t('Close camera')}</button>
    {:else}
      <button type="button" class="secondary" disabled={disabled || readingImage} onclick={startCamera}>{t('Scan with camera')}</button>
    {/if}
  </div>
  <video bind:this={player} hidden={!cameraOpen} muted playsinline aria-label={t('Live camera for QR scanning')}></video>
{/if}
<label>{t('Scan a QR code from a photo')}
  <input type="file" accept="image/*" disabled={disabled || readingImage} onchange={(event) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (file) void readImage(file);
  }} />
</label>
{#if readingImage}<p role="status">{t('Reading the photo…')}</p>{/if}
{#if error}<p class="modal-error" role="alert">{error}</p>{/if}

<style>
  video { display: block; width: 100%; max-width: 24rem; margin-block: 0.5rem; }
  video[hidden] { display: none; }
</style>
