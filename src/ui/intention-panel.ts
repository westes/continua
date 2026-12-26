import { getState, setIntention } from '../app-state';
import { GENERAL_INTENTION, OCCASIONS, occasionFields, type OccasionId, type Person } from '../hours/office';

/** The "Intention" button and its dialog: whom the Office of the Dead is said
 * for. Mounted once; returns the button so the shell can show it only in that
 * office. */
export function mountIntentionPanel(container: HTMLElement): HTMLButtonElement {
  container.innerHTML = `
    <button type="button" class="header-button intention-trigger" aria-haspopup="dialog">Intention</button>
    <dialog class="form-dialog intention-dialog" aria-labelledby="intention-heading">
      <form method="dialog">
        <h2 id="intention-heading">Intention</h2>
        <label>Occasion
          <select name="occasion">${OCCASIONS.map((o) => `<option value="${o.id}">${o.label.en}</option>`).join('')}</select>
        </label>
        <fieldset data-field="person">
          <legend>Who it is for</legend>
          <label><input type="radio" name="person" value="man"> A man</label>
          <label><input type="radio" name="person" value="woman"> A woman</label>
          <label><input type="radio" name="person" value="several"> Several people</label>
        </fieldset>
        <div data-field="name">
          <label>Name (optional) <input type="text" name="name" maxlength="200" autocomplete="off"></label>
          <label>Name as it should read in Latin (optional) <input type="text" name="latinName" maxlength="200" autocomplete="off"></label>
        </div>
        <p>The name stays on this device. It is never put in the page address.</p>
        <div class="about-actions">
          <button type="submit">Save</button>
          <button type="button" data-action="clear">Clear</button>
          <button type="button" data-action="cancel">Cancel</button>
        </div>
      </form>
    </dialog>
  `;
  const trigger = container.querySelector<HTMLButtonElement>('.intention-trigger')!;
  const dialog = container.querySelector<HTMLDialogElement>('dialog')!;
  const form = dialog.querySelector('form')!;
  const field = <T extends Element>(selector: string) => form.querySelector<T>(selector)!;
  const occasion = field<HTMLSelectElement>('[name="occasion"]');
  const name = field<HTMLInputElement>('[name="name"]');
  const latinName = field<HTMLInputElement>('[name="latinName"]');

  const showFields = (): void => {
    const uses = occasionFields(occasion.value as OccasionId);
    field<HTMLElement>('[data-field="person"]').hidden = !uses.person;
    field<HTMLElement>('[data-field="name"]').hidden = !uses.name;
  };
  const fill = (intention = getState().intention): void => {
    occasion.value = intention.occasion;
    field<HTMLInputElement>(`[name="person"][value="${intention.person}"]`).checked = true;
    name.value = intention.name;
    latinName.value = intention.latinName;
    showFields();
  };

  occasion.addEventListener('change', showFields);
  trigger.addEventListener('click', () => {
    fill();
    dialog.showModal();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    setIntention({
      occasion: occasion.value as OccasionId,
      person: field<HTMLInputElement>('[name="person"]:checked').value as Person,
      name: name.value.trim(),
      latinName: latinName.value.trim(),
    });
    dialog.close();
  });
  // Clear empties the form and what is stored, and leaves the dialog open.
  field('[data-action="clear"]').addEventListener('click', () => {
    setIntention(GENERAL_INTENTION);
    fill(GENERAL_INTENTION);
  });
  field('[data-action="cancel"]').addEventListener('click', () => dialog.close());
  return trigger;
}
