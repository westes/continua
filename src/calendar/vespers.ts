// First vs. Second Vespers: whether an evening hour (Vespers, Compline)
// belongs to *today* (Second Vespers, closing today's own office) or
// anticipates *tomorrow* (First Vespers of a higher-ranking day) — e.g.
// Alma Redemptoris Mater starting at Compline the Saturday evening before
// Advent I, not on Advent Sunday itself. See calendar/commemorations.ts for
// the sibling temporal-vs-sanctoral decision this mirrors.
//
// Same reconstruction caveat as commemorations.ts/temporal-categories.yml:
// best-effort, not sourced from a primary text for this era, expect
// corrections.
import type { Commemoration, DayWinner, LiturgicalDay } from './types';
import { isChristmastideFeria, resolveDay, withoutRepeats } from './index';
import { resolveTemporalId } from './temporal-id';
import { resolveActiveOctave, octaveGoverningPrivilegedDay, type ActiveOctave } from './octaves';
import { addDays } from './date-math';
import { easterOffsetOf, isSeasonWithOneTemporalCycle } from './temporal';
import { compareFeastClass, isAtLeast, minimumOutrightWinningRank } from './commemorations';
import { temporalLabel } from './day-label';
import { getSaintRecord } from './feasts';
import { getTemporalFeastRecord } from './temporal-feasts';

/**
 * Fixed/movable "feasts of the Lord" load-bearing elsewhere in this app
 * (season boundaries, hours/marian-antiphon.ts's Candlemas window) but not
 * yet modeled as real sanctoral/occurring entries — listed explicitly here
 * so they still participate in First Vespers eligibility, rather than
 * silently having none. Not a general mechanism, just this short, known
 * list; a real sanctoral entry for any of these would make this
 * redundant for that one date once added.
 */
function isMajorFixedFeastOfTheLord(isoDate: string): boolean {
  const monthDay = isoDate.slice(5);
  if (monthDay === '12-25' || monthDay === '01-01' || monthDay === '01-06' || monthDay === '02-02') {
    return true; // Christmas, Circumcision (live-checked 2026-12-03: Dec 31 yields to it), Epiphany, Candlemas
  }
  const offset = easterOffsetOf(isoDate);
  return offset === 0 || offset === 39 || offset === 60 || offset === 68; // Easter, Ascension, Corpus Christi, Sacred Heart
}

/** The octave whose office governs a temporal day (an octave interior or
 * closing day standing in for the season's feria), if any. An octave day
 * competes at Vespers by its own `wins` rank, and only its closing day has
 * First Vespers (engine: "No prima Vespera" on interior octave days). */
function governingOctave(day: LiturgicalDay): ActiveOctave | undefined {
  if (day.winner.kind === 'sanctoral') {
    return undefined;
  }
  return day.temporalCategory === 'ordinary-feria' ? resolveActiveOctave(day.date) : octaveGoverningPrivilegedDay(day);
}

/** Is an evening that stays on its own day a Second Vespers? A feria has
 * none: its evening is simply Vespers. Sundays, saints, ranked temporal feasts
 * and octave days do. */
export function hasSecondVespers(day: LiturgicalDay): boolean {
  const feast = day.winner.kind === 'temporal' ? getTemporalFeastRecord(day.winner.id) : undefined;
  return (
    day.winner.kind !== 'temporal' ||
    day.weekday === 'sunday' ||
    !!feast?.rank ||
    // Easter week's days share Easter's own office rather than ranking.
    !!feast?.officeFrom ||
    !!governingOctave(day)
  );
}

/** Does this day's evening claim First Vespers at all (for the day *after* it)? */
function hasFirstVespers(day: LiturgicalDay): boolean {
  if (day.weekday === 'sunday' || isMajorFixedFeastOfTheLord(day.date)) {
    return true;
  }
  // Live-verified (2026-08): Ss. Cyriacus/Largus/Smaragdus (Aug 8, plain
  // Semiduplex) claims First Vespers over St. Donatus's Aug 7 — "Vespera
  // de sequenti" in the real Monastic 1617 engine. Originally thought
  // Semiduplex was the actual cutoff, but re-verified 2026-08-25: St.
  // Zephyrinus (Aug 26, plain Simplex) likewise claims First Vespers over
  // St. Louis's Aug 25 (also Simplex) — "Vespera de sequenti; nihil de
  // præcedenti" — so *any* real sanctoral winner, however low-ranked,
  // clears this bar; there's no rank floor at all, only the separate
  // keepsOwnSecondVespers question of whether the day *before* it
  // outranks the claim. Every FeastClass (including `vigil`, untested
  // directly but the same "lowest tier" logic) now qualifies.
  if (day.winner.kind === 'temporal' && getTemporalFeastRecord(day.winner.id)?.firstVespers) {
    return true;
  }
  return day.winner.kind === 'sanctoral';
}

