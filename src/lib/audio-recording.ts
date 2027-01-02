import type { DesktopVault } from './vault';
import { t } from './i18n.svelte';

const formats = [
  { mimeType: 'audio/webm;codecs=opus', extension: 'webm' },
  { mimeType: 'audio/mp4', extension: 'm4a' },
  { mimeType: 'audio/ogg;codecs=opus', extension: 'ogg' },
] as const;
const chunkInterval = 1000;
const maxPendingBytes = 8 * 1024 * 1024;

function microphoneError(error: unknown) {
  if (error instanceof DOMException) {
    switch (error.name) {
      case 'NotAllowedError':
      case 'SecurityError':
        return new Error(t('Microphone access was denied. Allow microphone access for Lode and check your system’s microphone privacy settings.'));
      case 'NotFoundError':
        return new Error(t('No microphone was found. Connect a microphone and try again.'));
      case 'NotReadableError':
      case 'AbortError':
        return new Error(t('Could not use the microphone. Check that it is available and try again.'));
    }
  }
  return error;
}

export interface AudioRecording {
  stop(): void;
  result: Promise<string>;
}

export async function recordAudio(vault: DesktopVault, folder: string, onStopping: () => void): Promise<AudioRecording> {
  if (!vault.storageCapabilities.recordAudio) throw new Error(t('Recording audio requires a local project folder.'));
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new Error(t('Microphone recording is unavailable in this WebView.'));
  }
  const format = formats.find(({ mimeType }) => MediaRecorder.isTypeSupported(mimeType));
  if (!format) throw new Error(t('This WebView does not support a compatible audio recording format.'));

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch((error) => { throw microphoneError(error); });
  const release = () => stream.getTracks().forEach((track) => track.stop());
  let sink: Awaited<ReturnType<DesktopVault['createRecording']>> | undefined;
  try {
    const recorder = new MediaRecorder(stream, { mimeType: format.mimeType, audioBitsPerSecond: 64_000 });
    const file = sink = await vault.createRecording(format.extension, folder);
    let pending = Promise.resolve();
    let queuedBytes = 0;
    let error = '';
    let writeFailed = false;
    let stopping = false;
    const stop = () => {
      if (recorder.state === 'inactive') return;
      stopping = true;
      onStopping();
      recorder.stop();
    };

    const result = new Promise<string>((resolve, reject) => {
      recorder.addEventListener('dataavailable', ({ data }) => {
        if (!data.size || error) return;
        if (queuedBytes + data.size > maxPendingBytes) {
          error = t('The recording stopped because audio chunks exceeded the write buffer.');
          stop();
          return;
        }
        queuedBytes += data.size;
        pending = pending.then(async () => {
          if (!writeFailed) await file.write(data);
        }).catch((failure: unknown) => {
          writeFailed = true;
          error = t('Could not write the recording. {reason}', { reason: String(failure) });
          stop();
        }).finally(() => { queuedBytes -= data.size; });
      });
      recorder.addEventListener('error', () => { error ||= t('The WebView stopped recording because of a microphone error.'); });
      recorder.addEventListener('stop', () => {
        if (!stopping) onStopping();
        release();
        void pending.then(() => file.finish(error)).then(resolve, reject);
      }, { once: true });
    });
    recorder.start(chunkInterval);
    return { stop, result };
  } catch (error) {
    release();
    if (sink) await sink.finish(String(error));
    throw error;
  }
}
