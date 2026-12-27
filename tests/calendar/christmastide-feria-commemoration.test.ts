import { describe, it, expect } from 'vitest';
import { resolveDay } from '../../src/calendar';
import { resolveEveningDay } from '../../src/calendar/vespers';
import { getDayLabelItems } from '../../src/calendar/day-label';
import { addDays } from '../../src/calendar/date-math';
import { resolveOrdo as lauds } from '../../src/hours/lauds';
import { resolveOrdo as vespers } from '../../src/hours/vespers';

const DATES = Array.from({ length: 19 }, (_, i) => addDays('2026-12-26', i));
const WEEKDAY_FERIA = /(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday) in Christmastide/;

const commemorationLabels = (ordo: ReturnType<typeof lauds>): string[] =>
  ordo.parts.flatMap((p) => ('label' in p && typeof p.label === 'string' && p.label.startsWith('Commemoration') ? [p.label] : []));

describe('Christmastide weekdays are not commemorated', () => {
  it.each(DATES)('%s', (date) => {
    for (const ordo of [lauds(date), vespers(date)]) {
      expect(JSON.stringify(commemorationLabels(ordo))).not.toMatch(WEEKDAY_FERIA);
    }
    for (const day of [resolveDay(date), resolveEveningDay(date)]) {
      const listed = getDayLabelItems(day).slice(1).map((i) => i.en);
      expect(listed.join()).not.toMatch(WEEKDAY_FERIA);
    }
  });

  it.each(DATES)('%s lists as many commemorations as it says', (date) => {
    for (const [ordo, day] of [[lauds(date), resolveDay(date)], [vespers(date), resolveEveningDay(date)]] as const) {
      // The heading's first entry is the day itself.
      expect(getDayLabelItems(day).length - 1).toBe(commemorationLabels(ordo).length);
    }
  });

  it('still commemorates the Sunday within the Octave', () => {
    expect(resolveDay('2026-12-27').commemorations).toContainEqual({ kind: 'temporal', id: 'christmas-octave-sunday' });
  });

  it('drops the Saturday of 2026-12-26 from the day', () => {
    expect(resolveDay('2026-12-26').commemorations.map((c) => c.kind)).toEqual(['octave']);
  });
});
