import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { visit } from 'unist-util-visit';

const docsDir = fileURLToPath(new URL('../src/content/docs/', import.meta.url));

// Author links to .md files so they also work when browsing the source on GitHub.
// Rewrite links inside the content collection to their deployed Starlight routes.
export function remarkDocsLinks(base) {
  return (tree, file) => {
    if (!file.path) return;
    for (const kind of ['link', 'definition']) {
      visit(tree, kind, (node) => {
        if (/^(?:[a-z][a-z\d+.-]*:|\/)/i.test(node.url)) return;
        const match = /^([^?#]+\.md)([?#].*)?$/.exec(node.url);
        if (!match) return;

        const target = relative(docsDir, resolve(dirname(file.path), match[1]));
        if (target === '..' || target.startsWith(`..${sep}`) || isAbsolute(target)) return;
        const slug = target.split(sep).join('/').replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '/');
        node.url = `${base}${slug}${match[2] ?? ''}`;
      });
    }
  };
}
