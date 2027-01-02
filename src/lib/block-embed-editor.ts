import { t } from './i18n.svelte';

export type SaveBlockEmbed = (path: string, id: string, expected: string, markdown: string) => Promise<void>;

export function addBlockEmbedEditor(title: HTMLAnchorElement, content: HTMLElement, source: string,
  save: (markdown: string) => Promise<void>, onLayout?: () => void) {
  function button(label: string, className = 'secondary') {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = className;
    element.textContent = label;
    return element;
  }

  const edit = button('Edit block', 'secondary note-embed-edit');
  title.after(edit);
  edit.addEventListener('click', () => {
    const form = document.createElement('form');
    form.className = 'note-embed-editor';
    const input = document.createElement('textarea');
    input.setAttribute('aria-label', t('Embedded block Markdown'));
    input.rows = 6;
    input.value = source;
    const submit = button('Save block', 'primary');
    submit.type = 'submit';
    const cancel = button('Cancel');
    const status = document.createElement('div');
    status.className = 'note-embed-edit-error';
    status.setAttribute('role', 'alert');
    form.append(input, submit, cancel, status);
    content.before(form);
    content.hidden = edit.hidden = true;
    input.focus();
    input.setSelectionRange(0, 0);
    onLayout?.();

    function close() {
      form.remove();
      content.hidden = edit.hidden = false;
      edit.focus({ preventScroll: true });
      onLayout?.();
    }
    cancel.addEventListener('click', close);
    form.addEventListener('click', (event) => event.stopPropagation());
    form.addEventListener('keydown', (event) => {
      if (event.isComposing || submit.disabled) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
      } else if ((event.ctrlKey || event.metaKey) && (event.key === 'Enter' || event.key.toLowerCase() === 's')) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      submit.disabled = cancel.disabled = input.readOnly = true;
      status.textContent = '';
      try {
        await save(input.value);
        if (form.isConnected) close();
      } catch (error) {
        if (!form.isConnected) return;
        submit.disabled = cancel.disabled = input.readOnly = false;
        status.textContent = error instanceof Error ? error.message : String(error);
        input.focus({ preventScroll: true });
        onLayout?.();
      }
    });
  });
}
