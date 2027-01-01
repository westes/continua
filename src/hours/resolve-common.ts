import type { HourId, ResolvedPart, ResolvedText } from './types';
import { isFeastWinner, lookupPart, lookupPartTiered } from './resolve-part';
import { addDays } from '../calendar/date-math';
import { weekdayOf } from '../calendar/weekday';
import type { Commemoration, DayWinner, FeastClass, LiturgicalDay, Weekday } from '../calendar/types';
import type { ProperText } from '../propers';
import { getCommonProper, getTemporalProper } from '../propers';
import { getSaintRecord } from '../calendar/feasts';
import { resolveActiveOctave, activeOctavesFor, octaveGoverningPrivilegedDay, isAtLeast, isSundayOrFeast, monthWeekId } from '../calendar';
import { getTemporalFeastRecord, temporalDayRank } from '../calendar/temporal-feasts';
import { ensureSingleAlleluia } from './paschal-alleluia';
import { resolveTemporalId } from '../calendar/temporal-id';
import { sortCommemorations } from '../calendar/commemoration-order';
import { isInTriduum, easterOffsetOf } from '../calendar/temporal';
import { temporalLabel, emberDayLabel, displacedSundayLabel, biName } from '../calendar/day-label';
import { splitAntiphon, isDoubleOrHigher } from './antiphon';
import { getLaudsPsalmodyOverride } from './lauds-psalmody-overrides';
import vespersMagnificatAntiphonsData from '../data/hours/vespers-magnificat-antiphons.yml';
import laudsVigilCommemorationAntiphonsData from '../data/hours/lauds-vigil-commemoration-antiphons.yml';

type BilingualText = Partial<Record<string, string>>;
type TranslationStatus = 'verified' | 'draft' | 'missing';
interface MagnificatWeekdayDefault {
  antiphon: BilingualText;
  status?: Partial<Record<string, TranslationStatus>>;
}
// Monday-Saturday only — Sunday has no fixed weekday default (its own
// antiphon varies by Proper of the Time; see the data file's own header).
const vespersMagnificatAntiphons = vespersMagnificatAntiphonsData as Partial<
  Record<Weekday, MagnificatWeekdayDefault>
>;
// Monday-Saturday only — see lauds-vigil-commemoration-antiphons.yml's own
// header for why Sunday has no entry (a Vigil never reaches a
// commemoration on an ordinary Sunday in the first place).
const vigilCommemorationAntiphons = laudsVigilCommemorationAntiphonsData as Partial<Record<Weekday, MagnificatWeekdayDefault>>;

function toResolvedText(proper: ProperText): ResolvedText {
  return { text: proper.text, status: proper.status, citation: proper.citation };
}

/** Shared by every hour's resolver — looks up a common proper by id and
 * shapes it as a ResolvedText. */
export function resolveCommon(id: string): ResolvedText {
  return toResolvedText(getCommonProper(id));
}

function isMissing(t: ResolvedText): boolean {
  return t.status.la === 'missing' && t.status.en === 'missing';
}

/**
 * The one shared resolution mechanism behind every piece of content this
 * app renders — an antiphon, a chapter, a responsory, a hymn, a versicle,
 * a collect, a psalm-group's antiphon slot, all reduce to the same shape:
 * an ordered list of candidates from most to least specific, the first
 * one that isn't wholly missing wins, and there's always a real
 * `fallback` (the plain ferial/weekday default) at the bottom so the
 * chain never actually returns "missing" for content the ferial office
 * always has. Concretely that order is:
 *
 * 1. **Propers** — today's office winner's own text. An active octave is
 *    already folded in here, not a separate tier: `resolveOfficeWinner`
 *    substitutes the octave's own saint for `day.winner` upstream of
 *    every call site below, so "propers" always means "whoever is
 *    actually being prayed today," octave included.
 * 2. **Commons** — that winner's Common-category text, its own seasonal
 *    variant (e.g. `-paschaltide`) tried before the plain form.
 * 3. **Ferial** (the `fallback` argument) — today's plain weekday
 *    default, itself seasonally varied first when the season has its own
 *    text (Advent/Lent/Passiontide/Paschaltide chapters etc.) before
 *    falling to the weekday's own.
 *
 * Callers assemble the ordered candidate list themselves (which ids are
 * even eligible depends on rank/season — that eligibility logic stays at
 * each call site), then hand it to this one function instead of hand-
 * rolling their own "try this, then this" chain. Every part-type is
 * eligible for every tier by default; a tier simply resolves "missing"
 * and falls through when nothing's authored there yet or the tier
 * structurally doesn't apply (e.g. a minor hour's psalm numbers never
 * vary by Common or season) — same honest incremental-content
 * convention as everywhere else, not a reason to special-case the part.
 */
function firstAvailable(candidates: (ResolvedText | undefined)[], fallback: ResolvedText): ResolvedText {
  for (const candidate of candidates) {
    if (candidate && !isMissing(candidate)) {
      return candidate;
    }
  }
  return fallback;
}

/** `firstAvailable`, for the common case where every candidate is a plain
 * `resolveCommon(id)` lookup — pass `undefined` for any tier that isn't
 * eligible today (e.g. no common id, or the season has no variant). */
export function resolveByChain(ids: (string | undefined)[], fallback: ResolvedText): ResolvedText {
  return firstAvailable(
    ids.map((id) => (id ? resolveCommon(id) : undefined)),
    fallback,
  );
}

/** Which of a feast's two Vespers tonight is, where it matters: `first`
 * when the evening has adopted tomorrow's identity (see calendar/
 * vespers.ts's resolveEveningDay), `second` when today's own office keeps
 * its evening. Content ids are `<base>` (the default, used for both) plus
 * optional `<base>-first` / `<base>-second` overrides for the source's
 * separate `[Hymnus Vespera]` / `[Hymnus Vespera 3]` and `[Ant 1]` /
 * `[Ant 3]` pairs -- see `withVespersVariant`. */
export type VespersVariant = 'first' | 'second';

/** `fallback` unless this Vespers' own `-first`/`-second` variant of `id`
 * is authored, in which case that wins. Only ever *adds* content: a feast
 * with no variant files behaves exactly as before. */
export function withVespersVariant(id: string, variant: VespersVariant | undefined, fallback: ResolvedText): ResolvedText {
  return variant ? firstAvailable([resolveCommon(`${id}-${variant}`)], fallback) : fallback;
}

/**
 * Below duplex-majus, a feast's own proper psalm *numbers* never
 * substitute for the ferial cycle — only a strong-enough feast gets
 * those (`selectPsalmody` gates that by rank). But a
 * saint's own authored antiphon *text* for these same psalm slots is
 * real content at *any* rank (getPsalmodyProperOverrideId's "any rank"
 * eligibility), so it's layered onto the ferial numbers here — the
 * two-tier (proper, ferial) case of the same `firstAvailable` chain
 * every other part uses, just run once per psalm-group slot instead of
 * once for the whole part. Shared by hours/lauds.ts and hours/vespers.ts,
 * which previously each kept a byte-identical copy of this as their own
 * `mergeFerialNumbersWithProperAntiphons`.
 *
 * Pairing is by index against `ferialGroups`: ferial's numbers always
 * win; each slot's antiphon comes from `properGroups`'s same-index entry
 * when authored, else stays ferial's own. Any extra `properGroups`
 * entries beyond `ferialGroups`'s count are simply unused — confirmed
 * with the user 2026-08-29 rather than assumed, since there's no rubric
 * covering this specific mismatch.
 */
export function overlayProperAntiphons<T extends { antiphon: Partial<Record<string, string>> }>(
  ferialGroups: T[],
  properGroups: { antiphon: Partial<Record<string, string>> }[] | undefined,
): T[] {
  return ferialGroups.map((g, i) => {
    const proper = properGroups?.[i]?.antiphon ? verifiedText(properGroups[i]!.antiphon) : undefined;
    return { ...g, antiphon: firstAvailable([proper], verifiedText(g.antiphon)).text };
  });
}

/**
 * The psalmody a day's winner says at Lauds or Vespers, by the one rule
 * every other part follows -- the first thing found wins, slot by slot:
 *
 * - the psalm numbers (and their antiphons together) come from the winner's
 *   own scheme, then its Common's, but only at the rank that earns them
 *   (`getPsalmodyNumbersOverrideId`); otherwise from the ferial cycle;
 * - below that rank, the winner's own antiphons (its own scheme's, then its
 *   Common's) are still laid over the ferial numbers, group by group
 *   (`getPsalmodyProperOverrideId`, any rank).
 *
 * `lookup` finds an id's scheme (its own, then its Common's); `adopt` turns
 * it into the block to say; `overlay` lays its antiphons over `ferial`.
 * `skipNumbers`: the Saturday evening before a seasonal proper Sunday keeps
 * the ferial psalms. Shared by hours/lauds.ts and hours/vespers.ts.
 */
export function selectPsalmody<Block, Scheme>(
  day: LiturgicalDay,
  ferial: Block,
  lookup: (id: string) => Scheme | undefined,
  adopt: (scheme: Scheme) => Block,
  overlay: (ferial: Block, scheme: Scheme) => Block,
  skipNumbers = false,
): Block {
  const numbersId = skipNumbers ? undefined : getPsalmodyNumbersOverrideId(day);
  if (numbersId) {
    const scheme = lookup(numbersId);
    return scheme ? adopt(scheme) : ferial;
  }
  const properId = getPsalmodyProperOverrideId(day);
  const proper = properId ? lookup(properId) : undefined;
  return proper ? overlay(ferial, proper) : ferial;
}

// Named temporal winners with real standing of their own, unconditionally
// override-eligible — see hours/lauds.ts's getPsalmodyOverrideFor, which
// shares this set (imported from here, not duplicated) since it's the
// same "does this temporal identity carry its own real office" question.
export const ALWAYS_OVERRIDE_TEMPORAL_IDS = new Set([
  'marian-saturday',
  'christ-the-king',
  'christmas-octave-sunday',
  'immaculate-heart-of-mary',
  // Lenten and pre-Lenten Passion feasts (aliquibus locis/Quad*), each a
  // movable feast on its own Easter offset over a Lenten feria.
  'lance-and-nails',
  'five-holy-wounds',
  'holy-shroud',
  'crown-of-thorns',
  'prayer-on-the-mount-of-olives',
  'commemoration-of-the-passion',
  'precious-blood-in-lent',
  // Later feasts taken from the Divino Afflatu track: the Holy Family
  // (Sunday in the Epiphany octave, Tempora/Epi1-0) and the Seven Sorrows on
  // the Friday of Passion Week (Tempora/Quad5-5).
  'holy-family',
  'seven-sorrows-in-passion-week',
  'ascension',
  'pentecost-sunday',
  'corpus-christi',
  'sacred-heart',
  'patronage-of-st-joseph',
  'trinity-sunday',
  'circumcision',
  'christmas-day',
  'epiphany',
  // Easter Day carries its own Lauds/Vespers/minor-hour office (the Octave's
  // other six days share it through `officeFrom`).
  'easter-sunday',
  'low-sunday',
  'holy-name-of-jesus',
  'vigil-of-christmas',
  'vigil-of-epiphany',
  // Passiontide: every one of the 14 days from Passion Sunday through Holy
  // Saturday has its own real identity now (see
  // calendar/movable-feasts.ts's anchor-based override for the 12 days in
  // between the two Sundays) — same "does this id carry its own real
  // office" reasoning as every other entry above.
  'passion-sunday',
  'monday-passion-week',
  'tuesday-passion-week',
  'wednesday-passion-week',
  'thursday-passion-week',
  'friday-passion-week',
  'saturday-passion-week',
  'palm-sunday',
  'monday-holy-week',
  'tuesday-holy-week',
  'spy-wednesday',
  'maundy-thursday',
  'good-friday',
  'holy-saturday',
  // Easter's own octave: Monday-Saturday of Easter week each have their
  // own real identity now (see calendar/movable-feasts.ts's anchor-based
  // override, offsets 1-6) — same "does this id carry its own real
  // office" reasoning as the Passiontide batch above. `easter-sunday`
  // itself needs no entry here (it's not one of these movable-feast
  // records; `resolveOfficeWinner` only ever sees it as a plain
  // `resolveTemporalId` fallback target, which every one of these six
  // falls back to via `getTemporalProperWithFallback` whenever a given
  // kind isn't authored for the specific weekday).
  'easter-monday',
  'easter-tuesday',
  'easter-wednesday',
  'easter-thursday',
  'easter-friday',
  'easter-saturday',
  // Pentecost's own 3 Ember days (calendar/ember-days.ts) fall *inside*
  // Pentecost's own Octave every year, so without this entry
  // resolveOfficeWinner's octave-substitution logic below would silently
  // override them back to Pentecost Sunday's own generic content (collect,
  // Benedictus/Magnificat antiphon, psalmody) on every lookup that goes
  // through this function — defeating the whole point of Ember days
  // having their own distinct proper office instead of reusing the
  // Sunday's, which is exactly what every *other* day of the Octave
  // legitimately does. Found live 2026-09-19: the Benedictus antiphon on
  // `2026-05-27` (Pentecost Ember Wednesday, itself the winner) rendered
  // Pentecost Sunday's own "Accípite Spíritum Sanctum" instead of the
  // Ember day's own "Ego sum panis vivus". Lent's own 3 Ember days need no
  // equivalent entry: no octave's offsets ever reach Lent's first week
  // (`octaveGoverningPrivilegedDay`, the branch privileged-feria days like
  // Lent's own actually go through, simply never finds one active there).
  'ember-pentecost-wednesday',
  'ember-pentecost-friday',
  'ember-pentecost-saturday',
]);

