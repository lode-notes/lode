import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

test('print settings affect the PDF and combined notes preserve links and bookmarks', { timeout: 180_000 }, async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'lode-print-'));
  const server = await createServer({ cacheDir, server: { host: '127.0.0.1', port: 4176, strictPort: false, hmr: false, watch: null } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage();
    page.setDefaultTimeout(60_000);
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Start here.md', '---\ntitle: PDF test title\n---\n\n# Export preview test\n\nBody text.');
      window.print = () => { window.lodePrintCalled = true; };
    });
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole('button', { name: 'Command palette', exact: true }).click();
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('Export note as PDF');
    await page.getByRole('option', { name: /Export note as PDF/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Print and export' });
    await dialog.getByRole('region', { name: /Document preview/ }).getByRole('heading', { name: 'Export preview test' }).waitFor();
    await dialog.getByText('Page settings', { exact: true }).click();
    await dialog.getByLabel('Paper size').selectOption('custom');
    await dialog.getByLabel('Width (mm)').fill('40');
    await dialog.getByRole('alert').getByText('Enter page dimensions from 50 to 1,200 mm.').waitFor();
    assert.equal(await dialog.getByRole('button', { name: 'Print', exact: true }).isEnabled(), false);
    await dialog.getByLabel('Width (mm)').fill('150');
    await dialog.getByLabel('Height (mm)').fill('200');
    await dialog.getByLabel('Orientation').selectOption({ label: 'Landscape' });
    await dialog.getByLabel('Top (mm)').fill('20');
    await dialog.getByLabel('Page numbers').check();
    const pdfButton = dialog.getByRole('button', { name: 'Print to PDF' });
    await pdfButton.scrollIntoViewIfNeeded();
    const beforePrint = await dialog.evaluate((element) => ({
      top: element.getBoundingClientRect().top, left: element.getBoundingClientRect().left, scrollTop: element.scrollTop,
    }));
    await pdfButton.click();
    await page.waitForFunction(() => window.lodePrintCalled);
    assert.deepEqual(await dialog.evaluate((element) => ({
      top: element.getBoundingClientRect().top, left: element.getBoundingClientRect().left, scrollTop: element.scrollTop,
    })), beforePrint, 'printing preserves the export dialog position and scroll');
    const singleTask = getDocument({ data: new Uint8Array(await page.pdf({ preferCSSPageSize: true, outline: true, tagged: true })) });
    try {
      const single = await singleTask.promise;
      const first = await single.getPage(1);
      assert.equal(single.numPages, 1);
      assert.ok(Math.abs(first.view[2] - 200 * 72 / 25.4) < 1, first.view.toString());
      assert.ok(Math.abs(first.view[3] - 150 * 72 / 25.4) < 1, first.view.toString());
      const text = (await first.getTextContent()).items.map((item) => item.str);
      assert.ok(text.includes('1'), text.join(' '));
      assert.ok(text.includes('Export preview test'), text.join(' '));
      assert.equal((await single.getMetadata()).info.Title, 'PDF test title');
      assert.deepEqual((await single.getOutline())?.map((item) => item.title), ['Export preview test']);
    } finally { await singleTask.destroy(); }

    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await page.waitForFunction(() => document.activeElement?.matches('dialog[data-dialog="export"]:modal button:focus')
      && document.activeElement.textContent.trim() === 'Print to PDF');
    assert.equal(await dialog.evaluate((element) => element.scrollTop), beforePrint.scrollTop);

    const inline = await page.evaluate(async () => {
      document.querySelector('dialog[open]')?.close();
      const { preparePrintExport } = await import('/src/lib/document-export.ts');
      const { renderMarkdownInline } = await import('/src/lib/markdown.ts');
      const { LinkResolver } = await import('/src/lib/paths.ts');
      const resolver = new LinkResolver(['A.md', 'B.md']);
      const notes = [
        { path: 'A.md', title: 'A', markdown: '---\nlode-footnotes: h2\n---\n\n# Chapter A\n\n[[B#Heading|Next topic]] and [[#Heading|This topic]].\n\n## Heading\n\nA footnote.[^1] Inline.^[An *inline* footnote.]\n\n[^1]: First footnote.\n\n## Closing\n\nClosing text.' },
        { path: 'B.md', title: 'B', markdown: '# Chapter B\n\n## Heading\n\nAnother footnote.[^1]\n\n[^1]: Second footnote.' },
      ].map((note) => ({ ...note, resolver, vault: null }));
      const { markup, dispose } = await preparePrintExport(notes, 'note', true);
      dispose();
      const surface = document.createElement('div');
      surface.className = 'print-surface';
      surface.innerHTML = markup;
      document.querySelector('#app').append(surface);
      return renderMarkdownInline('Cell.^[Inline note.]');
    });
    assert.equal(inline, 'Cell.^[Inline note.]');
    const surface = page.locator('#app > .print-surface');
    const chapters = surface.locator('.export-chapter');
    assert.equal(await chapters.count(), 2);
    assert.equal(await chapters.first().locator('.footnotes + h2').textContent(), 'Closing');
    const sectionTarget = await chapters.nth(1).locator('h2').getAttribute('id');
    assert.equal(await chapters.first().locator('a', { hasText: 'Next topic' }).getAttribute('href'), `#${sectionTarget}`);
    const ids = await surface.locator('[id]').evaluateAll((elements) => elements.map((element) => element.id));
    assert.equal(new Set(ids).size, ids.length);
    const combinedTask = getDocument({ data: new Uint8Array(await page.pdf({ preferCSSPageSize: true, outline: true, tagged: true })) });
    try {
      const combined = await combinedTask.promise;
      assert.equal(combined.numPages, 2);
      assert.deepEqual((await combined.getOutline()).map((item) => item.title), ['Chapter A', 'Chapter B']);
      const first = await combined.getPage(1);
      const pageText = (await first.getTextContent()).items.map((item) => item.str).join(' ');
      assert.match(pageText, /First footnote\.[\s\S]*?Closing text\./);
      const links = (await first.getAnnotations()).filter((annotation) => annotation.subtype === 'Link');
      const destination = await combined.getDestination(sectionTarget);
      assert.ok(destination, 'the chapter heading is a PDF destination');
      assert.equal(await combined.getPageIndex(destination[0]), 1);
      assert.ok(links.some((link) => link.dest === sectionTarget), 'the link points to that destination');
    } finally { await combinedTask.destroy(); }
    for (const explicit of [false, true]) {
      await surface.evaluate(async (root, explicit) => {
        const { preparePrintExport } = await import('/src/lib/document-export.ts');
        const { LinkResolver } = await import('/src/lib/paths.ts');
        const resolver = new LinkResolver(['A.md', 'B.md']);
        const first = '# B\n\n[[A|See A]]\n\n```\n<!-- lode:page-break -->\n```';
        const notes = [
          { path: 'B.md', title: 'B', markdown: first },
          { path: 'A.md', title: 'A', continuePage: true,
            markdown: '# A\n\nBefore' + (explicit ? '\n\n<!-- lode:page-break -->\n\nAfter' : '') },
        ].map(note => ({ ...note, resolver, vault: null }));
        const prepared = await preparePrintExport(notes, 'note', true);
        root.innerHTML = prepared.markup;
        prepared.dispose();
      }, explicit);
      assert.equal(await surface.locator('.note-page-break').count(), Number(explicit));
      assert.equal(await surface.locator('a').first().getAttribute('href'), '#export-chapter-2');
      const task = getDocument({ data: new Uint8Array(await page.pdf({ preferCSSPageSize: true, outline: true, tagged: true })) });
      try {
        const pdf = await task.promise;
        assert.equal(pdf.numPages, explicit ? 2 : 1);
        assert.deepEqual((await pdf.getOutline()).map(item => item.title), ['B', 'A']);
        if (explicit) {
          const text = (await (await pdf.getPage(2)).getTextContent()).items.map(item => item.str).join(' ');
          assert.match(text, /After/);
          assert.doesNotMatch(text, /Before/);
        }
      } finally { await task.destroy(); }
    }
  } finally {
    await browser?.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
