// Latin wording for the fixed headings. Headings built from a feast's name or a
// reading's attribution carry their own Latin on the part (`labelLa`).
const LATIN: Record<string, string> = {
  Hymn: 'Hymnus',
  Chapter: 'Capitulum',
  Prayer: 'Oratio',
  Reading: 'Léctio',
  Gospel: 'Evangélium',
  Invitatory: 'Invitatórium',
  'Nocturn I': 'Noctúrnus I',
  'Nocturn II': 'Noctúrnus II',
  'Nocturn III': 'Noctúrnus III',
  'Short Reading': 'Léctio brevis',
  Conclusion: 'Conclúsio',
  Preces: 'Preces',
  Martyrology: 'Martyrológium',
  'Athanasian Creed': 'Sýmbolum Athanasiánum',
  'Commemoration of the Dead': 'Commemorátio Defunctórum',
  'Commemoration of the Holy Cross': 'Commemorátio de Cruce',
  'Commemoration of the Blessed Virgin Mary': 'Commemorátio de beáta María',
  'Commemoration of St. Joseph': 'Commemorátio de sancto Joseph',
  'Commemoration of the Holy Apostles Peter and Paul': 'Commemorátio de Apóstolis Petro et Paulo',
  'For Peace': 'Pro pace',
  'Marian Antiphon': 'Antíphona beátæ Maríæ',
};

export function latinHeading(english: string): string {
  return LATIN[english] ?? english;
}
