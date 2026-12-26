import type { HourId, ResolvedOrdo, ResolvedPart, ResolvedText } from './types';
import { HOUR_IDS } from './types';
import * as prime from './prime';
import * as compline from './compline';
import * as terce from './terce';
import * as sext from './sext';
import * as none from './none';
import * as lauds from './lauds';
import * as vespers from './vespers';
import * as matins from './matins';
import { resolveDay } from '../calendar';
import { resolveEveningDay } from '../calendar/vespers';
import { resolveGloriaPatri } from './resolve-common';
import { normalizeCitation } from '../propers/citations';
import { applyIntention, votiveDay, type Intention } from './office';

// Vespers and Compline resolve their *content* off resolveEveningDay's
// possibly-anticipated identity (e.g. Holy Saturday evening is already
// Easter's own First Vespers/Compline — see resolveEveningDay's doc
// comment), so the Gloria Patri's Sacred Triduum omission has to be
// checked against that same governing day, not the raw calendar date —
// otherwise Easter's anticipated evening offices would wrongly lose their
// Gloria Patri as if they were still Holy Saturday's.
const EVENING_HOURS = new Set<HourId>(['vespers', 'compline']);

type Resolver = (date: string, votive?: boolean) => ResolvedOrdo;

// Uniform on purpose — even though terce/sext/none are structurally
// identical, callers never branch on which hour they're asking for.
const registry: Record<HourId, Resolver> = {
  prime: prime.resolveOrdo,
  compline: compline.resolveOrdo,
  terce: terce.resolveOrdo,
  sext: sext.resolveOrdo,
  none: none.resolveOrdo,
  lauds: lauds.resolveOrdo,
  vespers: vespers.resolveOrdo,
  matins: matins.resolveOrdo,
};

/** Attaches the closing Gloria Patri to every plain psalm and canticle part
 * so no per-hour builder has to
 * remember to do it — and so the Sacred Triduum omission
 * (resolveGloriaPatri) is enforced in exactly one place rather than once
 * per hour file. Live-verified (Divino Afflatu 1954, Tridentine 1906) that
 * canticles (e.g. Benedictus at Lauds of Holy Thursday) follow the exact
 * same Triduum-only omission as plain psalms — not a separate rule. */
function withGloriaPatri(parts: ResolvedPart[], gloriaPatri: ResolvedText | undefined): ResolvedPart[] {
  return parts.map((part) => {
    if (part.kind === 'psalm' || part.kind === 'canticle') {
      return { ...part, gloriaPatri };
    }
    return part;
  });
}

/** Spells every citation's book names for its column, in one place, so no
 * source file's habit ("Sap" in an English file) reaches the page. */
function withBookNames<T>(value: T): T {
  if (Array.isArray(value)) return value.map(withBookNames) as T;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => {
      if (key !== 'citation' || !inner || typeof inner !== 'object') return [key, withBookNames(inner)];
      const named = Object.entries(inner as Record<string, string | undefined>).map(
        ([lang, text]) => [lang, text && normalizeCitation(text, lang === 'la' ? 'la' : 'en')],
      );
      return [key, Object.fromEntries(named)];
    }),
  ) as T;
}

/** `intention` asks for the votive Office of the Dead in place of the day's
 * office. */
export function resolveOrdo(hourId: HourId, date: string, intention?: Intention): ResolvedOrdo {
  const ordo = registry[hourId](date, !!intention);
  const day = intention ? votiveDay() : EVENING_HOURS.has(hourId) ? resolveEveningDay(date) : resolveDay(date);
  const gloriaPatri = resolveGloriaPatri(day);
  const parts = intention ? applyIntention(ordo.parts, intention, date) : ordo.parts;
  return { ...ordo, date, parts: withBookNames(withGloriaPatri(parts, gloriaPatri)) };
}

export { HOUR_IDS };
export type {
  HourId,
  HourDefinition,
  HourPart,
  ResolvedOrdo,
  ResolvedPart,
  ResolvedText,
  ResolvedVerse,
  PropersRef,
} from './types';
