import type { AIOStreams } from '../../main/index.js';
import { Cache } from '../../utils/cache.js';
import { createLogger } from '../../logging/logger.js';
import {
  listChannels,
  liveCatalogs,
  programmesFor,
  type ListedChannel,
  type Programme,
} from '../livetv.js';
import { genreOptions } from '../library.js';
import { couldBeGame, likeliest, PICTURE, SPORTY } from './likeliest.js';
import type { GuideChannel } from './match.js';

export interface SportsChannel extends GuideChannel {
  listed: ListedChannel;
  programmes: Programme[];
}

const logger = createLogger('sports');

const LISTED = 10_000;
/** Read before anything is answered. */
const MAX_CHANNELS = 1_500;
/** A few at a time after that, so what the viewer asks for goes between. */
const SWEEP = 200;
const TTL = 15 * 60;
const HOUR_MS = 3_600_000;

const held = Cache.getInstance<string, SportsChannel[]>(
  'jellyfin-sports-channels',
  24,
  'memory',
  { clone: false }
);
/** Answers given while the rest of the guides are still being read. */
const partial = new WeakSet<SportsChannel[]>();
export const stillReading = (channels: SportsChannel[]) =>
  partial.has(channels);

const loading = new Map<string, Promise<SportsChannel[]>>();

/** The user's hidden channels, which aren't read. */
export interface Shown {
  /** Changes with what is hidden. */
  rev: string;
  test(meta: ListedChannel['meta']): boolean;
}

const keyOf = (c: ListedChannel) => `${c.meta.type}|${c.meta.id}`;

async function guided(
  engine: AIOStreams,
  scope: string,
  listed: ListedChannel[],
  from: number,
  to: number
): Promise<SportsChannel[]> {
  const guides = await programmesFor(
    engine,
    scope,
    listed.map((c) => c.meta),
    from,
    to
  );
  return listed.map((c) => ({
    listed: c,
    name: c.meta.name ?? '',
    programmes: guides.get(keyOf(c))?.programmes ?? [],
  }));
}

/**
 * The channels nothing marks as sport, whose guides are matched as any other's.
 * What is too short to hold a game is dropped, as there are thousands of them.
 */
async function sweep(
  engine: AIOStreams,
  scope: string,
  left: ListedChannel[],
  from: number,
  to: number
): Promise<SportsChannel[]> {
  const out: SportsChannel[] = [];
  for (let at = 0; at < left.length; at += SWEEP) {
    const some = left.slice(at, at + SWEEP);
    for (const c of await guided(engine, scope, some, from, to))
      out.push({ ...c, programmes: c.programmes.filter(couldBeGame) });
  }
  return out;
}

async function read(
  engine: AIOStreams,
  scope: string,
  from: number,
  to: number,
  only?: RegExp,
  shown?: Shown
): Promise<{ channels: SportsChannel[]; left: ListedChannel[] }> {
  const kept = (channels: ListedChannel[]) =>
    channels.filter(
      (c) =>
        (!only || only.test(c.meta.name ?? '')) &&
        (!shown || shown.test(c.meta))
    );
  // The whole list first, as it gives channels their numbers.
  const all = kept(
    (await listChannels(engine, scope, { startIndex: 0, limit: LISTED }))
      .channels
  );
  const grouped: ListedChannel[] = [];
  // A short list is read whole, whatever its groups.
  if (all.length > MAX_CHANNELS) {
    const groups = new Set(
      liveCatalogs(engine)
        .flatMap(genreOptions)
        .filter((g) => SPORTY.test(g) || PICTURE.test(g))
    );
    for (const genre of groups) {
      if (grouped.length >= MAX_CHANNELS) break;
      const { channels } = await listChannels(engine, scope, {
        startIndex: 0,
        limit: MAX_CHANNELS,
        genre,
      });
      grouped.push(...kept(channels));
    }
  }
  const first = likeliest(all, grouped, MAX_CHANNELS);
  const taken = new Set(first.map(keyOf));
  return {
    channels: await guided(engine, scope, first, from, to),
    left: only ? [] : all.filter((c) => !taken.has(keyOf(c))),
  };
}

/** Channels games can be on, with their programmes in a window. */
export async function sportsChannels(
  engine: AIOStreams,
  scope: string,
  from: number,
  to: number,
  /** Only channels with such names, for a longer window than all could be read for. */
  only?: RegExp,
  shown?: Shown
): Promise<SportsChannel[]> {
  const start = Math.floor(from / HOUR_MS) * HOUR_MS;
  const end = Math.ceil(to / HOUR_MS) * HOUR_MS;
  const key = `${scope}|${start}|${end}${only ? '|only' : ''}|${shown?.rev ?? ''}`;
  const cached = await held.get(key);
  if (cached) return cached;
  let load = loading.get(key);
  if (!load) {
    load = read(engine, scope, start, end, only, shown)
      .then(async ({ channels, left }) => {
        await held.set(key, channels, TTL);
        // Not waited for: the page asks again until all are in.
        if (left.length) {
          partial.add(channels);
          void sweep(engine, scope, left, start, end)
            .then((more) => held.set(key, [...channels, ...more], TTL))
            .catch((error: Error) => {
              partial.delete(channels);
              logger.debug({ error: error.message }, 'guides left unread');
            });
        }
        return channels;
      })
      .finally(() => loading.delete(key));
    loading.set(key, load);
  }
  return load;
}
