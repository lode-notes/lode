/*! @license
# The MIT License

Copyright 2025 Artem Sapegin, contributors

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the 'Software'), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED 'AS IS', WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
*/

import type { CommunityPluginModuleV15 } from '../../../../sdk/index';
import { portFile, portVault } from '../../../../sdk/porting';

// Adapted from Title Sync by Artem Sapegin and contributors. See LICENSE.md.
const frontmatterPattern = /^---\r?\n[\s\S]*?\r?\n---/;
const headingPattern = /^# (.+)$/m;

export default {
  events: {
    async 'note-rename'(context) {
      const file = portFile(context.event.path, 'note');
      const oldFilename = portFile(context.event.previousPath, 'note').basename;
      await portVault(context).process(file, (contents) => {
        const newHeading = `# ${file.basename}`;
        const frontmatter = contents.match(frontmatterPattern)?.[0] ?? '';
        const body = contents.slice(frontmatter.length);
        const heading = body.match(headingPattern);
        if (!heading) {
          const prefix = frontmatter ? `${frontmatter.trimEnd()}\n\n` : '';
          return `${prefix}${newHeading}\n\n${body.trimStart()}`;
        }
        if (heading[1].trim() !== oldFilename) return contents;
        const index = frontmatter.length + (heading.index ?? 0);
        return contents.slice(0, index) + newHeading + contents.slice(index + heading[0].length);
      });
    },
  },
} satisfies CommunityPluginModuleV15;
