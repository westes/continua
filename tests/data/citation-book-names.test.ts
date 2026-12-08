import { describe, it, expect } from 'vitest';
import { normalizeCitation, unknownBooks } from '../../src/propers/citations';
import { resolveOrdo } from '../../src/hours';

const modules = import.meta.glob<{ default: unknown }>('../../src/data/**/*.yml', { eager: true });

function citations(value: unknown, out: string[]): void {
  if (!value || typeof value !== 'object') return;
  for (const [key, inner] of Object.entries(value)) {
    if (key !== 'citation') citations(inner, out);
    else if (typeof inner === 'string') out.push(inner);
    else if (inner) out.push(...Object.values(inner as Record<string, string>).filter((v) => typeof v === 'string'));
  }
}

describe('scripture citations', () => {
  it('names only books the table knows, in every data file', () => {
    const unknown = Object.entries(modules).flatMap(([file, mod]) => {
      const found: string[] = [];
      citations(mod.default, found);
      // Chapter references to the Fathers ("ch. 2") are not scripture.
      return found.filter((c) => !/\b(ch|cap)\./.test(c) && unknownBooks(c).length).map((c) => `${file}: ${c}`);
    });
    expect(unknown).toEqual([]);
  });

  it('is already spelled for its language in every source file', () => {
    const wrong = Object.entries(modules).flatMap(([file, mod]) => {
      const lang = file.match(/\/data\/(la|en)\//)?.[1] as 'la' | 'en' | undefined;
      if (!lang) return [];
      const found: string[] = [];
      citations(mod.default, found);
      return found.filter((c) => !/\b(ch|cap)\./.test(c) && normalizeCitation(c, lang) !== c).map((c) => `${file}: ${c}`);
    });
    expect(wrong).toEqual([]);
  });

  it.each([
    ['Sap 5:1-5', 'Sap 5:1-5', 'Wis 5:1-5'],
    ['Wis 5:5', 'Sap 5:5', 'Wis 5:5'],
    ['Sir 24:1', 'Eccli 24:1', 'Sir 24:1'],
    ['1 Reg 2:1', '1 Reg 2:1', '1 Sam 2:1'],
    ['1kgs 3', '3 Reg 3', '1 Kgs 3'],
    ['Matthew 5:13-19; Joannes 1:1', 'Matt 5:13-19; Joann 1:1', 'Matt 5:13-19; John 1:1'],
    ['Canticle of Canticles 2:1', 'Cant 2:1', 'Song 2:1'],
    ['apoc 21', 'Apoc 21', 'Apoc 21'],
  ])('%s', (source, la, en) => {
    expect(normalizeCitation(source, 'la')).toBe(la);
    expect(normalizeCitation(source, 'en')).toBe(en);
  });

  it('reaches the page: the English column never says Sap', () => {
    const page = JSON.stringify(resolveOrdo('lauds', '2026-05-01'));
    expect(page).not.toMatch(/"en":"Sap /);
  });
});
