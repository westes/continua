import { describe, expect, it } from 'vitest';
import { resolveDay } from '../../src/calendar';
import { getDayLabel } from '../../src/calendar/day-label';
import { resolveOrdo } from '../../src/hours';

// A Double of the I class against a privileged Sunday, real dates. Reference
// engine (Tridentine 1906, Divino Afflatu, Rubrics 1960; 2026-12-09): the
// Immaculate Conception keeps Advent II and commemorates the Sunday; the
// Annunciation keeps Lent IV the same way but transfers off Passion, Palm and
// Easter Sunday.
describe('Double of the I class on a privileged Sunday', () => {
  it('Immaculate Conception on Advent II (2024-12-08) wins and commemorates the Sunday', () => {
    const day = resolveDay('2024-12-08');
    expect(day.winner.id).toBe('immaculate-conception');
    expect(day.commemorations.map((c) => c.id)).toEqual(['advent-2']);
  });

  it('is not transferred to the Monday: Dec 9 is the second day of its octave', () => {
    const day = resolveDay('2024-12-09');
    expect(day.winner.id).toBe('advent-2');
    expect(day.commemorations.some((c) => c.kind === 'sanctoral' && c.id === 'immaculate-conception')).toBe(false);
  });

  it('the Saturday evening before is First Vespers of the Immaculate Conception', () => {
    const vespers = resolveOrdo('vespers', '2024-12-07');
    const collects = vespers.parts.filter((p) => p.kind === 'prayer').map((p) => (p.kind === 'prayer' ? p.text.text.la : ''));
    expect(collects[0]).toContain('immaculátam Vírginis Conceptiónem');
  });

  it('the Annunciation on Lent IV (2001-03-25) wins and commemorates the Sunday', () => {
    const day = resolveDay('2001-03-25');
    expect(day.winner.id).toBe('annunciation');
    expect(day.commemorations.map((c) => c.id)).toEqual(['lent-4']);
  });

  it.each([
    ['2012-03-25', 'passion-sunday'],
    ['2018-03-25', 'palm-sunday'],
    ['2035-03-25', 'easter-sunday'],
  ])('the Annunciation still transfers off %s', (date, sundayId) => {
    const day = resolveDay(date);
    expect(day.winner.id).toBe(sundayId);
    expect(day.commemorations.some((c) => c.id === 'annunciation')).toBe(false);
  });
});

describe('St. Joseph (Duplex I classis) on a Lent Sunday', () => {
  it('wins on 2023-03-19 (Lent IV) with the Sunday commemorated, as in the 1906 calendar', () => {
    const day = resolveDay('2023-03-19');
    expect(day.winner.id).toBe('st-joseph');
    expect(day.commemorations.some((c) => c.kind === 'temporal' && c.id === 'lent-4')).toBe(true);
  });
});

describe('Octave on the label of a transferred winner (2026-12-14)', () => {
  it('lists the Immaculate Conception octave and the Advent feria', () => {
    const en = getDayLabel(resolveDay('2026-12-14')).en ?? '';
    expect(en).toMatch(/octave of the Immaculate Conception/);
    expect(en).toMatch(/Advent/);
  });
});