/**
 * Which identity's own propers actually supply the office's content
 * (collect, Benedictus antiphon, psalmody override) — usually just
 * `day.winner`, but *not* on a day within an active octave where the
 * temporal day itself has no real standing of its own (`ordinary-feria`),
 * or where a *foreign* octave's own effective rank is strong enough to
 * clear even a privileged day's real threshold
 * (`octaveGoverningPrivilegedDay` — the Immaculate Conception's own
 * octave outright winning several of its days against Advent's
 * privileged-feria-minor ferias, live-verified: Dec 9/10/12/14 at the
 * octave's ordinary Semiduplex, Dec 15 at its own elevated Duplex majus
 * closing day) — an ordinary day within St. Lawrence's own octave, e.g.:
 * live-verified (Tridentine 1910, 2026-08-12) that the
 * chapter/responsory/hymn/versicle, psalms' antiphons, Benedictus
 * antiphon, and day collect all come from the octave's own feast
 * ("{ex Commune aut Festo}" / "{ex Proprio Sanctorum}"), not from the
 * plain temporal day underneath it.
 *
 * Deliberately excludes `christmastide` even though it's otherwise a
 * `privileged-feria-minor` season same as Advent: the Christmas Octave's
 * own stacked octaves (Christmas + Stephen + John + Holy Innocents, e.g.
 * on Dec 30) are the live-verified counterexample — that day's own
 * temporal identity ("Dominica Infra Octavam Nativitatis",
 * `privileged-feria-minor`) is itself a real, named standing, and
 * *keeps* the office ("{ex Proprio de Tempore}") regardless of any of
 * those octaves' own rank; the four octaves there each become their own
 * separate "Commemoratio Octavæ ..." block instead (not yet modeled —
 * see TODO.md), rather than any one of them taking over content the way
 * Lawrence's or the Immaculate Conception's octave does. The dividing
 * line is real standing (own temporal identity vs. a foreign octave
 * merely overlapping a season's ordinary ferias), not merely "is an
 * octave active" — see `octaveGoverningPrivilegedDay`'s own doc comment
 * for the fuller reasoning.
 *
 * `day.winner`/`day.commemorations` themselves stay exactly as
 * calendar/index.ts computed them either way — this is purely a
 * content-lookup detail, not a recomputation of who "wins." Picks the
 * oldest-started active octave with an authored saint record
 * (activeOctavesFor's own ordering) — matches calendar/day-label.ts's
 * same choice for the display label, for the same reason.
 */
export function resolveOfficeWinner(day: LiturgicalDay): DayWinner {
  // One id can cover days of different rank (Pentecost week).
  const weekdayRank = day.winner.kind === 'temporal' ? getTemporalFeastRecord(day.winner.id)?.weekdayRanks?.[day.weekday] : undefined;
  if (weekdayRank) {
    return { ...day.winner, celebratedRank: weekdayRank };
  }
  // Christmastide's catch-all id is the one exception: the closing day of
  // St. John's / the Holy Innocents' octave (Jan 3/4) takes the office.
  const christmastideOctaveDay =
    day.winner.kind === 'temporal' && day.winner.id === 'christmas-octave-sunday' && octaveGoverningPrivilegedDay(day) !== undefined;
  if (day.winner.kind === 'sanctoral' || (ALWAYS_OVERRIDE_TEMPORAL_IDS.has(day.winner.id) && !christmastideOctaveDay)) {
    return day.winner;
  }
  // When more than one octave is active at once (St. Lawrence's and the
  // Assumption's genuinely overlap every Aug 16-17), resolveActiveOctave
  // picks the one that actually governs the day — see its own doc
  // comment for the precedence rule. Falls through to the plain temporal
  // default if that octave turns out to be a temporal-only one with no
  // saint record (e.g. Christmas's or Pentecost's own octave id) — no
  // sanctoral content to synthesize from those.
  const activeOctave =
    day.temporalCategory === 'ordinary-feria' ? resolveActiveOctave(day.date) : octaveGoverningPrivilegedDay(day);
  if (activeOctave) {
    const saint = getSaintRecord(activeOctave.id);
    if (saint) {
      return { kind: 'sanctoral', id: saint.id, name: saint.name, rank: saint.rank, celebratedRank: activeOctave.wins };
    }
    // A temporal-feast-only octave (Ascension's own — no saint record to
    // synthesize from, unlike Assumption's/St. Lawrence's) still needs its
    // own content recognized on interior octave days, the same way its own
    // feast day already is via the `ALWAYS_OVERRIDE_TEMPORAL_IDS` check
    // above — found 2026-09-04 via the Matins seasonal-hymn fallback
    // silently rendering the generic Paschaltide text throughout the whole
    // Ascension octave, not just a missing-content gap on the day itself.
    if (ALWAYS_OVERRIDE_TEMPORAL_IDS.has(activeOctave.id) && getTemporalFeastRecord(activeOctave.id)) {
      return { kind: 'temporal', id: activeOctave.id, celebratedRank: activeOctave.wins };
    }
  }
  return day.winner;
}

/** Like calendar/index.ts's own isSundayOrFeast, but resolveOfficeWinner-
 * aware — an octave day counts as a "feast" for this purpose too.
 * Live-verified: Prime's capitulum/Preces stay in the Sunday/feast form
 * throughout St. Lawrence's octave (2026-08-12), not just his own actual
 * day (2026-08-10) — both show the identical "ex Psalterio secundum
 * diem" 1 Tim 1:17 text. Deliberately a separate function, not a
 * replacement for the plain isSundayOrFeast: Lauds' own Cross-suffrage
 * gate (hours/lauds.ts) needs the *narrower*, non-office-aware version,
 * since Marian Saturday and an octave day both need to land on the
 * ferial side there despite not being Sunday or a sanctoral `day.winner`
 * either. */
export function isSundayOrFeastOffice(day: LiturgicalDay): boolean {
  return day.weekday === 'sunday' || resolveOfficeWinner(day).kind === 'sanctoral';
}

/**
 * Prime's capitulum (reference engine, specprima.pl capitulum_prima): the
 * ferial text (Zach 8:19) is said only on a weekday whose office is a bare
 * feria or a Vigil (not the Vigil of the Epiphany or Christmas), outside
 * Easter-to-Pentecost-Saturday and not on Our Lady's Saturday; every other
 * day -- Sundays, feasts, octave days, named temporal feasts -- takes the
 * Sunday text (1 Tim 1:17).
 */
export function usesFeriaPrimeCapitulum(day: LiturgicalDay): boolean {
  if (day.weekday === 'sunday') return false;
  const offset = easterOffsetOf(day.date);
  if (offset >= 0 && offset <= 55) return false;
  const winner = resolveOfficeWinner(day);
  if (winner.kind === 'sanctoral') {
    return winner.rank === 'vigil' && winner.id !== 'vigil-of-the-epiphany';
  }
  if (winner.id === 'marian-saturday') return false;
  // The interior days of Corpus Christi's octave are titled "Feria X infra
  // Octavam" in the engine, so they take the ferial text.
  const corpus = winner.id === 'corpus-christi' ? activeOctavesFor(day.date).find((o) => o.id === 'corpus-christi') : undefined;
  if (corpus && corpus.dayNumber > 1 && !corpus.isClosingDay) return true;
  const rank = getTemporalFeastRecord(winner.id)?.rank;
  return !(rank && isAtLeast(rank, 'duplex'));
}

/**
 * A day/hour is "ferial or vigil" — the predicate both Lauds' and Vespers'
 * ferial Preces (`lauds-preces`/`vespers-preces`) key off to pick the
 * fuller Tridentine 1906/1910 litany over the short Sunday/feast one.
 * Deliberately not `isSundayOrFeast`/`isSundayOrFeastOffice` — those treat
 * any sanctoral winner, Vigils included, as a "feast." Here a Vigil needs
 * to land on the ferial side instead (per direct instruction), so it's
 * checked for explicitly: a Vigil-ranked sanctoral winner, or a bare
 * temporal winner that isn't Sunday and isn't a named temporal identity
 * like Marian Saturday or Christ the King (which aren't Sunday or a
 * sanctoral winner either, but still aren't a bare ferial office — same
 * reasoning as Lauds' own Cross-suffrage gate). Also excludes any day
 * within an active octave — live-verified (Tridentine 1910, day 3 of St.
 * Lawrence's own octave, both Lauds and Vespers): "Preces Feriales
 * {omittitur}", same exclusion the suffrages already have, for the same
 * reason — an octave day isn't a bare ferial office even though nothing
 * else is winning it outright.
 */
export function isFerialOrVigil(day: LiturgicalDay): boolean {
  const isVigil = day.winner.kind === 'sanctoral' && day.winner.rank === 'vigil';
  const isBareFeria = day.winner.kind === 'temporal' && !getTemporalFeastRecord(day.winner.id);
  const isWithinAnOctave = activeOctavesFor(day.date).length > 0;
  return day.weekday !== 'sunday' && !isWithinAnOctave && (isVigil || isBareFeria);
}

/**
 * A duplex-majus+ saint's own id, or one of the named temporal feasts in
 * ALWAYS_OVERRIDE_TEMPORAL_IDS — the same rank-eligibility test
 * hours/lauds.ts's getPsalmodyOverrideFor uses (and originally
 * duplicated), factored out here so hours/vespers.ts's own per-feast
 * office override (chapter/responsory/hymn/versicle — Vespers has no
 * psalmody-override table of its own to piggyback eligibility on, unlike
 * Lauds) can share the identical eligibility rule. Callers still decide
 * for themselves whether anything's actually been authored for the id
 * returned — same honest incremental-content convention as everywhere
 * else; this only answers "is this day's winner eligible to override at
 * all," not "does an override exist."
 */
export function getOfficeOverrideId(day: LiturgicalDay): string | undefined {
  const winner = resolveOfficeWinner(day);
  if (winner.kind === 'temporal' && ALWAYS_OVERRIDE_TEMPORAL_IDS.has(winner.id)) {
    return winner.id;
  }
  if (winner.kind === 'sanctoral' && isAtLeast(winner.rank, 'duplex-majus')) {
    return winner.id;
  }
  return undefined;
}

/**
 * The id to look up for today's winner's own *proper* Lauds/Vespers
 * psalmody antiphons (`hours/lauds.ts`'s and `hours/vespers.ts`'s own
 * `getPsalmodyOverrideFor`) — eligible at **any rank**, unlike
 * `getOfficeOverrideId` above. A saint's own authored proper antiphon
 * text isn't something rank should ever gate — rank only has standing to
 * gate the weaker, generic Common-category substitute (still looked up
 * via `getOfficeOverrideId`'s duplex-majus+ threshold, a real distinct
 * tier: same conventional psalm numbers, a generic-by-category antiphon,
 * not this feast's own text). Mirrors `getMinorHourOverrideId`'s identical
 * "any sanctoral winner is eligible, it's the caller that decides whether
 * anything's actually authored for the id" reasoning — the psalmody
 * override table previously reused `getOfficeOverrideId`'s single
 * duplex-majus+ gate for both its proper and Common tiers at once, which
 * silently discarded a proper antiphon whenever it happened to be
 * authored for a sub-duplex-majus feast (fixed 2026-08-29).
 */
