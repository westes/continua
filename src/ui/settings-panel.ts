import { reloadSettings } from '../app-state';
import { applyImport, codeFrom, decodeSettings, previewImport, SettingsLinkError, transferLink, type Entries } from '../settings';

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

let onHashChange: (() => void) | undefined;

/** The "Settings" button and its dialog: sending settings to another device
 * and bringing them in. A transfer link opened in the browser lands here. */
export function mountSettingsPanel(container: HTMLElement): void {
  container.innerHTML = `
    <button type="button" class="header-button settings-trigger" aria-haspopup="dialog">Settings</button>
    <dialog class="form-dialog settings-dialog" aria-labelledby="settings-heading">
      <h2 id="settings-heading">Settings</h2>
      <p>Your settings are kept on this device. To use them on another, send it a transfer link and open the link there.</p>
      <div class="about-actions"><button type="button" data-action="send">Send to another device</button></div>
      <label>Paste a transfer link <input type="text" name="link" autocomplete="off"></label>
      <div class="about-actions"><button type="button" data-action="review">Review the link</button></div>
      <div data-slot="preview"></div>
      <p data-slot="status" role="status"></p>
      <div class="about-actions"><button type="button" data-action="close">Close</button></div>
    </dialog>
  `;
  const dialog = container.querySelector<HTMLDialogElement>('dialog')!;
  const preview = dialog.querySelector<HTMLElement>('[data-slot="preview"]')!;
  const status = dialog.querySelector<HTMLElement>('[data-slot="status"]')!;
  const input = dialog.querySelector<HTMLInputElement>('[name="link"]')!;
  const button = (action: string) => dialog.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!;

  const open = (): void => {
    preview.innerHTML = '';
    status.textContent = '';
    input.value = '';
    if (!dialog.open) dialog.showModal();
  };

  const offer = (incoming: Entries): void => {
    const changes = previewImport(incoming);
    const applying = changes.filter((c) => c.applies);
    const lines = changes.map((c) =>
      c.applies
        ? `${c.label}: ${c.incoming}, in place of ${c.current}.`
        : `${c.label}: stays ${c.current}. This device changed it more recently than the link's ${c.incoming}.`,
    );
    preview.innerHTML = `
      <h3 tabindex="-1">${applying.length ? 'This link would change' : 'Nothing to bring in'}</h3>
      <ul>${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>
      ${applying.length ? '<div class="about-actions"><button type="button" data-action="apply">Bring these in</button></div>' : ''}
    `;
    preview.querySelector('[data-action="apply"]')?.addEventListener('click', () => {
      applyImport(incoming);
      reloadSettings();
      preview.innerHTML = '';
      status.textContent = 'Settings brought in.';
      button('close').focus();
    });
    // Even with nothing visible to change, keep what this version can't read.
    if (!applying.length) applyImport(incoming);
    preview.querySelector('h3')!.focus();
  };

  const review = async (text: string): Promise<void> => {
    preview.innerHTML = '';
    status.textContent = '';
    const code = codeFrom(text);
    if (!code) {
      status.textContent = 'That is not a Continua transfer link.';
      return;
    }
    try {
      offer(await decodeSettings(code));
    } catch (error) {
      if (!(error instanceof SettingsLinkError)) throw error;
      status.textContent = error.message;
    }
  };

  const send = async (): Promise<void> => {
    const url = await transferLink(`${window.location.origin}${import.meta.env.BASE_URL}`);
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Continua settings', url });
        status.textContent = 'Link sent.';
        return;
      }
      await navigator.clipboard.writeText(url);
      status.textContent = 'Link copied. Send it to the other device and open it there.';
    } catch (error) {
      if ((error as Error).name === 'AbortError') return;
      input.value = url;
      input.select();
      status.textContent = 'The link could not be copied for you. It is in the text box, selected.';
    }
  };

  container.querySelector('.settings-trigger')!.addEventListener('click', open);
  button('send').addEventListener('click', () => void send());
  button('review').addEventListener('click', () => void review(input.value));
  button('close').addEventListener('click', () => dialog.close());

  // A link opened in the browser: show it, then take it out of the address.
  const fromAddress = (): void => {
    const { hash, pathname, search } = window.location;
    if (!codeFrom(hash)) return;
    window.history.replaceState(null, '', `${pathname}${search}`);
    open();
    void review(hash);
  };
  if (onHashChange) window.removeEventListener('hashchange', onHashChange);
  onHashChange = fromAddress;
  window.addEventListener('hashchange', onHashChange);
  fromAddress();
}
