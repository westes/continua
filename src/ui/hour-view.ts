import { getState } from '../app-state';
import { resolveOrdo } from '../hours';
import type { ResolvedPart, ResolvedText, ResolvedVerse } from '../hours/types';
import { hourLabel } from './format';
import { latinHeading } from './headings';
import { tryGetCanticleName } from '../hours/lauds-canticles';

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function cellFor(resolved: ResolvedText | ResolvedVerse, lang: string): string {
  const status = resolved.status[lang] ?? 'missing';
  const text = resolved.text[lang];
  if (status === 'missing' || !text) {
    return '<span class="text-pending">(translation pending)</span>';
  }
  const escaped = escapeHtml(text);
  return status === 'draft' ? `<span class="text-draft" title="unverified draft text">${escaped}</span>` : escaped;
}

function renderColumns(resolved: ResolvedText | ResolvedVerse, languages: readonly string[]): string {
  const cols = languages
    .map((lang) => `<div class="lang-column" lang="${lang}">${cellFor(resolved, lang)}</div>`)
    .join('');
  return `<div class="lang-columns lang-columns-${languages.length}">${cols}</div>`;
}

// Scripture quotations always carry a full citation (book, chapter, verse) —
// shown once per currently-displayed language, deduplicated when they
// happen to match (e.g. a plain "Psalm 118" citation reused verbatim in
// both columns) — restricted to `languages` so a language-specific
// abbreviation (Latin "Jac 1:12" vs. English "Jas 1:12") never leaks into
// a single-language view.
function renderCitation(text: ResolvedText, languages: readonly string[]): string {
  if (!text.citation) {
    return '';
  }
  const values = [
    ...new Set(languages.map((lang) => text.citation![lang]).filter((v): v is string => Boolean(v))),
  ];
  return values.length ? `<p class="ordo-part-citation">${escapeHtml(values.join(' / '))}</p>` : '';
}

// A heading is either a plain English string (with the Latin supplied
// alongside it, or looked up in ui/headings.ts) or a per-language object —
// either way it renders as a lang-columns row matching the text underneath.
function renderHeading(
  label: string | Partial<Record<string, string>>,
  languages: readonly string[],
  labelLa?: string,
  tag = 'h3',
  className = 'ordo-part-label',
): string {
  const byLang: Partial<Record<string, string>> =
    typeof label === 'string' ? { en: label, la: labelLa ?? latinHeading(label) } : label;
  const cols = languages
    .map((lang) => `<span class="lang-column" lang="${lang}">${escapeHtml(byLang[lang] ?? '')}</span>`)
    .join('');
  return `<${tag} class="${className} lang-columns lang-columns-${languages.length}">${cols}</${tag}>`;
}