export function getPsalmodyProperOverrideId(day: LiturgicalDay): string | undefined {
  const winner = resolveOfficeWinner(day);
  if (winner.kind === 'temporal' && ALWAYS_OVERRIDE_TEMPORAL_IDS.has(winner.id)) {
    return winner.id;
  }
  if (winner.kind === 'sanctoral') {
    return winner.id;
  }
  return undefined;
}

/**
 * A sanctoral office winner's octave-aware effective rank: an octave day
 * borrowing its content from `resolveOfficeWinner` (rather than being a real
 * outright `day.winner` itself) should be judged against that octave's own
 * per-day rank (`ActiveOctave.wins`, already closing-day-elevated by
 * calendar/octaves.ts), not the origin feast's own full rank — otherwise
 * every day of a strong feast's octave (e.g. the Nativity of the BVM,
 * `duplex-2-classis`) would read as duplex-majus-eligible even on an
 * ordinary octave day whose own claim is only `duplex` (2026-09-09,
 * live-verified: Gorgonius loses the day to the octave, but the octave
 * itself is only `wins: duplex` that day). Returns `undefined` for a
 * non-sanctoral winner (temporal ids never carry this ambiguity). Shared by
 * `getPsalmodyNumbersOverrideId` below (Lauds/Vespers) and
 * `hours/matins.ts`'s own psalm-number rank gates — factored out
 * 2026-09-10 after Matins was found still using the un-weakened
 * `winner.rank` directly, the same bug this file's own fix (2026-09-09)
 * had already corrected for Lauds/Vespers.
 */
export function officeWinnerEffectiveRank(day: LiturgicalDay, winner: DayWinner): FeastClass | undefined {
  if (winner.kind !== 'sanctoral') {
    return undefined;
  }
  const activeOctave =
    day.winner.kind === 'sanctoral'
      ? undefined
      : (day.temporalCategory === 'ordinary-feria' ? resolveActiveOctave(day.date) : octaveGoverningPrivilegedDay(day));
  return activeOctave?.wins ?? winner.rank;
}

/**
 * The id to look up for today's *real psalm numbers* at Lauds/Vespers —
 * unlike `getPsalmodyProperOverrideId` above, this one is rank-gated, and
 * unlike `getOfficeOverrideId`, the rank it gates on is octave-aware: an
 * octave day borrowing its content from `resolveOfficeWinner` (rather than
 * being a real outright `day.winner` itself) is judged against that
 * octave's own per-day effective rank (`ActiveOctave.wins`, already
 * closing-day-elevated by calendar/octaves.ts), not the origin feast's own
 * full rank. Without this distinction every day of a strong feast's octave
 * (e.g. the Nativity of the BVM, `duplex-2-classis`) would read as
 * duplex-majus-eligible even on an ordinary octave day whose own claim is
 * only `duplex` (2026-09-09, live-verified: Gorgonius loses the day to the
 * octave, but the octave itself is only `wins: duplex` that day, below the
 * duplex-majus cut this function enforces) — confirmed with the user
 * 2026-09-09 that octave days should be judged on the octave's own rank,
 * not the feast's.
 *
 * Deliberately separate from `getOfficeOverrideId`, which stays on the
 * origin feast's real rank for its own, unrelated consumers (Vespers'
 * non-psalmody chapter/responsory/hymn/versicle bundle, the minor-hour
 * overrides) — this function only governs which psalm *numbers* tier
 * (proper, including an octave's own governing saint, then Common
 * category) applies; the separate ungated antiphon-overlay onto ferial
 * numbers (`getPsalmodyProperOverrideId`, `mergeFerialNumbersWithProperAntiphons`)
 * is untouched by this threshold.
 */
/** The Sundays of Advent and of Septuagesima-Lent carry their own psalm
 * antiphons at Lauds (Proper of the Time), replacing the per-annum Sunday
 * set; they're keyed like any named feast so the same override tier serves
 * them (a Sunday of these seasons is never a mere ferial default). */
export const SEASONAL_SUNDAY_PSALMODY_IDS = new Set([
  'advent-1',
  'advent-2',
  'advent-3',
  'advent-4',
  'septuagesima',
  'sexagesima',
  'quinquagesima',
  'lent-1',
  'lent-2',
  'lent-3',
  'lent-4',
  'passion-sunday',
  'palm-sunday',
]);

/** Whether `day`'s office is one of these seasonal Sundays' own. */
export function isSeasonalProperSunday(day: LiturgicalDay): boolean {
  const winner = resolveOfficeWinner(day);
  return winner.kind === 'temporal' && day.weekday === 'sunday' && SEASONAL_SUNDAY_PSALMODY_IDS.has(winner.id);
}

export function getPsalmodyNumbersOverrideId(day: LiturgicalDay): string | undefined {
  const winner = resolveOfficeWinner(day);
  if (winner.kind === 'temporal' && day.weekday === 'sunday' && SEASONAL_SUNDAY_PSALMODY_IDS.has(winner.id)) {
    return winner.id;
  }
  if (winner.kind === 'temporal' && (ALWAYS_OVERRIDE_TEMPORAL_IDS.has(winner.id) || winner.id === 'easter-sunday')) {
    // Easter Sunday is a plain privileged Sunday, not an ALWAYS_OVERRIDE id
    // (its other hours come through the seasonal path), but its Vespers
    // psalms and antiphons ("Angelus autem Dómini...") are its own.
    return winner.id;
  }
  if (winner.kind !== 'sanctoral') {
    return undefined;
  }
  // The Office of the Dead has one psalm scheme of its own, whatever its rank.
  if (isOfficeOfTheDead(winner)) {
    return winner.id;
  }
  const effectiveRank = officeWinnerEffectiveRank(day, winner)!;
  return isAtLeast(effectiveRank, 'duplex-majus') ? winner.id : undefined;
}

/**
 * The id to look up for today's office winner's (resolveOfficeWinner)
 * minor-hour content (antiphon + chapter) — `${hourId}-antiphon-${id}`/
 * `${hourId}-capitulum-${id}` first (a per-saint proper file, only ever
 * authored for duplex-majus+ saints in practice), then that saint's
 * `common` fallback (see resolveMinorHourAntiphon/Chapter
 * below), tried regardless of rank: live-querying the reference engine
 * directly (2026-08, the 94 `propers: null` saints' P/T/S/N pass)
 * confirmed a winning Simplex/Semiduplex saint's own minor hours *do*
 * carry proper/Common antiphons, not the plain ferial default — a real
 * liturgical fact, not an app gap. Any sanctoral winner is therefore
 * eligible here; it's `resolveMinorHourAntiphon` and the chapter lookup
 * that decide, per hour, whether anything's actually been authored for
 * that id (falling through to the weekday default when not). Until
 * 2026-08 this was gated at duplex-majus+ (the same threshold Lauds'
 * own *psalmody* override uses, hours/lauds.ts's getPsalmodyOverrideFor)
 * — that threshold remains correct for the *psalmody* override
 * specifically (a much bigger authored-content commitment, still
 * majus+-only), but was wrongly reused here as if it were a general
 * "is this saint's office strong enough" rule.
 * Also honors ALWAYS_OVERRIDE_TEMPORAL_IDS the same way
 * getPsalmodyOverrideFor does — a named temporal feast (`christ-the-
 * king`, `christmas-octave-sunday`) is eligible regardless of rank, since
 * it has no FeastClass to compare against in the first place.
 * Returns the id to look up, or `undefined` when nothing sanctoral or
 * named-temporal is happening today (a plain temporal day just stays on
 * its own weekday default, same as always).
 */
export function getMinorHourOverrideId(day: LiturgicalDay): string | undefined {
  const winner = resolveOfficeWinner(day);
  if (winner.kind === 'temporal' && (ALWAYS_OVERRIDE_TEMPORAL_IDS.has(winner.id) || isSeasonalProperSunday(day))) {
    return winner.id;
  }
  if (winner.kind === 'sanctoral') {
    return winner.id;
  }
  return undefined;
}

/**
 * "Tempore Paschali" — the reference engine's own window for Paschaltide
 * text changes. Deliberately the same three-season set as Compline's own
 * Marian-antiphon table (`data/hours/marian-antiphon-by-season.yml`'s
 * `eastertide`/`ascensiontide`/`pentecost` all mapping to Regina Caeli, not
 * just `eastertide` alone) — "Paschalis" runs through the end of the
 * Pentecost octave in both cases, not just to Ascension.
 *
 * RESOLVED (2026-08): the earlier version of this comment claimed only
 * Apostles/Martyr-Bishop/Several-Martyrs get a Paschaltide change at all,
 * and that Confessors/Virgins/Doctors never do. Live-querying settled
 * this more precisely, per the "St. Athanasius/allelúia" investigation
 * (TODO.md): the reference source (Commune/C1p.txt, C2p.txt, C2bp.txt,
 * C3p.txt, C3bp.txt) really does give *some* categories — Apostles,
 * Martyr, Martyr-Bishop, Several Martyrs, Pope-Martyrs — their own
 * wholesale-different Paschaltide text (often, not always, doubling the
 * alleluia as genuinely different content, confirmed by reading the raw
 * chain rather than guessing from the rendered page). But categories
 * *without* one of those (Confessor-Bishop/Doctor, Abbot, Virgin — all
 * three live-verified this pass: St. Athanasius, St. Robert, St.
 * Catherine of Siena) still change during this same window: the engine
 * mechanically appends a single ", allelúia"/", alleluia" to the closing
 * clause of the otherwise-unchanged base text. `appendPaschaltideAlleluia`
 * below models that fallback; the dedicated-chain categories are still
 * handled the older way, by trying a same-id `-paschaltide` file first
 * (only authored for `common-of-apostles` so far — the other four
 * dedicated-chain categories fall through to the mechanical suffix too
 * until someone authors their real wholesale text, which is a strictly
 * better approximation than rendering the bare non-Paschaltide default).
 */
export const PASCHALTIDE_SEASONS = new Set(['eastertide', 'ascensiontide', 'pentecost']);

/** Whether `season` falls within the same broad Paschaltide window
 * `PASCHALTIDE_SEASONS` already governs elsewhere in this file (Marian
 * antiphon, Common-category text, hymn doxology) — exported so
 * hours/lauds.ts's and hours/vespers.ts's own ferial-Preces omission can
 * share the identical boundary rather than redeclaring it. */
export function isPaschaltide(season: string): boolean {
  return PASCHALTIDE_SEASONS.has(season);
}

/**
 * Which seasonal office-content suffix (if any) a day's season maps to —
 * shared by Lauds' and Vespers' own resolveOffice, both of which fall
 * back to the plain weekday default when this is undefined (and both
 * check a per-feast/octave override first, ahead of this). Paschaltide
 * covers eastertide/ascensiontide/pentecost uniformly, matching the
 * source's own single "Pasch" block for both hours — no separate
 * Ascension/Pentecost-specific chapter/hymn exists there.
 */
export function seasonalOfficeSuffix(season: string): string | undefined {
  if (season === 'advent' || season === 'lent' || season === 'passiontide') {
    return season;
  }
  if (PASCHALTIDE_SEASONS.has(season)) {
    return 'paschaltide';
  }
  return undefined;
}

/**
 * The reference engine's mechanical Paschaltide fallback for a Common
 * antiphon with no dedicated wholesale-different text of its own: a
 * single ", allelúia."/", alleluia." tacked onto the closing clause,
 * text otherwise byte-identical to the non-Paschaltide default. Live-
 * verified across three unrelated categories (St. Athanasius/Confessor-
 * Bishop, St. Robert/Abbot, St. Catherine of Siena/Virgin) — never
 * doubled, and the app's stored antiphon text already carries the
 * incipit/full split as one string with an embedded "*"
 * (`splitNamedAntiphon`/`splitAntiphon`), so appending to the very end
 * only ever lands in the "full" half, matching the reference engine's own
 * behavior exactly (its *incipit*-only rendering, sung before the psalm,
 * never carries the suffix — only the closing, full-text rendering after
 * it does).
 *
 * Skips a language whose stored text already ends in "allelúia"/
 * "alleluia" — `common-of-pope-martyrs` is the one category this
 * actually matters for: its own stored files were, unavoidably, captured
 * from a live query already inside Paschaltide (its only two members'
 * fixed dates structurally can never be queried at any other real point
 * in the calendar without landing in the Sacred Triduum instead, where
 * they're always fully transferred and never render at all — see
 * TODO.md) — so what's stored there already *is* the Paschaltide text,
 * and blindly appending here would double up.
 *
 * Deliberately scoped to antiphons only, not capitula: a capitulum's own
 * closing versicles get the same suffix in the reference engine too
 * (confirmed, St. Robert's Terce capitulum), but that text is one
 * embedded R./V. blob per language, not a clean appendable tail, and
 * reproducing that safely wasn't attempted this pass — see TODO.md.
 */
