export async function withPluginSignal<T>(project: AbortSignal, operation: AbortSignal | undefined,
  run: (signal: AbortSignal) => Promise<T>) {
  project.throwIfAborted();
  operation?.throwIfAborted();
  if (!operation) return run(project);
  const controller = new AbortController();
  const stop = () => controller.abort();
  project.addEventListener('abort', stop, { once: true });
  operation.addEventListener('abort', stop, { once: true });
  try { return await run(controller.signal); }
  finally {
    project.removeEventListener('abort', stop);
    operation.removeEventListener('abort', stop);
  }
}
