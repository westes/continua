import { describe, expect, it } from 'vitest';
import { resolveDay } from '../../src/calendar';
import { sortCommemorations } from '../../src/calendar/commemoration-order';
import { getDayLabel } from '../../src/calendar/day-label';

describe('order of commemorations sharing a date', () => {
  it('puts a saint before the feria, with the octave last (2026-12-10)', () => {
    const day = resolveDay('2026-12-10');
    expect(sortCommemorations(day, day.commemorations).map((c) => c.kind)).toEqual(['sanctoral', 'temporal', 'octave']);
    expect(getDayLabel(day).en).toMatch(/Holy House.*Melchiades.*Advent.*octave/);
  });

  it('keeps a commemorated Sunday before a saint', () => {
    const day = { ...resolveDay('2026-12-13'), commemorations: [
      { kind: 'sanctoral' as const, id: 'st-melchiades', name: 'St. Melchiades', rank: 'simplex' as const },
      { kind: 'temporal' as const, id: 'advent-3' },
    ] };
    expect(day.weekday).toBe('sunday');
    expect(sortCommemorations(day, day.commemorations).map((c) => c.kind)).toEqual(['temporal', 'sanctoral']);
  });
});
