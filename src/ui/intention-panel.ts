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
        <div data-field="date">
          <label>Date of death <input type="date" name="deathDate"></label>
          <p>The prayer then follows the day you are reading: the day of death, the third, seventh and thirtieth days, counting the day of death as the first, and each anniversary.</p>
        </div>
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
        <p>The name and date stay on this device. They are never put in the page address.</p>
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

  const deathDate = field<HTMLInputElement>('[name="deathDate"]');

  const showFields = (): void => {
    field<HTMLElement>('[data-field="date"]').hidden = occasion.value !== 'by-date';
    const uses = occasionFields(occasion.value as OccasionId);
    field<HTMLElement>('[data-field="person"]').hidden = !uses.person;
    field<HTMLElement>('[data-field="name"]').hidden = !uses.name;
  };
  const fill = (intention = getState().intention): void => {
    occasion.value = intention.occasion;
    field<HTMLInputElement>(`[name="person"][value="${intention.person}"]`).checked = true;
    name.value = intention.name;
    latinName.value = intention.latinName;
    deathDate.value = intention.deathDate;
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
      deathDate: deathDate.value,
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
