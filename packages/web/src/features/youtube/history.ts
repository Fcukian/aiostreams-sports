import type { JellyfinClient } from '@/lib/jellyfin/client';
import { kept, useKept } from '@/lib/kept';
import { askTube, tellStats } from './account';
import { at, string } from './parse';
import { segmentPath, startPath, type Tracked } from './stats';

/*
 * What a profile watches, kept so it can carry on on another device, and told
 * to its YouTube account where it wants that.
 */

export interface Watched {
  /** Where it was left, and how long it is. */
  ms: number;
  lengthMs: number;
  at: number;
}
type Left = Record<string, Watched>;

const MOST = 300;
/** Left this close to either end, it starts afresh. */
const START_MS = 15_000;
const END_SHARE = 0.95;

const newest = (left: Left): Left =>
  Object.fromEntries(
    Object.entries(left)
      .sort(([, a], [, b]) => b.at - a.at)
      .slice(0, MOST)
  );

const store = kept<Left>(
  'tube-left',
  'aiostreams-web-tube-left',
  (here, there = {}) => {
    const all = { ...there };
    for (const [id, left] of Object.entries(here))
      if (!all[id] || all[id].at < left.at) all[id] = left;
    return newest(all);
  }
);

export const useWatched = (userId: string) =>
  useKept(store, userId, (id) => store.get(id) ?? {});
export const watchedOf = (userId: string, id: string): Watched | undefined =>
  store.get(userId)?.[id];

export function noteLeft(
  userId: string,
  id: string,
  ms: number,
  lengthMs: number
): void {
  if (!lengthMs || ms < START_MS) return;
  const left = { ms: Math.round(ms), lengthMs, at: Date.now() };
  store.change(userId, (now = {}) => newest({ ...now, [id]: left }));
}

export const forgetLeft = (userId: string, id: string): void =>
  store.change(userId, ({ [id]: _, ...rest } = {}) => rest);

/** Percent watched, of one that isn't as good as new. */
export const shareOf = ({ ms, lengthMs }: Watched) =>
  Math.min(100, (ms / lengthMs) * 100);

const secondsOf = (length: string | undefined) =>
  (length ?? '')
    .split(':')
    .reduce((total, part) => total * 60 + Number(part), 0) || 0;

/** Where to carry on from: here, else where YouTube says it was left. */
export function resumeAt(
  here: Watched | undefined,
  card: { watched?: number; length?: string } | undefined
): number {
  const lengthMs = here?.lengthMs ?? secondsOf(card?.length) * 1000;
  const ms = here?.ms ?? (lengthMs * (card?.watched ?? 0)) / 100;
  return ms >= START_MS && ms < lengthMs * END_SHARE ? Math.round(ms) : 0;
}

const told = kept<boolean>(
  'tube-history',
  'aiostreams-web-tube-history',
  (here, there) => there ?? here
);
/** On until it is turned off, as it is in YouTube's own apps. */
export const tellsYouTube = (userId: string) => told.get(userId) ?? true;
export const useTellsYouTube = (userId: string) =>
  useKept(told, userId, tellsYouTube);
export const setTellsYouTube = (userId: string, on: boolean) =>
  told.change(userId, () => on);

const onward = kept<boolean>(
  'tube-autoplay',
  'aiostreams-web-tube-autoplay',
  (here, there) => there ?? here
);
/** Apart from the one for episodes, as videos are short and many. */
export const autoplays = (userId: string) => onward.get(userId) ?? true;
export const useAutoplays = (userId: string) =>
  useKept(onward, userId, autoplays);
export const setAutoplays = (userId: string, on: boolean) =>
  onward.change(userId, () => on);

/** Reported from here on, as YouTube's players do. */
const FIRST_MS = 10_000;
const EVERY_MS = 60_000;

export interface Report {
  /** Told where it plays, as often as that is known. */
  playing(ms: number, lengthMs: number): void;
  /** Tells the rest of what was watched. */
  stop(): void;
}

/** Puts a video in the account's history as it plays, and how far it got. */
export function report(
  client: JellyfinClient,
  userId: string,
  videoId: string
): Report {
  let tracked: Promise<Tracked | null> | undefined;
  let fromMs: number | undefined;
  let nowMs = 0;
  let length = 0;
  let sent = 0;
  const open = async (): Promise<Tracked | null> => {
    const answer = await askTube(client, userId, 'player', { videoId });
    const urls = at(answer, 'playbackTracking');
    const made: Tracked = {
      videoId,
      playback: string(at(urls, 'videostatsPlaybackUrl', 'baseUrl')),
      watchtime: string(at(urls, 'videostatsWatchtimeUrl', 'baseUrl')),
      nonce: Array.from(
        crypto.getRandomValues(new Uint8Array(16)),
        (n) =>
          'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[
            n & 63
          ]
      ).join(''),
    };
    const ok = await tellStats(client, userId, startPath(made, length / 1000));
    if (!ok) console.warn('youtube history: not taken');
    return ok ? made : null;
  };
  const tell = () => {
    if (fromMs === undefined || nowMs - fromMs < 1000) return;
    const part = { from: fromMs / 1000, to: nowMs / 1000 };
    const seconds = length / 1000;
    fromMs = nowMs;
    sent = Date.now();
    tracked ??= open().catch((error) => {
      console.warn('youtube history', error);
      return null;
    });
    void tracked
      .then(
        (made) =>
          made && tellStats(client, userId, segmentPath(made, part, seconds))
      )
      .catch(() => undefined);
  };
  return {
    playing(ms, lengthMs) {
      if (!lengthMs) return;
      length = lengthMs;
      // Moved to, rather than played up to.
      if (fromMs !== undefined && Math.abs(ms - nowMs) > 3_500) {
        tell();
        fromMs = ms;
      }
      fromMs ??= ms;
      nowMs = ms;
      const due = sent
        ? Date.now() - sent >= EVERY_MS
        : ms - fromMs >= FIRST_MS;
      if (due) tell();
    },
    stop() {
      // One looked at for a moment was never watched.
      if (sent) tell();
    },
  };
}
