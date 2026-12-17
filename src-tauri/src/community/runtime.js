// Evaluated before the bundle; retains the only reference to the native bridge.
(() => {
  const parse = JSON.parse;
  const stringify = JSON.stringify;
  const own = Object.hasOwn;
  const freeze = Object.freeze;
  const setPrototypeOf = Object.setPrototypeOf;
  const global = globalThis;
  // Atomics.wait can block without reaching the interpreter's interrupt hook.
  delete global.Atomics;
  delete global.SharedArrayBuffer;
  return (bridge, encoded) => {
    const input = parse(encoded);
    const settings = freeze(setPrototypeOf(input.settings, null));
    const values = input.kind === 'panel' ? freeze(setPrototypeOf(input.values, null)) : undefined;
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
      if (input.kind === 'postprocess') {
        if (typeof plugin?.postprocess !== 'function') throw 'Plugin is missing its declared Markdown postprocessor.';
        return stringify(await plugin.postprocess(freeze({ path: input.path, html: input.html, settings })));
      }
      if (input.kind === 'service') {
        const services = plugin?.services;
        if (!services || !own(services, input.endpoint) || typeof services[input.endpoint] !== 'function') {
          throw 'Plugin is missing its declared service.';
        }
        return stringify(await services[input.endpoint](freeze({ caller: input.caller, data: input.data, settings })));
      }
      if (input.kind === 'analyze' || input.kind === 'complete') {
        const hook = plugin?.editor?.[input.kind];
        if (typeof hook !== 'function') throw 'Plugin is missing its declared editor hook.';
        const { path, markdown, cursor, prefix, explicit } = input;
        const snapshot = input.kind === 'analyze' ? { path, markdown, settings } : { path, markdown, cursor, prefix, explicit, settings };
        return stringify(await hook(freeze(snapshot)));
      }
      if (input.kind === 'render') {
        const renderers = plugin?.render;
        if (!renderers || !own(renderers, input.renderer) || typeof renderers[input.renderer] !== 'function') {
          throw 'Plugin is missing its declared renderer.';
        }
        const snapshot = { kind: input.mode, path: input.path, text: input.text, settings, interaction: input.interaction ?? null };
        return stringify(await renderers[input.renderer](freeze(snapshot)));
      }
      const request = async (operation, ...args) => { await call(operation, ...args); };
      const lifecycle = input.kind === 'event';
      const notes = freeze({
        list: () => call('notes.list'),
        read: (path) => call('notes.read', path),
        create: (path, markdown) => call('notes.create', path, markdown),
        ...(!lifecycle && { open: (path) => request('notes.open', path) }),
        page: (offset = 0, limit = 100) => call('notes.page', offset, limit),
        search: (query) => call('notes.search', query),
        metadata: (path) => call('notes.metadata', path),
        graph: (path) => call('notes.graph', path),
        update: (path, expected, markdown) => request('notes.update', path, expected, markdown),
        searchPage: (options = {}) => call('notes.searchPage', options),
        editBatch: (edits) => request('notes.editBatch', edits),
        updateProperties: (path, expected, properties) => request('notes.editBatch', [{ path, expected, properties }]),
        resolveLink: (path, target, wiki = true) => call('notes.resolveLink', path, target, wiki),
        readFrontmatter: (path) => call('notes.readFrontmatter', path),
        updateFrontmatter: (path, expected, data) => request('notes.updateFrontmatter', path, expected, data),
      });
      const context = {
        settings, notes,
        notice: (text) => request('notice', text),
        workspace: freeze({
          getContext: () => call('workspace.getContext'),
          ...(!lifecycle && {
            openView: (id) => request('workspace.openView', id),
            openDialog: (id) => request('workspace.openDialog', id),
            layout: () => call('workspace.layout'),
            apply: (action) => request('workspace.apply', action),
            openModal: (id, state = null) => request('workspace.openModal', id, state),
          }),
        }),
        storage: freeze({
          keys: () => call('storage.keys'),
          get: (key) => call('storage.get', key),
          set: (key, value) => request('storage.set', key, value),
          delete: (key) => request('storage.delete', key),
        }),
        attachments: freeze({
          page: (offset = 0, limit = 100) => call('attachments.page', offset, limit),
          read: (path) => call('attachments.read', path),
          readChunk: (path, offset = 0, length = 512 * 1024, version = null) => call('attachments.readChunk', path, offset, length, version),
          move: (path, to) => request('attachments.move', path, to),
          ...(!lifecycle && {
            beginWrite: (path, expectedVersion = null) => request('attachments.beginWrite', path, expectedVersion),
            writeChunk: (data) => request('attachments.writeChunk', data),
            finishWrite: () => request('attachments.finishWrite'),
          }),
        }),
        log: (level, message) => request('log', level, message),
        folders: freeze({
          page: (offset = 0, limit = 100) => call('folders.page', offset, limit),
          create: (path) => request('folders.create', path),
          move: (path, to) => request('folders.move', path, to),
        }),
        search: freeze({
          page: (options = {}) => call('search.page', options),
          subscribe: (id, options = {}) => request('search.subscribe', id, options),
          unsubscribe: (id) => request('search.unsubscribe', id),
        }),
        files: freeze({
          stat: (path) => call('files.stat', path),
          list: (folder = '', offset = 0, limit = 100) => call('files.list', folder, offset, limit),
          move: (path, to) => request('files.move', path, to),
          trash: (path) => call('files.trash', path),
          restore: (id) => call('files.restore', id),
          restoreTo: (id, path) => call('files.restoreTo', id, path),
          changes: (after = null) => call('files.changes', after),
        }),
        transfers: freeze({
          begin: (path, version = null) => call('transfers.begin', path, version),
          write: (id, offset, data) => call('transfers.write', id, offset, data),
          finish: (id) => request('transfers.finish', id),
          cancel: (id) => request('transfers.cancel', id),
        }),
        process: freeze({
          schedule: (id, delay, repeat = false) => request('process.schedule', id, delay, repeat),
          cancel: (id) => request('process.cancel', id),
        }),
        network: freeze({ request: (url, options = {}) => call('network.request', url, options) }),
        bases: freeze({ query: (path, view = null, offset = 0, limit = 20) => call('bases.query', path, view, offset, limit) }),
        graph: freeze({
          neighborhood: (path) => call('notes.graph', path),
          page: (offset = 0, limit = 20) => call('graph.page', offset, limit),
        }),
        jobs: freeze({
          schedule: (task, data, delay = 0) => call('jobs.schedule', task, data, delay),
          list: () => call('jobs.list'),
          cancel: (key) => call('jobs.cancel', key),
        }),
      };
      if (lifecycle) {
        const events = plugin?.events;
        const event = freeze(input.event);
        if (!events || !own(events, event.type) || typeof events[event.type] !== 'function') {
          throw 'Plugin is missing its declared lifecycle hook.';
        }
        await events[event.type](freeze({ ...context, event }));
        return;
      }
      context.editor = freeze({
        selection: () => call('editor.selection'),
        replaceSelection: (markdown) => request('editor.replaceSelection', markdown),
        selections: () => call('editor.selections'),
        transact: (changes) => request('editor.transact', changes),
        snapshot: () => call('editor.snapshot'),
        applyTransaction: (changes, selection = null) => request('editor.applyTransaction', changes, selection),
      });
      context.history = freeze({ undo: () => call('history.undo'), redo: () => call('history.redo') });
      context.plugins = freeze({
        call: (plugin, endpoint, data) => call('plugins.call', plugin, endpoint, data),
        resolve: (id) => call('plugins.resolve', id),
      });
      if (input.kind === 'panel') {
        const panels = plugin?.panels;
        if (!panels || !own(panels, input.panel) || typeof panels[input.panel] !== 'function') {
          throw 'Plugin is missing its declared panel.';
        }
        const panel = { settings, notes, action: input.action, state: input.state };
        const view = await panels[input.panel](freeze({ ...context, ...panel, values }));
        const output = stringify(view);
        if (typeof output !== 'string') throw 'A panel must return a view.';
        return output;
      }
      const commands = plugin?.commands;
      if (!commands || !own(commands, input.command) || typeof commands[input.command] !== 'function') {
        throw 'Plugin is missing its declared command.';
      }
      await commands[input.command](freeze({
        ...context,
        ai: freeze({ open: (scope) => request('ai.open', scope) }),
      }));
    };
  };
})()
