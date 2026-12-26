import { describe, it, expect } from 'vitest';
import { HOUR_IDS, resolveOrdo } from '../../src/hours';
import { activeOctavesFor } from '../../src/calendar';
import { GENERAL_INTENTION, OCCASIONS, occasionFields, votiveDay, type Intention } from '../../src/hours/office';

const DATES = [
  '2026-04-03', // Good Friday
  '2026-04-05', // Easter Sunday
  '2026-11-04', // All Saints octave
  '2026-12-25', // Christmas
  '2027-02-16', // an ordinary weekday
];
const PEOPLE = ['man', 'woman', 'several'] as const;
const strings = (value: unknown): string[] =>
  typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];

describe('the votive Office of the Dead', () => {
  it('sits on a neutral day with no octave', () => {
    expect(activeOctavesFor(votiveDay().date)).toEqual([]);
  });

  it.each(HOUR_IDS)('%s is the same whatever the date, complete, and without alleluia', (hour) => {
    const ordos = DATES.map((date) => resolveOrdo(hour, date, GENERAL_INTENTION));
    for (const ordo of ordos) expect(ordo.parts).toEqual(ordos[0]!.parts);
    const all = JSON.stringify(ordos[0]!.parts);
    expect(all).not.toContain('"missing"');
    // Psalm titles aside, no seasonal Alleluia anywhere.
    expect(strings(ordos[0]!.parts).filter((t) => /all?el[uú]/i.test(t))).toEqual([]);
  });

  it('Matins reads its own nine lessons and nothing else', () => {
    const readings = resolveOrdo('matins', '2026-11-04', GENERAL_INTENTION).parts.filter(
      (p) => p.kind === 'lesson' || p.kind === 'gospel',
    );
    expect(readings).toHaveLength(9);
  });

  it('Prime leaves out the Martyrology and the Rule', () => {
    const labels = resolveOrdo('prime', '2026-11-04', GENERAL_INTENTION).parts.filter((p) => p.kind === 'lesson');
    expect(labels).toEqual([]);
  });

  const cases = OCCASIONS.filter((o) => o.id !== 'all').flatMap((o) =>
    (occasionFields(o.id).person ? PEOPLE : (['man'] as const)).map((person) => [o.id, person] as const),
  );

  it.each(cases)('%s (%s) gives every hour its collect', (occasion, person) => {
    const intention: Intention = { occasion, person, name: 'Jane', latinName: 'Joánnæ' };
    for (const hour of HOUR_IDS) {
      const collects = resolveOrdo(hour, '2027-02-16', intention).parts.filter((p) => p.kind === 'prayer');
      expect(collects.length).toBeGreaterThan(0);
      const [first] = collects as { text: { text: Record<string, string>; status: Record<string, string> } }[];
      expect(Object.values(first!.text.status)).not.toContain('missing');
      expect(first!.text.text.la).not.toContain('N.');
      expect(first!.text.text.en).not.toContain('N.');
      if (occasionFields(occasion).name) {
        expect(first!.text.text.en).toContain(' Jane');
        expect(first!.text.text.la).toContain('Joánnæ');
      }
    }
  });

  it('reads cleanly with no name', () => {
    const [prayer] = resolveOrdo('terce', '2027-02-16', { ...GENERAL_INTENTION, occasion: 'burial' }).parts.filter(
      (p) => p.kind === 'prayer',
    ) as { text: { text: Record<string, string> } }[];
    expect(prayer!.text.text.la).toContain('fámuli tui, quam');
  });
});