/** The three feasts that follow Christmas, Dec 26-28. */
function isInChristmasOctave(isoDate: string): boolean {
  const monthDay = isoDate.slice(5);
  return monthDay >= '12-26' && monthDay <= '12-28';
}

/** Does this day keep its own Second Vespers regardless of what tomorrow is?
 * `privileged-sunday`, `privileged-feria-major`/`-major-commemorating` (Ash
 * Wednesday, Holy Week: no saint ever beats them by day), and a major fixed
 * feast of the Lord all stay genuine, rank-independent absolutes here — each already has its own live-verified Vespers behavior
 * (St. Gregory the Great keeping his own Vespers into a privileged Lent
 * Sunday, etc.) that doesn't come from a rank comparison and shouldn't be
 * disturbed by one. The other privileged ferias are not: they
 * yield at their own daytime threshold, see the branch below.
 *
 * `ordinary-sunday` is the one exception, and only when today's own winner
 * is still the bare Sunday (not already a sanctoral winner that beat the
 * Sunday outright — that case is decided by the sanctoral-vs-sanctoral/
 * Saturday-side comparisons in `resolveEveningDay` instead). An ordinary
 * Sunday should behave like any other day for *this* question rather than
 * being a special absolute: it keeps its own Second Vespers only if tomorrow
 * doesn't have a real sanctoral winner ranked at or above
 * `commemorations.ts`'s `minimumOutrightWinningRank('ordinary-sunday')`
 * (`duplex`) — the same, already-verified threshold that lets a plain Duplex
 * win an ordinary Sunday's daytime office outright (St. Anthony Abbot).
 * Treating every Sunday as absolute here, regardless of rank, was the actual
 * bug behind 2026-09-13 (ordinary Sunday) wrongly keeping Second Vespers
 * over 2026-09-14's Exaltation of the Holy Cross, `duplex-majus`. */
function keepsOwnSecondVespers(today: LiturgicalDay, tomorrow: LiturgicalDay): boolean {
  if (isMajorFixedFeastOfTheLord(today.date)) {
    return true;
  }
  // The Office of the Dead is said whole, its Vespers included, whatever
  // tomorrow's rank.
  if (today.winner.kind === 'sanctoral' && getSaintRecord(today.winner.id)?.office === 'dead') {
    return true;
  }
  // A bare privileged feria (an Advent, Lent or Passion weekday, an Ember
  // Saturday, Easter-octave Saturday...) has no claim against tomorrow's
  // Sunday: Saturday evening is First Vespers of that Sunday (engine, e.g.
  // 2026-12-05 "Dominica II Adventus", 2027-04-03 "Dominica in Albis",
  // 2027-05-15 "Dominica Pentecostes", all "Vespera de sequenti").
  if (today.winner.kind === 'temporal' && tomorrow.weekday === 'sunday' && today.temporalCategory !== 'privileged-sunday') {
    return false;
  }
  // A feria with a daytime threshold (Christmastide's, an Ember day, Advent's,
  // Lent's/Passiontide's privileged ferias) has no claim against a following
  // saint who would beat it by day: it yields the evening at that same
  // threshold (reference engine: a feria's rank is below a Duplex's in
  // concurrence), and a lower saint is only commemorated. When a saint won
  // today's office instead, the saint-vs-saint comparison in
  // `resolveEveningDay` decides, not the feria underneath (Divino Afflatu and
  // Tridentine 1910, live-checked 2026-12-03: Ambrose, Lucy, Becket, Silvester,
  // Gabriel, Cyril all yield to a higher or octave-closing tomorrow). Exception,
  // matching all three engine versions: the Duplex II. classis saints of the
  // Christmas octave (Stephen, John, Innocents) keep their own evening.
  if (
    today.temporalCategory === 'privileged-feria-minor' ||
    today.temporalCategory === 'privileged-feria-ember' ||
    today.temporalCategory === 'privileged-feria-advent' ||
    today.temporalCategory === 'privileged-feria'
  ) {
    if (today.winner.kind === 'sanctoral') {
      return isAtLeast(today.winner.rank, 'duplex-2-classis');
    }
    const tierThreshold = minimumOutrightWinningRank(today.temporalCategory)!;
    return !(tomorrow.winner.kind === 'sanctoral' && isAtLeast(tomorrow.winner.rank, tierThreshold));
  }
  if (today.temporalCategory !== 'ordinary-sunday') {
    return (
      today.temporalCategory === 'privileged-sunday' ||
      today.temporalCategory === 'privileged-feria-major' ||
      today.temporalCategory === 'privileged-feria-major-commemorating'
    );
  }
  if (today.winner.kind === 'sanctoral') {
    // Stephen, John and Innocents keep their own evening on the Sunday too,
    // as they do on the octave's weekdays above.
    return isInChristmasOctave(today.date) && isAtLeast(today.winner.rank, 'duplex-2-classis');
  }
  const threshold = minimumOutrightWinningRank('ordinary-sunday')!;
  return !(tomorrow.winner.kind === 'sanctoral' && isAtLeast(tomorrow.winner.rank, threshold));
}

