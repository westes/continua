import { describe, expect, it } from 'vitest';
import { resolveDay } from '../../src/calendar';
import { resolveEveningDay } from '../../src/calendar/vespers';
import { addDays } from '../../src/calendar/date-math';
import { resolveOrdo } from '../../src/hours';

const ids = (iso: string) => {
  const e = resolveEveningDay(iso);
  return { winner: e.winner.id, commemorations: e.commemorations.map((c) => c.id) };
};

// A vigil begins at Matins: no evening takes it, or commemorates it, from the
// day before.
describe('Vigils begin at Matins', () => {
  it('invariant over 2026 and 2028: no evening names tomorrow\'s vigil', () => {
    for (const year of ['2026', '2028']) {
      for (let d = `${year}-01-01`; d <= `${year}-12-31`; d = addDays(d, 1)) {
        const next = resolveDay(addDays(d, 1));
        const vigils = [next.winner, ...next.commemorations]
          .filter((c) => c.id.startsWith('vigil-of-'))
          .map((c) => c.id);
        if (vigils.length === 0) continue;
        const eve = ids(d);
        for (const id of vigils) {
          expect([eve.winner, ...eve.commemorations], `${d} ${id}`).not.toContain(id);
        }
      }
    }
  });

  it('a saint sharing the vigil\'s day keeps First Vespers (St. Christina, 2026-07-23)', () => {
    expect(ids('2026-07-23').winner).toBe('st-christina');
  });

  it('Dec 23 is the Advent feria (2026)', () => {
    expect(ids('2026-12-23')).toEqual({ winner: 'advent-4', commemorations: [] });
  });

  it('before Sunday Dec 24, Saturday is First Vespers of Advent IV (2028)', () => {
    const eve = resolveEveningDay('2028-12-23');
    expect([eve.winner.id, eve.date, eve.temporalCategory]).toEqual(['advent-4', '2028-12-24', 'privileged-sunday']);
    expect(eve.commemorations).toEqual([]);
    const texts = JSON.stringify(resolveOrdo('vespers', '2028-12-23').parts);
    expect(texts).toContain('Sic nos exístimet homo');
    expect(texts).not.toContain('"missing"');
  });

  it('before Sunday Jan 5, the Sunday is commemorated, not the Vigil of the Epiphany (2031)', () => {
    const { commemorations } = ids('2031-01-04');
    expect(commemorations).toContain('christmas-octave-sunday');
    expect(commemorations).not.toContain('vigil-of-epiphany');
  });
});
