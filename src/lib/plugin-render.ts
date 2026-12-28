import type { PluginMarkdownRenderContext, PluginMarkdownSurface, PluginRenderAction, PluginRenderInput, PluginRenderView } from '@lode/plugin-sdk';

export type PluginMarkdownRenderer = (id: string, mode: PluginRenderInput['kind'], path: string, text: string,
  signal: AbortSignal, interaction?: PluginRenderAction) => Promise<(PluginRenderView & { onrender?: () => void }) | null>;

export interface TrustedMarkdownHooks {
  legacy?: (surface: PluginMarkdownSurface, root: HTMLElement, path: string, signal: AbortSignal) => void;
  scoped?: (root: HTMLElement, context: PluginMarkdownRenderContext) => void;
}

const rendererReference = /^plugin:([a-z0-9.-]{1,96}\/[a-z0-9-]{1,48})(?:[ \t]+(.*))?$/u;

export function pluginRendererReference(value: string) {
  const match = rendererReference.exec(value);
  return match ? { id: match[1], argument: match[2] ?? '' } : undefined;
}

export function pluginMarkdownHydrator(render: PluginMarkdownRenderer | undefined, onLayout?: () => void) {
  const seen = new WeakSet<HTMLElement>();
  let pending = 0;
  return (root: HTMLElement, path: string, signal: AbortSignal) => {
    if (!render || signal.aborted) return;
    for (const entry of root.querySelectorAll<HTMLElement>('[data-plugin-renderer]')) {
      if (pending >= 16) break;
      if (seen.has(entry)) continue;
      const id = entry.dataset.pluginRenderer!;
      const kind = entry.dataset.pluginKind === 'block' ? 'block' : 'embed';
      const fallback = entry.firstElementChild as HTMLElement | null;
      const text = kind === 'block' ? fallback?.textContent ?? '' : entry.dataset.pluginArgument ?? '';
      if (new TextEncoder().encode(text).length > 16 * 1024) continue;
      const origin = entry.closest<HTMLElement>('[data-embed-path]')?.dataset.embedPath ?? path;
      seen.add(entry);
      pending++;
      const output = document.createElement(kind === 'block' ? 'div' : 'span');
      output.className = 'plugin-render-output';
      let busy = false;
      const update = async (interaction?: PluginRenderAction) => {
        if (busy || signal.aborted) return;
        const focusedAction = interaction && output.contains(document.activeElement);
        busy = true;
        const buttons = output.querySelectorAll('button');
        for (const button of buttons) button.disabled = true;
        try {
          const view = await render(id, kind, origin, text, signal, interaction);
          if (signal.aborted || !entry.isConnected || !view || typeof view.text !== 'string' || view.text.length > 16 * 1024) return;
          const label = document.createElement('span');
          label.textContent = view.text;
          output.replaceChildren(label);
          for (const action of view.buttons ?? []) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = action.label;
            button.addEventListener('click', (event) => {
              event.stopPropagation();
              void update({ action: action.action, state: view.state ?? null });
            });
            output.append(' ', button);
          }
          if (!output.isConnected) {
            fallback?.setAttribute('hidden', '');
            entry.append(output);
            signal.addEventListener('abort', () => {
              output.remove();
              fallback?.removeAttribute('hidden');
            }, { once: true });
            view.onrender?.();
          }
          if (focusedAction) output.querySelector('button')?.focus();
          onLayout?.();
        } catch { /* Keep the Markdown fallback or last successful view. */ }
        finally {
          busy = false;
          for (const button of buttons) button.disabled = false;
        }
      };
      void update().finally(() => { pending--; });
    }
  };
}
