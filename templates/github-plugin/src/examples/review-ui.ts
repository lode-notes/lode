import type { TrustedPluginContextV15 } from '../../sdk/index';

export function activate(api: TrustedPluginContextV15) {
  const openReview = async (path: string) => {
    const label = typeof api.settings.label === 'string' ? api.settings.label : 'Review';
    await api.workspace.createView('review', { state: { path, label } });
  };

  api.commands.register('review-note', {
    title: 'Review open note',
    available: ({ kind }) => kind === 'note' || 'Open a Markdown note first.',
    async run({ path }) { if (path) await openReview(path); },
  });

  api.menus.register('review-file', 'file-tree', ({ kind, path }) =>
    kind === 'note' && path ? [{ label: 'Review this note', run: () => openReview(path) }] : []);

  api.settingsPages.register('review', {
    title: 'Review labels',
    mount(root, settings) {
      const button = api.document.createElement('button');
      button.type = 'button';
      const render = () => { button.textContent = `Change review label (${settings.getValues().label})`; };
      render();
      settings.onChange(render);
      button.onclick = async () => {
        const label = await api.dialogs.open({
          title: 'Review label',
          mount(container, { close }) {
            const input = api.document.createElement('input');
            input.setAttribute('aria-label', 'Label');
            input.autofocus = true;
            input.maxLength = 80;
            input.value = String(settings.getValues().label ?? '');
            const apply = api.document.createElement('button');
            apply.type = 'button';
            apply.textContent = 'Use label';
            apply.onclick = () => close(input.value.trim());
            container.append(input, apply);
          },
        });
        if (typeof label !== 'string' || !label || settings.signal.aborted) return;
        try { await settings.update({ label }); }
        catch (error) { button.textContent = String(error); }
      };
      root.append(button);
    },
  });

  api.editor.registerSuggestions('review-label', ({ line, lineStart, cursor }) => {
    const trigger = /@review-[\p{L}\p{N}-]*$/u.exec(line.slice(0, cursor - lineStart));
    if (!trigger) return null;
    const label = typeof api.settings.label === 'string' ? api.settings.label : 'Review';
    return { from: lineStart + trigger.index, items: [{ label: trigger[0], insert: label, detail: label }] };
  });

  api.workspace.registerViewType('review', {
    title: 'Review',
    create(view) {
      const data = view.getState().data;
      const label = data && typeof data === 'object' && 'label' in data ? String(data.label) : 'Review';
      const path = data && typeof data === 'object' && 'path' in data ? String(data.path) : '';
      view.setTitle(`${label} · ${path}`);
      let location: HTMLParagraphElement | undefined;
      const update = () => {
        if (location) location.textContent = `Reviewing ${path} in pane ${view.getState().pane + 1}`;
      };
      return {
        mount(root) {
          const close = api.document.createElement('button');
          close.type = 'button';
          close.textContent = 'Close review';
          close.onclick = () => { void view.close(); };
          location = api.document.createElement('p');
          root.append(location, close);
          update();
          return () => { location = undefined; };
        },
        onChange: update,
      };
    },
  });
}