function appendPaschaltideAlleluia(resolved: ResolvedText): ResolvedText {
  const suffixByLang: Partial<Record<string, string>> = { la: 'allelúia', en: 'alleluia' };
  const text: Partial<Record<string, string>> = { ...resolved.text };
  for (const [lang, suffix] of Object.entries(suffixByLang)) {
    const t = text[lang];
    if (!t || /allelú?[ij]a\.?\)?\.?\s*$/i.test(t)) {
      continue;
    }
    text[lang] = `${t.replace(/\.\s*$/, '')}, ${suffix}.`;
  }
  return { ...resolved, text };
}

/** Applies appendPaschaltideAlleluia only when the day actually falls in
 * Paschaltide and there's real text to append it to — the shared guard
 * both resolveMinorHourAntiphon's Common fallback and getBenedictusAntiphon
 * use, so neither has to repeat the two checks inline. */
export function withPaschaltideAlleluia(resolved: ResolvedText, day: LiturgicalDay): ResolvedText {
  if (!PASCHALTIDE_SEASONS.has(day.season)) {
    return resolved;
  }
  if (resolved.status.la === 'missing' && resolved.status.en === 'missing') {
    return resolved;
  }
  return appendPaschaltideAlleluia(resolved);
}

// The reference engine's own `getanthoras()` (specials.pl): when a saint
// has no dedicated per-hour minor-hour antiphon of its own, one is
// derived from that saint's 5-antiphon Lauds/Vespers set (`[Ant Laudes]`,
// which for most saints is `@:Ant Vespera`) by fixed index — Prime takes
// the first (the same antiphon as the first psalm-group), Terce/Sext the
// second/third, None the fifth (the Laudate antiphon); the fourth
// (canticle) antiphon is never used for a minor hour. vu's own
// `LaudsPsalmodyOverride` already stores that same 5-antiphon set in that
// exact order (`groups[0..2]`, `canticle`, `laudate`), so once a saint's
// Lauds proper is authored, no separate per-hour file is needed for this
// tier — same "mechanism first, content incrementally" pattern as
// everywhere else in this codebase.
const MINOR_HOUR_LAUDS_ANTIPHON_INDEX: Record<string, number> = { prime: 0, terce: 1, sext: 2, none: 4 };

export function deriveMinorHourAntiphonFromLauds(hourId: string, overrideId: string): ResolvedText | undefined {
  const index = MINOR_HOUR_LAUDS_ANTIPHON_INDEX[hourId];
  if (index === undefined) {
    return undefined;
  }
  const lauds = getLaudsPsalmodyOverride(overrideId);
  if (!lauds) {
    return undefined;
  }
  const antiphon = index === 4 ? lauds.laudate.antiphon : lauds.groups[index]?.antiphon;
  if (!antiphon) {
    return undefined;
  }
  return verifiedText(antiphon);
}

/** A Little Hour's (or Prime's) plain per-weekday antiphon, overridden by
 * a duplex-majus+ feast's own proper (`${hourId}-antiphon-${id}`) when
 * authored, then by that saint's own Lauds/Vespers antiphon set (see
 * `deriveMinorHourAntiphonFromLauds` above — a real liturgical derivation,
 * not a guess), then by that saint's shared Common (`${hourId}-antiphon-
 * ${common}`, see SaintRecord's own doc comment) — tried first
 * in its Paschaltide-variant form (`${common}-paschaltide`)
 * when the day falls in Paschaltide and that variant has been authored,
 * per PASCHALTIDE_SEASONS's own doc comment — when neither of the first
 * two has been authored — same honest "not gated behind whether content
 * exists, just eligible to override at all" fallback as every other
 * override in this codebase: an eligible feast with none of these
 * authored yet just falls through to the plain weekday default silently.
 * The plain (non-`-paschaltide`) Common fallback itself still picks up a
 * seasonal change in Paschaltide — see `withPaschaltideAlleluia`. (The
 * derived-from-Lauds tier does not get that treatment — see TODO.md.)
 */
/** A minor hour's antiphon for the day's winner through the one lookup
 * (`lookupPartTiered`), or `undefined` when nothing is authored for it. The
 * Paschaltide Alleluia is appended to a Common's or a derived antiphon, but
 * not to a feast's own text or to a Paschaltide variant file. Shared with
 * Matins' `ferialPsalmodyThreeNocturns`, which has its own fallback. */
export function resolveMinorHourAntiphonCandidates(hourId: string, day: LiturgicalDay): (ResolvedText | undefined)[] {
  const found = lookupPartTiered({ day, hour: hourId as HourId, part: 'antiphon', temporalKeys: [] });
  if (!found) {
    return [undefined];
  }
  return [found.tier === 'derived' || (found.tier === 'common' && !found.paschalFile) ? withPaschaltideAlleluia(found.text, day) : found.text];
}

export function resolveMinorHourAntiphon(
  hourId: string,
  day: LiturgicalDay,
  weekdayDefault: Partial<Record<string, string>>,
): ResolvedText {
  // The plain weekday default (data/hours/{hour}-antiphons.yml) never
  // carries its own status field at all — always implicitly verified by
  // the file's own live-checked convention, not a guess. A saint never
  // borrows it.
  const fallback = isFeastWinner(day) ? { text: {}, status: { la: 'missing', en: 'missing' } } as ResolvedText : verifiedText(weekdayDefault);
  return firstAvailable(resolveMinorHourAntiphonCandidates(hourId, day), fallback);
}

/** Commons whose Lauds/Vespers chapter, responsory, hymn and versicle are
 * the engine's own byte-for-byte reuse of another Common's: a Confessor Pope
 * takes the Confessor Bishop's (live-verified, St. Leo II, 2026-07-03). Tried
 * after the Common's own files, so authoring a distinct bundle later wins. */
export const COMMON_BUNDLE_ALIAS: Record<string, string> = {
  'common-of-a-confessor-pope': 'common-of-a-confessor-bishop',
};

/** Fills a Common collect template's literal `{N}` placeholders with a
 * saint's own name(s) per language (SaintRecord.collectName) — the same
 * substitution the reference source's own Commune files perform
 * (`beáti N. Confessóris tui` etc.), just resolved at authoring-adjacent
 * read time here instead of duplicating the same template text once per
 * saint who shares it. Positional: the template's `{N}` occurrences fill
 * left-to-right from `names`, in document order — most templates have
 * one, a few (two co-named saints commemorated together) have two. */
export function substituteName(text: ResolvedText, name: { la: string[]; en: string[] }): ResolvedText {
  const substituted: Partial<Record<string, string>> = {};
  for (const [lang, t] of Object.entries(text.text)) {
    if (!t) {
      continue;
    }
    const values = lang === 'la' ? name.la : lang === 'en' ? name.en : undefined;
    if (!values) {
      substituted[lang] = t;
      continue;
    }
    let i = 0;
    substituted[lang] = t.replace(/\{N\}/g, () => values[i++] ?? '{N}');
  }
  return { text: substituted, status: text.status };
}

/**
 * The day's own collect — real for the vast majority of days (a temporal
 * winner always resolves, since all 52 Sunday collects are authored and
 * ferias inherit the governing Sunday's via calendar/temporal-id.ts), a
 * Common-template collect with the saint's own name substituted in when
 * they have no proper collect of their own but a `collectCommon` fallback
 * is authored (`SaintRecord.collectCommon`/`collectName`, e.g. St. Agatha
 * and St. Lucy — a proper antiphon but a Common-sourced collect, live-
 * verified), and honestly "missing" for the remaining days a saint wins
 * outright until either is authored. `collectCommon` is the *full*
 * `resolveCommon` id already (`collect-c2`, not `c2` — no suffix gets
 * appended, unlike `common` above), matching how the
 * `collect-c*.yml` files are actually named. Uses resolveOfficeWinner,
 * not the raw `day.winner` — see its own doc comment for why those two
 * differ on an octave day.
 */
export function getDayCollect(day: LiturgicalDay, hour?: HourId): ResolvedText {
  const winner = resolveOfficeWinner(day);
  // A handful of temporal ids (Lent's own ordinary ferias, its Ember days,
  // Ash Wednesday's week, Holy Week Monday) have a genuinely distinct Vespers
  // collect in the source ([Oratio 3], vs. Lauds' own [Oratio 2]); every
  // other hour keeps the base collect, matching the real rubric where the
  // minor hours repeat Lauds', not Vespers', collect. A temporal winner is
  // its own file, else the governing week's.
  const found = lookupPartTiered({
    day,
    hour: 'lauds',
    part: 'collect',
    // A feast may carry a distinct collect for this hour (`collect-<id>-<hour>`);
    // without one the base collect applies, as at Lauds.
    suffix: hour && hour !== 'lauds' ? hour : undefined,
    temporalKeys: winner.kind === 'temporal' ? [winner.id, resolveTemporalId(day.date)] : [],
  });
  if (found) {
    return found.text;
  }
  // No collect of its own: the Common's template with the saint's name.
  const saint = winner.kind === 'sanctoral' ? getSaintRecord(winner.id) : undefined;
  return saint?.collectCommon && saint.collectName
    ? substituteName(resolveCommon(saint.collectCommon), saint.collectName)
    : { text: {}, status: { la: 'missing', en: 'missing' } };
}

/** A Vigil (`common: common-of-a-vigil`) doesn't reuse its own antiphon
 * when merely commemorated — its own source file's `[Rule]` says "Versum
 * Feria" (borrow the plain ferial day's own antiphon/versicle instead),
 * confirmed live across six different real weekdays (see
 * data/hours/lauds-vigil-commemoration-antiphons.yml's own header for the
 * dates checked) — the antiphon quotes the Benedictus canticle in weekday
 * sequence (same pattern vespers-magnificat-antiphons.yml already uses
 * for the Magnificat), same text regardless of *which* vigil, and the
 * versicle is a single fixed text (`lauds-versicle-monday.yml`'s own,
 * confirmed identical even on a live Saturday, so genuinely constant, not
 * itself weekday-keyed despite superficially matching most weekdays'
 * plain ferial versicle). Sunday has no entry — a Vigil never reaches a
 * commemoration on an ordinary Sunday in this app's own precedence rules
 * either (calendar/commemorations.ts's `ordinary-sunday` branch
 * transfers it instead), confirmed live too. */
function vigilCommemorationAntiphon(weekday: Weekday): ResolvedText | undefined {
  const entry = vigilCommemorationAntiphons[weekday];
  return entry ? (entry.status ? { text: entry.antiphon, status: entry.status } : verifiedText(entry.antiphon)) : undefined;
}

/** A Vigil's commemoration: the weekday antiphon + fixed versicle borrowed
 * from the plain feria around the Vigil's own collect, whichever route
 * (proper collect or Common collect template) supplied that collect. */
function vigilBundle(common: string | undefined, weekday: Weekday, collect: ResolvedText): ResolvedText | undefined {
  if (common !== 'common-of-a-vigil') return undefined;
  const antiphon = vigilCommemorationAntiphon(weekday);
  return antiphon ? combineCommemorationBundle(antiphon, resolveCommon('lauds-versicle-monday'), collect) : undefined;
}

/** A commemoration that fell back to a bare collect has no antiphon or V/R:
 * a content gap, so it must not read as verified. */
function asDraft(t: ResolvedText): ResolvedText {
  const status: Partial<Record<string, 'verified' | 'draft' | 'missing'>> = {};
  for (const [lang, s] of Object.entries(t.status)) status[lang] = s === 'verified' ? 'draft' : s;
  return { ...t, status } as ResolvedText;
}

function combineCommemorationBundle(antiphon: ResolvedText, versicle: ResolvedText, collect: ResolvedText): ResolvedText {
  const text: Partial<Record<string, string>> = {};
  const status: Partial<Record<string, 'verified' | 'draft' | 'missing'>> = {};
  for (const lang of new Set([...Object.keys(antiphon.text), ...Object.keys(versicle.text), ...Object.keys(collect.text)])) {
    const parts = [antiphon, versicle, collect].map((t) => t.text[lang]).filter((t): t is string => !!t);
    if (parts.length === 0) continue;
    text[lang] = `Ant. ${parts[0] ?? ''}\n${parts[1] ?? ''}\n${parts[2] ?? ''}`.trim();
    const statuses = [antiphon.status[lang], versicle.status[lang], collect.status[lang]].filter(
      (s): s is 'verified' | 'draft' | 'missing' => !!s,
    );
    status[lang] = statuses.reduce((worst, s) => (STATUS_RANK[s] > STATUS_RANK[worst] ? s : worst), 'verified' as const);
  }
  return { text, status };
}

