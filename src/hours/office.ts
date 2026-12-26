import type { LiturgicalDay } from '../calendar/types';
import { resolveDay } from '../calendar';
import type { ResolvedPart, ResolvedText } from './types';
import { resolveCommon } from './resolve-common';

/** The votive Office of the Dead: said on any date, in place of the day's
 * office, for an intention. */

export const OFFICE_OF_THE_DEAD = { en: 'Office of the Dead', la: 'Offícium Defunctórum' };

export const OCCASIONS = [
  { id: 'all', label: { en: 'All the faithful departed', la: 'Pro ómnibus fidélibus defúnctis' } },
  { id: 'departed', label: { en: 'The departed, by name', la: 'Pro defúncto nominátim' } },
  { id: 'by-date', label: { en: 'By the date of death', la: 'Secúndum diem óbitus' } },
  { id: 'burial', label: { en: 'Day of death or burial', la: 'In die óbitus seu depositiónis' } },
  { id: 'day3', label: { en: 'Third day', la: 'Die tértio' } },
  { id: 'day7', label: { en: 'Seventh day', la: 'Die séptimo' } },
  { id: 'day30', label: { en: 'Thirtieth day', la: 'Die trigésimo' } },
  { id: 'anniversary', label: { en: 'Anniversary', la: 'In anniversário' } },
  { id: 'bishop', label: { en: 'A bishop', la: 'Pro Epíscopo' } },
  { id: 'priest', label: { en: 'A priest', la: 'Pro Sacerdóte' } },
  { id: 'father', label: { en: 'Father', la: 'Pro patre' } },
  { id: 'mother', label: { en: 'Mother', la: 'Pro matre' } },
  { id: 'parents', label: { en: 'Parents', la: 'Pro patre et matre' } },
  { id: 'brethren', label: { en: 'Brethren, relations and benefactors', la: 'Pro frátribus, propínquis et benefactóribus' } },
] as const;

export type OccasionId = (typeof OCCASIONS)[number]['id'];
export type Person = 'man' | 'woman' | 'several';

export interface Intention {
  occasion: OccasionId;
  person: Person;
  /** As typed; fills the collect's `N.`. */
  name: string;
  /** The name as it should read in the Latin column; `name` when empty. */
  latinName: string;
  /** ISO date, or empty. Read only by the occasion `by-date`. */
  deathDate: string;
}

export const GENERAL_INTENTION: Intention = { occasion: 'all', person: 'man', name: '', latinName: '', deathDate: '' };

/** Which fields an occasion's collect actually uses. */
export function occasionFields(occasion: OccasionId): { person: boolean; name: boolean } {
  const person = ['departed', 'by-date', 'burial', 'day3', 'day7', 'day30', 'anniversary'].includes(occasion);
  return { person, name: person || occasion === 'bishop' || occasion === 'priest' };
}

// An ordinary weekday with no octave. The votive office borrows its calendar
// facts, so that nothing of the date it is said on reaches the text.
const NEUTRAL_DATE = '2026-10-14';

export function votiveDay(): LiturgicalDay {
  return {
    ...resolveDay(NEUTRAL_DATE),
    winner: {
      kind: 'sanctoral',
      id: 'office-of-the-dead',
      name: 'The Office of the Dead',
      nameLa: 'Offícium Defunctórum',
      rank: 'semiduplex',
    },
    commemorations: [],
    votive: true,
  };
}

const DAY = 86_400_000;

/** The occasion whose collect is said on `date`. `by-date` counts from the
 * death, itself the first day: then the third, seventh and thirtieth days, each
 * anniversary (Feb 28 standing in for Feb 29), and otherwise the prayer for the
 * departed by name. */
export function occasionOn(intention: Intention, date: string): OccasionId {
  if (intention.occasion !== 'by-date') return intention.occasion;
  const { deathDate } = intention;
  if (!deathDate) return 'departed';
  const after = Math.round((Date.parse(date) - Date.parse(deathDate)) / DAY);
  if (after === 0) return 'burial';
  if (after === 2) return 'day3';
  if (after === 6) return 'day7';
  if (after === 29) return 'day30';
  const year = Number(date.slice(0, 4));
  const leap = new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1;
  const monthDay = deathDate.slice(5) === '02-29' && !leap ? '02-28' : deathDate.slice(5);
  return after > 0 && year > Number(deathDate.slice(0, 4)) && date.slice(5) === monthDay ? 'anniversary' : 'departed';
}

/** The occasion's collect with the name filled in; `undefined` for the general
 * office, whose own collects stand. */
export function occasionCollect(intention: Intention, date: string): ResolvedText | undefined {
  const occasion = occasionOn(intention, date);
  if (occasion === 'all') return undefined;
  const base = `requiem-occasion-${occasion}`;
  let found = resolveCommon(base);
  if (occasionFields(occasion).person && intention.person !== 'man') {
    found = resolveCommon(`${base}-${intention.person}`);
  }
  const name = intention.name.trim();
  const names: Partial<Record<string, string>> = { en: name, la: intention.latinName.trim() || name };
  const text = Object.fromEntries(
    Object.entries(found.text).map(([lang, t]) => {
      const value = names[lang];
      return [lang, t?.replace(/ N\./g, () => (value ? ` ${value}` : ''))];
    }),
  );
  return { ...found, text };
}

/** Puts the occasion's collect in place of the hour's principal one, the first
 * prayer of every hour of this office. */
export function applyIntention(parts: ResolvedPart[], intention: Intention, date: string): ResolvedPart[] {
  const collect = occasionCollect(intention, date);
  if (!collect) return parts;
  const at = parts.findIndex((part) => part.kind === 'prayer');
  return parts.map((part, i) => (i === at ? { kind: 'prayer', text: collect } : part));
}
