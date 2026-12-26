// @vitest-environment jsdom
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyImport, codeFrom, decodeSettings, encodeSettings, getSetting, previewImport, readEntries, register,
  setSetting, SETTINGS, textSetting, transferLink, type Entries,
} from '../src/settings';
import { NAME, OCCASION } from '../src/preferences';
import { useMemoryStorage } from './memory-storage';

useMemoryStorage();

const at = (value: unknown, when: number) => ({ value, at: when });

describe('settings and the transfer link', () => {
  beforeEach(() => localStorage.clear());
  afterAll(() => vi.unstubAllGlobals());

  it('round-trips through a link, keeping everything after #', async () => {
    setSetting(NAME, 'Zofia Wiśniewska');
    setSetting(OCCASION, 'anniversary');
    const link = await transferLink('https://example.org/continua/');
    expect(link.split('#')[0]).toBe('https://example.org/continua/');
    const sent = readEntries();
    localStorage.clear();
    applyImport(await decodeSettings(codeFrom(link)!));
    expect(readEntries()).toEqual(sent);
    expect(getSetting(NAME)).toBe('Zofia Wiśniewska');
  });

  it('merges newest-wins, one setting at a time', () => {
    localStorage.setItem('continua.settings', JSON.stringify({ v: 1, entries: { name: at('Mine', 200), occasion: at('burial', 100) } }));
    const incoming: Entries = { name: at('Theirs', 100), occasion: at('anniversary', 200) };
    expect(previewImport(incoming).map((c) => [c.label, c.applies])).toEqual([['Occasion', true], ['Name', false]]);
    applyImport(incoming);
    expect(getSetting(NAME)).toBe('Mine');
    expect(getSetting(OCCASION)).toBe('anniversary');
  });

  it('keeps and passes on a setting it does not know', async () => {
    applyImport({ fromTheFuture: at({ a: 1 }, 5) });
    const onward = await decodeSettings(await encodeSettings());
    expect(onward.fromTheFuture).toEqual(at({ a: 1 }, 5));
    expect(previewImport(onward)).toEqual([]);
  });

  it('carries a new setting with no change to the transfer code', async () => {
    const extra = register(textSetting('testOnly', 'Test only'));
    try {
      setSetting(extra, 'hello');
      const code = await encodeSettings();
      localStorage.clear();
      const incoming = await decodeSettings(code);
      expect(previewImport(incoming)).toMatchObject([{ label: 'Test only', incoming: 'hello' }]);
      applyImport(incoming);
      expect(getSetting(extra)).toBe('hello');
    } finally {
      SETTINGS.splice(SETTINGS.indexOf(extra), 1);
    }
  });

  it('ignores an unusable value', () => {
    applyImport({ occasion: at('<script>', 5) });
    expect(getSetting(OCCASION)).toBe('all');
  });

  it.each(['', 'z.!!!', 'q.abcd', `j.${btoa('{"v":1}')}`])('refuses a damaged link %j', async (code) => {
    await expect(decodeSettings(code)).rejects.toThrow('damaged');
  });

  it('says so when a link comes from a newer format', async () => {
    await expect(decodeSettings(`j.${btoa('{"v":2,"entries":{}}')}`)).rejects.toThrow('newer');
  });
});
