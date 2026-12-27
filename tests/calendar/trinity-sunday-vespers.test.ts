import { describe, it, expect } from 'vitest';
import { resolveDay } from '../../src/calendar';
import { resolveEveningDay } from '../../src/calendar/vespers';
import { getDayLabel } from '../../src/calendar/day-label';
import { resolveOrdo as lauds } from '../../src/hours/lauds';
import { resolveOrdo as vespers } from '../../src/hours/vespers';

const said = (ordo: ReturnType<typeof lauds>): string =>
  ordo.parts
    .filter((p) => p.kind === 'prayer' || p.kind === 'preces')
    .map((p) => `${'label' in p ? p.label : ''} ${'text' in p && p.text && 'text' in p.text ? p.text.text.en : ''}`)
    .filter((t) => t.includes('Commemoration of the 1st Sunday after Pentecost'))
    .join();

describe('Trinity Sunday and the Sunday it displaces', () => {
  // Saturday eve and Sunday; 2027 has a Greater Double on the Monday.
  it.each([
    ['2027-05-22', '2027-05-23'],
    ['2028-06-10', '2028-06-11'],
  ])('keeps both Vespers: %s and %s', (eve, sunday) => {
    for (const date of [eve, sunday]) {
      expect(resolveEveningDay(date).winner).toEqual({ kind: 'temporal', id: 'trinity-sunday' });
    }
  });

  it.each([
    ['first Vespers', vespers('2027-05-22'), resolveEveningDay('2027-05-22'), 'Speak, Lord'],
    ['Lauds', lauds('2027-05-23'), resolveDay('2027-05-23'), 'Be ye therefore merciful'],
    ['second Vespers', vespers('2027-05-23'), resolveEveningDay('2027-05-23'), 'Judge not'],
  ])("%s commemorates it with its own texts, and the heading lists it", (_hour, ordo, day, antiphon) => {
    expect(said(ordo)).toContain(antiphon);
    expect(said(ordo)).toContain('the Strength of all them');
    expect(said(ordo)).not.toContain('Eternal Trinity');
    expect(getDayLabel(day).en).toContain('1st Sunday after Pentecost');
  });
});
