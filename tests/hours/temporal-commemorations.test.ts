import { describe, it, expect } from 'vitest';
import { resolveOrdo } from '../../src/hours';
import { resolveDay } from '../../src/calendar';
import { addDays } from '../../src/calendar/date-math';

function range(from: string, to: string): string[] {
  const dates = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  return dates;
}

/** Commemorations of an Advent or Lenten day (not of a saint or octave). */
function seasonal(hour: 'lauds' | 'vespers', date: string) {
  return resolveOrdo(hour, date).parts.flatMap((p) => (p.kind === 'preces' && /^Commemoration of .*(Advent|Lent|Ember)/.test(p.label ?? '') ? [p] : []));
}

const antiphon = (hour: 'lauds' | 'vespers', date: string) => seasonal(hour, date)[0]?.text?.text.la?.split('\n')[0];

describe('commemorations of Advent and Lenten days', () => {
  // One Advent and one Lent.
  const dates = [...range('2026-11-29', '2026-12-23'), ...range('2027-02-10', '2027-03-27')];

  it('always have an antiphon, versicle and collect, in both languages', () => {
    let seen = 0;
    for (const date of dates) {
      for (const hour of ['lauds', 'vespers'] as const) {
        for (const part of seasonal(hour, date)) {
          seen++;
          const where = `${hour} ${date} ${part.label}`;
          expect(part.text?.text.la, where).toMatch(/^Ant\. .+\nV\. [\s\S]+R\. [\s\S]+Orémus\./);
          expect(part.text?.text.en, where).toMatch(/^Ant\. .+\nV\. [\s\S]+R\. [\s\S]+Let us pray\./);
        }
      }
    }
    expect(seen).toBeGreaterThan(20);
  }, 60_000);

  it("take the weekday's own antiphon, and the season's versicle", () => {
    expect(antiphon('lauds', '2026-12-07')).toContain('De cælo véniet');
    expect(antiphon('vespers', '2026-12-07')).toContain('Ecce véniet Rex');
    expect(seasonal('vespers', '2026-12-07')[0]?.text?.text.la).toContain('V. Roráte, cæli');
    expect(seasonal('lauds', '2026-12-07')[0]?.text?.text.la).toContain('V. Vox clamántis');
  });

  it("use the commemorated feria's own day when tomorrow's feast has Vespers", () => {
    expect(resolveDay('2026-12-02').weekday).toBe('wednesday');
    expect(antiphon('vespers', '2026-12-02')).toContain('Véniet * fórtior me');
  });

  it('take "Rorate" at Vespers on Dec 17-23, where the O Antiphon holds the Magnificat', () => {
    expect(antiphon('vespers', '2026-12-21')).toContain('Roráte, cæli, désuper, *');
    expect(antiphon('lauds', '2026-12-21')).toContain('Nolíte timére');
  });
});
