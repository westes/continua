import { describe, expect, it } from 'vitest';
import { resolveDay } from '../../src/calendar';
import { getDayCollect } from '../../src/hours/resolve-common';

// Clean per-annum years for these dates (no Sunday collision) — see
// data/calendar/saints/*.yml for per-saint source detail.
describe('December sanctoral pull (first pass, 12/12)', () => {
  it('a Simplex saint on an ordinary Advent feria is only ever commemorated, the feria itself staying primary', () => {
    const day = resolveDay('2025-12-02');
    expect(day.winner.kind).toBe('temporal');
    expect(day.commemorations).toEqual([
      { kind: 'sanctoral', id: 'st-bibiana', name: 'St. Bibiana, Virgin and Martyr', nameLa: 'Sancta Bibiána, Virgo et Martyr', rank: 'simplex' },
    ]);
    // The feria wins, so the day's collect is the governing Sunday's own
    // (already authored), not St. Bibiana's (which has none) -- the
    // commemoration is real but doesn't change which collect is prayed.
    expect(getDayCollect(day).status.en).toBe('verified');
  });

  it('a Duplex saint wins outright over an ordinary Advent feria, which is commemorated in return, with a real proper collect', () => {
    // St. Nicholas is Duplex here, not his real historical Semiduplex --
    // deliberately re-ranked 2026-09-18 when Advent's own ferias split
    // into their own privileged-feria-advent tier and had their threshold
    // raised to Duplex, so he'd keep winning outright rather than being
    // demoted to a bare commemoration (see st-nicholas.yml).
    const day = resolveDay('2025-12-06');
    expect(day.winner).toEqual({
      kind: 'sanctoral',
      id: 'st-nicholas',
      name: 'St. Nicholas, Bishop and Confessor',
      nameLa: 'Sanctus Nicoláus, Epíscopus et Conféssor',
      rank: 'duplex',
    });
    expect(day.commemorations.length).toBe(1);
    expect(day.commemorations[0]?.kind).toBe('temporal');
    expect(getDayCollect(day).status.en).toBe('verified');
  });

  it('the Immaculate Conception wins outright with a real proper collect and antiphon, backfilled this month', () => {
    const day = resolveDay('2025-12-08');
    expect(day.winner).toEqual({
      kind: 'sanctoral',
      id: 'immaculate-conception',
      name: 'The Immaculate Conception of the Blessed Virgin Mary',
      nameLa: 'Immaculáta Concéptio Beátæ Maríæ Vírginis',
      rank: 'duplex-1-classis',
    });
    expect(getDayCollect(day).status.en).toBe('verified');
  });

  it('St. Thomas the Apostle wins outright with a real proper collect and antiphon, distinct from his own Vigil on Advent Ember Saturday', () => {
    const day = resolveDay('2026-12-21');
    expect(day.winner).toEqual({
      kind: 'sanctoral',
      id: 'st-thomas-apostle',
      name: 'St. Thomas, Apostle',
      nameLa: 'Sanctus Thomas, Apóstolus',
      rank: 'duplex-2-classis',
    });
    expect(getDayCollect(day).status.en).toBe('verified');
  });

  it('the Christmas Octave "Comites Christi" days each win outright with real propers, the Octave day commemorated in return', () => {
    // 2033 has no Sunday collision anywhere in Dec 26-31, so each of
    // these resolves without a privileged-Sunday complication.
    const stephen = resolveDay('2033-12-26');
    const john = resolveDay('2033-12-27');
    const innocents = resolveDay('2033-12-28');
    expect(stephen.winner).toEqual({
      kind: 'sanctoral',
      id: 'st-stephen-protomartyr',
      name: 'St. Stephen, Protomartyr',
      nameLa: 'Sanctus Stéphanus, Protomártyr',
      rank: 'duplex-2-classis',
    });
    expect(john.winner).toEqual({
      kind: 'sanctoral',
      id: 'st-john-apostle',
      name: 'St. John, Apostle and Evangelist',
      nameLa: 'Sanctus Joánnes, Apóstolus et Evangelísta',
      rank: 'duplex-2-classis',
    });
    expect(innocents.winner).toEqual({
      kind: 'sanctoral',
      id: 'holy-innocents',
      name: 'The Holy Innocents, Martyrs',
      nameLa: 'Sancti Innocéntes, Mártyres',
      rank: 'duplex-2-classis',
    });
    for (const day of [stephen, john, innocents]) {
      expect(getDayCollect(day).status.en).toBe('verified');
    }
    // Each also carries the day's own Octave-of-the-Nativity commemoration
    // plus Christmas's own octave, which keeps accumulating -- see the
    // dedicated stacking test below for the full week's build-up.
    expect(stephen.commemorations).toEqual([
      { kind: 'temporal', id: expect.any(String) },
      { kind: 'octave', id: 'christmas-day', name: 'Christmas', nameLa: 'Natívitas Dómini' },
    ]);
  });

  it('St. Thomas of Canterbury still wins outright within the Christmas Octave -- the concrete case behind this month\'s temporal-category fix', () => {
    const day = resolveDay('2033-12-29');
    expect(day.winner).toEqual({
      kind: 'sanctoral',
      id: 'st-thomas-becket',
      name: 'St. Thomas of Canterbury, Bishop and Martyr',
      nameLa: 'Sanctus Thomas Cantuariénsis, Epíscopus et Martyr',
      rank: 'duplex',
    });
    // Thomas himself has no octave (user-confirmed, 2026-08), but by his
    // own day, Christmas + Stephen + John + Holy Innocents' octaves have
    // all stacked up and commemorate alongside him.
    expect(day.commemorations).toEqual([
      { kind: 'temporal', id: expect.any(String) },
      { kind: 'octave', id: 'christmas-day', name: 'Christmas', nameLa: 'Natívitas Dómini' },
      { kind: 'octave', id: 'st-stephen-protomartyr', name: 'St. Stephen, Protomartyr', nameLa: 'Sanctus Stéphanus, Protomártyr' },
      { kind: 'octave', id: 'st-john-apostle', name: 'St. John, Apostle and Evangelist', nameLa: 'Sanctus Joánnes, Apóstolus et Evangelísta' },
      { kind: 'octave', id: 'holy-innocents', name: 'The Holy Innocents, Martyrs', nameLa: 'Sancti Innocéntes, Mártyres' },
    ]);
  });

  it('the underlying ordinary-sunday classification still governs Dec 31 -- a Duplex still beats the Sunday there, live-verified', () => {
    // St. Silvester (Dec 31) wins outright when it falls on the Sunday.
    const silvesterSunday = resolveDay('2023-12-31');
    expect(silvesterSunday.winner).toEqual({
      kind: 'sanctoral',
      id: 'st-silvester-i',
      name: 'St. Silvester I, Pope and Confessor',
      nameLa: 'Sanctus Silvéster I, Papa et Conféssor',
      rank: 'duplex',
    });
    expect(silvesterSunday.commemorations).toContainEqual({ kind: 'temporal', id: 'christmas-octave-sunday' });
  });

  it('the Christmas Octave commemorations build up day by day as each Comites Christi feast starts its own octave', () => {
    // Same clean year (2033) as above, walking the whole week to show the
    // accumulation directly -- this is the concrete shape of "commemorations
    // build up" the octave mechanism was built for.
    const dec30 = resolveDay('2033-12-30'); // no saint of its own -- a plain Octave-of-the-Nativity day
    expect(dec30.winner.kind).toBe('temporal');
    expect(dec30.commemorations).toEqual([
      { kind: 'octave', id: 'christmas-day', name: 'Christmas', nameLa: 'Natívitas Dómini' },
      { kind: 'octave', id: 'st-stephen-protomartyr', name: 'St. Stephen, Protomartyr', nameLa: 'Sanctus Stéphanus, Protomártyr' },
      { kind: 'octave', id: 'st-john-apostle', name: 'St. John, Apostle and Evangelist', nameLa: 'Sanctus Joánnes, Apóstolus et Evangelísta' },
      { kind: 'octave', id: 'holy-innocents', name: 'The Holy Innocents, Martyrs', nameLa: 'Sancti Innocéntes, Mártyres' },
    ]);
  });
});
