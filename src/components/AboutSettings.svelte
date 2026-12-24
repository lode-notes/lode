<script lang="ts">
  import Code from '@lucide/svelte/icons/code';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import History from '@lucide/svelte/icons/history';
  import MessageSquarePlus from '@lucide/svelte/icons/message-square-plus';
  import { isTauri } from '@tauri-apps/api/core';
  import { openUrl } from '@tauri-apps/plugin-opener';
  import { license, version } from '../../package.json';
  import appIcon from '../../src-tauri/icons/128x128.png';
  import { t } from '../lib/i18n.svelte';

  const desktop = isTauri();
  const repository = 'https://github.com/lode-notes/lode';
  const links = $derived([
    { label: t('Lode on GitHub'), description: t('Browse the source code.'), href: repository, icon: Code },
    { label: t('Open an issue'), description: t('Report a bug or request a feature.'), href: `${repository}/issues/new`, icon: MessageSquarePlus },
    { label: t('Release notes'), description: t('See what changed in each version.'), href: `${repository}/releases`, icon: History },
  ]);
  let linkError = $state('');

  async function openExternal(event: MouseEvent & { currentTarget: HTMLAnchorElement }) {
    if (!desktop || (event.type === 'auxclick' && event.button !== 1)) return;
    event.preventDefault();
    linkError = '';
    try { await openUrl(event.currentTarget.href); }
    catch (error) {
      console.error('Could not open the About link.', error);
      linkError = t('Could not open the link in your browser.');
    }
  }
</script>

<div class="product">
  <img src={appIcon} alt="" width="64" height="64" />
  <div>
    <h3>{t("Lode")}</h3>
    <p class="version">{t('Version {version}', { version })}</p>
    <p>{t('An offline-first Markdown editor for notes and projects.')}</p>
  </div>
</div>

<ul class="links">
  {#each links as link (link.href)}
    <li>
      <a href={link.href} target="_blank" rel="noopener noreferrer" onclick={openExternal} onauxclick={openExternal}>
        <link.icon size={19} aria-hidden="true" />
        <span>
          <strong>{link.label}</strong>
          <small>{link.description}</small>
        </span>
        <ExternalLink size={15} aria-hidden="true" />
      </a>
    </li>
  {/each}
</ul>

<footer>
  <span>{t('© 2026 Lode contributors')}</span>
  <a href={`${repository}/blob/main/LICENSE`} target="_blank" rel="noopener noreferrer"
    onclick={openExternal} onauxclick={openExternal}>{t('{license} license', { license })} <ExternalLink size={13} aria-hidden="true" /></a>
</footer>
{#if linkError}<p class="modal-error" role="alert">{linkError}</p>{/if}

<style>
  .product {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 16px;
    border: 1px solid var(--line);
    border-radius: var(--lode-menu-radius);
    background: var(--sidebar);
  }
  img { flex: none; }
  h3 { margin: 0; font-size: 1.35rem; line-height: 1.2; }
  p { margin: 6px 0 0; line-height: 1.5; }
  .version { color: var(--muted); font-size: .9rem; font-variant-numeric: tabular-nums; }
  .links {
    margin: 16px 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--line);
    border-radius: var(--lode-menu-radius);
  }
  .links li + li { border-top: 1px solid var(--line); }
  .links a {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 12px;
    padding: 12px 16px;
    border-radius: var(--lode-control-radius);
    color: var(--text);
    text-decoration: none;
  }
  .links a:hover, .links a:focus-visible { background: var(--highlight); }
  .links a :global(svg), small, footer { color: var(--muted); }
  strong, small { display: block; }
  strong { font-weight: 650; }
  small { margin-top: 2px; font-size: .85rem; line-height: 1.4; }
  footer { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: .85rem; }
  footer a {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--link, var(--accent));
    text-underline-offset: .15em;
  }
</style>