/**
 * Today lost the evening to tomorrow's First Vespers — is today still
 * commemorated there? Not if it's Simplex or a Vigil (or a bare temporal winner,
 * with no standing of its own — same "no standing to defend" idea
 * commemorations.ts's `ordinary-feria` case already uses during the
 * day). Live-verified:
 *   - Aug 8 -> 9 (Ss. Cyriaci/Largi/Smaragdi, Semiduplex, before an
 *     ordinary Sunday): today loses the evening, today is still
 *     commemorated ("commemoratio de præcedenti").
 *   - Aug 7 -> 8 (St. Donatus, Simplex, before Ss. Cyriaci/etc.): today
 *     loses the evening and is *not* commemorated ("nihil de
 *     præcedenti") — pins down the Simplex exclusion specifically for
 *     this direction.
 *
 * A `temporal` loser (an `ordinary-sunday`/`privileged-feria`/
 * `privileged-feria-minor` that lost to a following Duplex+ sanctoral
 * winner — see `keepsOwnSecondVespers`) is commemorated the same way its
 * daytime office already is (`commemorations.ts`'s matching branches push a
 * `{kind: 'temporal', ...}` commemoration, rendered by
 * `resolve-common.ts`'s `temporalCommemorationPart`) — except `ordinary-
 * feria`, which has no standing of its own to defend either way, same idea
 * as the Simplex exclusion above.
 */
function commemorationOfDisplacedPredecessor(today: LiturgicalDay): Commemoration | undefined {
  const loser = today.winner;
  if (loser.kind === 'sanctoral') {
    if (loser.rank === 'simplex' || loser.rank === 'vigil') {
      return undefined;
    }
    return { kind: 'sanctoral', id: loser.id, name: loser.name, nameLa: loser.nameLa, rank: loser.rank, vespersNote: 'today' };
  }
  const feast = getTemporalFeastRecord(loser.id);
  if (feast?.firstVespers) {
    // A named movable feast with its own Vespers (the Lenten Passion feasts)
    // has real standing even though its day's category is a bare feria.
    return { kind: 'temporal', id: loser.id, name: feast.name, nameLa: feast.nameLa };
  }
  if (today.temporalCategory === 'ordinary-feria') {
    return undefined;
  }
  const label = temporalLabel(today);
  const commemoration: Commemoration = { kind: 'temporal', id: loser.id, name: label.en, nameLa: label.la };
  return isChristmastideFeria(commemoration, today.weekday) ? undefined : commemoration;
}