function renderPart(part: ResolvedPart, languages: readonly string[]): string {
  switch (part.kind) {
    case 'hymn':
    case 'chapter':
    case 'prayer':
      return `
        <section class="ordo-part ordo-part-${part.kind}">
          ${renderHeading(hourLabel(part.kind), languages)}
          ${renderCitation(part.text, languages)}
          ${renderColumns(part.text, languages)}
        </section>
      `;
    // Short liturgical dialogue — reads fine without a jargon label.
    case 'responsory':
    case 'versicle':
      return `
        <section class="ordo-part ordo-part-${part.kind}">
          ${renderColumns(part.text, languages)}
        </section>
      `;
    case 'antiphon':
      return `
        <section class="ordo-part ordo-part-antiphon">
          ${renderColumns(part.text, languages)}
        </section>
      `;
    case 'preces':
      return `
        <section class="ordo-part ordo-part-preces">
          ${part.label ? renderHeading(part.label, languages, part.labelLa) : ''}
          ${renderColumns(part.text, languages)}
        </section>
      `;
    case 'lesson':
      return `
        <section class="ordo-part ordo-part-lesson">
          ${renderHeading(part.label || 'Reading', languages, part.labelLa)}
          ${renderCitation(part.text, languages)}
          ${renderColumns(part.text, languages)}
          ${part.responsory ? `<div class="ordo-part-responsory">${renderColumns(part.responsory, languages)}</div>` : ''}
        </section>
      `;
    // A Gospel pericope, with its paired patristic homily (when authored)
    // nested right after it in the same section rather than as a separate
    // pool entry — see hours/matins.ts's buildReadingPool, which combines
    // the two into one atomic part specifically so they can never end up in
    // different nocturns. `part.source` (rare — see the 'gospel' type's own
    // doc comment) is homily attribution already folded into the pericope's
    // own text at the data layer; `part.homily`, when present, is a
    // genuinely separate reading, rendered with its own label underneath.
    case 'gospel':
      return `
        <section class="ordo-part ordo-part-lesson ordo-part-gospel">
          ${renderHeading(part.label || 'Gospel', languages)}
          ${renderCitation(part.text, languages)}
          ${renderColumns(part.text, languages)}
          ${part.source ? renderHeading(part.source, languages, part.sourceLa, 'p', 'ordo-part-citation') : ''}
          ${
            part.homily
              ? `
            <div class="ordo-part-homily">
              ${renderHeading(part.homily.source || 'Reading', languages)}
              ${renderColumns(part.homily.text, languages)}
            </div>
          `
              : ''
          }
          ${part.responsory ? `<div class="ordo-part-responsory">${renderColumns(part.responsory, languages)}</div>` : ''}
        </section>
      `;
    case 'psalm': {
      // Cite a bare "Psalm 50" when the whole chantable psalm is being
      // said; only an explicit sub-portion (a stanza of Psalm 118/138/
      // 143/144, e.g. "Psalm 118:1-10") gets verse numbers, since that's
      // a genuinely different citation from the whole psalm.
      const citation = part.verseRange ? `Psalm ${part.psalmNumber}:${part.verseRange}` : `Psalm ${part.psalmNumber}`;
      return `
        <section class="ordo-part ordo-part-psalm">
          ${part.antiphon ? renderColumns(part.antiphon, languages) : ''}
          ${renderHeading({ en: citation, la: citation.replace('Psalm', 'Psalmus') }, languages)}
          <div class="psalm-verses">
            ${part.verses.map((v) => `<div class="psalm-verse">${renderColumns(v, languages)}</div>`).join('')}
          </div>
          ${part.gloriaPatri ? `<div class="ordo-part-gloria-patri">${renderColumns(part.gloriaPatri, languages)}</div>` : ''}
        </section>
      `;
    }
    case 'canticle': {
      // The Latin title is always the id capitalized (it's already Latin —
      // canticum-ezechiae -> "Canticum Ezechiae"). English only matches
      // that pattern for names already conventional untranslated in
      // English (Benedictus, Magnificat, Nunc Dimittis); the 7 Lauds
      // weekday OT canticles have a real English name (e.g. "Canticle of
      // Ezechias") authored separately — see lauds-canticles.ts.
      const derivedTitle = part.canticleId
        .split('-')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
      const title: Partial<Record<string, string>> = {
        la: derivedTitle,
        en: tryGetCanticleName(part.canticleId) ?? derivedTitle,
      };
      const titleCols = languages
        .map((lang) => `<span class="lang-column" lang="${lang}">${escapeHtml(title[lang] ?? derivedTitle)}</span>`)
        .join('');
      return `
        <section class="ordo-part ordo-part-canticle">
          ${part.antiphon ? renderColumns(part.antiphon, languages) : ''}
          <h3 class="ordo-part-label lang-columns lang-columns-${languages.length}">${titleCols}</h3>
          ${renderCitation(part.text, languages)}
          ${renderColumns(part.text, languages)}
          ${part.gloriaPatri ? `<div class="ordo-part-gloria-patri">${renderColumns(part.gloriaPatri, languages)}</div>` : ''}
        </section>
      `;
    }
    case 'section-heading':
      return renderHeading(part.label, languages, undefined, 'h2', 'section-heading');
    case 'te-deum':
      return `
        <section class="ordo-part ordo-part-te-deum">
          <h3 class="ordo-part-label">Te Deum</h3>
          ${renderColumns(part.text, languages)}
        </section>
      `;
  }
}

export function renderHourView(container: HTMLElement): void {
  const { date, selectedHour, languages, office, intention } = getState();
  const ordo = resolveOrdo(selectedHour, date, office === 'dead' ? intention : undefined);

  if (ordo.notImplemented) {
    container.innerHTML = `
      <div class="hour-view hour-view-pending">
        <p>This hour hasn't been built yet.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="hour-view">
      ${ordo.parts.map((part) => renderPart(part, languages)).join('')}
    </div>
  `;
}