/** A commemorated saint's Vespers versicle / Magnificat antiphon for one
 * evening, through the one lookup with the saint as the winner. */
function saintVespersPart(saintId: string, part: 'versicle' | 'magnificat', variant: VespersVariant, day: LiturgicalDay): ResolvedText | undefined {
  const saint = getSaintRecord(saintId);
  if (!saint) return undefined;
  return lookupPartTiered({
    day,
    hour: 'vespers',
    part,
    variant,
    temporalKeys: [],
    winner: { kind: 'sanctoral', id: saintId, name: saint.name, rank: saint.rank },
  })?.text;
}

/** At Vespers the engine's commemoration takes the commemorated saint's
 * Magnificat antiphon and Versum of that very evening (First Vespers for a
 * feast that is tomorrow's, Second for today's), where Lauds takes Ant 2 /
 * Versum 2. The stored combined bundle is Lauds-shaped, so swap its Ant and
 * V/R lines for the evening's. */
function forVespersEvening(text: ResolvedText, commemoration: Extract<Commemoration, { kind: 'sanctoral' }>, day: LiturgicalDay): ResolvedText {
  const note = commemoration.vespersNote;
  if (!note) return text;
  const variant: VespersVariant = note === 'tomorrow' ? 'first' : 'second';
  const ant = saintVespersPart(commemoration.id, 'magnificat', variant, day);
  const vers = saintVespersPart(commemoration.id, 'versicle', variant, day);
  const paschal = PASCHALTIDE_SEASONS.has(day.season);
  const out: Partial<Record<string, string>> = { ...text.text };
  for (const lang of ['la', 'en'] as const) {
    const t = out[lang];
    if (!t) continue;
    const lines = t.split('\n');
    const ai = lines.findIndex((l) => l.startsWith('Ant.'));
    const vi = lines.findIndex((l, i) => i > ai && l.startsWith('V.'));
    const newAnt = ant?.text[lang];
    const newV = vers?.text[lang]?.split('\n').filter((l) => l.trim());
    const antLine = newAnt ? 'Ant. ' + (paschal ? ensureSingleAlleluia(newAnt, lang) : newAnt) : undefined;
    const vrLines =
      newV && newV.length >= 2
        ? [paschal ? ensureSingleAlleluia(newV[0]!, lang) : newV[0]!, paschal ? ensureSingleAlleluia(newV[1]!, lang) : newV[1]!].map((l, i) =>
            l.startsWith(i === 0 ? 'V.' : 'R.') ? l : (i === 0 ? 'V. ' : 'R. ') + l,
          )
        : undefined;
    if (ai < 0 || vi < 0 || !lines[vi + 1]?.startsWith('R.')) {
      // A bare collect (no Lauds-shaped bundle to rewrite): the evening's own
      // Magnificat antiphon and versicle are still the commemoration's
      // Ant. and V/R, so put them in front of the collect.
      const prefix = [...(antLine ? [antLine] : []), ...(vrLines ?? [])];
      if (prefix.length > 0) out[lang] = [...prefix, ...lines].join('\n');
      continue;
    }
    if (antLine) lines[ai] = antLine;
    if (vrLines) {
      lines[vi] = vrLines[0]!;
      lines[vi + 1] = vrLines[1]!;
    }
    out[lang] = lines.join('\n');
  }
  return { ...text, text: out };
}

/** A sanctoral commemoration's own rendering: the fuller Ant+V/R+collect
 * bundle (`${propers}-commemoration`, e.g. st-clare-commemoration.yml)
 * when authored — live-verified this is the real shape a commemoration
 * takes, not a bare collect — falling back to just the collect alone
 * (still labeled, unlike the old unlabeled bare-collect rendering this
 * replaces) when only that's been authored, and to an honestly labeled
 * "missing" block when neither has. Always labeled ("Commemoration of St.
 * X") so an unauthored one reads as "this saint's commemoration isn't
 * written up yet," not as a mystery blank prayer. A Vigil is a special
 * case within this same fallback chain: see vigilCommemorationAntiphon's
 * own doc comment. */
export function sanctoralCommemorationPart(
  commemoration: Extract<Commemoration, { kind: 'sanctoral' }>,
  day: LiturgicalDay,
  hour: 'lauds' | 'vespers',
): ResolvedPart {
  const weekday = day.weekday;
  const base = sanctoralCommemorationBase(commemoration, weekday);
  const evening = hour === 'vespers' && base.kind === 'preces' ? { ...base, text: forVespersEvening(base.text, commemoration, day) } : base;
  // A Common antiphon's literal "N." names the saint here as it does at the
  // Magnificat (getMagnificatAntiphon), where a Doctor commemorated at
  // Vespers otherwise read "beáte N." -- after forVespersEvening, which
  // swaps in the evening's own Magnificat antiphon, itself a Common's.
  const invocationName = getSaintRecord(commemoration.id)?.invocationName;
  return invocationName && evening.kind === 'preces' ? { ...evening, text: fillInvocationName(evening.text, invocationName) } : evening;
}

/** A feast name as it reads after "of": "of the Annunciation", "of the Vigil of ...". */
function withinSentence(name: string): string {
  return name.replace(/^The /, 'the ').replace(/^(Vigil|Translation|Octave Day) /, 'the $1 ');
}

/** A name that already begins "Commemoration of" (All Souls, St. Paul) is its own heading. */
function commemorationLabel(name: string): string {
  const own = name.replace(/^The (?=Commemoration of )/, '');
  return own.startsWith('Commemoration of ') ? own : `Commemoration of ${withinSentence(name)}`;
}

function commemorationLabelLa(nameLa: string | undefined): string | undefined {
  if (!nameLa) return undefined;
  return nameLa.startsWith('Commemorátio ') ? nameLa : `Commemorátio: ${nameLa}`;
}

function sanctoralCommemorationBase(
  commemoration: Extract<Commemoration, { kind: 'sanctoral' }>,
  weekday: Weekday,
): ResolvedPart {
  const label = commemorationLabel(commemoration.name);
  const labelLa = commemorationLabelLa(commemoration.nameLa);
  const saint = getSaintRecord(commemoration.id);
  if (saint?.propers) {
    const combined = resolveCommon(`commemoration-${saint.propers}`);
    if (combined.status.la !== 'missing' || combined.status.en !== 'missing') {
      return { kind: 'preces', text: combined, label, labelLa };
    }
    const properCollect = resolveCommon(`collect-${saint.propers}`);
    if (properCollect.status.la !== 'missing' || properCollect.status.en !== 'missing') {
      return { kind: 'preces', text: vigilBundle(saint.common, weekday, properCollect) ?? asDraft(properCollect), label, labelLa };
    }
  }
  if (saint?.collectCommon && saint.collectName) {
    const template = resolveCommon(saint.collectCommon);
    if (template.status.la !== 'missing' || template.status.en !== 'missing') {
      const collect = substituteName(template, saint.collectName);
      const vigil = vigilBundle(saint.common, weekday, collect);
      if (vigil) return { kind: 'preces', text: vigil, label, labelLa };
      const antiphon = resolveCommon(`commemoration-antiphon-${saint.common}`);
      const versicle = resolveCommon(`lauds-versicle-${saint.common}`);
      if (antiphon.status.la !== 'missing' || antiphon.status.en !== 'missing') {
        return { kind: 'preces', text: combineCommemorationBundle(antiphon, versicle, collect), label, labelLa };
      }
      return { kind: 'preces', text: asDraft(collect), label, labelLa };
    }
  }
  return { kind: 'preces', text: { text: {}, status: { la: 'missing', en: 'missing' } }, label, labelLa };
}

/** An octave commemoration's own rendering — the fuller "Commemoratio
 * Octavæ ..." Ant+V/R+collect bundle (`${id}-octave-commemoration`, e.g.
 * christmas-day-octave-commemoration.yml), same shape and fallback
 * pattern as sanctoralCommemorationPart. No per-saint `propers`
 * indirection needed: an octave commemoration's id already is the base
 * feast/saint id (`christmas-day`, `st-stephen-protomartyr`, ...),
 * matching the proper file's own id 1:1.
 *
 * Not every octave's source carries a distinct Ant+V/R+collect bundle —
 * live-checked against the reference engine: St. Lawrence, Immaculate
 * Conception, Corpus Christi, Pentecost, and the Patronage of St. Joseph
 * have no `[Octava]` section anywhere in their own octave window, unlike
 * Christmas/Nativity-BVM/Sacred-Heart/Ascension which do. For those,
 * fall back to the feast's own plain collect alone (checking both the
 * common and temporal proper stores, since a movable feast's collect
 * lives in the latter) — same "collect alone, still labeled" fallback
 * `sanctoralCommemorationPart` already uses — rather than rendering a
 * fully empty commemoration when a real collect exists to show. */
export function octaveCommemorationPart(commemoration: Extract<Commemoration, { kind: 'octave' }>): ResolvedPart {
  const label = `Commemoration of the Octave of ${withinSentence(commemoration.name)}`;
  const labelLa = commemoration.nameLa ? `Commemorátio Octávæ: ${commemoration.nameLa}` : undefined;
  const combined = resolveCommon(`commemoration-octave-${commemoration.id}`);
  if (combined.status.la !== 'missing' || combined.status.en !== 'missing') {
    return { kind: 'preces', text: combined, label, labelLa };
  }
  const commonCollect = resolveCommon(`collect-${commemoration.id}`);
  if (commonCollect.status.la !== 'missing' || commonCollect.status.en !== 'missing') {
    return { kind: 'preces', text: commonCollect, label, labelLa };
  }
  const temporalCollect = toResolvedText(getTemporalProper(`collect-${commemoration.id}`));
  if (temporalCollect.status.la !== 'missing' || temporalCollect.status.en !== 'missing') {
    return { kind: 'preces', text: temporalCollect, label, labelLa };
  }
  return { kind: 'preces', text: { text: {}, status: { la: 'missing', en: 'missing' } }, label, labelLa };
}

/** A temporal commemoration's own rendering — same fuller Ant+V/R+collect
 * shape as sanctoralCommemorationPart, for when a Sunday or privileged
 * feria with real standing of its own is commemorated in return after
 * losing outright to a Duplex+ sanctoral winner (calendar/commemorations.ts's
 * `ordinary-sunday`/`privileged-sunday`/`privileged-feria-minor` branches).
 * There's no separate `${id}-commemoration` proper-file convention for
 * temporal ids the way there is for saints, so this reuses the exact
 * antiphon/versicle the temporal day would have used had it won outright:
 * `${id}-benedictus-antiphon`/`${id}-magnificat-antiphon` (the same lookup
 * getBenedictusAntiphon/getMagnificatAntiphon use for a real temporal
 * winner) plus the plain weekday-keyed versicle every ferial/Sunday day
 * already falls back to when no override bundle applies. */
