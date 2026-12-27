import { AsyncLocalStorage } from 'node:async_hooks';

/*
 * A feed can turn a server away and still answer the people using it, as
 * ESPN's does those in data centres. The viewer's own device then asks it, as a
 * sports app would, and hands the server what it was told. Each user's answers
 * are theirs alone, as nothing vouches for them.
 */

interface Asker {
  user: string;
  needs: Set<string>;
}

type Answer = { body: unknown } | { error: string };

export interface RelayedAnswer {
  url: string;
  body?: unknown;
  error?: string;
}

/** What the viewer's device has to ask for before this can be read. */
export class AskDevice extends Error {
  constructor(readonly urls: string[]) {
    super('The sports feed refuses this server');
  }
}

const KEPT_MS = 60_000;
/** Long enough for all of one page's requests, and too short to go stale. */
const USED_MS = 10_000;
const REFUSED_MS = 60 * 60_000;
const MOST_KEPT = 4_000;

const askers = new AsyncLocalStorage<Asker>();
const given = new Map<string, { answer: Answer; until: number }>();
let refusedUntil = 0;

export const feedRefusesServer = () => refusedUntil > Date.now();
export const noteFeedRefusal = () => {
  refusedUntil = Date.now() + REFUSED_MS;
};
export const noteFeedAnswer = () => {
  refusedUntil = 0;
};

/** Whose answers these are: everyone's, unless devices do the asking. */
export const answersOf = () =>
  feedRefusesServer() ? `${askers.getStore()?.user ?? ''}|` : '';

/** Runs what may need the device, and says what it is to ask for. */
export async function withDevice<T>(
  user: string,
  run: () => Promise<T>
): Promise<{ value: T; needs: string[] }> {
  const asker: Asker = { user, needs: new Set() };
  const value = await askers.run(asker, run);
  return { value, needs: [...asker.needs] };
}

/** Passes on what a shared request found it needs to each who waited for it. */
export function noteNeeds(error: unknown): never {
  if (error instanceof AskDevice)
    for (const url of error.urls) askers.getStore()?.needs.add(url);
  throw error;
}

/** What the device was told, or that it has to ask. */
export function readRelayed(url: string): unknown {
  const asker = askers.getStore();
  if (!asker) throw new Error('The sports feed answered 403');
  const key = `${asker.user}|${url}`;
  const held = given.get(key);
  if (!held || held.until < Date.now()) throw new AskDevice([url]);
  if ('error' in held.answer)
    throw new Error(
      `The sports feed refuses this server, and the viewer's device got: ${held.answer.error}`
    );
  held.until = Math.min(held.until, Date.now() + USED_MS);
  return held.answer.body;
}

export function takeRelayed(user: string, answers: RelayedAnswer[]): void {
  const now = Date.now();
  for (const [key, { until }] of given) if (until < now) given.delete(key);
  for (const { url, body, error } of answers) {
    if (given.size >= MOST_KEPT) return;
    given.set(`${user}|${url}`, {
      answer:
        body && typeof body === 'object'
          ? { body }
          : { error: (error ?? 'nothing').slice(0, 100) },
      until: now + KEPT_MS,
    });
  }
}
