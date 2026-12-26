import type { HourDefinition, HourPart, ResolvedOrdo, ResolvedPart } from './types';
import type { LiturgicalDay, Weekday } from '../calendar/types';
import { resolveDay } from '../calendar';
import { getDayLabel } from '../calendar/day-label';
import { votiveDay } from './office';
import { getPsalmsFor } from '../psalter/distribution';
import { getPsalmVerses } from '../psalter';
import { getOpeningVersicleId } from './opening-versicle';
import { getHymnDoxologyOverrideId } from './hymn-doxology';
import { lookupPart } from './resolve-part';
import { applyFlexaMark } from './antiphon';
import {
  resolveDayRubrics,
  resolveCommon,
  getDayCollect,
  openingAntiphon,
  resolveOfficeWinner,
  resolveMinorHourAntiphon,
  splitNamedAntiphon,
  substituteDoxology,
  isFerialOrVigil,
} from './resolve-common';
import sextDefinitionData from '../data/hours/sext.yml';
import sextDeadData from '../data/hours/sext-dead.yml';
import antiphonsData from '../data/hours/sext-antiphons.yml';

const sextDefinition = sextDefinitionData as HourDefinition;
const sextDeadDefinition = sextDeadData as HourDefinition;
const antiphons = antiphonsData as Record<Weekday, Partial<Record<string, string>>>;

function resolvePart(part: HourPart, day: LiturgicalDay): ResolvedPart[] {
  switch (part.kind) {
    case 'opening-versicle':
      // Real Tenebrae/Triduum rubric: this versicle's own baked-in Gloria
      // Patri means the whole thing is dropped, not seasonally varied —
      // same as matins.ts's opening block and compline.ts's own versicle.
      if (!resolveDayRubrics(day).openingVersicle) {
        return [];
      }
      return [{ kind: 'versicle', text: resolveCommon(getOpeningVersicleId(day)) }];
    case 'hymn': {
      const hymn = resolveCommon(part.textRef.id);
      const overrideId = getHymnDoxologyOverrideId(day);
      return [{ kind: 'hymn', text: substituteDoxology(hymn, overrideId ? resolveCommon(overrideId) : undefined) }];
    }
    case 'chapter':
      return [{ kind: 'chapter', text: lookupPart({ day, hour: 'sext', part: 'chapter', temporalKeys: [part.textRef.id.replace('sext-capitulum-', '')] }) }];
    case 'psalm':
      return [
        {
          kind: 'psalm',
          psalmNumber: part.psalmNumber,
          verses: getPsalmVerses(part.psalmNumber, part.verses).map((v) => ({ n: v.n, text: v.text, status: v.status })),
          verseRange: part.verses,
        },
      ];
    case 'prayer':
      return [{ kind: 'prayer', text: resolveCommon(part.textRef.id) }];
    case 'day-collect':
      return [{ kind: 'prayer', text: getDayCollect(day) }];
    case 'preces':
      if (part.ferialOnly && !isFerialOrVigil(day)) return [];
      return [{ kind: 'preces', text: resolveCommon(part.textRef.id), label: part.label }];
    case 'closing-antiphon':
      return [{ kind: 'antiphon', text: splitNamedAntiphon(resolveMinorHourAntiphon('sext', day, antiphons[day.weekday])).full }];
    case 'variable': {
      // Only 'by-weekday' applies here — one antiphon framing all three
      // psalms: incipit on the first, full repeat after the third (the
      // 'closing-antiphon' part below), as the reference engine's
      // antetpsalm does.
      const psalmRefs = getPsalmsFor('sext', day.weekday);
      const opening = openingAntiphon(resolveMinorHourAntiphon('sext', day, antiphons[day.weekday]), resolveOfficeWinner(day));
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
    // Not used by Sext.
    case 'responsory':
    case 'versicle':
    case 'canticle':
    case 'lesson':
    case 'martyrology':
    case 'rule-reading':
    case 'by-day-kind':
    case 'creed':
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
      throw new Error(`Sext's ordo doesn't support a '${part.kind}' part`);
  }
}

export function resolveOrdo(date: string, votive = false): ResolvedOrdo {
  const day = votive ? votiveDay() : resolveDay(date);
  const definition = resolveDayRubrics(day).ordoVariant === 'dead' ? sextDeadDefinition : sextDefinition;
  const parts = definition.parts.flatMap((part) => resolvePart(part, day));
  return { hourId: 'sext', date, parts, dayLabel: getDayLabel(day) };
}