function temporalCommemorationPart(
  commemoration: Extract<Commemoration, { kind: 'temporal' }>,
  day: LiturgicalDay,
  hour: 'lauds' | 'vespers',
  variant: VespersVariant | undefined,
): ResolvedPart {
  // `commemoration.name` (set by calendar/vespers.ts) means this
  // commemoration's own date differs from `day`'s — `temporalLabel(day)`
  // would label the wrong day (see Commemoration's own doc comment).
  //
  // Otherwise, `commemoration.id` isn't necessarily `day`'s own plain
  // temporal id — e.g. an Ember day pushed alongside the day's ordinary
  // weekday commemoration (calendar/ember-days.ts's `applyEmberDay`) is a
  // *distinct* id from `resolveTemporalId(day.date)`, so `temporalLabel(day)`
  // (which only ever describes `day`'s own weekday/season, blind to which
  // id is actually being labeled) produced the same generic "Friday in the
  // Nth week after Trinity" text for both, silently duplicating the
  // ordinary-weekday commemoration's label onto the Ember one instead of
  // naming it "Ember Friday in September" — same id-aware lookup
  // day-label.ts's `collectCommemorations` already uses for the header
  // (fixed 2026-09-18, live-reported: a Duplex+ saint winning September
  // Ember Friday outright showed two identically-labeled commemorations).
  const emberName = emberDayLabel(commemoration.id);
  const namedFeast = emberName ? undefined : getTemporalFeastRecord(commemoration.id);
  const idLabel = emberName ?? displacedSundayLabel(commemoration.id, day.weekday) ?? (namedFeast ? biName(namedFeast.name, namedFeast.nameLa) : undefined) ?? temporalLabel(day);
  const label = commemorationLabel(commemoration.name ?? idLabel.en ?? '');
  const labelLa = commemorationLabelLa(commemoration.nameLa ?? idLabel.la);
  const collect = toResolvedText(getTemporalProper(`collect-${commemoration.id}`));
  // The antiphon the day would have had at the Benedictus or Magnificat had
  // it won. A commemoration carrying its own name is the evening's own day
  // losing Vespers to tomorrow's, so it belongs to the date before `day`'s.
  const ownDate = commemoration.name ? addDays(day.date, -1) : day.date;
  const part = hour === 'lauds' ? 'benedictus' : 'magnificat';
  const keys = gospelAntiphonKeys(commemoration.id, ownDate, weekdayOf(ownDate));
  // On Dec 17-23 the O Antiphon is already at the Magnificat, so Vespers
  // takes "Rorate" instead.
  const monthDay = ownDate.slice(5);
  const antiphonIds =
    hour === 'vespers' && monthDay >= '12-17' && monthDay <= '12-23'
      ? ['magnificat-antiphon-commemoration-advent']
      : keys.map((key) => `${part}-antiphon-${key}`);
  const candidates = antiphonIds.map((id) => toResolvedText(getTemporalProper(id)));
  const antiphon = candidates.find((t) => t.status.la !== 'missing' || t.status.en !== 'missing') ?? candidates[0]!;
  if (antiphon.status.la !== 'missing' || antiphon.status.en !== 'missing') {
    const versicleId =
      hour === 'lauds'
        ? `lauds-versicle-${day.weekday}`
        : day.weekday === 'saturday'
          ? 'vespers-versicle-saturday'
          : 'vespers-versicle-sunday-ferial';
    // The season's versicle where it has one, else the weekday's.
    const season = seasonalOfficeSuffix(day.season);
    let versicle = season ? lookupPart({ day, hour, part: 'versicle', temporalKeys: [season], ignoreWinner: true }) : resolveCommon(versicleId);
    let commemorationAntiphon = antiphon;
    if (hour === 'vespers') {
      // A day may name its own Vespers texts for when it is only commemorated,
      // different from those it uses when it holds the office. `-first` is the
      // evening before; a `name` marks today's own day losing the evening.
      const first = variant === 'first' && !commemoration.name;
      const own = (part: 'antiphon' | 'versicle') =>
        toResolvedText(getTemporalProper(`vespers-commemoration-${part}-${commemoration.id}${first ? '-first' : ''}`));
      const ownAntiphon = own('antiphon');
      const ownVersicle = own('versicle');
      if (ownAntiphon.status.la !== 'missing') commemorationAntiphon = ownAntiphon;
      if (ownVersicle.status.la !== 'missing') versicle = ownVersicle;
    }
    return { kind: 'preces', text: combineCommemorationBundle(commemorationAntiphon, versicle, collect), label, labelLa };
  }
  if (collect.status.la !== 'missing' || collect.status.en !== 'missing') {
    return { kind: 'preces', text: collect, label, labelLa };
  }
  return { kind: 'preces', text: { text: {}, status: { la: 'missing', en: 'missing' } }, label, labelLa };
}

/**
 * The day's own collect, plus one more per commemoration (calendar/
 * types.ts's LiturgicalDay.commemorations) — Lauds/Vespers say all of
 * these in sequence, unlike the Little Hours' single getDayCollect.
 *
 * Simplification, not yet corrected: real practice compresses this into
 * one "Orémus" and lets only the *last* collect close with the full
 * doxology, with earlier ones trailing straight into the next ("And:").
 * Each collect file (the collect sections of data/<lang>/propers/*.yml, the per-saint
 * *-collect.yml files) already bakes in its own "Orémus."/"Per Dóminum...
 * Amen." for the single-collect case every other hour uses today, and
 * stripping that back out per-collect to chain them properly would need
 * text surgery this doesn't attempt — so on a commemorated day, each
 * collect here renders as its own complete, separate block instead.
 *
 * An octave commemoration skips rendering its own block here only when
 * it's the *specific* octave whose content resolveOfficeWinner already
 * substituted as the primary collect above (same
 * `day.temporalCategory === 'ordinary-feria'` gate, same
 * `resolveActiveOctave` pick — see resolveOfficeWinner's own doc
 * comment) — rendering it again would be a redundant repeat. Every
 * *other* simultaneously-active octave still gets its own block: e.g.
 * Aug 17, St. Lawrence's own elevated closing day and the Assumption's
 * ordinary day 3 genuinely overlap — Lawrence's own content governs the
 * primary collect (the higher-ranked of the two, resolveActiveOctave's
 * own pick), but the Assumption's octave is still real and distinct, not
 * a duplicate of Lawrence's, so it still renders its own commemoration
 * block here (once authored). On a day the temporal identity itself
 * keeps real standing (the Christmas Octave's own stacking days, e.g.
 * Dec 26-31), resolveOfficeWinner never substitutes anything, so no
 * octave is skipped and every active one renders here — the only place
 * those four octaves' real "Commemoratio Octavæ ..." content surfaces.
 */
export function getDayCollects(day: LiturgicalDay, hour: 'lauds' | 'vespers', variant?: VespersVariant): ResolvedPart[] {
  const parts: ResolvedPart[] = [{ kind: 'prayer', text: getDayCollect(day, hour) }];
  // Mirrors resolveOfficeWinner's own gate: an octave only actually
  // supplied the primary collect when the day's winner itself wasn't a
  // real sanctoral feast (or one of the ALWAYS_OVERRIDE_TEMPORAL_IDS) —
  // otherwise the winner's own content stood on its own (e.g. St.
  // Bernard, Aug 20, outright beats the Assumption octave's threshold)
  // and the octave still needs its own commemoration block below.
  // Uses resolveOfficeWinner's own octave selection, including the
  // privileged-feria branch (octaveGoverningPrivilegedDay): Advent's
  // privileged ferias inside the Immaculate Conception's octave (Dec 9,
  // 10, 12, 14) hand the office to the octave too, so it must not also
  // be commemorated.
  const substitutedOctaveId =
    day.winner.kind !== 'sanctoral' &&
    // The second test is Jan 3/4: an always-override id that still yields to the octave day.
    (!ALWAYS_OVERRIDE_TEMPORAL_IDS.has(day.winner.id) || resolveOfficeWinner(day) !== day.winner)
      ? (day.temporalCategory === 'ordinary-feria' ? resolveActiveOctave(day.date) : octaveGoverningPrivilegedDay(day))?.id
      : undefined;
  for (const commemoration of sortCommemorations(day, day.commemorations)) {
    if (commemoration.kind === 'temporal') {
      parts.push(temporalCommemorationPart(commemoration, day, hour, variant));
    } else if (commemoration.kind === 'sanctoral') {
      parts.push(sanctoralCommemorationPart(commemoration, day, hour));
    } else if (commemoration.kind === 'octave' && commemoration.id !== substitutedOctaveId) {
      parts.push(octaveCommemorationPart(commemoration));
    }
  }
  return parts;
}

const SUFFRAGE_IDS = ['lauds-suffrage-cross', 'lauds-suffrage-bvm', 'lauds-suffrage-joseph', 'lauds-suffrage-apostles', 'lauds-suffrage-peace'];
const SUFFRAGE_LABELS: Record<string, string> = {
  'lauds-suffrage-cross': 'Commemoration of the Holy Cross',
  'lauds-suffrage-bvm': 'Commemoration of the Blessed Virgin Mary',
  'lauds-suffrage-joseph': 'Commemoration of St. Joseph',
  'lauds-suffrage-apostles': 'Commemoration of the Holy Apostles Peter and Paul',
  'lauds-suffrage-peace': 'For Peace',
};

/**
 * The four fixed Tridentine suffrages (Holy Cross, BVM, Joseph, Ss. Peter
 * & Paul, Peace), said after the day's collect(s) — shared by Lauds and
 * Vespers (live-verified 2026-08-25: Monastic Tridentinum 1617 renders
 * the identical "Suffragium" block, same four antiphons/prayers, after
 * *both* hours, not just Lauds — vu previously only had this mechanism
 * wired up at Lauds, an honest content gap rather than a deliberate
 * Lauds-only design). `omitOnDouble` gates the whole set at once (real
 * practice: suffrages drop on a Double-or-higher feast) — see below for
 * the caveat on what real practice also suppresses them for that isn't
 * modeled.
 */
export function resolveSuffrages(
  day: LiturgicalDay,
  omitOnDouble: boolean | undefined,
  hourId: 'lauds' | 'vespers' = 'lauds',
): ResolvedPart[] {
  // isDoubleOrHigher only ever looks at a sanctoral rank — Christ the
  // King is modeled as a named temporal winner (see
  // ALWAYS_OVERRIDE_TEMPORAL_IDS above) with no FeastClass to check at
  // all, so it needs its own explicit inclusion here. Confirmed live:
  // "Suffragium{omittitur}" — the whole set drops, same as any other
  // Double-or-higher day.
  const isChristTheKing = day.winner.kind === 'temporal' && day.winner.id === 'christ-the-king';
  // Any other named temporal feast with its own record rank of Duplex or
  // higher (Epiphany, Ascension, Pentecost, ...) drops them the same way.
  const temporalRank = day.winner.kind === 'temporal' ? temporalDayRank(day.winner.id, day.weekday) : undefined;
  const isHighTemporal = temporalRank !== undefined && isAtLeast(temporalRank, 'duplex');
  // Confirmed live against Monastic Tridentinum 1617 directly (this
  // isn't a Tridentine-1906-only quirk -- the same exclusions hold
  // under the app's own primary rubric track): suffrages are omitted
  // *entirely* during Advent, Christmastide, and Passiontide (not all
  // of Lent -- ordinary Lent ferias still get them, checked directly
  // against 2026-02-20; only the last two weeks), and on any day
  // within an active octave, however low that octave's own rank is
  // -- checked directly against day 3 of St. Lawrence's own
  // (Semiduplex) octave, which still omits them despite being well
  // below the Duplex+ rank threshold below.
  const isSeasonallyExcluded = day.season === 'advent' || day.season === 'christmastide' || day.season === 'passiontide';
  const isWithinAnOctave = activeOctavesFor(day.date).length > 0;
  if (omitOnDouble && (isDoubleOrHigher(day.winner) || isChristTheKing || isHighTemporal || isSeasonallyExcluded || isWithinAnOctave)) {
    return [];
  }
  // Throughout the rest of Paschaltide, the whole ordinary 5-suffrage set
  // below collapses into a single alleluia-form "Suffragium Paschale" —
  // live-verified against both Monastic Tridentinum 1617 and Tridentine
  // 1906 directly (a plain Eastertide feria, 2026-04-20), byte-identical
  // between the two tracks. Checked after the omit-entirely gate above
  // (an active octave/Double+/Advent-Christmastide-Passiontide already
  // drops suffrages regardless of season, unaffected by this) but before
  // the ordinary per-suffrage filtering below, since this replaces that
  // filtering outright rather than adjusting it.
  if (isPaschaltide(day.season)) {
    return [{ kind: 'preces', text: resolveCommon(`${hourId}-suffrage-paschale`) }];
  }
  // "Of the Holy Cross" is the real *ferial*-office suffrage, sourced
  // from Tridentine 1906/1910 (a different track than the other four,
  // which come from Monastic 1617 -- that track has no Cross suffrage
  // at Lauds at all) -- live-verified against a plain ferial win, a
  // plain Sunday win, a low-rank saint's own win (even bare Simplex),
  // and Marian Saturday: Cross shows only when the bare temporal
  // feria itself is what's being prayed -- the exact *opposite* of
  // "Sunday or a feast of the Lord." In this app's own vocabulary,
  // that's `!isSundayOrFeast(day)` (the same ferial/festive split
  // Prime's capitulum already keys off) with one more exclusion for a
  // named temporal identity like Marian Saturday, which isn't Sunday
  // or a sanctoral winner either but still isn't a bare ferial office.
  const showCross = !isSundayOrFeast(day) && !(day.winner.kind === 'temporal' && getTemporalFeastRecord(day.winner.id));
  // "Of the Blessed Virgin Mary" is omitted specifically when the
  // day's own office is already Marian (would be redundant to
  // suffrage Mary again on her own day) -- confirmed live on Marian
  // Saturday (Simplex-strength, so it reaches this far rather than
  // being excluded outright above); the only case this app currently
  // has of a day using the Marian common below the suffrage-omitting
  // Duplex+ threshold (every actual Marian *feast* modeled so far is
  // Duplex-majus+ and already returns above).
  const isMarianSaturday = day.winner.kind === 'temporal' && day.winner.id === 'marian-saturday';
  const ids = SUFFRAGE_IDS.filter((id) => {
    if (id === 'lauds-suffrage-cross') return showCross;
    if (id === 'lauds-suffrage-bvm') return !isMarianSaturday;
    return true;
  });
  return ids.map((id) => ({
    kind: 'preces' as const,
    text: resolveCommon(id),
    label: SUFFRAGE_LABELS[id],
  }));
}

