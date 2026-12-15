import type { PluginAttachmentTransfers } from '@lode/plugin-sdk';
import type { DesktopVault } from './vault';

type Stage = Awaited<ReturnType<DesktopVault['stagePluginAttachment']>>;
type Transfer = {
  owner: string;
  active: () => boolean;
  stage: Stage;
  offset: number;
  last?: { offset: number; data: string };
  expires: number;
};

export class PluginTransfers {
  private readonly pending = new Map<string, Transfer>();

  async prune() {
    for (const [id, transfer] of this.pending) {
      if (transfer.active() && transfer.expires > Date.now()) continue;
      this.pending.delete(id);
      await transfer.stage.cancel();
    }
  }

  operations(vault: DesktopVault, owner: string, active: () => boolean, canReplace: () => boolean,
    finish: (stage: Stage, active: () => boolean) => Promise<void>): PluginAttachmentTransfers {
    const get = (id: string) => {
      const transfer = this.pending.get(id);
      if (!active() || transfer?.owner !== owner || !transfer.active() || transfer.expires <= Date.now()) {
        throw new Error('This attachment transfer expired or is unavailable.');
      }
      transfer.expires = Date.now() + 10 * 60_000;
      return transfer;
    };
    return {
      begin: async (path, version) => {
        await this.prune();
        if (this.pending.size >= 16 || [...this.pending.values()].filter((entry) => entry.owner === owner).length >= 4) {
          throw new Error('Finish or cancel an attachment transfer first.');
        }
        const allowed = () => active() && (version == null || canReplace());
        const stage = await vault.stagePluginAttachment(path, version ?? null, allowed);
        const id = crypto.randomUUID();
        this.pending.set(id, { owner, active: allowed, stage, offset: 0, expires: Date.now() + 10 * 60_000 });
        return id;
      },
      write: async (id, offset, data) => {
        const transfer = get(id);
        if (transfer.last?.offset === offset && transfer.last.data === data) return transfer.offset;
        if (offset !== transfer.offset) throw new Error('Write attachment chunks in order using the returned offset.');
        const bytes = Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0));
        if (!bytes.length || bytes.length > 512 * 1024 || transfer.offset + bytes.length > 256 * 1024 * 1024) {
          throw new Error('Write 1–512 KiB per chunk and at most 256 MiB per transfer.');
        }
        try {
          await transfer.stage.write(bytes);
          transfer.last = { offset, data };
          transfer.offset += bytes.length;
          return transfer.offset;
        } catch (error) {
          this.pending.delete(id);
          await transfer.stage.cancel();
          throw error;
        }
      },
      finish: async (id) => {
        const transfer = get(id);
        this.pending.delete(id);
        try { await finish(transfer.stage, transfer.active); }
        finally { await transfer.stage.cancel(); }
      },
      cancel: async (id) => {
        const transfer = get(id);
        this.pending.delete(id);
        await transfer.stage.cancel();
      },
    };
  }
}
