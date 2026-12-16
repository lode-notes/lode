import type { CommunityPluginManifestV15, TrustedPluginContextV15 } from '../../sdk/index';

export const manifest = {
  id: 'example.data-views',
  name: 'Data Views',
  author: 'Example',
  description: 'Add a live Bases list, a formula, and a graph layout.',
  version: '1.0.0',
  apiVersion: 15,
  permissions: ['app:trusted'],
  platforms: ['desktop', 'mobile'],
} satisfies CommunityPluginManifestV15;

export function activate(api: TrustedPluginContextV15) {
  api.bases.registerFormula('discounted', ([price, rate]) =>
    typeof price === 'number' && typeof rate === 'number' ? price * (1 - rate) : null);

  api.bases.registerView('price-list', {
    title: 'Price list',
    options: [{ id: 'heading', label: 'List heading', type: 'text', default: 'Prices' }],
    mount(root, { subscribe, open }) {
      return subscribe((snapshot) => {
        if (!snapshot) { root.textContent = 'Waiting for results…'; return; }
        const heading = api.document.createElement('h3');
        heading.textContent = String(snapshot.options.heading);
        const rows = api.document.createElement('ul');
        for (const row of snapshot.readRows()) {
          const item = api.document.createElement('li');
          const button = api.document.createElement('button');
          button.textContent = row.path;
          button.onclick = () => open(row.path);
          const values = snapshot.columns.map(({ id }, index) => row.errors[id] ?? String(row.values[index] ?? '—'));
          item.append(button, ' · ' + values.join(' · '));
          rows.append(item);
        }
        root.replaceChildren(heading, rows);
      });
    },
  });

  api.graph.registerNodeColor('inventory', (node) =>
    node.kind === 'note' && node.path.startsWith('Inventory/') ? '#3f8d78' : null);

  api.graph.registerLayout('columns', 'Inventory columns', ({ nodes }) =>
    nodes.map(({ id }, index) => ({ id, x: (index % 5) * 160, y: Math.floor(index / 5) * 65 })));
}
