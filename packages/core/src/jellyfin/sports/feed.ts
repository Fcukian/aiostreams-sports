import { config as appConfig } from '../../config/index.js';
import { Cache } from '../../utils/cache.js';
import { createLogger } from '../../logging/logger.js';
import { makeRequest } from '../../utils/http/index.js';
import { sportsLeague } from './leagues.js';
import { parseDetails, type GameDetails } from './details.js';
import { clipChannels } from './clip-channels.js';
import { parseTable, type SportsTable } from './tables.js';
import {
  bestVideos,
  clipFits,
  parseNews,
  parseUploads,
  type LeagueClip,
} from './videos.js';
import {
  feedDates,
  parseGames,
  parseLogo,
  sideOf,
  type FeedTeam,
} from './parse.js';
import {
  answersOf,
  AskDevice,
  feedRefusesServer,
  noteFeedAnswer,
  noteFeedRefusal,
  noteNeeds,
  readRelayed,
} from './relay.js';
import type { GameSide, SportsGame, SportsTeam } from './types.js';

const logger = createLogger('sports');

const TIMEOUT_MS = 10_000;
const HOUR_MS = 3_600_000;
/** Scores move, so a day with a game on is read again this often. */
const LIVE_TTL = 20;
const IDLE_TTL = 5 * 60;
const FAR_TTL = 30 * 60;
/** A month that is weeks off, whose games are seldom moved. */
const LATER_TTL = 6 * 60 * 60;
const LATER_MS = 14 * 24 * HOUR_MS;
/** One that was refused is left alone this long. */
const REFUSED_MS = 60_000;
const AT_ONCE = 10;
const TEAMS_TTL = 24 * 60 * 60;

const games = Cache.getInstance<string, SportsGame[]>(
  'jellyfin-sports-games',
  3_000,
  'memory'
);
/** Leagues' logos as their scoreboards were read; there are only so many leagues. */
const logos = new Map<string, string>();
/** One request for all who ask at once. */
const pending = new Map<string, Promise<SportsGame[]>>();
const refused = new Map<string, { error: Error; until: number }>();
/** Said once in a while, as every open page asks again. */
let warned = 0;

const request = (url: string, accept = 'application/json') =>
  makeRequest(url, {
    timeout: TIMEOUT_MS,
    headers: {
      accept,
      'user-agent': appConfig.http.defaultUserAgent,
    },
    // Many people can ask for one scoreboard, which isn't a loop.
    ignoreRecursion: true,
  });

async function ask(url: string, accept: string) {
  const res = await request(url, accept);
  if (!res.ok) throw new Error(`The sports feed answered ${res.status}`);
  return res;
}

/** The feed's answer, by way of the viewer's device where it refuses this server. */
async function readUrl(url: string): Promise<unknown> {
  if (feedRefusesServer()) return readRelayed(url);
  const res = await request(url);
  if (res.status === 403) {
    noteFeedRefusal();
    return readRelayed(url);
  }
  if (!res.ok) throw new Error(`The sports feed answered ${res.status}`);
  noteFeedAnswer();
  return res.json();
}

const feedBase = () => appConfig.jellyfin.sportsFeedUrl.replace(/\/+$/, '');

const read = (path: string) => readUrl(`${feedBase()}/${path}`);

/** How long what was read holds good: until a score can move, or the next game begins. */
function ttlOf(list: SportsGame[], date: string): number {
  const now = Date.now();
  const month = date.length < 8;
  const begins = Date.UTC(
    Number(date.slice(0, 4)),
    Number(date.slice(4, 6)) - 1
  );
  if (month && begins > now + LATER_MS) return LATER_TTL;
  // One about to start turns live without its state having said so yet.
  const live = list.some(
    (g) => g.state === 'in' || (g.state === 'pre' && g.start - 5 * 60_000 < now)
  );
  if (live) return month ? IDLE_TTL : LIVE_TTL;
  if (month) return FAR_TTL;
  const next = Math.min(
    ...list.flatMap((g) => (g.state === 'pre' ? [g.start] : []))
  );
  const until = (next - 5 * 60_000 - now) / 1000;
  return Math.round(Math.min(FAR_TTL, Math.max(IDLE_TTL, until)));
}

