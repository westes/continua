// @vitest-environment jsdom
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountShell } from '../../src/ui/shell';
import { getState, goToNow, goToToday, setDate, setIntention, setLanguages, setOffice, setSelectedHour } from '../../src/app-state';
import { initRouter, urlFor } from '../../src/router';
import { GENERAL_INTENTION } from '../../src/hours/office';
import { encodeSettings } from '../../src/settings';
import { useMemoryStorage } from '../memory-storage';

useMemoryStorage();

const root = () => document.getElementById('app')!;
const click = (selector: string) => root().querySelector<HTMLElement>(selector)!.click();

describe('Office of the Dead in the interface', () => {
  beforeAll(() => {
    // jsdom has no dialog methods.
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    window.history.replaceState(null, '', '/2026-08-09/prime');
    initRouter();
  });
  // Module state is shared between test files here.
  afterAll(() => {
    setOffice('day');
    setIntention(GENERAL_INTENTION);
    vi.unstubAllGlobals();
  });
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '<div id="app"></div>';
    setOffice('day');
    setIntention(GENERAL_INTENTION);
    setDate('2026-08-09');
    setLanguages(['en']);
    setSelectedHour('lauds');
    mountShell(root());
  });

  it('switches from the Office menu and says so in the header, title and address', () => {
    expect(root().querySelector<HTMLElement>('.intention-trigger')!.hidden).toBe(true);
    click('[data-office="dead"]');
    expect(root().querySelector('.day-nav-label')!.textContent).toContain('Office of the Dead');
    expect(document.title).toBe('Continua · Lauds · Office of the Dead');
    expect(window.location.search).toBe('?office=dead');
    expect(root().querySelector<HTMLElement>('.intention-trigger')!.hidden).toBe(false);
  });

  it('keeps the office across Today and drops it on Now', () => {
    setOffice('dead');
    goToToday();
    expect(getState().office).toBe('dead');
    goToNow();
    expect(getState().office).toBe('day');
  });

  it('saves an intention from the dialog, with the name never in an address', () => {
    setOffice('dead');
    click('.intention-trigger');
    const dialog = root().querySelector<HTMLDialogElement>('.intention-dialog')!;
    dialog.querySelector<HTMLSelectElement>('[name="occasion"]')!.value = 'burial';
    dialog.querySelector<HTMLInputElement>('[name="name"]')!.value = 'Margaret';
    dialog.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(window.location.search).toBe('?office=dead&for=burial');
    expect(root().querySelector('.hour-view')!.textContent).toContain('Margaret');
    expect([...root().querySelectorAll('a')].map((a) => a.getAttribute('href')).join()).not.toContain('Margaret');
  });

  it('takes a date of death and follows the day being read, keeping it out of addresses', () => {
    setOffice('dead');
    click('.intention-trigger');
    const dialog = root().querySelector<HTMLDialogElement>('.intention-dialog')!;
    const occasion = dialog.querySelector<HTMLSelectElement>('[name="occasion"]')!;
    occasion.value = 'by-date';
    occasion.dispatchEvent(new Event('change'));
    expect(dialog.querySelector<HTMLElement>('[data-field="date"]')!.hidden).toBe(false);
    dialog.querySelector<HTMLInputElement>('[name="deathDate"]')!.value = '2026-08-07';
    dialog.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(root().querySelector('.day-nav-label')!.textContent).toContain('Third day');
    setDate('2026-08-13');
    // The 7th is the first day, so the 13th is the seventh.
    expect(root().querySelector('.day-nav-label')!.textContent).toContain('Seventh day');
    expect(window.location.href).not.toContain('2026-08-07');
  });

  it('announces the office on a keyboard move', () => {
    setOffice('dead');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ']', bubbles: true }));
    expect(root().querySelector('[data-slot="announcer"]')!.textContent).toContain('Office of the Dead');
  });

  it('follows the address back and forward', () => {
    window.history.replaceState(null, '', '/2026-08-09/lauds?office=dead&for=anniversary');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(getState().office).toBe('dead');
    expect(getState().intention.occasion).toBe('anniversary');
    expect(urlFor('2026-08-09', 'lauds', ['en'], 'day')).toBe('/2026-08-09/lauds');
  });

  it('offers a transfer link opened in the browser, applies it only on request, and clears the address', async () => {
    setIntention({ ...GENERAL_INTENTION, name: 'Margaret' });
    const code = await encodeSettings();
    localStorage.clear();
    setIntention(GENERAL_INTENTION, false);
    window.location.hash = `settings=${code}`;
    const dialog = root().querySelector<HTMLDialogElement>('.settings-dialog')!;
    await vi.waitFor(() => expect(dialog.textContent).toContain('Margaret'));
    expect(window.location.hash).toBe('');
    expect(getState().intention.name).toBe('');
    dialog.querySelector<HTMLButtonElement>('[data-action="apply"]')!.click();
    expect(getState().intention.name).toBe('Margaret');
  });
});
