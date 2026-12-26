import { getSaintRecord } from '../calendar/feasts';
import { getTemporalFeastRecord } from '../calendar/temporal-feasts';

/** The second id whose authored office content a feast falls back to, part by
 * part, after its own: a feast's `officeFrom` (Easter Monday shares
 * Easter Sunday's, All Souls the Office of the Dead's), or a saint's `propers` id when it differs from the
 * saint id (St. Michael, Sept 29, shares the Apparition's). */
export function sharedOfficeId(id: string | undefined): string | undefined {
  if (!id) return undefined;
  const temporal = getTemporalFeastRecord(id)?.officeFrom;
  if (temporal) return temporal;
  const saint = getSaintRecord(id);
  if (saint?.officeFrom) return saint.officeFrom;
  const propers = saint?.propers;
  return propers && propers !== id ? propers : undefined;
}
