import type { PluginJob, PluginJson } from '@lode/plugin-sdk';

export function pluginJobs(project: string, owner: string, release: string, tasks: readonly string[], active: () => boolean) {
  const key = `lode.plugin-jobs.v1:${JSON.stringify([project, owner, release])}`;
  const load = (): PluginJob[] => JSON.parse(localStorage.getItem(key) ?? '[]');
  const save = (jobs: PluginJob[]) => localStorage.setItem(key, JSON.stringify(jobs));
  const check = () => { if (!active()) throw new Error('Job access is no longer active.'); };
  const change = <T>(update: (jobs: PluginJob[]) => T) => navigator.locks.request(key, () => {
    check();
    const jobs = load();
    const value = update(jobs);
    save(jobs);
    return value;
  });

  return {
    async schedule(task: string, data: PluginJson, delay = 0) {
      if (!tasks.includes(task)) throw new Error('Choose a declared plugin job.');
      return change((jobs) => {
        if (jobs.length >= 32) throw new Error('Cancel or finish a job before scheduling another.');
        const id = crypto.randomUUID();
        jobs.push({ key: id, task, data, dueAt: Date.now() + delay, state: 'pending', attempt: 0 });
        return id;
      });
    },
    async list() { check(); return load(); },
    cancel: (id: string) => change((jobs) => {
      const index = jobs.findIndex((job) => job.key === id);
      if (index < 0) return false;
      jobs.splice(index, 1);
      return true;
    }),
    async deliver(run: (job: PluginJob, current: () => boolean) => Promise<boolean>) {
      if (!active()) return;
      for (const item of load()) {
        if (!active()) return;
        if (item.state === 'failed' || item.dueAt > Date.now()) continue;
        await navigator.locks.request(`${key}:${item.key}`, { ifAvailable: true }, async (lock) => {
          if (!lock || !active()) return;
          const job = await change((jobs) => {
            const candidate = jobs.find(({ key: id }) => id === item.key);
            if (!candidate || candidate.state === 'failed' || candidate.dueAt > Date.now()) return;
            if (candidate.attempt >= 5) { candidate.state = 'failed'; return; }
            candidate.attempt++;
            candidate.state = 'running';
            return candidate;
          });
          if (!job) return;
          const current = () => active() && load().some(({ key: id }) => id === job.key);
          const complete = await run(job, current);
          if (!current()) return;
          await change((jobs) => {
            const index = jobs.findIndex(({ key: id }) => id === job.key);
            if (index < 0) return;
            if (complete) jobs.splice(index, 1);
            else jobs[index] = { ...job, state: job.attempt === 5 ? 'failed' : 'pending', dueAt: Date.now() + 1000 * 2 ** job.attempt };
          });
        });
      }
    },
  };
}
