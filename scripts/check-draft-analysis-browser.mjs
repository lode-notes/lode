import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

test('the live corpus reuses draft metadata and ignores obsolete worker results', { timeout: 60_000 }, async () => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
  let browser;
  try {
    await server.listen();
    const executablePath = process.env.LODE_TEST_BROWSER;
    browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'msedge' });
    const page = await browser.newPage();
    const url = new URL('/draft-analysis-test', server.resolvedUrls.local[0]).href;
    await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await page.goto(url);
    const reused = await page.evaluate(async () => {
      const { Workspace } = await import('/src/lib/workspace.svelte.ts');
      const replies = [];
      let requests = 0;
      window.Worker = class extends Worker {
        constructor(url, options) {
          super(url, options);
          if (!String(url).includes('note-analysis-worker')) return;
          this.addEventListener('message', (event) => {
            if (event.data.result?.kind !== 'analyze' || !event.isTrusted) return;
            event.stopImmediatePropagation();
            replies.push(() => this.dispatchEvent(new MessageEvent('message', { data: event.data })));
          });
        }
        postMessage(request) {
          if (request.job?.kind === 'analyze') requests++;
          super.postMessage(request);
        }
      };
      const workspace = new Workspace();
      const path = workspace.sampleStartPath;
      const document = workspace.documents.get(path);
      document.outsideVersion = null; // Keep autosave from hiding draft-only behavior.
      const current = () => workspace.searchCorpus.find((entry) => entry.path === path);
      const changeLarge = (name) => document.change(`---\naliases: [${name}]\n---\n# ${name}\n\n#${name} [[${name}]]\n\n` +
        'Ordinary text with **emphasis** and `code`.\n\n'.repeat(2800) + '::: fixture/literal\n#literal\n:::\n');
      window.draftFixture = {
        current, changeLarge,
        requests: () => requests,
        replies: () => replies.length,
        release: () => replies.shift()(),
        setSyntax: () => workspace.setPluginMarkdownSyntax([{ name: 'fixture/literal', body: 'literal' }]),
        save: () => document.flush(),
        outline: () => document.outline?.map(({ title }) => title),
      };

      document.change('# Short draft\n\n#short [[Target]]');
      const first = current();
      workspace.entries = [...workspace.entries, { path: 'Added folder', kind: 'folder' }];
      const rebuilt = current();
      return rebuilt !== first && rebuilt.tags === first.tags && rebuilt.links === first.links;
    });
    assert.equal(reused, true, 'a corpus rebuild reuses metadata for unchanged draft text');

    await page.evaluate(() => window.draftFixture.changeLarge('older'));
    await page.waitForFunction(() => window.draftFixture.replies() === 1);
    await page.evaluate(() => window.draftFixture.changeLarge('current'));
    assert.deepEqual(await page.evaluate(() => {
      const { source, tags, aliases, links } = window.draftFixture.current();
      return [source.includes('# current'), tags, aliases, links];
    }), [true, undefined, undefined, undefined]);

    await page.evaluate(() => window.draftFixture.release());
    await page.waitForFunction(() => window.draftFixture.replies() === 1);
    assert.equal(await page.evaluate(() => window.draftFixture.current().tags), undefined, 'an older draft cannot populate metadata');

    await page.evaluate(() => {
      window.draftFixture.setSyntax();
      window.draftFixture.release();
    });
    await page.waitForFunction(() => window.draftFixture.replies() === 1);
    assert.equal(await page.evaluate(() => window.draftFixture.current().tags), undefined, 'old Markdown rules cannot populate metadata');
    assert.equal(await page.evaluate(() => window.draftFixture.save()), true);
    await page.evaluate(() => window.draftFixture.release());
    await page.waitForFunction(() => window.draftFixture.current().tags?.includes('current'));
    assert.deepEqual(await page.evaluate(() => {
      const { tags, aliases, links } = window.draftFixture.current();
      return { tags, aliases, links, outline: window.draftFixture.outline(), requests: window.draftFixture.requests() };
    }), { tags: ['current'], aliases: ['current'], links: [{ target: 'current', wiki: true }], outline: ['current'], requests: 3 });
  } finally {
    await browser?.close();
    await server.close();
  }
});
