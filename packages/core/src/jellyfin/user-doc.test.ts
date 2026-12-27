import { expect, it, vi } from 'vitest';
import { userDoc } from './user-doc.js';

const held = new Map<string, unknown>();
let saved: Record<string, unknown> | null = null;
const later = () => new Promise((done) => setTimeout(done, 2));

vi.mock('../utils/cache.js', () => ({
  Cache: {
    getInstance: () => ({
      get: async (key: string) => held.get(key),
      set: async (key: string, value: unknown) => void held.set(key, value),
    }),
  },
}));
vi.mock('../db/repositories/jellyfin.js', () => ({
  JellyfinRepository: {
    getDisplayPrefs: async () => (await later(), saved),
    setDisplayPrefs: async (
      _scope: unknown,
      _id: string,
      _client: string,
      doc: Record<string, unknown>
    ) => {
      await later();
      saved = doc;
    },
  },
}));

it('keeps every one of several changes made at once', async () => {
  const doc = userDoc<{ all: number[] }>('test', (stored) => ({
    all: (stored?.all as number[]) ?? [],
  }));
  const me = { uuid: 'u', profile: '' };
  const add = (n: number) =>
    doc.edit(me, ({ all }) => {
      if (n === 2) throw new Error('refused');
      return { all: [...all, n] };
    });
  await Promise.allSettled([add(1), add(2), add(3)]);
  expect(await doc.get(me)).toEqual({ all: [1, 3] });
  expect(saved).toEqual({ all: [1, 3] });
});
