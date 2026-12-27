import React from 'react';
import type { JellyfinClient } from '@/lib/jellyfin/client';
import { createLive, useLive, type Live } from './live-value';
import { storedMap } from './storage';

/*
 * What a profile keeps besides its settings, such as the teams it follows. The
 * server has it for every device, and each holds a copy so no page waits. A
 * change is made to what the server has by then, not to this device's copy, so
 * two devices left open don't undo each other's.
 */

const DOC = 'aiostreams-web-kept';
/** Set on every save, to tell an emptied document from one never made. */
const SAVED_MARK = 'saved';
const AGAIN_MS = 5 * 60_000;

type Edit<T> = (now: T | undefined) => T | undefined;

export interface Kept<T> {
  get(userId: string): T | undefined;
  /** `edit` can run more than once, on what other devices saved too. */
  change(userId: string, edit: Edit<T>): void;
  version: Live<number>;
}

interface Part {
  name: string;
  read(userId: string): unknown;
  write(userId: string, value: unknown): void;
  join(here: unknown, there: unknown): unknown;
}

const parts: Part[] = [];
let edits: { userId: string; name: string; edit: Edit<unknown> }[] = [];
let session: { client: JellyfinClient; userId: string } | null = null;
let syncing: Promise<void> | undefined;

/** Whose copies here came from the server, and whether all of theirs reached it. */
const states = storedMap<'saved' | 'unsaved'>('aiostreams-web-kept-state', 20);
/** Read again since this page opened, so nothing here is older than the server's. */
const joined = new Set<string>();

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * `key` is where devices kept it before it followed the profile, and still keep
 * their copy; `join` puts a device's own together with the profile's, once.
 */
export function kept<T>(
  name: string,
  key: string,
  join: (here: T, there: T | undefined) => T
): Kept<T> {
  const copies = storedMap<T>(key, 20);
  const version = createLive(0);
  const write = (userId: string, value: T | undefined) => {
    if (same(value, copies.get(userId))) return;
    copies.set(userId, value);
    version.set(version.get() + 1);
  };
  parts.push({
    name,
    read: copies.get,
    write: (userId, value) => write(userId, value as T | undefined),
    join: (here, there) => join(here as T, there as T | undefined),
  });
  return {
    get: copies.get,
    change(userId, edit) {
      write(userId, edit(copies.get(userId)));
      if (states.get(userId)) states.set(userId, 'unsaved');
      edits.push({ userId, name, edit: edit as Edit<unknown> });
      sync();
    },
    version,
  };
}

function parsed(text: unknown): unknown {
  try {
    return typeof text === 'string' ? JSON.parse(text) : undefined;
  } catch {
    return undefined;
  }
}

async function exchange(client: JellyfinClient, userId: string) {
  const query = { client: DOC, userId };
  const path = `/DisplayPreferences/${DOC}`;
  const { CustomPrefs: prefs = {} } = await client.get<{
    CustomPrefs?: Record<string, unknown>;
  }>(path, query);
  const sent = edits.filter((e) => e.userId === userId);
  const theirs = !!prefs[SAVED_MARK];
  // This device's own from before, or changes that never reached the server.
  const joins =
    !theirs || (!joined.has(userId) && states.get(userId) !== 'saved');
  const next = parts.map((part) => {
    const there = parsed(prefs[part.name]);
    const here = joins ? part.read(userId) : undefined;
    let value = here === undefined ? there : part.join(here, there);
    for (const { name, edit } of sent)
      if (name === part.name) value = edit(value);
    return { part, there, value };
  });
  if (next.some(({ there, value }) => !same(there, value)))
    await client.post(
      path,
      {
        Id: DOC,
        Client: DOC,
        CustomPrefs: {
          [SAVED_MARK]: '1',
          ...Object.fromEntries(
            next.flatMap(({ part, value }) =>
              value === undefined ? [] : [[part.name, JSON.stringify(value)]]
            )
          ),
        },
      },
      query
    );
  edits = edits.filter((e) => !sent.includes(e));
  joined.add(userId);
  const later = edits.filter((e) => e.userId === userId);
  states.set(userId, later.length ? 'unsaved' : 'saved');
  for (const { part, value } of next)
    part.write(
      userId,
      later
        .filter((e) => e.name === part.name)
        .reduce((now, e) => e.edit(now), value)
    );
}

/** One exchange at a time; changes made during one are in the next. */
function sync(): void {
  if (syncing || !session) return;
  const { client, userId } = session;
  let done = false;
  syncing = exchange(client, userId)
    .then(
      () => {
        done = true;
      },
      // Tried again by the timer.
      () => undefined
    )
    .finally(() => {
      syncing = undefined;
      const now = session;
      if (
        now &&
        (now.userId !== userId ||
          (done && edits.some((e) => e.userId === userId)))
      )
        sync();
    });
}

/** Keeps this device's copies as the profile has them, while it is signed in. */
export function syncKept(client: JellyfinClient, userId: string): () => void {
  const mine = { client, userId };
  session = mine;
  joined.delete(userId);
  sync();
  const onShow = () => !document.hidden && sync();
  const timer = setInterval(onShow, AGAIN_MS);
  document.addEventListener('visibilitychange', onShow);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onShow);
    if (session === mine) session = null;
  };
}

/** What this device alone keeps of each user's, told of when it changes. */
export function keptHere<T>(key: string) {
  const copies = storedMap<T>(key, 20);
  const version = createLive(0);
  return {
    get: copies.get,
    set(userId: string, value: T | undefined) {
      copies.set(userId, value);
      version.set(version.get() + 1);
    },
    version: version as Live<number>,
  };
}

/** What `read` makes of a user's, made again on each change of either. */
export function useKept<V>(
  store: { version: Live<number> },
  userId: string,
  read: (userId: string) => V,
  other?: { version: Live<number> }
): V {
  const changed = useLive(store.version);
  const too = useLive(other?.version);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- read again on each change
  return React.useMemo(() => read(userId), [userId, changed, too]);
}

/** Both lists, each thing once, the first's own kept. */
export function union<T>(
  a: readonly T[] = [],
  b: readonly T[] = [],
  keyOf: (item: T) => unknown = (item) => item
): T[] {
  const known = new Set(a.map(keyOf));
  return [...a, ...b.filter((item) => !known.has(keyOf(item)))];
}