/**
 * Today keeps its own Second Vespers regardless — is tomorrow still
 * commemorated there? Unlike the reverse direction above, Simplex is
 * NOT excluded here: live-verified Aug 24 -> 25 (St. Bartholomew,
 * Duplex II. classis, keeps his own evening; St. Louis, Simplex, on
 * Aug 25) still reads "commemoratio de sequenti" — the same asymmetry
 * this file's earlier version only guessed at by symmetry with the
 * other direction and flagged as unverified. Also verified with a
 * non-Simplex loser: Jul 25 -> 26 (St. James, Duplex II. classis, kept
 * second Vespers regardless; St. Anne, Duplex, loses the evening but is
 * still commemorated).
 *
 * `winner` (today's own, the one actually keeping this evening) can
 * refuse the commemoration outright via its own record's
 * `forbidsSuccessorCommemoration` — the feast-side mirror of the
 * day-side privilege calendar/commemorations.ts already models (see that
 * field's own doc comment, on both SaintRecord and TemporalFeastRecord,
 * for why this is a flag rather than a rank threshold). Checked on
 * whichever kind of record `winner` actually is — set today only on
 * `sacred-heart` (a `temporal` winner), the live-verified case that
 * motivated this field; every sanctoral saint is still unset, a no-op
 * until a specific date is verified and flagged.
 */
function commemorationOfDisplacedSuccessor(winner: DayWinner, loser: DayWinner): Commemoration | undefined {
  if (loser.kind !== 'sanctoral') {
    return undefined;
  }
  const forbids =
    winner.kind === 'sanctoral' ? getSaintRecord(winner.id)?.forbidsSuccessorCommemoration : getTemporalFeastRecord(winner.id)?.forbidsSuccessorCommemoration;
  if (forbids) {
    return undefined;
  }
  return { kind: 'sanctoral', id: loser.id, name: loser.name, nameLa: loser.nameLa, rank: loser.rank, vespersNote: 'tomorrow' };
}

function tagVespersFrom(tomorrow: LiturgicalDay): LiturgicalDay {
  if (tomorrow.winner.kind !== 'sanctoral') {
    return tomorrow;
  }
  return { ...tomorrow, winner: { ...tomorrow.winner, vespersFrom: 'firstVespersOfTomorrow' } };
}

/** The one place the same-season rule lives: a day of Advent or Lent
 * (Passiontide included) is never commemorated while another day of that same
 * season is the one celebrated. It is a property of the final commemoration
 * list, not of whichever producer (the displaced winner, carried-over
 * commemorations) put an entry there — a saint's displaced Advent feria
 * slipped past when the rule was only a check on the winner pair. */
function withoutSameSeasonTemporal(list: Commemoration[], today: LiturgicalDay, governing: LiturgicalDay): Commemoration[] {
  if (!isSeasonWithOneTemporalCycle(today.season) || governing.winner.kind !== 'temporal' || governing.season !== today.season) {
    return list;
  }
  return list.filter((c) => c.kind !== 'temporal');
}

/** The ordinary anticipation path: tag tomorrow's identity, then layer in
 * today's commemoration if it's eligible (see
 * commemorationOfDisplacedPredecessor). Not used by the
 * isMajorFixedFeastOfTheLord override below — whether Christmas/
 * Easter/etc. commemorate the day they're displacing is a separate,
 * unverified question (these may well suppress it the way
 * privileged-sunday/privileged-feria-major do during the day — see
 * commemorations.ts), so it deliberately doesn't inherit this behavior. */
