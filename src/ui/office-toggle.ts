import { getState, setOffice, type Office } from '../app-state';
import { urlFor } from '../router';
import { mountDropdown } from './dropdown';

const OPTIONS: { office: Office; label: string }[] = [
  { office: 'day', label: 'Office of the day' },
  { office: 'dead', label: 'Office of the Dead' },
];

export function renderOfficeToggle(container: HTMLElement): void {
  const { date, selectedHour, languages, office } = getState();
  mountDropdown(container, {
    label: 'Office',
    current: OPTIONS.find((o) => o.office === office)!.label,
    className: 'office-toggle',
    panelHtml: OPTIONS.map((o) => {
      const active = o.office === office;
      return `<a href="${urlFor(date, selectedHour, languages, o.office)}" class="dropdown-item${active ? ' is-active' : ''}" aria-current="${active ? 'true' : 'false'}" data-office="${o.office}">${o.label}</a>`;
    }).join(''),
  });

  container.querySelectorAll<HTMLAnchorElement>('[data-office]').forEach((link) => {
    link.addEventListener('click', (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      event.preventDefault();
      setOffice(link.dataset.office as Office);
    });
  });
}
