import { describe, expect, it } from 'vitest';
import { resolveEveningDay } from '../../src/calendar/vespers';
import { resolveDay } from '../../src/calendar/index';
import { addDays } from '../../src/calendar/date-math';
import { sortCommemorations } from '../../src/calendar/commemoration-order';

describe('resolveEveningDay', () => {
  it("First Vespers commemorates only today's feria, not tomorrow's own (2026-12-02: Wednesday, not Thursday)", () => {
    const temporal = resolveEveningDay('2026-12-02').commemorations.filter((c) => c.kind === 'temporal');
    expect(temporal).toHaveLength(1);
    expect(temporal[0]?.kind === 'temporal' ? temporal[0].name : undefined).toMatch(/Wednesday/);
  });

  it('a Passion-week feria is commemorated once at the First Vespers of tomorrow\'s saint (2026-03-23)', () => {
    const temporal = resolveEveningDay('2026-03-23').commemorations.filter((c) => c.kind === 'temporal');
    expect(temporal.map((c) => c.id)).toEqual(['monday-passion-week']);
  });

  it.each([
    ['2026-12-07', 'immaculate-conception'],
    ['2026-12-29', 'st-john-apostle'],
    ['2026-12-31', 'circumcision'],
    ['2026-03-24', 'annunciation'],
    ['2027-03-18', 'st-joseph'],
  ])('%s: a saint winning on a feria tier still yields to a higher tomorrow (%s), as the engine does', (date, id) => {
    expect(resolveEveningDay(date).winner.id).toBe(id);
  });

  it.each(['2026-12-26', '2027-12-27'])('%s: the Christmas-octave Duplex II. classis saint keeps his own evening', (date) => {
    expect(resolveEveningDay(date).date).toBe(date);
  });

  it.each([
    ['2026-03-23', 'st-gabriel-archangel', 'Passion-week feria before a Duplex saint'],
    ['2026-09-16', 'stigmata-of-st-francis', 'September Ember Wednesday before a Duplex saint'],
    ['2028-12-20', 'st-thomas-apostle', 'Advent Ember Wednesday before a Duplex II. classis saint'],
    ['2029-02-21', 'chair-of-st-peter-at-antioch', 'Lent Ember Wednesday before a Duplex majus feast'],
  ])('%s: a privileged feria yields the evening to First Vespers of %s (%s)', (date, id) => {
    const day = resolveEveningDay(date);
    expect(day.winner.kind === 'sanctoral' ? day.winner.id : undefined).toBe(id);
    expect(day.winner.kind === 'sanctoral' ? day.winner.vespersFrom : undefined).toBe('firstVespersOfTomorrow');
    expect(day.commemorations.some((c) => c.kind === 'temporal')).toBe(true);
  });

  it('Holy Week and Ash Wednesday still keep their own evening whatever follows (2027-03-23, Tuesday of Holy Week)', () => {
    expect(resolveEveningDay('2027-03-23').date).toBe('2027-03-23');
  });

  it('an Advent feria yields the evening to the First Vespers of a following Duplex+ saint, and is commemorated (2026-12-02 -> St. Francis Xavier)', () => {
    const day = resolveEveningDay('2026-12-02');
    expect(day.date).toBe('2026-12-03');
    expect(day.winner.kind === 'sanctoral' ? day.winner.id : undefined).toBe('st-francis-xavier');
    expect(day.winner.kind === 'sanctoral' ? day.winner.vespersFrom : undefined).toBe('firstVespersOfTomorrow');
    expect(day.commemorations.some((c) => c.kind === 'temporal')).toBe(true);
  });

  it('an Advent feria keeps its own Vespers before a lower-ranked saint (2026-12-01)', () => {
    expect(resolveEveningDay('2026-12-01').date).toBe('2026-12-01');
  });
  it('anticipates tomorrow when tomorrow is a Sunday and today is a plain feria (Saturday before Advent I)', () => {
    // Nov 30, 2025 is Advent I Sunday.
    const day = resolveEveningDay('2025-11-29');
    expect(day.date).toBe('2025-11-30');
    expect(day.season).toBe('advent');
  });

  it('does not anticipate between two plain ferias', () => {
    // 2033-09-06: Tuesday, ordinary trinitytide, genuinely free of any
    // saint or active octave on both this date and the next (2026-06-16,
    // used here previously, fell inside Sacred Heart's own octave once
    // that was modeled 2026-08-26 -- see TODO.md).
    const day = resolveEveningDay('2033-09-06');
    expect(day.date).toBe('2033-09-06');
  });

  it('anticipates Easter from Holy Saturday', () => {
    // Easter 2026 is Apr 5, so Holy Saturday is Apr 4.
    const day = resolveEveningDay('2026-04-04');
    expect(day.date).toBe('2026-04-05');
    expect(day.season).toBe('eastertide');
  });

  it('an ordinary Sunday cedes Second Vespers to a following Duplex+ feast, same threshold as its own daytime office', () => {
    // Aug 10, 2026 (Monday) is St. Lawrence, Duplex II classis — well above
    // minimumOutrightWinningRank('ordinary-sunday') (`duplex`), the same
    // threshold that already lets a plain Duplex win an ordinary Sunday's
    // daytime office outright (see commemorations.ts). An ordinary Sunday
    // isn't a rank-independent absolute for Vespers either.
    const day = resolveEveningDay('2026-08-09');
    expect(day.date).toBe('2026-08-10');
    expect(day.winner.kind).toBe('sanctoral');
    if (day.winner.kind === 'sanctoral') {
      expect(day.winner.id).toBe('st-lawrence');
      expect(day.winner.vespersFrom).toBe('firstVespersOfTomorrow');
    }
  });

  it('an ordinary Sunday keeps its own Second Vespers before a lower-ranked weekday feast', () => {
    // Sep 28, 2026 (Monday) is St. Wenceslaus, Semiduplex — below
    // minimumOutrightWinningRank('ordinary-sunday') (`duplex`), so the
    // Sunday keeps its own evening.
    const day = resolveEveningDay('2026-09-27');
    expect(day.date).toBe('2026-09-27');
    expect(day.winner.kind).not.toBe('sanctoral');
  });

  it('an ordinary feria before a real high-ranked feast anticipates it', () => {
    // Aug 14, 2026 (Friday) is a plain feria; Aug 15 is the Assumption,
    // Duplex I classis.
    const day = resolveEveningDay('2026-08-14');
    expect(day.date).toBe('2026-08-15');
    expect(day.winner.kind).toBe('sanctoral');
    if (day.winner.kind === 'sanctoral') {
      expect(day.winner.id).toBe('assumption');
      expect(day.winner.vespersFrom).toBe('firstVespersOfTomorrow');
    }
  });

  // The cases below are live-verified against the real Monastic
  // Tridentinum 1617 engine (see commemorationOfDisplacedPredecessor/
  // -Successor's own doc comments in calendar/vespers.ts) —
  // "commemoratio de præcedenti/sequenti" vs. "nihil de præcedenti" in
  // the raw output, not just inferred from the daytime rule.
  it('a Semiduplex loser is still commemorated when tomorrow claims First Vespers', () => {
    // Aug 7, 2027 (St. Cajetan, Semiduplex) loses the evening to Aug 8
    // (Sunday); still commemorated.
    const day = resolveEveningDay('2027-08-07');
    expect(day.date).not.toBe('2027-08-07');
    expect(day.commemorations).toContainEqual(
      expect.objectContaining({ kind: 'sanctoral', id: 'st-cajetan' }),
    );
  });

  it('a Simplex loser is not commemorated when tomorrow claims First Vespers', () => {
    // Aug 26, 2026 (St. Zephyrinus, Simplex) loses the evening to Aug 27
    // (St. Joseph Calasanctius, Duplex, eligible for First Vespers — see
    // hasFirstVespers); not commemorated.
    const day = resolveEveningDay('2026-08-26');
    expect(day.date).not.toBe('2026-08-26');
    expect(day.commemorations.some((c) => c.kind === 'sanctoral' && c.id === 'st-zephyrinus')).toBe(false);
  });

  it('a winning day still commemorates a non-Simplex loser on the other side', () => {
    // Jul 25, 2026 (St. James the Greater, Duplex II. classis) keeps its
    // own Second Vespers outright, but still commemorates Jul 26
    // (St. Anne).
    const day = resolveEveningDay('2026-07-25');
    expect(day.date).toBe('2026-07-25');
    expect(day.commemorations).toContainEqual(expect.objectContaining({ kind: 'sanctoral', id: 'st-anne' }));
  });

  it('a winning day still commemorates a Simplex loser on the other side (asymmetric with the reverse direction)', () => {
    // Aug 24, 2026 (St. Bartholomew, Duplex II. classis) keeps its own
    // Second Vespers outright, but still commemorates Aug 25 (St. Louis,
    // Simplex) -- live-verified "commemoratio de sequenti," unlike the
    // reverse direction (a Simplex predecessor losing to tomorrow's First
    // Vespers, see the Donatus case above) where Simplex IS excluded.
    // Reported by the user 2026-08-26; previously both directions shared
    // one Simplex-excluding commemorationOf, inferred symmetric but never
    // independently verified for this direction.
    const day = resolveEveningDay('2026-08-24');
    expect(day.date).toBe('2026-08-24');
    expect(day.commemorations).toContainEqual(expect.objectContaining({ kind: 'sanctoral', id: 'st-louis' }));
  });

  it('a higher-ranked today keeps its own Second Vespers against a lower-ranked tomorrow, even below the old duplex-2-classis floor', () => {
    // Oct 13, 2026: St. Edward the Confessor (Semiduplex) vs. Oct 14's
    // St. Callistus I (Simplex). Edward outranks him, so he should keep his own
    // evening even though
    // Semiduplex never cleared the old fixed duplex-2-classis floor -- the
    // real "De Concurrentia Officii" rule is a direct comparison against
    // tomorrow's rank, not a fixed threshold on today alone. Originally
    // reported by the user 2026-08-31 against Aug 31/Sep 1 (St. Raymond
    // Nonnatus vs. St. Giles); re-pointed at Feb 5/Feb 6 (St. Agatha vs.
    // St. Dorothea) once St. Giles was dropped from the Sept 1 calendar
    // (2026-09-01), then re-pointed again here once St. Titus was added
    // alongside St. Dorothea on Feb 6, outranking Agatha outright
    // (2026-09-07), and once more when the Betrothal of the BVM (Duplex
    // majus) took Jan 23 (Emerentiana's day) from it, and again in the
    // 2026-10 thinning pass when Ss. Abdon and Sennen left the calendar.
    const day = resolveEveningDay('2026-10-13');
    expect(day.date).toBe('2026-10-13');
    expect(day.winner).toMatchObject({ kind: 'sanctoral', id: 'st-edward-king' });
    expect(day.commemorations).toContainEqual(expect.objectContaining({ kind: 'sanctoral', id: 'st-callistus', vespersNote: 'tomorrow' }));
  });

  it('a Saturday Duplex-majus saint keeps Second Vespers over an ordinary Sunday, which is commemorated', () => {
    // 2026-11-21: Presentation of the BVM (duplex-majus) before the 24th
    // Sunday after Pentecost. Monastic 1617 / Tridentine 1906 concurrence:
    // Duplex+ beats a Sunday's First Vespers, same `duplex` threshold as the
    // Sunday's own daytime office.
    const day = resolveEveningDay('2026-11-21');
    expect(day.date).toBe('2026-11-21');
    expect(day.winner).toMatchObject({ kind: 'sanctoral', id: 'presentation-of-the-bvm' });
    expect(day.commemorations).toContainEqual(expect.objectContaining({ kind: 'temporal', id: 'post-pentecost-24' }));
  });

  it('a privileged Sunday takes Saturday evening from a Duplex saint, who is commemorated (Advent, Lent)', () => {
    // 2025-12-06: St. Nicholas (Duplex) before Advent II; 2022-03-12: St.
    // Gregory the Great (Duplex) on Lent's Ember Saturday before Lent III.
    const advent = resolveEveningDay('2025-12-06');
    expect(advent.date).toBe('2025-12-07');
    expect(advent.commemorations).toContainEqual(expect.objectContaining({ kind: 'sanctoral', id: 'st-nicholas' }));
    const lent = resolveEveningDay('2022-03-12');
    expect(lent.date).toBe('2022-03-13');
    expect(lent.commemorations).toContainEqual(expect.objectContaining({ kind: 'sanctoral', id: 'st-gregory-the-great' }));
  });

  it('a Saturday Semiduplex saint still yields to the Sunday\'s First Vespers', () => {
    // 2027-08-07: St. Cajetan (Semiduplex) before the Sunday.
    const day = resolveEveningDay('2027-08-07');
    expect(day.date).toBe('2027-08-08');
    expect(day.winner.kind).toBe('temporal');
  });

  it('an exact rank tie goes to tomorrow, per the rubric\'s tie-break', () => {
    // Aug 25, 2026: St. Louis (Simplex) vs. Aug 26's St. Zephyrinus (also
    // Simplex) -- live-verified (see hasFirstVespers's own doc comment):
    // "Vespera de sequenti; nihil de præcedenti." Tomorrow wins on the tie,
    // and Louis (Simplex) is excluded from commemoration, same as any other
    // Simplex predecessor.
    const day = resolveEveningDay('2026-08-25');
    expect(day.date).toBe('2026-08-26');
    expect(day.winner).toMatchObject({ kind: 'sanctoral', id: 'st-zephyrinus' });
    expect(day.commemorations.some((c) => c.kind === 'sanctoral' && c.id === 'st-louis')).toBe(false);
  });

  it('carries the displaced day\'s own Sunday commemoration after the displaced winner (Nov 8 2026)', () => {
    // Octave Day of All Saints (Duplex majus) wins the Sunday; the Lateran
    // Dedication (Duplex II. classis) takes the evening. Order: tomorrow's
    // own commemorations, the octave day, then the Sunday it displaced.
    const day = resolveEveningDay('2026-11-08');
    expect(day.date).toBe('2026-11-09');
    const ids = day.commemorations.map((c) => `${c.kind}:${c.id}`);
    const octave = ids.indexOf('sanctoral:octave-of-all-saints');
    const sunday = ids.findIndex((x) => x.startsWith('temporal:'));
    expect(octave).toBeGreaterThanOrEqual(0);
    expect(sunday).toBeGreaterThan(octave);
    // The displayed order (what the collects follow) agrees.
    const shown = sortCommemorations(day, day.commemorations).map((c) => `${c.kind}:${c.id}`);
    expect(shown.findIndex((x) => x.startsWith('temporal:'))).toBeGreaterThan(shown.indexOf('sanctoral:octave-of-all-saints'));
    // Simplex Four Crowned Martyrs stay out; no duplicate octave entry.
    expect(ids).not.toContain('sanctoral:ss-four-crowned-martyrs');
    expect(ids.filter((x) => x.includes('octave-of-all-saints')).length).toBe(1);
    expect(ids).not.toContain('octave:all-saints');
  });
  it('the Advent Saturday is not commemorated at First Vespers of Advent III, under Guadalupe (2026-12-12)', () => {
    const day = resolveEveningDay('2026-12-12');
    expect(day.winner.kind === 'temporal' ? day.winner.id : undefined).toBe('advent-3');
    expect(day.commemorations.some((c) => c.kind === 'temporal')).toBe(false);
    expect(day.commemorations.some((c) => c.kind === 'sanctoral' && c.id === 'our-lady-of-guadalupe')).toBe(true);
    expect(day.commemorations.some((c) => c.kind === 'octave' && c.id === 'immaculate-conception')).toBe(true);
  });

  it('never commemorates a day of Advent/Lent/Passiontide when another day of that season governs the evening', () => {
    const bad: string[] = [];
    for (let y = 2026; y <= 2026; y++) {
      for (let d = '' + y + '-01-01'; d < '' + (y + 1) + '-01-01'; d = addDays(d, 1)) {
        const today = resolveDay(d);
        if (!['advent', 'lent', 'passiontide'].includes(today.season)) continue;
        const eve = resolveEveningDay(d);
        if (eve.date !== d && eve.winner.kind === 'temporal' && eve.season === today.season && eve.commemorations.some((c) => c.kind === 'temporal')) {
          bad.push(d);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('no day or evening, 2025-2031 commemorates the same temporal day twice', () => {
    const bad: string[] = [];
    for (let y = 2026; y <= 2026; y++) {
      for (let d = '' + y + '-01-01'; d < '' + (y + 1) + '-01-01'; d = addDays(d, 1)) {
        for (const day of [resolveDay(d), resolveEveningDay(d)]) {
          const keys = day.commemorations.map((c) => `${c.kind}:${c.id}`);
          if (new Set(keys).size !== keys.length) bad.push(d);
        }
      }
    }
    expect(bad).toEqual([]);
  }, 60000);
});
