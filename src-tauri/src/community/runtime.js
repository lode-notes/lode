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
      const v2 = input.apiVersion >= 2;
      const v3 = input.apiVersion >= 3;
      const v4 = input.apiVersion >= 4;
      const v5 = input.apiVersion >= 5;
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
        const snapshot = { kind: input.mode, path: input.path, text: input.text, settings };
        if (v4) snapshot.interaction = input.interaction ?? null;
        return stringify(await renderers[input.renderer](freeze(snapshot)));
      }
      const request = async (operation, ...args) => { await call(operation, ...args); };
      const notes = {
        list: () => call('notes.list'),
        read: (path) => call('notes.read', path),
        create: (path, markdown) => call('notes.create', path, markdown),
        open: (path) => call('notes.open', path),
      };
      const context = { settings, notes, notice: (text) => call('notice', text) };
      if (v2) {
        notes.open = (path) => request('notes.open', path);
        notes.page = (offset = 0, limit = 100) => call('notes.page', offset, limit);
        notes.search = (query) => call('notes.search', query);
        notes.metadata = (path) => call('notes.metadata', path);
        notes.graph = (path) => call('notes.graph', path);
        notes.update = (path, expected, markdown) => request('notes.update', path, expected, markdown);
        context.notice = (text) => request('notice', text);
        context.workspace = freeze({ getContext: () => call('workspace.getContext') });
        context.editor = freeze({
          selection: () => call('editor.selection'),
          replaceSelection: (markdown) => request('editor.replaceSelection', markdown),
        });
        context.storage = freeze({
          keys: () => call('storage.keys'),
          get: (key) => call('storage.get', key),
          set: (key, value) => request('storage.set', key, value),
          delete: (key) => request('storage.delete', key),
        });
      }
      if (v3) {
        notes.searchPage = (options = {}) => call('notes.searchPage', options);
        notes.editBatch = (edits) => request('notes.editBatch', edits);
        notes.updateProperties = (path, expected, properties) => request('notes.editBatch', [{ path, expected, properties }]);
        context.attachments = freeze({
          page: (offset = 0, limit = 100) => call('attachments.page', offset, limit),
          read: (path) => call('attachments.read', path),
        });
        context.log = (level, message) => request('log', level, message);
      }
      if (v4) {
        context.workspace = freeze({ ...context.workspace, ...(input.kind === 'event' ? {} : {
          openView: (id) => request('workspace.openView', id),
          openDialog: (id) => request('workspace.openDialog', id),
        }) });
        context.editor = freeze({ ...context.editor,
          selections: () => call('editor.selections'),
          transact: (changes) => request('editor.transact', changes),
        });
        context.attachments = freeze({ ...context.attachments,
          readChunk: (path, offset = 0, length = 512 * 1024, version = null) => call('attachments.readChunk', path, offset, length, version),
          move: (path, to) => request('attachments.move', path, to),
          ...(input.kind === 'event' ? {} : {
            beginWrite: (path, expectedVersion = null) => request('attachments.beginWrite', path, expectedVersion),
            writeChunk: (data) => request('attachments.writeChunk', data),
            finishWrite: () => request('attachments.finishWrite'),
          }),
        });
        context.folders = freeze({
          page: (offset = 0, limit = 100) => call('folders.page', offset, limit),
          create: (path) => request('folders.create', path),
          move: (path, to) => request('folders.move', path, to),
        });
        context.search = freeze({
          page: (options = {}) => call('search.page', options),
          subscribe: (id, options = {}) => request('search.subscribe', id, options),
          unsubscribe: (id) => request('search.unsubscribe', id),
        });
        if (input.kind !== 'event') {
          context.history = freeze({ undo: () => call('history.undo'), redo: () => call('history.redo') });
          context.plugins = freeze({ call: (plugin, endpoint, data) => call('plugins.call', plugin, endpoint, data) });
        }
      }
      if (v5) {
        context.files = freeze({
          stat: (path) => call('files.stat', path),
          list: (folder = '', offset = 0, limit = 100) => call('files.list', folder, offset, limit),
          move: (path, to) => request('files.move', path, to),
          trash: (path) => call('files.trash', path),
          restore: (id) => call('files.restore', id),
          changes: (after = null) => call('files.changes', after),
        });
        context.transfers = freeze({
          begin: (path, version = null) => call('transfers.begin', path, version),
          write: (id, offset, data) => call('transfers.write', id, offset, data),
          finish: (id) => request('transfers.finish', id),
          cancel: (id) => request('transfers.cancel', id),
        });
        context.process = freeze({
          schedule: (id, delay, repeat = false) => request('process.schedule', id, delay, repeat),
          cancel: (id) => request('process.cancel', id),
        });
        context.network = freeze({ request: (url, options = {}) => call('network.request', url, options) });
        if (input.kind !== 'event') {
          context.workspace = freeze({ ...context.workspace,
            layout: () => call('workspace.layout'),
            apply: (action) => request('workspace.apply', action),
          });
          context.plugins = freeze({ ...context.plugins, resolve: (id) => call('plugins.resolve', id) });
        }
      }
      if (input.apiVersion >= 7) {
        if (input.kind !== 'event') context.workspace = freeze({ ...context.workspace,
          openModal: (id, state = null) => request('workspace.openModal', id, state),
        });
        context.files = freeze({ ...context.files, restoreTo: (id, path) => call('files.restoreTo', id, path) });
        context.bases = freeze({ query: (path, view = null, offset = 0, limit = 20) => call('bases.query', path, view, offset, limit) });
        context.graph = freeze({ neighborhood: (path) => call('notes.graph', path), page: (offset = 0, limit = 20) => call('graph.page', offset, limit) });
        context.jobs = freeze({
          schedule: (task, data, delay = 0) => call('jobs.schedule', task, data, delay),
          list: () => call('jobs.list'), cancel: (key) => call('jobs.cancel', key),
        });
      }
      if (input.apiVersion >= 14) {
        notes.metadata = (path) => call('notes.metadataWithPositions', path);
        notes.resolveLink = (path, target, wiki = true) => call('notes.resolveLink', path, target, wiki);
        notes.readFrontmatter = (path) => call('notes.readFrontmatter', path);
        notes.updateFrontmatter = (path, expected, data) => request('notes.updateFrontmatter', path, expected, data);
      }
      if (input.kind === 'event') {
        const events = plugin?.events;
        const event = freeze(input.event);
        if (!events || !own(events, event.type) || typeof events[event.type] !== 'function') {
          throw 'Plugin is missing its declared lifecycle hook.';
        }
        delete context.editor;
        delete notes.open;
        if (!v4) for (const method of ['create', 'update', 'editBatch', 'updateProperties']) delete notes[method];
        await events[event.type](freeze({ ...context, notes: freeze(notes), event }));
        return;
      }
      if (input.apiVersion >= 12) {
        context.editor = freeze({ ...context.editor,
          snapshot: () => call('editor.snapshot'),
          applyTransaction: (changes, selection = null) => request('editor.applyTransaction', changes, selection),
        });
      }
      freeze(notes);
      if (input.kind === 'panel') {
        const panels = plugin?.panels;
        if (!panels || !own(panels, input.panel) || typeof panels[input.panel] !== 'function') {
          throw 'Plugin is missing its declared panel.';
        }
        const panel = { settings, notes, action: input.action, state: input.state };
        const view = await panels[input.panel](freeze(v2 ? { ...context, ...panel, values } : panel));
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
