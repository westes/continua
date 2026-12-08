// Display citations ("Ezek 1:1-9", "Job 34-37") for a list of scripture
// passages -- the one place that turns authored `passages:` into the line a
// scripture reading shows under its heading, for every source that authors
// readings this way (the bible plan, octave readings).
import type { LanguageCode } from '../psalter/types';
import type { ScriptureCitation } from './octave-readings';

/** Every book as [Latin abbreviation, English abbreviation, ...other spellings
 * met in the data]. The Apocalypse is "Apoc" in both, never "Rev". */
const BOOKS: readonly (readonly string[])[] = [
  ['Gen', 'Gen'], ['Exod', 'Exod'], ['Lev', 'Lev'], ['Num', 'Num'], ['Deut', 'Deut'],
  ['Jos', 'Josh'], ['Judic', 'Judg', 'jdc'], ['Ruth', 'Ruth'],
  ['1 Reg', '1 Sam'], ['2 Reg', '2 Sam'], ['3 Reg', '1 Kgs'], ['4 Reg', '2 Kgs'],
  ['1 Par', '1 Chr'], ['2 Par', '2 Chr'], ['1 Esdr', 'Ezra'], ['2 Esdr', 'Neh'],
  ['Tob', 'Tob', 'tobias'], ['Judith', 'Jdt', 'jdth'], ['Esth', 'Esth'], ['Job', 'Job'], ['Ps', 'Ps'],
  ['Prov', 'Prov'], ['Eccl', 'Eccl'], ['Cant', 'Song', 'canticleofcanticles'], ['Sap', 'Wis'],
  ['Eccli', 'Sir', 'ecclesiasticus'], ['Isa', 'Isa', 'is', 'isaiah'], ['Jer', 'Jer'], ['Lam', 'Lam'],
  ['Bar', 'Bar'], ['Ezech', 'Ezek'], ['Dan', 'Dan'], ['Osee', 'Hos'], ['Joel', 'Joel'], ['Amos', 'Amos'],
  ['Abd', 'Obad'], ['Jon', 'Jonah'], ['Mich', 'Mic'], ['Nah', 'Nah'], ['Hab', 'Hab'], ['Soph', 'Zeph'],
  ['Agg', 'Hag'], ['Zach', 'Zech', 'zechariah'], ['Mal', 'Mal'], ['1 Mach', '1 Macc'], ['2 Mach', '2 Macc'],
  ['Matt', 'Matt', 'matth', 'matthew', 'matthaeus', 'matthæus', 'mt'], ['Marc', 'Mark'], ['Luc', 'Luke', 'lucas'],
  ['Joann', 'John', 'joan', 'joannes', 'joh'], ['Act', 'Acts'], ['Rom', 'Rom', 'romans'],
  ['1 Cor', '1 Cor', '1corinthians'], ['2 Cor', '2 Cor'], ['Gal', 'Gal'], ['Eph', 'Eph'],
  ['Phil', 'Phil', 'philipp', 'philippians'], ['Col', 'Col'], ['1 Thess', '1 Thess'], ['2 Thess', '2 Thess'],
  ['1 Tim', '1 Tim'], ['2 Tim', '2 Tim'], ['Tit', 'Titus'], ['Phlm', 'Phlm', 'philem'], ['Hebr', 'Heb'],
  ['Jac', 'Jas'], ['1 Petr', '1 Pet', '1peter'], ['2 Petr', '2 Pet', '2peter'], ['1 Joann', '1 John', '1joan'],
  ['2 Joann', '2 John', '2joan'], ['3 Joann', '3 John', '3joan'], ['Jud', 'Jude'], ['Apoc', 'Apoc', 'apo'],
];

const bookKey = (name: string) => name.toLowerCase().replace(/[\s.]/g, '');

