<script lang="ts">import { t } from '../lib/i18n.svelte';

  import FileIcon from '@lucide/svelte/icons/file-text';
  import Link2 from '@lucide/svelte/icons/link-2';
  import { attachmentDragType } from '../lib/attachments';
  import { noteLinkTokens } from '../lib/markdown';
  import { fileName, isMarkdown, parentPath, type LinkResolver } from '../lib/paths';
  import { imageType, type DesktopVault, type VaultEntry } from '../lib/vault';

  let { path, source, vault, resolver, entries, templateFolder, disabled, editable, onopen, oninsert, oncreate }: {
    path: string;
    source: string;
    vault: DesktopVault;
    resolver: LinkResolver;
    entries: readonly VaultEntry[];
    templateFolder: string;
    disabled: boolean;
    editable: boolean;
    onopen: (path: string) => void;
    oninsert: (path: string) => void;
    oncreate: (path: string) => Promise<void>;
  } = $props();

  let template = $state('');
  let creating = $state(false);
  const templates = $derived(entries.filter((entry) => entry.kind === 'attachment' && parentPath(entry.path) === templateFolder)
    .map((entry) => entry.path).sort((a, b) => a.localeCompare(b)));
  const linked = $derived.by(() => {
    const paths = new Set<string>();
    for (const link of noteLinkTokens(source).values()) {
      const destination = resolver.resolve(path, link);
      if (destination && !isMarkdown(destination)) paths.add(destination);
    }
    return [...paths];
  });

  async function create(event: SubmitEvent) {
    event.preventDefault();
    if (!editable || creating || !templates.includes(template)) return;
    creating = true;
    try { await oncreate(template); }
    finally { creating = false; }
  }

  function drag(event: DragEvent, attachment: string) {
    if (!event.dataTransfer || disabled) return;
    event.dataTransfer.setData(attachmentDragType, attachment);
    event.dataTransfer.effectAllowed = 'copy';
  }

  function thumbnail(element: HTMLImageElement, attachment: string) {
    const type = imageType(attachment);
    if (!type) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !request) {
        const controller = request = new AbortController();
        void vault.readAttachmentWithin(attachment, 8 * 1024 * 1024, controller.signal).then((bytes) => {
          if (!controller.signal.aborted) element.src = URL.createObjectURL(new Blob([bytes], { type }));
        }).catch(() => {});
      } else if (!entry.isIntersecting) {
        release();
      }
    });
    let request: AbortController | undefined;
    function release() {
      request?.abort();
      request = undefined;
      if (element.src.startsWith('blob:')) URL.revokeObjectURL(element.src);
      element.hidden = true;
      element.removeAttribute('src');
    }
    observer.observe(element.parentElement!);
    return { destroy() { observer.disconnect(); release(); } };
  }
</script>

{#if linked.length}
  <ul aria-label={t('Linked attachments')}>
    {#each linked as attachment (attachment)}
      <li>
        <button type="button" class="file" title={attachment} {disabled} draggable={!disabled}
          onclick={() => onopen(attachment)} ondragstart={(event) => drag(event, attachment)}>
          <span class="thumbnail" aria-hidden="true">
            <FileIcon size={18} />
            {#if imageType(attachment)}
              <img alt="" hidden use:thumbnail={attachment} draggable="false"
                onload={(event) => event.currentTarget.removeAttribute('hidden')}
                onerror={(event) => event.currentTarget.setAttribute('hidden', '')} />
            {/if}
          </span>
          <span class="name">
            <span>{fileName(attachment)}</span>
            {#if parentPath(attachment)}<small>{parentPath(attachment)}</small>{/if}
          </span>
        </button>
        <button type="button" class="icon-button small" disabled={!editable} title={t('Insert into note')}
          aria-label={t('Insert {name}', { name: fileName(attachment) })} onclick={() => oninsert(attachment)}><Link2 size={16} /></button>
      </li>
    {/each}
  </ul>
{:else}
  <p class="panel-empty">{t('This note has no linked attachments.')}</p>
{/if}

{#if templates.length}
  <form onsubmit={create}>
    <select aria-label={t('Attachment template')} bind:value={template} disabled={!editable || creating}>
      <option value="">{t('Choose an attachment template')}</option>
      {#each templates as file (file)}
        <option value={file}>{fileName(file)}</option>
      {/each}
    </select>
    <button type="submit" class="secondary" disabled={!editable || creating || !templates.includes(template)}>
      {creating ? t('Creating attachment…') : t('New from template')}
    </button>
  </form>
{:else}
  <p class="panel-empty">{t("Add files to")} <strong>{templateFolder}</strong> {t("to use them as attachment templates.")}</p>
{/if}

<style>
  ul, form { margin: 0; padding: 8px; }
  ul { display: grid; gap: 4px; list-style: none; }
  li { display: flex; align-items: center; gap: 4px; }
  .file { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; padding: 4px; text-align: left; }
  .thumbnail { position: relative; display: grid; place-items: center; flex: 0 0 38px; height: 38px; color: var(--muted); }
  img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: var(--surface); }
  .name { display: grid; min-width: 0; }
  .name > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  small { color: var(--muted); }
  form { display: grid; gap: 6px; }
  select { min-width: 0; }
</style>
