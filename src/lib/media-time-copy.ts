import { t } from './i18n.svelte';
import { mediaTimeMarkdown } from './media-time';

export function mediaTimeCopy(player: HTMLMediaElement, path: string) {
  const actions = document.createElement('span');
  const button = document.createElement('button');
  const status = document.createElement('span');
  actions.className = 'media-time-actions';
  button.type = 'button';
  button.className = 'secondary';
  button.textContent = t('Copy link at current time');
  status.setAttribute('role', 'status');
  actions.append(button, status);
  player.after(actions);

  function updateAvailability() {
    button.disabled = player.readyState < 1 || !!player.error;
    status.textContent = '';
  }
  const lifetime = new AbortController();
  for (const event of ['loadedmetadata', 'emptied', 'error']) {
    player.addEventListener(event, updateAvailability, { signal: lifetime.signal });
  }
  updateAvailability();
  button.addEventListener('click', async (event) => {
    event.stopPropagation();
    status.textContent = '';
    try {
      await navigator.clipboard.writeText(mediaTimeMarkdown(path, player.currentTime));
      status.textContent = t('Copied to clipboard');
    } catch {
      status.textContent = t('Copy failed');
    }
  });
  return {
    update(nextPath: string) { path = nextPath; },
    destroy() {
      lifetime.abort();
      actions.remove();
    },
  };
}