const BOOK_BY_KEY = new Map<string, readonly string[]>();
for (const book of BOOKS) {
  for (const name of book) BOOK_BY_KEY.set(bookKey(name), book);
}
// The scripture store's and bible plan's own keys for the two historical books.
for (const [alias, la] of [['1kgs', '3reg'], ['2kgs', '4reg']]) BOOK_BY_KEY.set(alias!, BOOK_BY_KEY.get(la!)!);

/** A book name: optional number, then a word, ahead of a chapter number. */
const BOOK_IN_CITATION = /((?:[1-4] ?)?(?:Canticle of Canticles|[A-Za-zæœ]+))\.?(?= ?\d)/g;

/** The book names in `citation` that no entry above knows. */
export function unknownBooks(citation: string): string[] {
  return [...citation.matchAll(BOOK_IN_CITATION)].map((m) => m[1]!).filter((name) => !BOOK_BY_KEY.has(bookKey(name)));
}

/** Rewrites every book name in `citation` to `lang`'s abbreviation, however
 * the source spelled it ("Sap 5:5" is "Wis 5:5" in English). */
export function normalizeCitation(citation: string, lang: 'la' | 'en'): string {
  return citation.replace(BOOK_IN_CITATION, (whole, name: string) => {
    const book = BOOK_BY_KEY.get(bookKey(name));
    return book ? `${book[lang === 'la' ? 0 : 1]} ` : whole;
  }).replace(/  +/g, ' ');
}

function citationLabel({ book, chapter, verses }: ScriptureCitation): string {
  return verses ? `${book} ${chapter}:${verses}` : `${book} ${chapter}`;
}

/** Joins back-to-back verse ranges of one chapter ("1:1-3", "1:4-6", "1:7-9")
 * into the single range they make up ("1:1-9"); anything not strictly
 * contiguous is left as authored. */
function mergeContiguousVerses(passages: ScriptureCitation[]): ScriptureCitation[] {
  const out: ScriptureCitation[] = [];
  for (const p of passages) {
    const prev = out[out.length - 1];
    const range = (v: string | undefined) => {
      const m = v?.match(/^(\d+)(?:-(\d+))?$/);
      return m ? ([Number(m[1]), Number(m[2] ?? m[1])] as const) : undefined;
    };
    const a = prev && prev.book === p.book && prev.chapter === p.chapter ? range(prev.verses) : undefined;
    const b = a ? range(p.verses) : undefined;
    if (prev && a && b && b[0] === a[1] + 1) {
      out[out.length - 1] = { ...prev, verses: `${a[0]}-${b[1]}` };
    } else {
      out.push(p);
    }
  }
  return out;
}

/** Collapses consecutive same-book, whole-chapter passages (e.g. Job 34, 35,
 * 36, 37 — the source data authors one entry per chapter) into a compact
 * "Book start-end" range, since `citationLabel` alone would otherwise
 * produce a separate "Book N" for each chapter. Verse-qualified citations
 * never merge into a range. */
function formatCitationLabel(rawPassages: ScriptureCitation[]): string {
  const passages = mergeContiguousVerses(rawPassages);
  const segments: string[] = [];
  let i = 0;
  while (i < passages.length) {
    const start = passages[i]!;
    if (start.verses) {
      segments.push(citationLabel(start));
      i++;
      continue;
    }
    let j = i;
    while (
      j + 1 < passages.length &&
      passages[j + 1]!.book === start.book &&
      !passages[j + 1]!.verses &&
      passages[j + 1]!.chapter === passages[j]!.chapter + 1
    ) {
      j++;
    }
    segments.push(j > i ? `${start.book} ${start.chapter}-${passages[j]!.chapter}` : `${start.book} ${start.chapter}`);
    i = j + 1;
  }
  return segments.join('; ');
}

/** The bilingual citation for a reading made of `passages`. */
export function formatCitation(passages: ScriptureCitation[]): Partial<Record<LanguageCode, string>> {
  const label = formatCitationLabel(passages);
  return { la: normalizeCitation(label, 'la'), en: normalizeCitation(label, 'en') };
}
