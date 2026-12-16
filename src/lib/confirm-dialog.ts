type ConfirmOptions = {
  title: string;
  kind?: 'info' | 'warning' | 'error';
  okLabel?: string;
  cancelLabel?: string;
  details?: HTMLElement;
};

export async function confirm(message: string, options: ConfirmOptions): Promise<boolean> {
  const dialog = document.createElement('dialog');
  dialog.className = 'confirmation-dialog';
  dialog.setAttribute('aria-label', options.title);
  dialog.setAttribute('aria-description', message);

  const header = document.createElement('header');
  header.className = 'modal-heading';
  const title = document.createElement('h2');
  title.textContent = options.title;
  if (options.details) {
    title.tabIndex = -1;
    title.autofocus = true;
  }
  header.append(title);

  const body = document.createElement('div');
  body.className = 'modal-form';
  const text = document.createElement('p');
  text.textContent = message;
  text.classList.toggle('status-warning', options.kind === 'warning' || options.kind === 'error');
  const actions = document.createElement('footer');
  const cancel = document.createElement('button');
  cancel.className = 'secondary';
  cancel.textContent = options.cancelLabel ?? 'Cancel';
  cancel.autofocus = !options.details;
  cancel.onclick = () => dialog.close();
  const accept = document.createElement('button');
  accept.className = 'primary';
  accept.textContent = options.okLabel ?? 'OK';
  let accepted = false;
  accept.onclick = (event) => {
    if (!event.isTrusted) return;
    accepted = true;
    dialog.close();
  };
  actions.append(cancel, accept);
  body.append(text);
  if (options.details) body.append(options.details);
  body.append(actions);
  dialog.append(header, body);

  const closed = new Promise<void>((resolve) => {
    dialog.addEventListener('close', () => resolve(), { once: true });
  });
  document.body.append(dialog);
  try {
    dialog.showModal();
    await closed;
    return accepted;
  } finally {
    dialog.remove();
  }
}