/** A league's games of a day or a month. */
async function datedGames(league: string, date: string): Promise<SportsGame[]> {
  const key = `${answersOf()}${league}|${date}`;
  const cached = await games.get(key);
  if (cached) return cached;
  const refusal = refused.get(key);
  if (refusal && refusal.until > Date.now()) throw refusal.error;
  let load = pending.get(key);
  if (!load) {
    load = read(
      `${league}/scoreboard?dates=${date}&limit=1000${sportsLeague(league)?.query ?? ''}`
    )
      .then(async (body) => {
        const list = parseGames(league, body);
        const logo = parseLogo(league, body);
        if (logo) logos.set(league, logo);
        refused.delete(key);
        await games.set(key, list, ttlOf(list, date));
        return list;
      })
      .catch((error: Error) => {
        if (error instanceof AskDevice) throw error;
        if (refused.size > 2_000) refused.clear();
        refused.set(key, { error, until: Date.now() + REFUSED_MS });
        throw error;
      })
      .finally(() => pending.delete(key));
    pending.set(key, load);
  }
  return load.catch(noteNeeds);
}

async function leagueGames(
  league: string,
  from: number,
  to: number
): Promise<SportsGame[]> {
  const parts = await Promise.allSettled(
    feedDates(from, to).map((date) => datedGames(league, date))
  );
  const read = parts.flatMap((p) =>
    p.status === 'fulfilled' ? [p.value] : []
  );
  const [failure] = parts.flatMap((p) =>
    p.status === 'rejected' ? [p.reason as Error] : []
  );
  if (!read.length && failure) throw failure;
  // A tournament is in each of its days; the days alone are fresher than their month.
  const seen = new Set<string>();
  return read.flat().filter((g) => !seen.has(g.id) && !!seen.add(g.id));
}

/** Games starting in a window. A league that fails leaves out only its own. */
export async function sportsGames(
  leagues: string[],
  from: number,
  to: number
): Promise<{
  games: SportsGame[];
  failed: string[];
  logos: Record<string, string>;
}> {
  const failed: string[] = [];
  const lists: SportsGame[][] = [];
  // The rest are found in the user's guide.
  const left = leagues.filter((id) => !sportsLeague(id)?.guide);
  // A few at a time, as every league of a sport can be asked for at once.
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let league = left.shift(); league; league = left.shift()) {
        const asked = league;
        lists.push(
          await leagueGames(asked, from, to).catch((error: Error) => {
            failed.push(asked);
            if (
              !(error instanceof AskDevice) &&
              Date.now() - warned > 5 * 60_000
            ) {
              warned = Date.now();
              logger.warn(
                { league: asked, err: error.message },
                'could not read the sports feed'
              );
            }
            return [];
          })
        );
      }
    })
  );
  return {
    games: lists
      .flat()
      .filter((g) => (g.end ?? g.start) >= from && g.start < to)
      .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id)),
    failed,
    logos: Object.fromEntries(
      leagues.flatMap((id) => {
        const logo = logos.get(id);
        return logo ? [[id, logo]] : [];
      })
    ),
  };
}

/** What is asked for once and kept, for all who open the same page. */
function kept<T>(name: string, most: number) {
  const store = Cache.getInstance<string, { value: T | undefined }>(
    `jellyfin-sports-${name}`,
    most,
    'memory'
  );
  const loading = new Map<string, Promise<T | undefined>>();
  return async (
    name: string,
    ttl: number,
    load: () => Promise<T | undefined>
  ): Promise<T | undefined> => {
    const key = `${answersOf()}${name}`;
    const held = await store.get(key);
    if (held) return held.value;
    let pending = loading.get(key);
    if (!pending) {
      pending = load()
        .then(async (value) => {
          await store.set(key, { value }, ttl);
          return value;
        })
        .finally(() => loading.delete(key));
      loading.set(key, pending);
    }
    return pending.catch(noteNeeds);
  };
}

/** Both, or all that either needs asked, so the device asks once. */
async function together<A, B>(a: Promise<A>, b: Promise<B>): Promise<[A, B]> {
  const settled = await Promise.allSettled([a, b]);
  const errors = settled.flatMap((s) =>
    s.status === 'rejected' ? [s.reason as Error] : []
  );
  const asks = errors.flatMap((e) => (e instanceof AskDevice ? e.urls : []));
  if (asks.length) throw new AskDevice(asks);
  if (errors.length) throw errors[0];
  return Promise.all([a, b]);
}

const detailsKept = kept<GameDetails>('details', 300);
const tablesKept = kept<SportsTable>('tables', 200);
const clipsKept = kept<LeagueClip[]>('clips', 100);
const teamsKept = kept<SportsTeam[]>('teams', 100);
const TABLE_TTL = 30 * 60;
const CLIPS_TTL = 15 * 60;