/**
 * Lauds' Benedictus antiphon, resolved the same way as getDayCollect: a
 * per-saint `${propers}-antiphon` (already authored during the sanctoral
 * pull, sourced from each saint's own raw [Ant 1] — see e.g.
 * st-lawrence-antiphon.yml) for a sanctoral winner, `${id}-benedictus-
 * antiphon` (not authored yet for any temporal id — resolves "missing",
 * same pending convention as everywhere else) for a temporal one, then
 * `saint.common` (`benedictus-antiphon-${common}.yml`,
 * see SaintRecord's own doc comment) when neither exists — run through
 * `withPaschaltideAlleluia` on the way out, so both a Common-category
 * Benedictus antiphon and a saint's own unique `${propers}-antiphon` pick
 * up the same seasonal suffix its Prime/Terce/Sext/None counterparts do
 * (see PASCHALTIDE_SEASONS's own doc comment) — confirmed necessary, not
 * just symmetrical, by Exaltation of the Holy Cross (Sept 14) reusing
 * Finding of the Holy Cross's (May 3) proper antiphon file wholesale: that
 * file's own base text is season-neutral precisely so this suffix can be
 * added back only when the reused date is actually in Paschaltide
 * (2026-09-13). Uses resolveOfficeWinner, not
 * the raw `day.winner` — on an octave day this is the octave's own
 * feast's antiphon (live-verified: St. Lawrence's "In cratícula", not the
 * commemorated St. Clare's, and not the plain temporal day's), not a
 * *commemorated* saint's, which is a separate, weaker standing (see
 * getDayCollects/sanctoralCommemorationPart).
 */
/** The ids a temporal day's Benedictus or Magnificat antiphon is filed under,
 * most to least specific. An Advent week's ferias have their own, and Dec 21
 * and 23 one by date; otherwise the week file (the Sunday's) serves. A named
 * day (an Ember day) keeps its own file ahead of the week's. */
function gospelAntiphonKeys(id: string, date: string, weekday: Weekday): string[] {
  const week = resolveTemporalId(date);
  const advent = id === week && week.startsWith('advent-') ? [`advent-${date.slice(5)}`, ...(weekday === 'sunday' ? [] : [`${week}-${weekday}`])] : [];
  return [...advent, id, week];
}

export function getBenedictusAntiphon(day: LiturgicalDay): ResolvedText {
  const winner = resolveOfficeWinner(day);
  const found = lookupPartTiered({
    day,
    hour: 'lauds',
    part: 'benedictus',
    temporalKeys: winner.kind === 'temporal' ? gospelAntiphonKeys(winner.id, day.date, day.weekday) : [],
  });
  if (!found) {
    return { text: {}, status: { la: 'missing', en: 'missing' } };
  }
  return winner.kind === 'sanctoral' && !found.paschalFile && (found.tier === 'proper' || found.tier === 'common')
    ? withPaschaltideAlleluia(found.text, day)
    : found.text;
}

/**
 * Prime's Lectio Brevis (the short reading after the Rule of St. Benedict
 * reading, `data/hours/prime.yml`'s own `prime-lectio-per-annum`
 * slot) — a real gap found live (2026-09-15, Seven Sorrows of the BVM):
 * this slot had no per-feast override at all, always showing the generic
 * ordinary-time default even on a real Duplex+ feast with its own proper
 * reading. Three tiers, precedence matching getBenedictusAntiphon's own
 * proper-then-common shape, with a season tier added beneath it:
 *
 * 1. A saint's own proper `${propers}-lectio-prima`, or (for the one
 *    temporal id that has one, Christ the King — `10-DU.txt`'s own
 *    `[Lectio Prima]`, Col 1:19-20) `${winnerId}-lectio-prima` via
 *    `getTemporalProperWithFallback`, same lookup every other temporal
 *    proper already uses. The reference engine's `[Lectio Prima]` tag is
 *    present for ~36 saints/feasts total across `Sancti/*.txt` (confirmed
 *    2026-09-15) — comparatively rare, not every Duplex+ feast has one.
 * 2. Her Common category's own `prime-lectio-${common}`
 *    (13 of the ~14 numbered Commune files carry their own `[Lectio
 *    Prima]` too — confirmed 2026-09-15 while chasing why the old
 *    per-annum default text turned out to actually be Common-of-a-
 *    Confessor content that had been hardcoded as the universal default
 *    instead of properly scoped here). Keyed on `common`, like every
 *    other Common-tier lookup in this file.
 * 3. The day's own season (`prime-lectio-${adv,nat,epi,quad,
 *    quad5,pasch,asc,pent}`) — real, live season data
 *    (`calendar/temporal.ts`'s `resolveSeason`). Septuagesima/
 *    Trinitytide/Corpus-Christi/Sacred-Heart have no entry here on
 *    purpose: `Psalterium/Special/Prima Special.txt` genuinely has no
 *    Lectio-Brevis tag for those seasons, same "absence is the real
 *    answer" pattern as `prime-chapter-responsory-by-season.yml`.
 * 4. `prime-lectio-per-annum` (2 Thess 3:5, the source's own real
 *    `[Per Annum]` tag) as the final default.
 */
const PRIME_LECTIO_BREVIS_SEASON: Partial<Record<string, string>> = {
  advent: 'adv',
  christmastide: 'nat',
  epiphanytide: 'epi',
  lent: 'quad',
  passiontide: 'quad5',
  eastertide: 'pasch',
  ascensiontide: 'asc',
  pentecost: 'pent',
};

export function getPrimeLectioBrevis(day: LiturgicalDay): ResolvedText {
  const seasonSuffix = PRIME_LECTIO_BREVIS_SEASON[day.season];
  const winner = resolveOfficeWinner(day);
  // Christ the King (10-DU.txt) is the one temporal id with a real own
  // [Lectio Prima]; a temporal winner is its own file, else the governing
  // week's. A saint's own, then his Common's, then the time's own reading.
  const temporal = winner.kind === 'temporal' ? [winner.id, resolveTemporalId(day.date)] : [];
  const found = lookupPartTiered({
    day,
    hour: 'prime',
    part: 'lectio',
    seasonalForSaints: true,
    temporalKeys: [...temporal, seasonSuffix, 'per-annum'].filter((k): k is string => !!k),
  });
  return found?.text ?? resolveCommon('prime-lectio-per-annum');
}

/**
 * Vespers' Magnificat antiphon — mirrors getBenedictusAntiphon's lookup
 * order exactly (temporal id, then a saint's own `${propers}-magnificat-
 * antiphon`, then their Common category's `magnificat-antiphon-${common}`,
 * both run through `withPaschaltideAlleluia` the same way), but with two
 * real differences: a bare ferial weekday (Mon-Sat) has actual content to
 * fall back to —
 * data/hours/vespers-magnificat-antiphons.yml's classic "quote the
 * Magnificat's own text in sequence" set — which Benedictus has no
 * equivalent of; and the O Antiphons below, checked before either the
 * temporal or sanctoral branch even runs.
 *
 * `withPaschaltideAlleluia` applied to the weekday fallback too, by
 * analogy with the Common-category treatment above; not independently
 * confirmed for this specific case.
 *
 * The O Antiphons (Dec 17-23) are checked first, unconditionally —
 * ahead of *both* the per-week `${winner.id}-magnificat-antiphon` file
 * and a real sanctoral winner's own antiphon, deliberately: this is the
 * app's own design choice (2026-08-30 user instruction), not a
 * reconstruction of any single historical rite's rubric — the reference
 * engine itself doesn't do this uniformly (its own Dec 20/21 live query
 * shows St. Thomas's own antiphon instead, see vespers-o-antiphons.yml's
 * header), but this app deliberately gives the O Antiphon absolute
 * priority for this one specific text slot on these seven dates,
 * regardless of who otherwise wins the day. Every other part of the
 * office (chapter/responsory/hymn/versicle/collect, Lauds' own Benedictus
 * antiphon) is untouched by this — a saint who wins Dec 17-23 (St.
 * Thomas, Dec 21) still gets everything else that comes with winning,
 * just not this one slot. This also means a saint's own real Magnificat
 * antiphon, once authored, is permanently unreachable on one of these
 * seven dates under *this* calendar's own construction — deliberately
 * accepted, since a saint's real antiphon is still worth having on file
 * for a differently-constructed calendar (e.g. a future user-editable
 * one) even where the shipped calendar's own precedence never surfaces
 * it here.
 */
function magnificatWeekdayDefault(day: LiturgicalDay): ResolvedText | undefined {
  const weekdayDefault = vespersMagnificatAntiphons[day.weekday];
  if (!weekdayDefault) {
    return undefined;
  }
  const resolved = weekdayDefault.status
    ? { text: weekdayDefault.antiphon, status: weekdayDefault.status }
    : verifiedText(weekdayDefault.antiphon);
  return withPaschaltideAlleluia(resolved, day);
}

export function getMagnificatAntiphon(day: LiturgicalDay, vespersVariant?: VespersVariant, eveningDate?: string): ResolvedText {
  const winner = resolveOfficeWinner(day);
  // The engine keys the later post-Pentecost Sundays' First Vespers
  // Magnificat by calendar month-week (Aug-Nov), not by Pentecost count
  // (calendar/month-week-id.ts), so that id is tried before the Easter-
  // offset one.
  const monthWeek = vespersVariant === 'first' && day.weekday === 'sunday' ? monthWeekId(day.date) : undefined;
  const found = lookupPartTiered({
    day,
    hour: 'vespers',
    part: 'magnificat',
    variant: vespersVariant,
    // The O Antiphon belongs to the evening's own calendar date, which differs
    // from `day.date` when this evening anticipates tomorrow's First Vespers
    // (Saturday Dec 19 is "O radix Jesse" even though it opens Advent IV).
    date: eveningDate,
    temporalKeys:
      winner.kind === 'temporal' ? [...(monthWeek ? [`month-week-${monthWeek}`] : []), ...gospelAntiphonKeys(winner.id, day.date, day.weekday)] : [],
    // A ferial day, and a Vigil (whose `[Rule]` always borrows the weekday's
    // own antiphon), take the weekday's Magnificat antiphon.
    fallback: () => magnificatWeekdayDefault(day),
  });
  if (!found) {
    return { text: {}, status: { la: 'missing', en: 'missing' } };
  }
  const saint = winner.kind === 'sanctoral' ? getSaintRecord(winner.id) : undefined;
  const antiphon =
    saint && !found.paschalFile && (found.tier === 'proper' || found.tier === 'common') ? withPaschaltideAlleluia(found.text, day) : found.text;
  return saint?.invocationName ? fillInvocationName(antiphon, saint.invocationName) : antiphon;
}

/** Replaces a Common antiphon's literal "N." with the saint's own name
 * (`SaintRecord.invocationName`). */
function fillInvocationName(text: ResolvedText, name: { la: string; en: string }): ResolvedText {
  const filled: Partial<Record<string, string>> = { ...text.text };
  for (const lang of ['la', 'en'] as const) {
    const t = filled[lang];
    if (t) filled[lang] = t.replace(/\bN\./g, name[lang]);
  }
  return { ...text, text: filled };
}

export function verifiedText(text: Partial<Record<string, string>>): ResolvedText {
  const status: Partial<Record<string, 'verified'>> = {};
  for (const lang of Object.keys(text)) {
    status[lang] = 'verified';
  }
  return { text, status };
}

const STATUS_RANK = { verified: 0, draft: 1, missing: 2 } as const;

