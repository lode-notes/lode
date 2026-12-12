// Evaluated before the bundle; retains the only reference to the native bridge.
((bridge, encoded) => {
  const parse = JSON.parse;
  const stringify = JSON.stringify;
  const own = Object.hasOwn;
  const freeze = Object.freeze;
  const global = globalThis;
  // Atomics.wait can block without reaching the interpreter's interrupt hook.
  delete global.Atomics;
  delete global.SharedArrayBuffer;
  const input = parse(encoded);
  const settings = freeze(Object.setPrototypeOf(input.settings, null));
  const call = async (operation, ...args) => {
    const reply = parse(bridge(operation, stringify(args)));
    if (!reply.ok) throw reply.error;
    return reply.value;
  };
  return async () => {
    const plugin = global.LodePlugin?.default;
    if (input.kind === 'paste') {
      if (typeof plugin?.paste !== 'function') throw 'Plugin is missing its declared paste transform.';
      const output = await plugin.paste(freeze({ markdown: input.markdown, source: input.source, settings }));
      if (typeof output !== 'string') throw 'A paste transform must return Markdown text.';
      return output;
    }
    const notes = freeze({
      list: () => call('notes.list'),
      read: (path) => call('notes.read', path),
      create: (path, markdown) => call('notes.create', path, markdown),
      open: (path) => call('notes.open', path),
    });
    if (input.kind === 'panel') {
      const panels = plugin?.panels;
      if (!panels || !own(panels, input.panel) || typeof panels[input.panel] !== 'function') {
        throw 'Plugin is missing its declared panel.';
      }
      const view = await panels[input.panel](freeze({ settings, notes, action: input.action, state: input.state }));
      const output = stringify(view);
      if (typeof output !== 'string') throw 'A panel must return a view.';
      return output;
    }
    const commands = plugin?.commands;
    if (!commands || !own(commands, input.command) || typeof commands[input.command] !== 'function') {
      throw 'Plugin is missing its declared command.';
    }
    await commands[input.command](freeze({
      settings,
      notes,
      notice: (text) => call('notice', text),
      ai: freeze({ open: (scope) => call('ai.open', scope).then(() => undefined) }),
    }));
  };
})
