import { JellyfinRepository } from '../db/repositories/jellyfin.js';
import { Cache } from '../utils/cache.js';
import type { WatchScope } from '../watch-state/types.js';

/** Short, as another replica may hold the edit. */
const HELD_TTL = 60;

/** Whose a document is, for what is kept of each in memory. */
export const userKey = (scope: WatchScope) => `${scope.uuid}|${scope.profile}`;

/**
 * A document of each user's, kept beside the display preferences under an id no
 * client asks for. Edits are made one at a time, as each builds on the last.
 */
export function userDoc<T extends object>(
  id: string,
  /** What was stored as this version reads it, or what a user with none has. */
  read: (stored: Record<string, unknown> | null) => T
) {
  const held = () =>
    Cache.getInstance<string, T>(`jellyfin-${id}`, 2_000, 'memory', {
      clone: false,
    });
  const editing = new Map<string, Promise<unknown>>();
  const stored = async (scope: WatchScope) =>
    read(await JellyfinRepository.getDisplayPrefs(scope, id, id));
  return {
    async get(scope: WatchScope): Promise<T> {
      const key = userKey(scope);
      const cached = await held().get(key);
      if (cached) return cached;
      const doc = await stored(scope);
      await held().set(key, doc, HELD_TTL);
      return doc;
    },
    /** Saves what `change` makes of it, and nothing where that is the same one. */
    async edit(
      scope: WatchScope,
      change: (doc: T) => T | Promise<T>
    ): Promise<T> {
      const key = userKey(scope);
      const run = (editing.get(key) ?? Promise.resolve())
        .catch(() => undefined)
        .then(async () => {
          const doc = await stored(scope);
          const next = await change(doc);
          if (next !== doc) {
            await JellyfinRepository.setDisplayPrefs(
              scope,
              id,
              id,
              next as Record<string, unknown>
            );
            await held().set(key, next, HELD_TTL);
          }
          return next;
        });
      editing.set(key, run);
      try {
        return await run;
      } finally {
        if (editing.get(key) === run) editing.delete(key);
      }
    },
  };
}
