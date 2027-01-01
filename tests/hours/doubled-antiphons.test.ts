import { describe, expect, it } from 'vitest';
import { resolveOrdo, type HourId } from '../../src/hours';
import { resolveDay } from '../../src/calendar';
import { getDayLabel } from '../../src/calendar/day-label';

/** Whether the first psalm or canticle antiphon of the hour's psalmody is said whole. */
function doubled(hour: HourId, date: string): boolean {
  const parts = resolveOrdo(hour, date).parts;
  const first = parts.find((p) => p.kind === 'psalm' && p.psalmNumber !== 3 && p.psalmNumber !== 94 && p.antiphon);
  if (first?.kind !== 'psalm') throw new Error(`no antiphoned psalm at ${hour} ${date}`);
  return first.antiphon!.text.la!.includes('*');
}

describe('antiphons are doubled on a temporal feast of Double rank or higher', () => {
  it.each([
    ['2027-01-01', 'Circumcision'],
    ['2027-01-02', 'Holy Name'],
    ['2027-01-06', 'Epiphany'],
    ['2027-03-28', 'Easter'],
    ['2027-03-30', 'Easter Tuesday'],
    ['2027-05-06', 'Ascension'],
    ['2027-05-17', 'Pentecost Monday'],
    ['2027-05-27', 'Corpus Christi'],
    ['2027-06-01', 'Corpus Christi octave, headed Double'],
    ['2026-08-18', 'Assumption octave, headed Double'],
  ])('%s (%s)', (date) => {
    expect(doubled('matins', date)).toBe(true);
    expect(doubled('lauds', date)).toBe(true);
  });

  it.each([
    ['2027-03-31', 'Easter Wednesday'],
    ['2027-05-19', 'Pentecost Ember Wednesday'],
    ['2027-05-20', 'Pentecost Thursday'],
    ['2027-05-21', 'Pentecost Ember Friday'],
    ['2027-01-08', 'Epiphany octave, Semidouble'],
  ])('%s (%s) is not doubled', (date) => {
    expect(doubled('lauds', date)).toBe(false);
  });
});

describe('a week sharing one office heads each day by its own rank', () => {
  it.each([
    ['2027-03-30', 'Double of the I Class'],
    ['2027-03-31', 'Semidouble'],
    ['2027-05-18', 'Double of the I Class'],
    ['2027-05-20', 'Semidouble'],
  ])('%s is headed %s', (date, rank) => {
    expect(getDayLabel(resolveDay(date)).en).toContain(`(${rank})`);
  });
});
