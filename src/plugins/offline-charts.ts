import type { DesktopVault } from '../lib/vault';

export const chartLanguage = 'lode-chart';
export const chartTableMarker = /^<!-- lode-chart-table: ([a-f0-9-]{36}) -->$/;
export const loadOfflineCharts = () => import('./offline-charts/render');

export function chartHydrator(vault: DesktopVault | null, signal: AbortSignal, onLayout?: () => void) {
  const seen = new WeakSet<HTMLElement>();
  let session: ReturnType<typeof import('./offline-charts/render').chartSession> | undefined;
  return (root: HTMLElement, source: string) => {
    const scope = root.closest('[data-embed-path]');
    for (const block of root.querySelectorAll<HTMLElement>('.lode-chart')) {
      if (seen.has(block) || block.closest('[data-embed-path]') !== scope) continue;
      seen.add(block);
      const status = block.querySelector<HTMLElement>('.lode-chart-status');
      const code = block.querySelector<HTMLElement>('pre > code');
      const output = block.querySelector<HTMLElement>('.lode-chart-output');
      if (!status || !code || !output || !code.parentElement) continue;
      const fallback = code.parentElement;
      const showFallback = (text: string) => {
        output.replaceChildren();
        fallback.hidden = false;
        status.textContent = text;
        status.hidden = false;
        onLayout?.();
      };
      loadOfflineCharts().then(({ chartSession }) => {
        if (signal.aborted || !block.isConnected) return;
        fallback.hidden = true;
        status.hidden = true;
        session ??= chartSession(vault, signal);
        session.render(output, code.textContent ?? '', source, onLayout);
      }).catch(() => {
        if (!signal.aborted && block.isConnected) showFallback('Could not load Offline Charts. Reopen the note to try again.');
      });
    }
  };
}
