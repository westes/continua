# Design

Continua is not a reconstruction of any single historical breviary. It's a personal office
design that draws on several historical sources as material and inspiration, without
reproducing any one of them exactly. This document explains what's blended, and why.

## What's blended

- **Structure / hour-shape**: chiefly the Monastic Tridentinum (1617), via the
  `divinum-officium-reference` reference engine (a sibling repo). Matins is the hour most
  likely to diverge from any single historical office — see "Matins" below.
- **Precedence / rubrics**: taken from the Divino Afflatu rubrics, not the Monastic 1617
  rubrics that otherwise supply the hour structure.
- **Calendar / saints**: merged from *both* the Tridentine 1906 calendar and the Divino
  Afflatu (1954) calendar. Source comments throughout the codebase cite both tracks
  separately and deliberately — that's not an inconsistency to resolve toward one track.

## Commemorations and octaves

Handled more generously than any one historical rite. When multiple saints fall on the same
day, each gets its own commemoration and reading, rather than a single "office winner" taking
all and the rest being dropped. Every active octave gets its own reading, for the same reason.

## Antiphon doubling

If the thing being celebrated ranks Double or higher, its antiphons are doubled: said whole
before the psalm or canticle as well as after. Below that, only the opening words (up to the
`*`) are said before. It does not matter how the day came to be celebrated: a saint, a
temporal feast, a transferred feast or a day within an octave all follow the rank the day's
heading shows. This holds at every hour. The Office of the Dead also doubles.

The `‡` mark, where the antiphon's words leave off in the psalm verse, goes in the psalm
only, never on the antiphon.

## The Office of the Dead on any day

It can be said on any date in place of the day's office, never alongside it on one page.
It takes nothing from the date: no saints, commemorations, octaves, season, reading plan or
Martyrology. All Souls is the same office with its own lessons and collects.

## Settings and other devices

No accounts and nothing stored on a server. Settings travel in a link the user sends
themself, held after `#`; entries merge newest-wins one at a time.

## Matins

Matins' nocturn and reading structure is the point of deepest deliberate divergence from any
historical office:
- Split lessons that were only split in the source material to fill a fixed lesson-count slot
  are recombined into their natural units.
- The number of scripture readings per day is variable, driven by a personal Bible reading
  plan rather than a fixed historical lesson count.
- The Rule of Benedict's summer reading-contraction is rejected — the reading plan runs at
  full length year-round.
- Gospel readings are treated as their own distinct kind of reading, not folded into the
  scripture-lesson rotation.

## Hymn textual variants

Where the reference engine carries more than one Latin recension of the same hymn — for
example, a pre-Urban VIII medieval text alongside the 1631 Urban VIII revision — Continua
prefers the pre-Urban VIII text as a standing default, not a per-hymn judgment call. The 1631
revision was a classicizing exercise that generally traded away concrete, vivid imagery for
smoother Latin meter; the older text is usually the richer one. This preference is independent
of whichever structural track (Monastic vs. secular) a given hour otherwise draws from.

## Ferial Preces breadth

Lauds', Vespers', and Prime's ferial Preces (Kyrie/Pater Noster plus a short versicle/response
litany) run on *every* plain ferial-or-vigil day — wider than history's Advent/Lent/Ember/
Vigil-only gating. This is a deliberate, confirmed-generous choice, not a bug to narrow toward
the historical gating.

## Rank deflation for late canonizations

For a saint whose own canonization or cultus postdates roughly 1600, Continua deflates the
reference engine's source rank one tier down (`simplex < vigil < semiduplex < duplex <
duplex-majus < duplex-2-classis < duplex-1-classis`) rather than taking the source rank at
face value. Example: St. Rose of Lima (canonized 1671) — source rank `Duplex`, Continua rank
`semiduplex`.

From the Baroque/Counter-Reformation period on, "new canonization" and "Duplex" became close
to a package deal — a default starting grade granted near-automatically — while genuinely
ancient, more historically significant saints (e.g. St. Augustine, also nominally `duplex`)
mostly just kept whatever rank they'd always had. Taking the late source rank at face value
would put a routine 17th-century canonization on the same rung as a Doctor of the Church,
which isn't a meaningful comparison.

This deflation applies only when the *saint's own cultus* is genuinely late — not to older
saints who merely lack their own calendar file because a later canonization displaced them
onto a suffixed sibling file or a different date on the general calendar (e.g. Ss. Felix and
Adauctus, St. Paul the Hermit). Those keep their real historical rank unchanged.

## Versioning philosophy

Continua is at v1: content and mechanism are both feature-complete for the app's own scope —
built for the author's own use, with no accommodation for any other user. v2 is reserved for
either a compatibility break or the app becoming usable/needed by someone who isn't its
author; adding a feature, even a large one, doesn't itself cross that line. See `CLAUDE.md`
for the concrete versioning/release mechanics.

---

When extending Continua, treat the reference engine's raw files as a content/structure
*source*, not a target to replicate — deviating from "the historical/reference-engine way" on
purpose is expected and correct here, not a bug.

## Matins psalmody is monastic twelve

A feast with its own Matins psalmody says six psalms, six psalms and three
canticles. Only the Office of the Dead and the Triduum say nine. Where the
reference has no monastic form, Continua compiles one: the feast's own nine
(six and three), three more psalms with their antiphons from the closest
monastic office, and that office's canticles. `tests/data/matins-twelve.test.ts`
holds the count.

The Sunday within the Corpus Christi or Sacred Heart octave says the feast's
Matins psalms and antiphons (`sundayInOctaveMatins`), and is otherwise said
as a Sunday.
