<script module lang="ts">
  // SPDX-License-Identifier: MIT
  let nextSessionId = 0;
  let previousClose = Promise.resolve();
</script>

<script lang="ts">
  import { onMount } from 'svelte';
  import { invoke } from '@tauri-apps/api/core';
  import { Terminal } from '@xterm/xterm';
  import { FitAddon } from '@xterm/addon-fit';
  import type { PluginSettings } from '@lode/plugin-sdk';
  import { language, t } from '../../lib/i18n.svelte';
  import { uiErrorMessage } from '../../lib/ui-error-message';
  import '@xterm/xterm/css/xterm.css';

  type Action = { kind: 'open'; root: string; folder?: string; sha256: string; cols: number; rows: number; locale: string }
    | { kind: 'write'; data: string }
    | { kind: 'resize'; cols: number; rows: number }
    | { kind: 'read' | 'close' };

  let { root, folder, sha256, settings, oncancel }: {
    root: string; folder?: string; sha256: string; settings: PluginSettings; oncancel: () => void;
  } = $props();
  let host: HTMLElement;
  let shellState = $state<'waiting' | 'running' | 'exited'>('waiting');
  const status = $derived(shellState === 'waiting' ? t('Waiting for shell confirmation…') : shellState === 'exited' ? t('Shell exited.') : '');
  let failure = $state('');

  onMount(() => {
    const id = ++nextSessionId;
    const request = (action: Action) => invoke<ArrayBuffer>('terminal_session', { id, action });
    const fontSize = Number(settings['font-size']);
    const scrollback = Number(settings.scrollback);
    const terminal = new Terminal({
      cursorBlink: settings['cursor-blink'] !== false,
      disableStdin: true,
      fontFamily: 'ui-monospace, "Cascadia Mono", "SFMono-Regular", Consolas, monospace',
      fontSize: [12, 13, 14, 15, 16, 18, 20, 24].includes(fontSize) ? fontSize : 15,
      linkHandler: { activate: () => {} },
      scrollback: [500, 2000, 5000, 10000].includes(scrollback) ? scrollback : 2000,
      windowsPty: /Windows/.test(navigator.userAgent) ? { backend: 'conpty' } : undefined,
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(host);
    terminal.textarea?.setAttribute('aria-label', t('Terminal input. Press Shift and Escape to close the terminal.'));

    let disposed = false;
    let running = false;
    let input = Promise.resolve();
    const reportError = (error: unknown) => {
      if (!disposed && running) failure = uiErrorMessage(error);
    };
    terminal.attachCustomKeyEventHandler((event) => {
      if (event.type === 'keydown' && event.code === 'KeyC' && event.ctrlKey && event.shiftKey && terminal.hasSelection()) {
        event.preventDefault();
        void navigator.clipboard.writeText(terminal.getSelection()).catch(reportError);
        return false;
      }
      return true;
    });
    const observer = new ResizeObserver(() => fit.fit());
    observer.observe(host);
    terminal.onData((data) => {
      input = input.then(async () => {
        if (running && !disposed) await request({ kind: 'write', data });
      }).catch(reportError);
    });
    terminal.onResize(({ cols, rows }) => {
      if (running) void request({ kind: 'resize', cols, rows }).catch(reportError);
    });

    const opened = previousClose.then(async () => {
      if (disposed) return false;
      fit.fit();
      const response = await request({ kind: 'open', root, folder, sha256, cols: terminal.cols, rows: terminal.rows, locale: language.current });
      return new Uint8Array(response)[0] === 1;
    });
    void opened.then(async (accepted) => {
      if (disposed) return;
      if (!accepted) {
        oncancel();
        return;
      }
      running = true;
      shellState = 'running';
      terminal.options.disableStdin = false;
      fit.fit();
      void request({ kind: 'resize', cols: terminal.cols, rows: terminal.rows }).catch(reportError);
      terminal.focus();
      while (!disposed) {
        const frame = new Uint8Array(await request({ kind: 'read' }));
        // An empty frame marks EOF. A frame containing only the prefix marks a timeout.
        if (disposed || !frame.length) break;
        if (frame.length > 1) await new Promise<void>((rendered) => terminal.write(frame.subarray(1), rendered));
      }
      if (!disposed) shellState = 'exited';
    }).catch((error) => {
      if (!disposed) {
        shellState = 'running';
        failure = uiErrorMessage(error);
      }
    }).finally(() => {
      running = false;
      if (!disposed) terminal.options.disableStdin = true;
    });

    return () => {
      disposed = true;
      observer.disconnect();
      terminal.dispose();
      previousClose = opened.then(async (accepted) => {
        if (accepted) await request({ kind: 'close' });
      }).catch(() => {});
    };
  });
</script>

<div class="terminal-panel">
  <div class="terminal-frame"><div class="terminal-host" bind:this={host}></div></div>
  {#if status}<p class="muted" role="status">{status}</p>{/if}
  {#if failure}<p class="modal-error" role="alert">{failure}</p>{/if}
</div>

<style>
  .terminal-panel { margin: 0 14px 14px; }
  .terminal-frame { padding: 8px; background: #000; border-radius: 5px; }
  .terminal-host { height: min(62dvh, 630px); }
  p { margin: 8px 0 0; }
</style>
