import { getState, setDate, setSelectedHour, setLanguages, setOffice, setIntention, subscribe, type AppState, type Office } from './app-state';
import { getSetting } from './settings';
import { LANGUAGES, OCCASION } from './preferences';
import { HOUR_IDS, type HourId } from './hours/types';

// Real paths (continua.reground.org/2026-08-09/prime), not hash routing — the
// container's Caddy does SPA fallback via try_files, so there's no need to
// avoid a rewrite rule the way a bare static docroot would have.
const BASE = import.meta.env.BASE_URL;

function isHourId(value: string): value is HourId {
  return (HOUR_IDS as readonly string[]).includes(value);
}

function parseLanguages(value: string | null): AppState['languages'] | undefined {
  if (!value) return undefined;
  const langs = value.split(',').filter(Boolean);
  if (langs.length === 1) return [langs[0]!];
  if (langs.length === 2) return [langs[0]!, langs[1]!];
  return undefined;
}

function parseLocation(): { date?: string; hour?: HourId; languages?: AppState['languages']; office: Office; occasion?: string } {
  const path = window.location.pathname;
  if (!path.startsWith(BASE)) return { office: 'day' };
  const [date, hour] = path.slice(BASE.length).split('/').filter(Boolean);
  const query = new URLSearchParams(window.location.search);
  const languages = parseLanguages(query.get('lang'));
  return {
    office: query.get('office') === 'dead' ? 'dead' : 'day',
    occasion: query.get('for') ?? undefined,
    date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined,
    hour: hour && isHourId(hour) ? hour : undefined,
    languages,
  };
}

/** Exported for reuse by day-nav/bilingual-toggle so they can render real
 * `<a href>` links (right-click / open-in-new-tab / copy-link) instead of
 * reimplementing this path-building logic. The occasion travels in the
 * address; the name never does. */
export function urlFor(date: string, hour: HourId, languages: AppState['languages'], office: Office = getState().office): string {
  const base = `${BASE}${date}/${hour}`;
  const query: string[] = [];
  // Omit the language for the default single-English case to keep the
  // common-case URL clean.
  if (!(languages.length === 1 && languages[0] === 'en' && getSetting(LANGUAGES) === 'en')) query.push(`lang=${languages.join(',')}`);
  if (office === 'dead') {
    query.push('office=dead');
    const { occasion } = getState().intention;
    if (occasion !== 'all') query.push(`for=${occasion}`);
  }
  return query.length ? `${base}?${query.join('&')}` : base;
}

/** Takes the office, and for the Office of the Dead its occasion, from the
 * address. */
function applyOffice(office: Office, occasion: string | undefined): void {
  if (office === 'dead') {
    const intention = getState().intention;
    const parsed = OCCASION.parse(occasion) ?? 'all';
    if (parsed !== intention.occasion) setIntention({ ...intention, occasion: parsed }, false);
  }
  if (office !== getState().office) setOffice(office);
}

let lastUrl = '';

function currentUrl(): string {
  const { date, selectedHour, languages } = getState();
  return urlFor(date, selectedHour, languages);
}

function pushUrl(): void {
  const url = currentUrl();
  if (url === lastUrl) return;
  lastUrl = url;
  window.history.pushState(null, '', url);
}

export function initRouter(): void {
  const { date, hour, languages, office, occasion } = parseLocation();
  if (date) setDate(date);
  if (hour) setSelectedHour(hour);
  if (languages) setLanguages(languages);
  applyOffice(office, occasion);

  lastUrl = currentUrl();
  // A transfer link's fragment survives for the settings panel to read.
  window.history.replaceState(null, '', lastUrl + window.location.hash);

  subscribe(() => pushUrl());

  window.addEventListener('popstate', () => {
    const parsed = parseLocation();
    // Set lastUrl first so the notify() inside setDate/setSelectedHour below
    // doesn't turn this back-navigation into a new forward pushState.
    lastUrl = window.location.pathname + window.location.search;
    if (parsed.date) setDate(parsed.date);
    if (parsed.hour) setSelectedHour(parsed.hour);
    if (parsed.languages) setLanguages(parsed.languages);
    applyOffice(parsed.office, parsed.occasion);
  });
}
