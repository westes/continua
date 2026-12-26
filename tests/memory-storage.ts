import { beforeAll, vi } from 'vitest';

/** Node's own `localStorage` global shadows jsdom's and is unusable without a
 * flag, so tests that need storage bring their own. */
export function useMemoryStorage(): void {
  // At run time, not import time: another file's clean-up would remove it.
  beforeAll(() => install());
}

function install(): void {
  const items = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
    clear: () => items.clear(),
  });
}
