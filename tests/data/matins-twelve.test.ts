import { describe, it, expect } from 'vitest';
import { parse } from 'node:path';

// A feast with its own Matins psalmody has the monastic twelve (six and six)
// and three canticles. Only the Office of the Dead and the Triduum say nine.
const NINE = ['office-of-the-dead', 'maundy-thursday', 'good-friday', 'holy-saturday'];

type Nocturn = { groups?: { psalms: number[] }[]; canticles?: unknown[] };
const files = import.meta.glob('../../src/data/la/propers/*.yml', { eager: true, import: 'default' }) as Record<
  string,
  { 'matins-psalmody'?: { nocturn1?: Nocturn; nocturn2?: Nocturn; nocturn3?: Nocturn } }
>;
const count = (n?: Nocturn) => (n?.groups ?? []).reduce((sum, g) => sum + g.psalms.length, 0);

describe('proper Matins psalmody', () => {
  const cases = Object.entries(files)
    .map(([path, data]) => [parse(path).name, data['matins-psalmody']] as const)
    .filter(([id, p]) => p?.nocturn3?.canticles !== undefined || (p?.nocturn3 !== undefined && !NINE.includes(id)));

  it.each(cases)('%s says six, six and three canticles', (_, p) => {
    expect([count(p?.nocturn1), count(p?.nocturn2), p?.nocturn3?.canticles?.length]).toEqual([6, 6, 3]);
  });
});
