import { describe, it, expect } from 'vitest';
import { resolveDay } from '../../src/calendar';
import { resolveOrdo } from '../../src/hours';

const winner = (date: string) => resolveDay(date).winner;
const feast = { kind: 'sanctoral', id: 'expectation-of-the-bvm' };

describe('the Expectation of the Blessed Virgin Mary', () => {
  it('wins Dec 18 in an ordinary and in an Ember year', () => {
    expect(winner('2023-12-18')).toMatchObject(feast);
    expect(winner('2026-12-18')).toMatchObject(feast);
  });

  it('transfers to Monday when Dec 18 is an Advent Sunday', () => {
    expect(winner('2022-12-18')).not.toMatchObject(feast);
    expect(winner('2022-12-19')).toMatchObject(feast);
  });

  it('has O Virgo virginum at Lauds and O Adonai at the Magnificat', () => {
    const antiphonOf = (hour: 'lauds' | 'vespers') =>
      resolveOrdo(hour, '2026-12-18')
        .parts.filter((p) => p.kind === 'canticle')
        .map((p) => (p.kind === 'canticle' ? p.antiphon?.text.la : undefined))
        .at(-1);
    expect(antiphonOf('lauds')).toContain('O Virgo vírginum');
    expect(antiphonOf('vespers')).toContain('O Adonái');
  });

  it('is announced at Prime the day before', () => {
    const martyrology = resolveOrdo('prime', '2026-12-17').parts.find((p) => 'label' in p && p.label === 'Martyrology');
    expect(martyrology && 'text' in martyrology ? martyrology.text.text.en : undefined).toContain('looking shortly to be delivered');
  });
});
