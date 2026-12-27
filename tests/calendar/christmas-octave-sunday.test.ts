import { describe, expect, it } from 'vitest';
import { resolveDay } from '../../src/calendar';
import { resolveEveningDay } from '../../src/calendar/vespers';
import { resolveOrdo } from '../../src/hours';

// The saints of Dec 26-29 keep their own day when it is the Sunday; the Sunday
// is commemorated and nothing moves to Dec 30.
const SUNDAY = { kind: 'temporal', id: 'christmas-octave-sunday' };

describe('the Sunday within the Octave of the Nativity', () => {
  it.each([
    ['2021-12-26', 'st-stephen-protomartyr'],
    ['2026-12-27', 'st-john-apostle'],
    ['2025-12-28', 'holy-innocents'],
    ['2024-12-29', 'st-thomas-becket'],
  ])('%s: %s keeps the day, the Sunday is commemorated', (date, id) => {
    const day = resolveDay(date);
    expect(day.weekday).toBe('sunday');
    expect(day.winner).toMatchObject({ kind: 'sanctoral', id });
    expect(day.commemorations).toContainEqual(SUNDAY);
    expect(day.transferredAway).toBeUndefined();
    expect(resolveDay(`${date.slice(0, 4)}-12-30`).winner.kind).toBe('temporal');
  });

  it.each([
    ['2021-12-26', 'st-stephen-protomartyr'],
    ['2026-12-27', 'st-john-apostle'],
    ['2025-12-28', 'holy-innocents'],
  ])('%s: %s keeps the Sunday evening, the Sunday commemorated', (date, id) => {
    const evening = resolveEveningDay(date);
    expect(evening.winner).toMatchObject({ kind: 'sanctoral', id });
    expect(evening.commemorations.some((c) => c.kind === 'temporal' && c.id === SUNDAY.id)).toBe(true);
  });

  it('a Sunday on Dec 30 holds the office', () => {
    expect(resolveDay('2029-12-30').winner).toEqual(SUNDAY);
  });
});

describe('the Sunday commemorated at Vespers', () => {
  const commemoration = (date: string) =>
    JSON.stringify(resolveOrdo('vespers', date).parts.find((p) => 'label' in p && p.label === 'Commemoration of Sunday in Christmastide'));

  it('uses its own antiphon and versicle on the Sunday evening', () => {
    expect(commemoration('2026-12-27')).toContain('Puer Jesus * proficiébat');
    expect(commemoration('2026-12-27')).toContain('Verbum caro factum est');
    expect(commemoration('2026-12-27')).not.toContain('"draft"');
  });

  it('uses the First Vespers antiphon the evening before (2023-12-30, before St. Silvester)', () => {
    expect(commemoration('2023-12-30')).toContain('Dum médium siléntium');
  });
});
