<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { eventChord } from '../lib/keyboard';

  let { title, onbinding, oncancel }: {
    title: string;
    onbinding: (binding: string) => string | undefined;
    oncancel: () => void;
  } = $props();
  let feedback = $state('');

  function captureKey(event: KeyboardEvent) {
    if (event.isComposing || (event.key === 'Tab' && !(event.ctrlKey || event.metaKey || event.altKey))) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') oncancel();
    else if (!event.repeat && !['Alt', 'Control', 'Meta', 'Shift', 'AltGraph'].includes(event.key)) {
      const binding = eventChord(event);
      feedback = binding ? onbinding(binding) ?? '' : 'Choose an available key with Ctrl, Alt, or Command, or press a function key.';
    }
  }
</script>

<input class="shortcut-capture" readonly data-shortcut-capture use:focusInput onkeydown={captureKey}
  aria-label={t('New shortcut for {title}', { title })} placeholder={t('Press a shortcut')} />
<button class="secondary" onclick={oncancel}>{t('Cancel')}</button>
{#if feedback}<p class="modal-error shortcut-capture-feedback" role="status">{feedback}</p>{/if}

<script lang="ts" module>
  function focusInput(input: HTMLInputElement) {
    input.focus();
  }
</script>
