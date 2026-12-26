/** The only reader and writer of stored settings, and the transfer link that
 * carries them to another device. Nothing here talks to a server: the link
 * keeps its data after `#`, which a browser never sends.
 *
 * To add a setting, declare it in `SETTINGS`. Storage, the link, the preview
 * and merging all work from that list. */

export interface SettingDef<T = unknown> {
  key: string;
  label: string;
  fallback: T;
  /** A stored or received value, or `undefined` when it isn't usable. */
  parse: (raw: unknown) => T | undefined;
  /** How the value reads in the import preview. */
  show: (value: T) => string;
}

/** One stored value and when it was last changed (ms). */
export interface Entry {
  value: unknown;
  at: number;
}
export type Entries = Record<string, Entry>;

export class SettingsLinkError extends Error {}

const STORAGE_KEY = 'continua.settings';
const FORMAT = 1;
const FRAGMENT = '#settings=';
const MAX_LENGTH = 1_000_000;

export function choiceSetting<T extends string>(key: string, label: string, choices: Record<T, string>, fallback: T): SettingDef<T> {
  return {
    key,
    label,
    fallback,
    parse: (raw) => (typeof raw === 'string' && Object.hasOwn(choices, raw) ? (raw as T) : undefined),
    show: (value) => choices[value],
  };
}

export function textSetting(key: string, label: string): SettingDef<string> {
  return {
    key,
    label,
    fallback: '',
    parse: (raw) => (typeof raw === 'string' && raw.length <= 200 ? raw.replace(/\p{Cc}/gu, ' ') : undefined),
    show: (value) => value || '(blank)',
  };
}

export const SETTINGS: SettingDef<any>[] = [];

export function register<T>(def: SettingDef<T>): SettingDef<T> {
  SETTINGS.push(def);
  return def;
}

function isEntries(value: unknown): value is Entries {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.values(value).every((e) => !!e && typeof e === 'object' && Number.isFinite((e as Entry).at) && 'value' in e)
  );
}

/** Everything stored, settings this version doesn't recognise included. */
export function readEntries(): Entries {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    return stored?.v === FORMAT && isEntries(stored.entries) ? stored.entries : {};
  } catch {
    return {};
  }
}

function writeEntries(entries: Entries): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: FORMAT, entries }));
  } catch {
    // Storage blocked or full: the setting lasts for this visit only.
  }
}

export function getSetting<T>(def: SettingDef<T>): T {
  const entry = readEntries()[def.key];
  return (entry && def.parse(entry.value)) ?? def.fallback;
}

export function setSetting<T>(def: SettingDef<T>, value: T): void {
  if (getSetting(def) === value) return;
  writeEntries({ ...readEntries(), [def.key]: { value, at: Date.now() } });
}

// --- transfer link ---

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

async function pipe(bytes: Uint8Array<ArrayBuffer>, through: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Response(bytes).body!.pipeThrough(through);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** `z.` is compressed, `j.` is plain, for browsers without the compressor. */
export async function encodeSettings(entries: Entries = readEntries()): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify({ v: FORMAT, entries }));
  if (typeof CompressionStream === 'undefined') return `j.${toBase64Url(bytes)}`;
  return `z.${toBase64Url(await pipe(bytes, new CompressionStream('deflate-raw')))}`;
}

export async function transferLink(base: string): Promise<string> {
  return `${base}${FRAGMENT}${await encodeSettings()}`;
}

/** The settings code inside a pasted link or address fragment. */
export function codeFrom(text: string): string | undefined {
  const at = text.indexOf(FRAGMENT);
  return at === -1 ? undefined : text.slice(at + FRAGMENT.length).trim();
}

export async function decodeSettings(code: string): Promise<Entries> {
  const damaged = new SettingsLinkError('This transfer link is damaged or incomplete. Make a new one and try again.');
  if (code.length > MAX_LENGTH) throw damaged;
  let data: unknown;
  try {
    const kind = code.slice(0, 2);
    let bytes = fromBase64Url(code.slice(2));
    if (kind === 'z.') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
    else if (kind !== 'j.') throw damaged;
    if (bytes.length > MAX_LENGTH) throw damaged;
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw damaged;
  }
  const record = data as { v?: unknown; entries?: unknown } | null;
  if (typeof record?.v === 'number' && record.v > FORMAT) {
    throw new SettingsLinkError('This link was made by a newer Continua. Update this one, then open the link again.');
  }
  if (record?.v !== FORMAT || !isEntries(record.entries)) throw damaged;
  return Object.fromEntries(Object.entries(record.entries).filter(([key]) => key !== '__proto__'));
}

export interface ImportChange {
  label: string;
  incoming: string;
  current: string;
  /** False when this device changed the setting more recently. */
  applies: boolean;
}

/** The recognised settings that differ from this device's. */
export function previewImport(incoming: Entries): ImportChange[] {
  const local = readEntries();
  return SETTINGS.flatMap((def) => {
    const entry = incoming[def.key];
    const value = entry && def.parse(entry.value);
    if (!entry || value === undefined || value === getSetting(def)) return [];
    const mine = local[def.key];
    return [{ label: def.label, incoming: def.show(value), current: def.show(getSetting(def)), applies: !mine || entry.at > mine.at }];
  });
}

/** Newest wins, entry by entry. Unrecognised entries are kept and passed on. */
export function applyImport(incoming: Entries): void {
  const merged = readEntries();
  for (const [key, entry] of Object.entries(incoming)) {
    const def = SETTINGS.find((d) => d.key === key);
    if (def && def.parse(entry.value) === undefined) continue;
    if (!merged[key] || entry.at > merged[key].at) merged[key] = entry;
  }
  writeEntries(merged);
}
