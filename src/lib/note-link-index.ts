import { linkFragment } from './paths';
import type { LinkResolver, VaultLink } from './paths';

const noDestinations: ReadonlySet<string> = new Set();

export class NoteLinkIndex {
  private readonly incoming = new Map<string, Set<string>>();
  readonly outgoing = new Map<string, ReadonlySet<string>>();
  private readonly blocks = new Map<string, Set<string>>();

  constructor(private readonly resolver: LinkResolver) {}

  add(path: string, links: readonly VaultLink[]) {
    let destinations: Set<string> | undefined;
    for (const link of links) {
      const target = this.resolver.resolve(path, link);
      if (!target) continue;
      (destinations ??= new Set()).add(target);
      this.addSource(this.incoming, target, path);
      const fragment = linkFragment(link.target);
      if (fragment.startsWith('^')) this.addSource(this.blocks, target + '\0' + fragment, path);
    }
    this.outgoing.set(path, destinations ?? noDestinations);
  }

  sources(path: string, block?: string): ReadonlySet<string> | undefined {
    return block === undefined ? this.incoming.get(path) : this.blocks.get(`${path}\0^${block}`);
  }

  private addSource(index: Map<string, Set<string>>, target: string, path: string) {
    const sources = index.get(target);
    if (sources) sources.add(path);
    else index.set(target, new Set([path]));
  }
}
