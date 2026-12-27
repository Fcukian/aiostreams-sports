import type { AIOStreams } from '../../main/index.js';
import { Cache } from '../../utils/cache.js';
import {
  listChannels,
  liveCatalogs,
  programmesFor,
  type ListedChannel,
  type Programme,
} from '../livetv.js';
import { genreOptions } from '../library.js';
import type { GuideChannel } from './match.js';

export interface SportsChannel extends GuideChannel {
  listed: ListedChannel;
  programmes: Programme[];
}

/** The groups and channels games are looked for on; reading every guide would take minutes. */
const SPORTY =
  /sport|football|soccer|futbol|premier|epl|efl|nfl|nba|nhl|mlb|mls|ufc|boxing|ppv|racing|f1|formula|\btnt\b|espn|dazn|bein|eurosport|setanta|viaplay|laliga|champions|event/i;
/** UK and US channels that show sport among the rest. */
const GENERAL =
  /\b(bbc (one|two)|itv ?[14]?|channel 4|channel 5|5|s4c|stv|quest|amazon|prime video|paramount|peacock|abc|cbs|nbc|fox|fs1|fs2|tbs|usa network|golf|rte ?[12]?|virgin media)\b/i;
/** Two sides in a name, as event channels have. */
const VERSUS = /\b(vs?\.?|@)\s/i;

const LISTED = 5_000;
const MAX_CHANNELS = 800;
const TTL = 5 * 60;
const HOUR_MS = 3_600_000;

const held = Cache.getInstance<string, SportsChannel[]>(
  'jellyfin-sports-channels',
  200,
  'memory',
  { clone: false }
);
const loading = new Map<string, Promise<SportsChannel[]>>();

async function read(
  engine: AIOStreams,
  scope: string,
  from: number,
  to: number,
  only?: RegExp
): Promise<SportsChannel[]> {
  const found = new Map<string, ListedChannel>();
  const add = (channels: ListedChannel[]) => {
    for (const c of channels) {
      const key = `${c.meta.type}|${c.meta.id}`;
      if (!found.has(key)) found.set(key, c);
    }
  };
  // The whole list first, as it gives channels their numbers.
  const all = await listChannels(engine, scope, {
    startIndex: 0,
    limit: LISTED,
  });
  const groups = new Set(
    liveCatalogs(engine)
      .flatMap(genreOptions)
      .filter((g) => SPORTY.test(g))
  );
  const named = (re: RegExp) =>
    all.channels.filter((c) => re.test(c.meta.name ?? ''));
  add(named(SPORTY));
  for (const genre of groups) {
    if (found.size >= MAX_CHANNELS) break;
    add(
      (
        await listChannels(engine, scope, {
          startIndex: 0,
          limit: MAX_CHANNELS,
          genre,
        })
      ).channels
    );
  }
  add(named(VERSUS));
  add(named(GENERAL));
  // A short list is read whole.
  if (all.channels.length <= MAX_CHANNELS) add(all.channels);
  const listed = [...found.values()]
    .filter((c) => !only || only.test(c.meta.name ?? ''))
    .slice(0, MAX_CHANNELS);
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
    programmes: guides.get(`${c.meta.type}|${c.meta.id}`)?.programmes ?? [],
  }));
}

/** Channels games can be on, with their programmes in a window. */
export async function sportsChannels(
  engine: AIOStreams,
  scope: string,
  from: number,
  to: number,
  /** Only channels with such names, for a longer window than all could be read for. */
  only?: RegExp
): Promise<SportsChannel[]> {
  const start = Math.floor(from / HOUR_MS) * HOUR_MS;
  const end = Math.ceil(to / HOUR_MS) * HOUR_MS;
  const key = `${scope}|${start}|${end}${only ? '|only' : ''}`;
  const cached = await held.get(key);
  if (cached) return cached;
  let load = loading.get(key);
  if (!load) {
    load = read(engine, scope, start, end, only)
      .then(async (channels) => {
        await held.set(key, channels, TTL);
        return channels;
      })
      .finally(() => loading.delete(key));
    loading.set(key, load);
  }
  return load;
}