export async function sportsTeams(league: string): Promise<SportsTeam[]> {
  const teams = await teamsKept(league, TEAMS_TTL, async () => {
    const body = (await read(`${league}/teams?limit=1000`)) as {
      sports?: { leagues?: { teams?: { team?: FeedTeam }[] }[] }[];
    };
    const sport = league.split('/')[0];
    return (body.sports?.[0]?.leagues?.[0]?.teams ?? [])
      .map(({ team }) => sideOf(sport, { team }, false))
      .filter((side): side is GameSide => !!side)
      .map((side) => ({ ...side, league }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });
  return teams ?? [];
}

export async function sportsTable(
  league: string
): Promise<SportsTable | undefined> {
  if (!sportsLeague(league) || sportsLeague(league)?.guide) return undefined;
  return tablesKept(league, TABLE_TTL, async () => {
    // ESPN keeps its tables beside its scoreboards, under another version.
    const base = feedBase().replace('/apis/site/v2/', '/apis/v2/');
    const divided =
      /^(football\/nfl|basketball\/nba|hockey\/nhl|baseball\/mlb)$/.test(
        league
      );
    return parseTable(
      league,
      await readUrl(`${base}/${league}/standings${divided ? '?level=3' : ''}`)
    );
  });
}

const UPLOADS = 'https://www.youtube.com/feeds/videos.xml?channel_id=';

const uploads = Cache.getInstance<string, LeagueClip[]>(
  'jellyfin-sports-uploads',
  undefined,
  'sql'
);
const KEPT_MS = 21 * 24 * 60 * 60_000;
const MOST_UPLOADS = 1_000;
const AGAIN_MS = 30 * 60_000;
/** Channels asked about since the server started, which are read again by themselves. */
const followed = new Map<string, string>();
let reading: NodeJS.Timeout | undefined;

/**
 * A channel's uploads as far back as they were seen: its feed holds only the
 * latest 15, which a busy one goes through in hours.
 */
async function uploadsOf(id: string, name: string): Promise<LeagueClip[]> {
  followed.set(id, name);
  reading ??= setInterval(() => {
    for (const [id, name] of followed) void uploadsOf(id, name);
  }, AGAIN_MS).unref();
  const known = (await uploads.get(id).catch(() => undefined)) ?? [];
  const fresh = await ask(
    `${UPLOADS}${encodeURIComponent(id)}`,
    'application/xml'
  )
    .then((res) => res.text())
    .then(
      (xml) => parseUploads(xml, name),
      () => []
    );
  if (!fresh.length) return known;
  const now = Date.now();
  const all = new Map([...known, ...fresh].map((clip) => [clip.id, clip]));
  const list = [...all.values()]
    .filter((clip) => (clip.at ?? now) > now - KEPT_MS)
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
    .slice(0, MOST_UPLOADS);
  await uploads.set(id, list, KEPT_MS / 1000).catch(() => undefined);
  return list;
}

/** A league's latest videos: the feed's own, and its official channel's. */
export async function leagueClips(league: string): Promise<LeagueClip[]> {
  const clips = await clipsKept(league, CLIPS_TTL, async () => {
    const lists = await Promise.all([
      read(`${league}/news`).then(parseNews, (error: Error) => {
        if (error instanceof AskDevice) throw error;
        return [];
      }),
      ...clipChannels(league).map(([id, name]) => uploadsOf(id, name)),
    ]);
    return lists.flat().sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  });
  return clips ?? [];
}

/** One game as it stands now, found by when it starts. */
export async function sportsGame(
  league: string,
  id: string,
  start: number
): Promise<SportsGame | undefined> {
  const { games } = await sportsGames(
    [league],
    start - HOUR_MS,
    start + HOUR_MS
  );
  return games.find((g) => g.id === id);
}

/** A game's page, with its videos once it is over. */
export async function gameDetails(
  game: SportsGame
): Promise<GameDetails | undefined> {
  const event = game.id.slice(game.league.length + 1).split(':')[0];
  if (sportsLeague(game.league)?.guide || !/^\d+$/.test(event))
    return undefined;
  const ttl = game.state === 'in' ? LIVE_TTL * 2 : IDLE_TTL;
  return detailsKept(`${game.id}|${game.state}`, ttl, async () => {
    const [body, clips] = await together(
      read(`${game.league}/summary?event=${event}`),
      game.state === 'post' ? leagueClips(game.league) : Promise.resolve([])
    );
    const details = parseDetails(game, body);
    return {
      ...details,
      videos: bestVideos([
        ...details.videos,
        ...clips
          .filter((clip) => clipFits(game, clip))
          .map(({ at: _at, ...clip }) => clip),
      ]),
    };
  });
}