function anticipated(today: LiturgicalDay, tomorrow: LiturgicalDay): LiturgicalDay {
  const taggedWithFeria = tagVespersFrom(tomorrow);
  // Tomorrow's own feria (the one its saint displaces by day) has no First
  // Vespers, so it is not commemorated the evening before; only today's is
  // (engine, Divino Afflatu 1954 and Tridentine 1910, 2026-12-02: "Feria IV"
  // alone, not Thursday's). Every unnamed temporal commemoration on tomorrow's
  // list renders under tomorrow's own label, so all of them go; today's carry
  // a name and stay. A displaced Sunday, or a named movable feast with its own
  // First Vespers, stays.
  const tagged =
    tomorrow.weekday === 'sunday'
      ? taggedWithFeria
      : { ...taggedWithFeria, commemorations: taggedWithFeria.commemorations.filter((c) => !(c.kind === 'temporal' && !c.name && !getTemporalFeastRecord(c.id)?.firstVespers)) };
  // A plain temporal day yielding to tomorrow's Sunday (or other temporal
  // feast) is not commemorated there (engine: Saturday Dec 5 -> "Dominica II
  // Adventus", no commemoration line).
  const temporalToTemporal = today.winner.kind === 'temporal' && tomorrow.winner.kind === 'temporal';
  const commemoration = temporalToTemporal ? undefined : commemorationOfDisplacedPredecessor(today);
  if (!commemoration) {
    return { ...tagged, commemorations: withoutSameSeasonTemporal(tagged.commemorations, today, tagged) };
  }
  const carried = temporalToTemporal ? [] : carriedOverCommemorations(today, tagged, commemoration);
  // Assembled in final order: tomorrow's commemorations, today's winner,
  // today's carried commemorations, then every octave last.
  const all = withoutRepeats(withoutSameSeasonTemporal([...tagged.commemorations, commemoration, ...carried], today, tagged));
  const ordered = [...all.filter((c) => c.kind !== 'octave'), ...all.filter((c) => c.kind === 'octave')];
  return { ...tagged, commemorations: ordered, commemorationsOrdered: true };
}

/**
 * The displaced day's own commemorations (e.g. the Sunday under an octave
 * day that then loses the evening to tomorrow's higher feast) follow the
 * displaced winner at tomorrow's First Vespers, in the order they had that
 * day. General rule: a temporal commemoration (a Sunday or privileged feria
 * with real standing) always carries; a sanctoral one only at Semiduplex or
 * higher (a Simplex is dropped, as for the displaced winner itself).
 * Octave-kind commemorations are independent of both kinds and carry no rank
 * to test, so they always carry -- except the octave whose own day is the
 * displaced winner, which would otherwise appear twice. Anything already
 * present (tomorrow's own list, the winner) is skipped.
 */
