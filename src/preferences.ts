/** The settings Continua has, declared once each. */
import { choiceSetting, register, textSetting } from './settings';
import { OCCASIONS, type OccasionId, type Person } from './hours/office';

export const OCCASION = register(
  choiceSetting<OccasionId>(
    'occasion',
    'Occasion',
    Object.fromEntries(OCCASIONS.map((o) => [o.id, o.label.en])) as Record<OccasionId, string>,
    'all',
  ),
);
export const PERSON = register(choiceSetting<Person>('person', 'Who it is for', { man: 'A man', woman: 'A woman', several: 'Several people' }, 'man'));
export const NAME = register(textSetting('name', 'Name'));
export const LATIN_NAME = register(textSetting('latinName', 'Name in Latin'));
export const DEATH_DATE = register<string>({
  key: 'deathDate',
  label: 'Date of death',
  fallback: '',
  parse: (raw) => (typeof raw === 'string' && /^(\d{4}-\d{2}-\d{2})?$/.test(raw) ? raw : undefined),
  show: (value) => value || '(blank)',
});
export const LANGUAGES = register(
  choiceSetting<'en' | 'la' | 'en,la'>('languages', 'Display language', { en: 'English', la: 'Latin', 'en,la': 'English and Latin' }, 'en'),
);
