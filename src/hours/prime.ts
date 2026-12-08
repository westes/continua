import type { HourDefinition, HourPart, ResolvedOrdo, ResolvedPart } from './types';
import type { LiturgicalDay, Weekday } from '../calendar/types';
import { resolveDay } from '../calendar';
import { getDayLabel } from '../calendar/day-label';
import { getSaintRecord } from '../calendar/feasts';
import { getPsalmsFor } from '../psalter/distribution';
import { getPsalmVerses } from '../psalter';
import { getMartyrologyEntryFor } from '../martyrology';
import { martyrologyAnnouncementFor } from './martyrology-announcement';
import { addDays } from '../calendar/date-math';
import { getRegulaReadingFor } from '../regula';
import { getChapterResponsoryId } from './chapter-responsory';
import { getHymnDoxologyOverrideId } from './hymn-doxology';
import { getOpeningVersicleId } from './opening-versicle';
import { isDoubleOrHigher, applyFlexaMark } from './antiphon';
import { activeOctavesFor } from '../calendar/octaves';
import {
  resolveDayRubrics,
  resolveCommon,
  substituteDoxology,
  splitNamedAntiphon,
  openingAntiphon,
  resolveOfficeWinner,
  resolveMinorHourAntiphon,
  isSundayOrFeastOffice,
  usesFeriaPrimeCapitulum,
  resolveResponsory,
  getPrimeLectioBrevis,
  getDayCollect,
} from './resolve-common';
import primeDefinitionData from '../data/hours/prime.yml';
import primeDeadDefinitionData from '../data/hours/prime-dead.yml';
import antiphonsData from '../data/hours/prime-antiphons.yml';

const primeDefinition = primeDefinitionData as HourDefinition;
const primeDeadDefinition = primeDeadDefinitionData as HourDefinition;
const antiphons = antiphonsData as Record<Weekday, Partial<Record<string, string>>>;

