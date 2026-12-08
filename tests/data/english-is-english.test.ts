import { describe, expect, it } from 'vitest';
import { load } from 'js-yaml';

// The English side must never show Latin, a blank where Latin has words, or
// the reference engine's own markup (`$Per Dominum`, `~(`, a leading `v.`).
const sources = import.meta.glob('../../src/data/{la,en}/**/*.yml', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const words = (s: string) =>
  (s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/æ/gi, 'ae').replace(/œ/gi, 'oe').toLowerCase().match(/[a-z]+/g) ?? []).join(' ');

// Language-neutral keys, and text that is legitimately the same in both.
const NEUTRAL = /\/(id|status|antiphonStatus|nocturn|tag|temporal|book|citation|category|aliases\/\d+)$/;
const SAME_IN_BOTH = /^((alleluia|allelua|amen|o adonai|v|r) ?)+$/;
const NEUTRAL_LA = /\/(id|status|category|aliases\/\d+)$/;
const MARKUP = /\$[A-Z]|&[a-zA-Z]+\b|~[(A-Z]|^\s*v\. [A-Z]/m;

const pairs: { where: string; la: string; en: unknown }[] = [];
function walk(la: unknown, en: unknown, where: string) {
  if (typeof la === 'string') pairs.push({ where, la, en });
  else if (la && typeof la === 'object') {
    for (const [k, v] of Object.entries(la)) walk(v, (en as Record<string, unknown> | undefined)?.[k], `${where}/${k}`);
  }
}
for (const [path, raw] of Object.entries(sources)) {
  if (path.includes('/data/la/')) walk(load(raw), load(sources[path.replace('/data/la/', '/data/en/')] ?? '{}'), path.split('/data/la/')[1]!);
}
const text = pairs.filter((p) => !NEUTRAL.test(p.where) && words(p.la));

describe('English text', () => {
  it('finds text to check', () => {
    expect(text.length).toBeGreaterThan(1000);
  });
  it('exists wherever Latin does', () => {
    expect(text.filter((p) => typeof p.en !== 'string' || !p.en.trim()).map((p) => p.where)).toEqual([]);
  });
  it('is not the Latin copied over', () => {
    const copied = text.filter((p) => typeof p.en === 'string' && words(p.en) === words(p.la) && words(p.la).includes(' ') && !SAME_IN_BOTH.test(words(p.la)));
    expect(copied.map((p) => p.where)).toEqual([]);
  });
  it('carries no source markup', () => {
    expect(text.filter((p) => typeof p.en === 'string' && MARKUP.test(p.en)).map((p) => p.where)).toEqual([]);
  });
});

describe('Latin text', () => {
  it('has no English in it', () => {
    const english = /\b(the|of|unto|thy|hath|sermon|homily|bishop|priest|abbot|book|commentary)\b/;
    expect(pairs.filter((p) => !NEUTRAL_LA.test(p.where) && english.test(words(p.la))).map((p) => `${p.where}: ${p.la.slice(0, 80)}`)).toEqual([]);
  });
  it('carries no source markup', () => {
    expect(text.filter((p) => MARKUP.test(p.la)).map((p) => p.where)).toEqual([]);
  });
});