// The marker convention Divinum Officium's own source data uses for a
// hymn's variable final stanza: hymni.pl's gethymn() checks whether the raw
// hymn text contains a literal asterisk, and if a doxology name was found
// for today, replaces everything from that asterisk onward with the
// resolved doxology text; otherwise the original text (asterisk and all)
// stands. Ported here as a literal "* " at the start of the stanza's own
// first line, on a new paragraph. This replaces continua's earlier approach
// of splitting each hymn into a separate body file plus a
// "*-doxology-per-annum.yml" file: that pushed a per-hymn authoring
// decision ("does this file need splitting?") onto whoever wrote each
// proper/Common hymn, and proved to actually just get skipped in practice
// (lookupPart's proper/Common hymns never split their doxology at
// all, silently baking in whatever ending happened to be correct on the one
// date they were live-queried). One marker, one function, always called —
// a hymn with no marker (a genuinely fixed ending, e.g. Ave Maris Stella,
// Verbum Supernum Prodiens) just passes through unchanged, exactly like the
// source's own conditional substitution.
const DOXOLOGY_MARKER = '\n\n* ';

/**
 * Splices a season/feast/Common-specific doxology into a hymn's text where
 * its own marker (`DOXOLOGY_MARKER` above) sits, or leaves the hymn
 * completely unchanged when no marker is present (a fixed, non-swappable
 * ending) or no override applies for today (`getHymnDoxologyOverrideId`
 * returned `undefined` — the hymn's own marker-delimited default stands,
 * with the marker itself stripped for display). Safe to call on every
 * hymn — ferial, proper, Common, or octave alike — regardless of whether
 * that particular hymn happens to carry the marker.
 */
export function substituteDoxology(hymn: ResolvedText, override: ResolvedText | undefined): ResolvedText {
  const text: Partial<Record<string, string>> = {};
  const status: Partial<Record<string, 'verified' | 'draft' | 'missing'>> = {};
  for (const lang of Object.keys(hymn.text)) {
    const original = hymn.text[lang];
    const markerIndex = original?.indexOf(DOXOLOGY_MARKER) ?? -1;
    if (!original || markerIndex === -1) {
      text[lang] = original;
      status[lang] = hymn.status[lang];
      continue;
    }
    const before = original.slice(0, markerIndex);
    const ownEnding = original.slice(markerIndex + DOXOLOGY_MARKER.length);
    const overrideText = override?.text[lang];
    text[lang] = `${before}\n\n${overrideText ?? ownEnding}`;
    const hymnStatus = hymn.status[lang] ?? 'missing';
    const overrideStatus = overrideText ? (override?.status[lang] ?? 'missing') : hymnStatus;
    status[lang] = STATUS_RANK[overrideStatus] > STATUS_RANK[hymnStatus] ? overrideStatus : hymnStatus;
  }
  return { text, status };
}

/** Splits a bilingual antiphon (one string per language, each with an
 * embedded "*") into its incipit and full forms, per language — each
 * prefixed "Ant. " inline, the same way "V."/"R." are baked directly into
 * versicle text rather than rendered as a separate UI marker.
 *
 * Takes the antiphon's real status and carries it through to both
 * outputs unchanged — previously hardcoded `verified` on everything it
 * touched regardless of the source's actual status (`verifiedText()`),
 * so a `draft` antiphon (e.g. St. Scholastica's, self-translated — see
 * TODO.md) silently lost its "unverified draft text" marker
 * (`src/ui/styles.css`'s `.text-draft`, a dashed underline + tooltip)
 * the moment it passed through here — which every antiphon does, since
 * this is the shared incipit/full split used by every hour. */
export function splitNamedAntiphon(antiphon: ResolvedText): {
  incipit: ResolvedText;
  full: ResolvedText;
} {
  const incipitText: Partial<Record<string, string>> = {};
  const fullText: Partial<Record<string, string>> = {};
  const incipitStatus: Partial<Record<string, 'verified' | 'draft' | 'missing'>> = {};
  const fullStatus: Partial<Record<string, 'verified' | 'draft' | 'missing'>> = {};
  for (const [lang, t] of Object.entries(antiphon.text)) {
    if (!t) {
      continue;
    }
    const split = splitAntiphon(t);
    incipitText[lang] = `Ant. ${split.incipit}`;
    fullText[lang] = `Ant. ${split.full}`;
    const status = antiphon.status[lang] ?? 'missing';
    incipitStatus[lang] = status;
    fullStatus[lang] = status;
  }
  return { incipit: { text: incipitText, status: incipitStatus }, full: { text: fullText, status: fullStatus } };
}

/** The antiphon actually shown *before* a psalm/canticle: full text on a
 * Double-rank winner or higher, incipit only below that (see
 * `isDoubleOrHigher`'s own doc comment for the underlying rule) — the one
 * idiom every hour's psalmody independently repeated (`splitNamedAntiphon`
 * + `isDoubleOrHigher(...) ? full : incipit`) before being centralized
 * here. The closing repeat after the psalm/canticle is always `full`,
 * unconditionally, at each call site — this helper only decides the
 * opening. */
export function openingAntiphon(antiphon: ResolvedText, winner: DayWinner): ResolvedText {
  const { incipit, full } = splitNamedAntiphon(antiphon);
  // The Office of the Dead never doubles its antiphons but says each in full
  // before its psalm, whatever the day's rank.
  return isDoubleOrHigher(winner) || isOfficeOfTheDead(winner) ? full : incipit;
}

/** Fixed wording, same as lauds.ts's weekday-canticle Gloria Patri —
 * appended after every psalm (hours/index.ts) except during the Sacred
 * Triduum. Not "verified" via verifiedText() because it's boilerplate
 * used everywhere, not a sourced proper text. */
const GLORIA_PATRI: BilingualText = {
  la: 'Glória Patri, et Fílio, * et Spirítui Sancto.\nSicut erat in princípio, et nunc, et semper, * et in sǽcula sæculórum. Amen.',
  en: 'Glory be to the Father, and to the Son, * and to the Holy Ghost.\nAs it was in the beginning, is now, * and ever shall be, world without end. Amen.',
};

/** What a day's rubrics change in the ordinary shape of the hours -- the one
 * place the "this day omits or replaces the standard text" rules live, so no
 * hour builder asks "is this the Triduum?" itself. A day that changes
 * nothing gets the plain defaults.
 *
 * Today only the Sacred Triduum (calendar/temporal.ts's isInTriduum) and
 * All Souls' Day set anything. Fields are added as a rite needs them. */
export interface DayRubrics {
  /** The closing Gloria Patri after a psalm or canticle; `undefined` means
   * it is omitted entirely, not merely reworded. */
  gloriaPatri: ResolvedText | undefined;
  /** The opening "Deus in adjutorium ... Glória Patri" versicle of an hour
   * (its Gloria is baked into the fixed text, so it goes whole). */
  openingVersicle: boolean;
  /** Matins' opening block (versicle, Domine labia, Ps 3, Invitatory, hymn):
   * all of it, only the Invitatory (the Office of the Dead), or none. */
  matinsOpening: 'full' | 'invitatory' | 'none';
  /** The Te Deum and its versicle after Matins' last reading. */
  teDeum: boolean;
  /** Matins' short litany (Kyrie, Pater noster) before its collect. */
  matinsLitany: boolean;
  /** Replaces the ordinary closing of an hour (Domine exaudi, Benedicamus
   * Domino) when set. */
  closing: ResolvedText | undefined;
  /** Compline's closing Marian antiphon. */
  marianAntiphon: boolean;
  /** Which ordo file the little hours and Compline follow: the Office of the
   * Dead has its own (`data/hours/<hour>-dead.yml`), a list of parts like any
   * other hour's. `undefined` is the ordinary ordo. */
  ordoVariant: 'dead' | undefined;
  /** The Marian antiphon closing Lauds. (The Triduum has always kept it
   * there; only the Office of the Dead drops it.) */
  laudsMarianAntiphon: boolean;
  /** The Preces or short litany before the collect at Lauds and Vespers. */
  hourPreces: boolean;
  /** The "Domine exaudi" versicle closing Lauds. */
  closingVersicle: boolean;
  /** The suffrages after the collect at Lauds and Vespers. */
  suffrages: boolean;
}

const PLAIN_RUBRICS = (): DayRubrics => ({
  gloriaPatri: verifiedText(GLORIA_PATRI),
  openingVersicle: true,
  matinsOpening: 'full',
  teDeum: true,
  matinsLitany: true,
  closing: undefined,
  marianAntiphon: true,
  ordoVariant: undefined,
  laudsMarianAntiphon: true,
  hourPreces: true,
  closingVersicle: true,
  suffrages: true,
});

/** Whether `winner` keeps the Office of the Dead (a feast record with
 * `office: dead`). */
export function isOfficeOfTheDead(winner: DayWinner): boolean {
  return winner.kind === 'sanctoral' && getSaintRecord(winner.id)?.office === 'dead';
}

export function resolveDayRubrics(day: LiturgicalDay): DayRubrics {
  if (isInTriduum(day.date)) {
    return { ...PLAIN_RUBRICS(), gloriaPatri: undefined, openingVersicle: false, matinsOpening: 'none', marianAntiphon: false };
  }
  // The Office of the Dead: "Requiem gloria" in place of the Gloria Patri
  // after every psalm and canticle, no hymn, Te Deum or short litany, and its
  // own closing.
  if (isOfficeOfTheDead(resolveOfficeWinner(day))) {
    return {
      gloriaPatri: resolveCommon('requiem-gloria-patri'),
      openingVersicle: false,
      matinsOpening: 'invitatory',
      teDeum: false,
      matinsLitany: false,
      closing: resolveCommon('requiem-conclusio'),
      marianAntiphon: false,
      ordoVariant: 'dead',
      laudsMarianAntiphon: false,
      hourPreces: false,
      closingVersicle: false,
      suffrages: false,
    };
  }
  return PLAIN_RUBRICS();
}

/** The closing Gloria Patri for a psalm, or `undefined` when the day omits it. */
export function resolveGloriaPatri(day: LiturgicalDay): ResolvedText | undefined {
  return resolveDayRubrics(day).gloriaPatri;
}

// The responsory's own closing Gloria is a DIFFERENT rule from the psalm/
// canticle one above: wider window (all of Passiontide, Passion Sunday
// through Holy Saturday -- `season === 'passiontide'` already covers
// exactly that span, no separate date-window helper needed), and it
// doesn't apply to a Sancti (saint) feast's own day even within that
// window -- live-verified: St. Joseph (Duplex I, 2027-03-19, landing in
// Passiontide that year) keeps "In manus tuas"'s Gloria at Compline, while
// an ordinary ferial day in the same window (2027-03-15) omits it, at both
// Compline and Prime's chapter-responsory.
//
// Every currently-authored responsory -- Gloria-bearing or already
// Gloria-free (e.g. lauds-responsory-passiontide.yml, a genuinely
// different proper-of-season chant, not a stripped copy of the ordinary
// one) -- ends the same way regardless: a short "R. [repetenda]" after
// the verse, then (only when shown) this same fixed Gloria line, then
// always a final "R. [full repetenda]" line. So the two forms differ by
// exactly one known, fixed-wording line -- omitting it is a filter, not a
// data migration.
const RESPONSORY_GLORIA_LINE: BilingualText = {
  la: 'V. Glória Patri, et Fílio, * et Spirítui Sancto.',
  en: 'V. Glory be to the Father, and to the Son, * and to the Holy Ghost.',
};

export function omitResponsoryGloria(day: LiturgicalDay): boolean {
  return day.season === 'passiontide' && day.winner.kind !== 'sanctoral';
}

/** Strips the responsory's closing Gloria line from `text` when the day
 * calls for its omission (see omitResponsoryGloria); returns `text`
 * unchanged otherwise. Safe to call on already-Gloria-free text (e.g. the
 * proper-of-season responsories) -- the line just won't be found. */
export function resolveResponsory(text: ResolvedText, day: LiturgicalDay): ResolvedText {
  if (!omitResponsoryGloria(day)) {
    return text;
  }
  const stripped: Partial<Record<string, string>> = {};
  for (const [lang, t] of Object.entries(text.text)) {
    const gloriaLine = RESPONSORY_GLORIA_LINE[lang];
    stripped[lang] = t && gloriaLine ? t.split('\n').filter((line) => line !== gloriaLine).join('\n') : t;
  }
  return { ...text, text: stripped };
}
