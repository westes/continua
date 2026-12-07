import { describe, expect, it } from 'vitest';
import { resolveDay } from '../../src/calendar';
import { getSaintRecord, getSanctoralCandidatesFor } from '../../src/calendar/feasts';
import { resolveOrdo } from '../../src/hours';
import { sanctoralCommemorationPart } from '../../src/hours/resolve-common';

// Every saint, not a static id list: a saint authored later (Rose of Lima,
// Sabina, Ambrose) used to render its commemoration as a bare collect with
// no antiphon and V/R, still marked verified. A propers-less saint depends
// on its Common's `commemoration-antiphon` and `lauds-versicle`.
// Saints actually placed on the calendar. Authored-but-unwired saints
// (e.g. the Vietnamese Martyrs, First Martyrs of Rome) are out of scope: they
// can't be commemorated until wired, and wiring needs their collect first.
const ids = [
  ...new Set(
    Array.from({ length: 366 }, (_, i) => new Date(Date.UTC(2028, 0, 1 + i)).toISOString().slice(0, 10)).flatMap((d) =>
      getSanctoralCandidatesFor(d).map((c) => c.id),
    ),
  ),
];

// A Monday: a Vigil's borrowed feria antiphon has no Sunday entry.
const day = resolveDay('2026-12-07');

describe('every sanctoral commemoration carries Ant., V/R and a collect', () => {
  for (const hour of ['lauds', 'vespers'] as const) {
    for (const note of [undefined, 'tomorrow'] as const) {
      if (hour === 'lauds' && note) continue;
      it.each(ids)(`${hour}${note ? ' (First Vespers)' : ''}: %s`, (id) => {
        const saint = getSaintRecord(id);
        if (!saint) return;
        const part = sanctoralCommemorationPart({ kind: 'sanctoral', id, name: saint.name, rank: saint.rank, ...(note ? { vespersNote: note } : {}) } as never, day, hour);
        if (part.kind !== 'preces') throw new Error('expected a preces part');
        for (const lang of ['la', 'en'] as const) {
          const t = part.text.text[lang] ?? '';
          expect(t, `${id} ${lang}`).toMatch(/^Ant\. /m);
          expect(t, `${id} ${lang}`).toMatch(/^V\. /m);
          expect(t, `${id} ${lang}`).toMatch(/^R\. /m);
          expect(part.text.status[lang], `${id} ${lang}`).not.toBe('missing');
        }
      });
    }
  }
});

describe('2026-12-06 Vespers: Ambrose commemorated at his First Vespers', () => {
  it('has his own antiphon and versicle, not just the collect', () => {
    const ordo = resolveOrdo('vespers', '2026-12-06');
    const part = ordo.parts.find((p) => p.kind === 'preces' && p.label?.includes('Ambrose'));
    const la = part && part.kind === 'preces' ? part.text.text.la : undefined;
    expect(la).toMatch(/^Ant\. /m);
    expect(la).toMatch(/^V\. /m);
    expect(la).toContain('Orémus');
  });
});