function carriedOverCommemorations(today: LiturgicalDay, tomorrowTagged: LiturgicalDay, displacedWinner: Commemoration): Commemoration[] {
  const seen = new Set<string>(
    [...tomorrowTagged.commemorations, displacedWinner, tomorrowTagged.winner].map((c) => `${c.kind}:${c.id}`),
  );
  const out: Commemoration[] = [];
  for (const c of today.commemorations) {
    if (c.kind === 'octave') {
      const winnerOctaveId = today.winner.kind === 'sanctoral' ? getSaintRecord(today.winner.id)?.propers : undefined;
      if (winnerOctaveId === c.id || seen.has(`octave:${c.id}`)) {
        continue;
      }
      seen.add(`octave:${c.id}`);
      out.push(c);
      continue;
    }
    if (c.kind === 'sanctoral' && !isAtLeast(c.rank, 'semiduplex')) {
      continue;
    }
    let carried: Commemoration;
    if (c.kind === 'temporal') {
      // Today's own temporal winner is already the displaced commemoration;
      // an unnamed temporal entry relabels to the very same day, so skip it
      // (engine, 2026-03-23: "Feria Secunda" once, not twice).
      if (today.temporalCategory === 'ordinary-feria' || displacedWinner.kind === 'temporal') {
        continue;
      }
      const label = temporalLabel(today);
      carried = { kind: 'temporal', id: c.id, name: label.en, nameLa: label.la };
    } else {
      carried = { ...c, vespersNote: 'today' };
    }
    const key = `${carried.kind}:${carried.id}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(carried);
  }
  return out;
}

/**
 * Resolves which day's identity actually governs this evening's office.
 * Returns `resolveDay(isoDate)` unchanged unless tomorrow has First
 * Vespers *and* today doesn't keep its own Second Vespers regardless — in
 * which case returns tomorrow's `LiturgicalDay`, with `vespersFrom:
 * 'firstVespersOfTomorrow'` set on its winner (if sanctoral) so callers
 * can tell the difference from an ordinary day. Either way, whichever side
 * doesn't govern the evening is folded into the returned day's own
 * `commemorations` when it's eligible (see
 * commemorationOfDisplacedPredecessor/-Successor) — except under the
 * isMajorFixedFeastOfTheLord override just below, which doesn't apply
 * that at all yet.
 *
 * One deliberate absolute exception, caught by a failing test: a day on
 * `isMajorFixedFeastOfTheLord`'s list always wins tomorrow's Vespers,
 * *before* checking whether today would otherwise keep its own — Easter
 * displaces even Holy Saturday's privileged-feria status (the classic
 * case: the Vigil already belongs to Easter, not to Holy Saturday), and
 * would likewise displace an actual Sunday if one ever landed on Dec 24 or
 * an Ember Saturday. This is why it's a short, explicit list rather than a
 * threshold: these particular days are understood to be *absolute*.
 *
 * When neither side is covered by an absolute case and both today and
 * tomorrow have a real sanctoral winner, the rubric's actual rule applies:
 * direct rank comparison, with today keeping its own Second Vespers only if
 * it *strictly* outranks tomorrow — an exact tie goes to tomorrow ("a
 * Capitulo fit de sequenti cum commemoratione praecedentis"). Note this
 * checks tomorrow's actual *winner*, not merely whether tomorrow's calendar
 * weekday is Sunday — a plain Duplex can itself outright win an ordinary
 * Sunday's daytime office (see commemorations.ts's header comment, e.g. St.
 * Anne beating an ordinary Sunday on 2026-07-26), in which case it's that
 * Duplex's own rank being compared, not some notion of "Sunday's rank".
 * When tomorrow's winner is genuinely a Sunday (a `temporal` winner), today's
 * sanctoral rank of `duplex`+ claims the evening (`saintHoldsOffSunday`, the
 * Monastic 1617 / Tridentine 1906 rule, matching the daytime threshold) and
 * the Sunday is commemorated. For any other non-sanctoral tomorrow the older
 * `duplex-2-classis` fallback below still applies.
 */
/** A Simplex or Vigil ends at Vespers: it has no Second Vespers and is not
 * commemorated in the evening office of its own day (a bare feria likewise
 * has no standing there). Applies to today's side only; tomorrow's Simplex
 * commemoration (live-verified Aug 24 to 25) is untouched. */
function endsAtVespers(day: LiturgicalDay): boolean {
  return (
    day.winner.kind === 'sanctoral' &&
    (day.winner.rank === 'simplex' || day.winner.rank === 'vigil') &&
    getSaintRecord(day.winner.id)?.office !== 'dead'
  );
}

function withoutLowRankSanctoral(list: Commemoration[]): Commemoration[] {
  return list.filter((c) => !(c.kind === 'sanctoral' && (c.rank === 'simplex' || c.rank === 'vigil')));
}

/** Today's evening when a Simplex/Vigil winner has ended and tomorrow claims
 * nothing: the plain feria's own Vespers, with the saint gone. */
function ferialEvening(today: LiturgicalDay): LiturgicalDay {
  return {
    ...today,
    winner: { kind: 'temporal', id: resolveTemporalId(today.date) },
    commemorations: withoutLowRankSanctoral(today.commemorations),
  };
}

/** The Sunday underneath a temporal vigil that takes a Sunday's office by
 * day: Advent IV under the Vigil of Christmas, and under the Vigil of the
 * Epiphany the Sunday whose texts it already borrows. */
const SUNDAY_UNDER_VIGIL: Record<string, Pick<LiturgicalDay, 'temporalCategory'> & { id: string }> = {
  'vigil-of-christmas': { id: 'advent-4', temporalCategory: 'privileged-sunday' },
  'vigil-of-epiphany': { id: 'christmas-octave-sunday', temporalCategory: 'ordinary-sunday' },
};

/**
 * Tomorrow as the evening before sees it. A vigil begins at Matins, so it has
 * no First Vespers and is not commemorated the evening before (decided
 * 2026-12-23; all of 1617, Tridentine 1906 and Divino Afflatu agree). Every
 * evening rule reads tomorrow through this, so none needs its own vigil case.
 * A saint sharing the day with a vigil takes the day's place for this
 * purpose; a weekday temporal vigil claims nothing anyway.
 */
function asSeenTheEveningBefore(day: LiturgicalDay): LiturgicalDay {
  const commemorations = day.commemorations.filter((c) => !(c.kind === 'sanctoral' && c.rank === 'vigil'));
  const { winner } = day;
  if (winner.kind === 'sanctoral' && winner.rank === 'vigil') {
    const saint = commemorations.find((c) => c.kind === 'sanctoral');
    if (saint?.kind === 'sanctoral') {
      const { id, name, nameLa, rank } = saint;
      return { ...day, winner: { kind: 'sanctoral', id, name, nameLa, rank }, commemorations: commemorations.filter((c) => c !== saint) };
    }
    const id = resolveTemporalId(day.date);
    return { ...day, winner: { kind: 'temporal', id }, commemorations: commemorations.filter((c) => !(c.kind === 'temporal' && c.id === id)) };
  }
  const sunday = winner.kind === 'temporal' && day.weekday === 'sunday' ? SUNDAY_UNDER_VIGIL[winner.id] : undefined;
  if (sunday) {
    return {
      ...day,
      temporalCategory: sunday.temporalCategory,
      winner: { kind: 'temporal', id: sunday.id },
      commemorations: commemorations.filter((c) => !(c.kind === 'temporal' && c.id === sunday.id)),
    };
  }
  return { ...day, commemorations };
}

export function resolveEveningDay(isoDate: string): LiturgicalDay {
  const day = resolveEveningDayUnfiltered(isoDate);
  // At Vespers a Simplex or Vigil on today's side is not listed, and that
  // covers a transferred-away one too (a feria is never a sanctoral
  // candidate, so it cannot appear here). The note is a footnote of the
  // daytime record; non-evening hours keep it.
  const away = day.transferredAway;
  if (away && (away.candidate.rank === 'simplex' || away.candidate.rank === 'vigil')) {
    return { ...day, transferredAway: undefined };
  }
  return day;
}

function resolveEveningDayUnfiltered(isoDate: string): LiturgicalDay {
  const today = resolveDay(isoDate);
  const tomorrow = asSeenTheEveningBefore(resolveDay(addDays(isoDate, 1)));

  if (isMajorFixedFeastOfTheLord(tomorrow.date)) {
    return tagVespersFrom(tomorrow);
  }

  // An octave day governing today competes by the octave's own rank: against
  // another octave day tomorrow (ties stay with the incumbent), and, on its
  // closing day, against tomorrow's Sunday at that Sunday's own threshold
  // (engine: Aug 22 octave day of the Assumption keeps Second Vespers over
  // the following Sunday, which is commemorated).
  const todayFeast = today.winner.kind === 'temporal' ? getTemporalFeastRecord(today.winner.id) : undefined;
  const todayFeastRank = todayFeast?.firstVespers ? todayFeast.rank : undefined;
  const tomorrowFeast = tomorrow.winner.kind === 'temporal' ? getTemporalFeastRecord(tomorrow.winner.id) : undefined;
  const tomorrowFeastRank = tomorrowFeast?.firstVespers ? tomorrowFeast.rank : undefined;
  const todayOctave = governingOctave(today);
  const tomorrowOctave = governingOctave(tomorrow);
  let octaveDecision: boolean | undefined;
  // A ranked feast with its own First Vespers is not one more octave day.
  if (todayOctave && tomorrow.winner.kind !== 'sanctoral' && !tomorrowFeastRank) {
    if (tomorrowOctave) {
      octaveDecision = compareFeastClass(todayOctave.wins, tomorrowOctave.wins) >= 0;
    } else if (todayOctave.isClosingDay && tomorrow.weekday === 'sunday') {
      const min = minimumOutrightWinningRank(tomorrow.temporalCategory);
      octaveDecision = !!min && compareFeastClass(todayOctave.wins, min) >= 0;
    }
  }

  // A Saturday (or any) saint of Duplex or higher keeps Second Vespers over
  // tomorrow's Sunday, which is commemorated -- Monastic 1617 / Tridentine
  // 1906 concurrence (horascommon.pl `concurrence`: a Sunday's First Vespers
  // counts as 2.9, below Duplex's 3), the same `duplex` threshold that lets a
  // Duplex win an ordinary Sunday's daytime office. (Divino Afflatu would
  // raise the Sunday to 4.9, i.e. `duplex-2-classis`; deliberately not used
  // here.) A named movable feast on the Sunday (Trinity, Pentecost...) still
  // competes by its own rank further down.
  const saintHoldsOffSunday =
    today.winner.kind === 'sanctoral' &&
    tomorrow.weekday === 'sunday' &&
    tomorrow.winner.kind === 'temporal' &&
    !tomorrowFeastRank &&
    isAtLeast(today.winner.rank, 'duplex');
  // A privileged Sunday (Advent, Septuagesima, Lent, Passiontide...) takes
  // nothing by day -- no saint of any rank beats it -- so no saint, however
  // high, holds off its First Vespers either: the Sunday takes the evening and
  // the saint is commemorated (anticipated()). Decided with the user
  // 2026-11-22; the one exception is a major fixed feast of the Lord or the
  // Office of the Dead, which stay absolute (keepsOwnSecondVespers).
  const privilegedSundayTakesEvening =
    today.winner.kind === 'sanctoral' &&
    tomorrow.weekday === 'sunday' &&
    tomorrow.winner.kind === 'temporal' &&
    tomorrow.temporalCategory === 'privileged-sunday' &&
    !isMajorFixedFeastOfTheLord(today.date) &&
    getSaintRecord(today.winner.id)?.office !== 'dead';
  if (endsAtVespers(today) && !hasFirstVespers(tomorrow) && !governingOctave(tomorrow)?.isClosingDay) {
    return ferialEvening(today);
  }
  let todayWins: boolean;
  if (octaveDecision !== undefined) {
    todayWins = octaveDecision;
  } else if (privilegedSundayTakesEvening || endsAtVespers(today)) {
    todayWins = false;
  } else if (keepsOwnSecondVespers(today, tomorrow)) {
    todayWins = true;
  } else if (today.winner.kind === 'sanctoral' && tomorrow.winner.kind === 'sanctoral') {
    todayWins = compareFeastClass(today.winner.rank, tomorrow.winner.rank) > 0;
  } else if (todayFeastRank && tomorrow.winner.kind === 'sanctoral') {
    // A named movable feast with its own Vespers competes by its rank, a tie
    // going to tomorrow, exactly as two saints do.
    todayWins = compareFeastClass(todayFeastRank, tomorrow.winner.rank) > 0;
  } else if (governingOctave(today) && tomorrow.winner.kind === 'sanctoral') {
    todayWins = compareFeastClass(governingOctave(today)!.wins, tomorrow.winner.rank) > 0;
  } else if (saintHoldsOffSunday) {
    todayWins = true;
  } else if (today.winner.kind === 'sanctoral' && isAtLeast(today.winner.rank, 'duplex-2-classis')) {
    todayWins = true;
  } else if (today.winner.kind === 'sanctoral' && tomorrowFeastRank) {
    // Tomorrow is a named movable feast with its own First Vespers (a Lenten
    // Passion feast): it competes by rank, a tie going to tomorrow.
    todayWins = compareFeastClass(today.winner.rank, tomorrowFeastRank) > 0;
  } else {
    todayWins = !(hasFirstVespers(tomorrow) || governingOctave(tomorrow)?.isClosingDay);
  }

  if (todayWins) {
    const kept = { ...today, commemorations: withoutLowRankSanctoral(today.commemorations) };
    // Today wins outright, but tomorrow is still commemorated here as
    // long as it's a real sanctoral winner — see
    // commemorationOfDisplacedSuccessor's own doc comment for why this
    // direction doesn't exclude Simplex the way the reverse one does.
    const commemoration = commemorationOfDisplacedSuccessor(today.winner, tomorrow.winner);
    if (commemoration) {
      return { ...kept, commemorations: withoutRepeats([...kept.commemorations, commemoration]) };
    }
    const sundayHeldOffBySaint = today.winner.kind === 'sanctoral' && !tomorrowFeastRank;
    if ((octaveDecision || sundayHeldOffBySaint) && tomorrow.weekday === 'sunday' && tomorrow.winner.kind === 'temporal' && !tomorrowOctave) {
      const label = temporalLabel(tomorrow);
      return {
        ...kept,
        commemorations: withoutRepeats([...kept.commemorations, { kind: 'temporal', id: tomorrow.winner.id, name: label.en, nameLa: label.la }]),
      };
    }
    return kept;
  }
  return anticipated(today, tomorrow);
}
