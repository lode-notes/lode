import { t } from './i18n.svelte';
import { mediaKind } from './attachments';
import { mediaTimeDestination, seekMedia } from './media-time';
import { mediaTimeCopy } from './media-time-copy';
import { fileName, isMarkdown, linkFragment } from './paths';
import type { LinkResolver } from './paths';
import { imageType } from './vault';
import type { DesktopVault } from './vault';

export function attachmentImage(placeholder: HTMLElement, path: string, url: string) {
  const image = document.createElement('img');
  const label = placeholder.textContent ?? '';
  const size = placeholder.dataset.kind === 'wiki-embed' && /^(\d{1,4})(?:x(\d{1,4}))?$/i.exec(label);
  if (size && Number(size[1]) > 0) {
    image.width = Number(size[1]);
    if (Number(size[2]) > 0) image.height = Number(size[2]);
  }
  image.alt = size ? fileName(path) : label;
  image.src = url;
  return image;
}

export class MarkdownAttachments {
  private images = new Map<string, Promise<string>>();
  private media = new Map<string, Promise<string>>();
  private rendered = new WeakSet<HTMLElement>();
  private disposed = false;

  hydrate(root: HTMLElement, from: string, resolver: LinkResolver, vault: DesktopVault | null, onLoaded?: () => void) {
    for (const element of root.querySelectorAll<HTMLElement>('[data-kind][data-target]')) {
      const kind = element.dataset.kind;
      const origin = element.closest<HTMLElement>('[data-embed-path]')?.dataset.embedPath ?? from;
      const target = element.dataset.target ?? '';
      const wiki = kind === 'wiki' || kind === 'wiki-embed';
      const path = resolver.resolve(origin, { target, wiki });
      if (kind === 'wiki') element.classList.toggle('unresolved', !path);
      if (!vault || vault.synced || !path || isMarkdown(path) || this.rendered.has(element)) continue;
      const embed = kind === 'image' || kind === 'wiki-embed';
      const media = mediaKind(path);
      if (embed && imageType(path)) {
        this.rendered.add(element);
        if (!this.images.has(path)) this.images.set(path, vault.image(path).catch(() => ''));
        void this.images.get(path)?.then((url) => {
          if (this.disposed || !url || !element.isConnected) return;
          const image = attachmentImage(element, path, url);
          image.addEventListener('load', () => onLoaded?.(), { once: true });
          element.replaceChildren(image);
        });
      } else if (media && (embed || (element.parentElement?.tagName === 'P' && element.parentElement.childNodes.length === 1))) {
        const destination = mediaTimeDestination(linkFragment(target));
        this.rendered.add(element);
        if (!this.media.has(path)) this.media.set(path, vault.media(path).catch(() => ''));
        const container = document.createElement('span');
        container.className = 'inline-media';
        const label = element.textContent || fileName(path);
        if (embed) {
          const link = document.createElement('a');
          link.href = '#';
          link.dataset.target = target;
          link.dataset.kind = wiki ? 'wiki' : 'link';
          link.textContent = label;
          element.replaceChildren(link, container);
        } else element.after(container);
        void this.media.get(path)?.then((url) => {
          if (this.disposed || !container.isConnected) return;
          const unavailable = () => {
            const detail = document.createElement('span');
            detail.className = 'muted';
            detail.textContent = t('Playback unavailable');
            container.replaceChildren(detail);
            onLoaded?.();
          };
          if (!url) return unavailable();
          const player = document.createElement(media);
          player.controls = true;
          player.preload = 'metadata';
          player.setAttribute('aria-label', label);
          if (player instanceof HTMLVideoElement) player.playsInline = true;
          player.addEventListener('loadedmetadata', () => {
            if (player instanceof HTMLVideoElement) player.classList.toggle('audio-only', player.videoWidth === 0);
            seekMedia(player, destination?.seconds);
            onLoaded?.();
          }, { once: true });
          player.addEventListener('error', unavailable, { once: true });
          player.src = url;
          container.append(player);
          mediaTimeCopy(player, path);
          onLoaded?.();
        });
      }
    }
  }

  destroy() {
    this.disposed = true;
    for (const previews of [this.images, this.media]) {
      for (const url of previews.values()) void url.then((value) => { if (value.startsWith('blob:')) URL.revokeObjectURL(value); });
    }
    this.images.clear();
    this.media.clear();
  }
}
