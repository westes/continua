import { describe, expect, it } from 'vitest';
import { resolveDay } from '../../src/calendar';
import { getDayLabelItems } from '../../src/calendar/day-label';
import { resolveEveningDay } from '../../src/calendar/vespers';
import { addDays } from '../../src/calendar/date-math';

const labels = (iso: string) => getDayLabelItems(resolveEveningDay(iso)).map((b) => b.en);

describe('Vespers: Simplex and Vigil on the day-before side are not listed', () => {
  it('2026-12-20 Vespers names St. Thomas but not the transferred-away vigil', () => {
    const items = labels('2026-12-20');
    expect(items.some((l) => l.includes('St. Thomas, Apostle'))).toBe(true);
    expect(items.some((l) => l.includes('Vigil of St. Thomas'))).toBe(false);
  });

  it('2026-12-19 Vespers does not carry tomorrow\'s vigil away-note', () => {
    expect(labels('2026-12-19').some((l) => l.includes('Vigil of St. Thomas'))).toBe(false);
  });

  it('the daytime office still shows the vigil as transferred away', () => {
    const items = getDayLabelItems(resolveDay('2026-12-20')).map((b) => b.en);
    expect(items.some((l) => l.includes('Vigil of St. Thomas (transferred away)'))).toBe(true);
  });

  it('invariant on the final evening output, Nov 15 to Jan 10', () => {
    for (let d = '2026-11-15'; d <= '2027-01-10'; d = addDays(d, 1)) {
      const day = resolveEveningDay(d);
      const rank = day.transferredAway?.candidate.rank;
      expect(rank === 'simplex' || rank === 'vigil', d).toBe(false);
      for (const c of day.commemorations) {
        if (c.kind === 'sanctoral' && c.vespersNote === 'today') {
          expect(c.rank === 'simplex' || c.rank === 'vigil', `${d} ${c.id}`).toBe(false);
        }
      }
    }
  });

  it('a Simplex winner does not keep its own evening before a plain feria (Jan 16, St. Marcellus I)', () => {
    expect(resolveDay('2026-01-16').winner.id).toBe('st-marcellus-i');
    const eve = resolveEveningDay('2026-01-16');
    expect(eve.winner.kind).toBe('temporal');
    expect(eve.commemorations.some((c) => c.id === 'st-marcellus-i')).toBe(false);
  });

  it("today's Simplex commemoration is not carried when today keeps its own evening (Jan 15)", () => {
    expect(resolveDay('2026-01-15').commemorations.some((c) => c.id === 'st-maurus-abbot')).toBe(true);
    const eve = resolveEveningDay('2026-01-15');
    expect(eve.winner.id).toBe('st-paul-the-hermit');
    expect(eve.commemorations.some((c) => c.id === 'st-maurus-abbot')).toBe(false);
  });

  it('invariant over 2026: a Simplex/Vigil winner never keeps its evening, and today-side low ranks are never commemorated', () => {
    for (let d = '2026-01-01'; d < '2027-01-01'; d = addDays(d, 1)) {
      const t = resolveDay(d);
      const e = resolveEveningDay(d);
      if (t.winner.kind === 'sanctoral' && (t.winner.rank === 'simplex' || t.winner.rank === 'vigil')) {
        expect(e.winner.id === t.winner.id, `${d} ${t.winner.id}`).toBe(false);
      }
      if (e.winner.id === t.winner.id) {
        for (const c of e.commemorations) {
          if (c.kind === 'sanctoral' && (c.rank === 'simplex' || c.rank === 'vigil') && c.vespersNote !== 'tomorrow') {
            expect(t.commemorations.some((x) => x.id === c.id), `${d} ${c.id}`).toBe(false);
          }
        }
      }
    }
  });
});