function resolvePart(part: HourPart, date: string, day: LiturgicalDay): ResolvedPart[] {
  switch (part.kind) {
    case 'hymn': {
      const hymn = resolveCommon(part.textRef.id);
      const overrideId = getHymnDoxologyOverrideId(day);
      return [{ kind: 'hymn', text: substituteDoxology(hymn, overrideId ? resolveCommon(overrideId) : undefined) }];
    }
    case 'chapter':
    case 'responsory':
    case 'versicle':
    case 'prayer':
      return [{ kind: part.kind, text: resolveCommon(part.textRef.id) }];
    case 'preces':
      if (
        part.omitOnDouble &&
        (isDoubleOrHigher(resolveOfficeWinner(day)) || activeOctavesFor(day.date).length > 0)
      ) {
        return [];
      }
      return [{ kind: 'preces', text: resolveCommon(part.textRef.id), label: part.label }];
    case 'lesson':
      return [
        {
          kind: 'lesson',
          text: part.textRef.id === 'prime-lectio-per-annum' ? getPrimeLectioBrevis(day) : resolveCommon(part.textRef.id),
          label: part.label,
        },
      ];
    case 'opening-versicle':
      // Real Tenebrae/Triduum rubric: this versicle's own baked-in Gloria
      // Patri means the whole thing is dropped, not seasonally varied —
      // same as matins.ts's opening block and compline.ts's own versicle.
      if (!resolveDayRubrics(day).openingVersicle) {
        return [];
      }
      return [{ kind: 'versicle', text: resolveCommon(getOpeningVersicleId(day)) }];
    case 'creed':
      // Real Divinum Officium's actual inclusion rule tangles together
      // rank, commemorations, and version-specific rubrics in a way that
      // isn't worth replicating exactly — this is the honest simplification:
      // Sunday, not a Double-or-higher feast, and not inside any active
      // octave (checked directly — an octave's own effective rank doesn't
      // reliably surface through resolveOfficeWinner, e.g. an ordinary
      // Sunday keeps its own temporal office on a mid-octave day).
      if (
        day.weekday !== 'sunday' ||
        isDoubleOrHigher(resolveOfficeWinner(day)) ||
        activeOctavesFor(day.date).length > 0
      ) {
        return [];
      }
      return [{ kind: 'lesson', text: resolveCommon('athanasian-creed'), label: 'Athanasian Creed' }];
    case 'closing-antiphon':
      return [{ kind: 'antiphon', text: splitNamedAntiphon(resolveMinorHourAntiphon('prime', day, antiphons[day.weekday])).full }];
    case 'variable':
      if (part.resolve === 'by-season') {
        // Currently only the chapter responsory's verse uses this — see
        // hours/chapter-responsory.ts. by-feast-rank doesn't apply to Prime.
        return [{ kind: 'responsory', text: resolveResponsory(resolveCommon(getChapterResponsoryId(day)), day) }];
      }
      {
        const psalmRefs = getPsalmsFor('prime', day.weekday);
        const antiphonText = resolveMinorHourAntiphon('prime', day, antiphons[day.weekday]);
        // Full text on a Double-or-higher feast, otherwise just the incipit
        // — see hours/antiphon.ts. The full repeat comes later, after the
        // Creed (see 'closing-antiphon'), not tacked onto the last psalm.
        const opening = openingAntiphon(antiphonText, resolveOfficeWinner(day));
        return psalmRefs.map((ref, i) => {
          const rawVerses = getPsalmVerses(ref.number, ref.verses).map((v) => ({ n: v.n, text: v.text, status: v.status }));
          const { verses, antiphon } = applyFlexaMark(rawVerses, i === 0 ? opening : undefined);
          return {
            kind: 'psalm' as const,
            psalmNumber: ref.number,
            antiphon,
            verses,
            verseRange: ref.verses,
          };
        });
      }
    case 'psalm':
      return [
        {
          kind: 'psalm',
          psalmNumber: part.psalmNumber,
          verses: getPsalmVerses(part.psalmNumber, part.verses).map((v) => ({
            n: v.n,
            text: v.text,
            status: v.status,
          })),
          verseRange: part.verses,
        },
      ];
    case 'canticle':
      return [{ kind: 'canticle', canticleId: part.canticleId, text: resolveCommon(part.textRef.id) }];
    case 'by-day-kind': {
      const winner = resolveOfficeWinner(day);
      if (
        part.omitOnDouble &&
        (isDoubleOrHigher(winner) || activeOctavesFor(day.date).length > 0)
      ) {
        return [];
      }
      const isVigil = winner.kind === 'sanctoral' && winner.rank === 'vigil';
      const useFeastForm =
        part.resolvedKind === 'chapter'
          ? !usesFeriaPrimeCapitulum(day)
          : isSundayOrFeastOffice(day) && !(part.vigilIsFerial && isVigil);
      const ref = useFeastForm ? part.sundayOrFeastRef : part.ferialRef;
      const refs = Array.isArray(ref) ? ref : [ref];
      if (part.resolvedKind === 'preces') {
        return refs.map((r) => ({ kind: 'preces', text: resolveCommon(r.id), label: part.label }));
      }
      return refs.map((r) => ({ kind: part.resolvedKind, text: resolveCommon(r.id) }));
    }
    case 'martyrology': {
      // Prime reads tomorrow's entry; the announcement is tomorrow's winner's.
      const entry = getMartyrologyEntryFor(date, martyrologyAnnouncementFor(addDays(date, 1)));
      // A feast may open its own Martyrology entry with an introduction (All
      // Souls' "Hac die Commemoratio..."); that entry is read at Prime the
      // day before, so it comes from tomorrow's winner.
      const winner = resolveOfficeWinner(resolveDay(addDays(date, 1)));
      const saint = winner.kind === 'sanctoral' ? getSaintRecord(winner.id) : undefined;
      const intro = saint?.propers ? resolveCommon(`martyrology-intro-${saint.propers}`) : undefined;
      const text: Partial<Record<string, string>> = { ...entry.text };
      if (intro) {
        for (const lang of ['la', 'en'] as const) {
          if (intro.text[lang] && text[lang]) text[lang] = `${intro.text[lang]}\n\n${text[lang]}`;
        }
      }
      return [{ kind: 'lesson', text: { text, status: entry.status }, label: 'Martyrology' }];
    }
    case 'rule-reading': {
      const reading = getRegulaReadingFor(date);
      const label = reading.label.en ?? reading.label.la;
      const labelLa = reading.label.la;
      return [
        { kind: 'preces', text: resolveCommon('prime-regula-blessing') },
        { kind: 'lesson', text: { text: reading.text, status: reading.status }, label, labelLa },
        { kind: 'preces', text: resolveCommon('lesson-close') },
      ];
    }
    case 'day-collect':
      return [{ kind: 'prayer', text: getDayCollect(day, 'prime') }];
    // Not used by Prime — Compline-only, or Little-Hours-only.
    case 'nunc-dimittis':
    case 'marian-antiphon':
    case 'lauds-psalmody':
    case 'lauds-office':
    case 'benedictus':
    case 'suffrages':
    case 'lauds-preces':
    case 'day-collects':
    case 'vespers-psalmody':
    case 'vespers-office':
    case 'magnificat':
    case 'vespers-preces':
      throw new Error(`Prime's ordo doesn't support a '${part.kind}' part`);
  }
}

export function resolveOrdo(date: string): ResolvedOrdo {
  const day = resolveDay(date);
  const definition = resolveDayRubrics(day).ordoVariant === 'dead' ? primeDeadDefinition : primeDefinition;
  const parts = definition.parts.flatMap((part) => resolvePart(part, date, day));
  return { hourId: 'prime', date, parts, dayLabel: getDayLabel(day) };
}
