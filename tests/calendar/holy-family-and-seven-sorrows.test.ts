import { describe, it, expect } from 'vitest';
import { resolveDay } from '../../src/calendar';
import { resolveOrdo } from '../../src/hours';

// The two later feasts the merged calendar takes from the Divino Afflatu track
// (source: Tempora/Epi1-0 and Tempora/Quad5-5 of the reference engine).
const HOURS = ['matins', 'lauds', 'prime', 'terce', 'sext', 'none', 'vespers', 'compline'] as const;

function hasMissing(date: string): boolean {
  return HOURS.some((h) => /"la":"missing"|"en":"missing"/.test(JSON.stringify(resolveOrdo(h, date))));
}

function invitatory(date: string): string | undefined {
  const parts = resolveOrdo('matins', date).parts.filter((p) => p.kind === 'antiphon') as { text: { text: Record<string, string> } }[];
  return parts[0]?.text.text.la;
}

describe('Holy Family (Sunday within the Epiphany octave)', () => {
  it.each(['2026-01-11', '2027-01-10', '2028-01-09', '2029-01-07'])('wins the first Sunday on or after Jan 7: %s', (date) => {
    expect(resolveDay(date).winner).toMatchObject({ kind: 'temporal', id: 'holy-family' });
  });
  it('commemorates the displaced Sunday within the octave', () => {
    expect(resolveDay('2027-01-10').commemorations.map((c) => (c as { id: string }).id)).toContain('post-epiphany-1');
  });
  it('has no missing text in any hour, either language', () => {
    expect(hasMissing('2027-01-10')).toBe(false);
  });
  it('has its own invitatory', () => {
    expect(invitatory('2027-01-10')).toContain('Christum Dei Fílium, Maríæ et Joseph súbditum');
  });
});

describe('Holy Family when Jan 6 is a Sunday (2030, 2036)', () => {
  it.each(['2030-01-12', '2036-01-12'])('is anticipated to Saturday Jan 12: %s', (date) => {
    expect(resolveDay(date).winner).toMatchObject({ kind: 'temporal', id: 'holy-family' });
  });
  it.each(['2030-01-13', '2036-01-13'])('leaves the Octave Day of the Epiphany to Jan 13: %s', (date) => {
    expect(resolveDay(date).winner.id).not.toBe('holy-family');
  });
});

describe('Seven Sorrows (Friday of Passion Week)', () => {
  it('wins the Friday of Passion Week and commemorates the feria', () => {
    const day = resolveDay('2026-03-27');
    expect(day.winner).toMatchObject({ kind: 'temporal', id: 'seven-sorrows-in-passion-week' });
    expect(day.commemorations.map((c) => (c as { id: string }).id)).toContain('friday-passion-week');
  });
  it("yields to St. Joseph's Duplex I classis feast and is commemorated (2027-03-19)", () => {
    const day = resolveDay('2027-03-19');
    expect(day.winner).toMatchObject({ id: 'st-joseph' });
    expect(day.commemorations.map((c) => (c as { id: string }).id)).toContain('seven-sorrows-in-passion-week');
  });
  it('has no missing text in any hour, either language', () => {
    expect(hasMissing('2026-03-27')).toBe(false);
  });
  it('has its own invitatory', () => {
    expect(invitatory('2026-03-27')).toContain('Dolóres gloriósæ recoléntes Vírginis');
  });
});
