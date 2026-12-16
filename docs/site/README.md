# Lode documentation site

Lode's [user guides](src/content/docs/index.md) use Astro Starlight. The site has its own npm package and lockfile.

## Preview and check

Use Node.js 22.23.4 or later. From the repository root:

```sh
cd docs/site
npm ci
npm run dev
```

`npm run check` builds and checks links, anchors, metadata, and the Pagefind index. `npm run preview` serves `dist/` with search. CI checks both `/` and `/docs/`.

## Publish to docs.lodenotes.com

GitHub Actions publishes changes to `docs/site/` pushed to `main` after the docs
checks pass and both the `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`
repository secrets are configured. If either secret is missing, the workflow
warns and skips publishing. Use a deployment token scoped to the Cloudflare
account and zone that host the docs. Pull requests and manually dispatched
checks do not deploy.

### Publish manually

From `docs/site`, run these commands in PowerShell with Node.js 22.23.4 or later
and a Cloudflare CLI session for the account that owns the domain:

```powershell
npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw 'The docs install failed.' }
$env:LODE_DOCS_SITE = 'https://docs.lodenotes.com'
$env:LODE_DOCS_BASE = '/'
npm.cmd run check
if ($LASTEXITCODE -ne 0) { throw 'The docs check failed.' }
npx.cmd --yes --package=cf@1.1.0 -- cf deploy ./dist
```

Link to guides as `https://docs.lodenotes.com/<path>/`. The production sitemap is
at `https://docs.lodenotes.com/sitemap-index.xml`.

## Publish to your website

Run `npm ci` and `npm run check` from `docs/site` with these build variables:

| Variable | Example | Meaning |
| --- | --- | --- |
| `LODE_DOCS_SITE` | `https://www.example.com` | Public HTTPS origin without a path |
| `LODE_DOCS_BASE` | `/docs/` | Mount path. Use `/` at a domain or subdomain root. |

Deploy the contents of `dist/` at the mount path. For `/docs/`, serve `dist/index.html` at `/docs/` and `dist/pagefind/` at `/docs/pagefind/`. Serve directory indexes directly. Use `404.html` for missing pages instead of a rewrite to the home page.

`LODE_DOCS_SITE` enables canonical URLs and the sitemap. Without it, builds use `noindex` and skip the sitemap.

1. Link to the docs from the main site. Redirect any other public copy to the chosen URL.
2. Test a guide link, a heading link, and search. Check that `robots.txt` allows crawling and that the host doesn't add `noindex`.
3. Submit the sitemap URL (for example, `https://www.example.com/docs/sitemap-index.xml`) in Google Search Console.

## Write and link to help pages

- Add guides to `src/content/docs/` and the sidebar in `astro.config.mjs`. Use a unique title and description. Start body headings at `##`.
- Lead with the action. Use exact UI labels. Include examples, limits, and troubleshooting where they help.
- When a screenshot helps locate a control, crop it to the relevant UI. Save it as WebP in `src/assets/screenshots/` and add alt text. Keep the steps in the guide text.
- Use relative `.md` links. They work on GitHub and resolve to page URLs in the build.
- Keep published paths and heading anchors stable. If they change, redirect old paths and preserve anchors or update the app links.
- Keep actions and consequences in the app. Link to the guide for setup and examples. Use labels like **How OCR works**.

### Suggested in-app help links

Once the docs are live, prefix these paths with the public docs URL, such as `https://www.example.com/docs/`.

| App surface | Suggested link label | Path relative to docs home |
| --- | --- | --- |
| First-run tour | Write your first note | `start/quick-start/` |
| Open project | Where Lode stores your notes | `start/projects/` |
| Layout | Compare editor views | `notes/editing/` |
| Project Search syntax | Search syntax examples | `notes/search/#search-syntax-by-example` |
| Settings → Attachments | Choose where attachments are saved | `notes/attachments/#choose-where-attachments-are-saved` |
| Settings → Backups | How automatic backups work | `notes/file-recovery/#set-an-automatic-backup-schedule` |
| File Recovery or conflict prompt | Recover an earlier version | `notes/file-recovery/` |
| Import PDF / Paste Lab OCR | How OCR works | `import-export/pdf-and-ocr/#recognize-text-with-ocr` |
| Print and export | Export with Pandoc | `import-export/export/#export-to-word-and-other-formats-with-pandoc` |
| Community plugins | Installing and enabling plugins | `settings/plugins/#install-and-enable-a-community-plugin` |
| Lode Sync (beta) | Set up a second device | `settings/sync/#sync-a-project-and-link-a-second-device` |
