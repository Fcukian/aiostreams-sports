import { gunzipSync } from 'node:zlib';
import express, { Router, type Request, type Response } from 'express';
import {
  betterCopy,
  buildChannelItem,
  buildProgramItem,
  config as appConfig,
  channelShown,
  liveChannelKey,
  marksOf,
  editSportsPicks,
  findReplays,
  gameDetails,
  guideGames,
  leagueClips,
  listStations,
  matchGame,
  NUVIO_SPORTS,
  pickedFor,
  PickEditSchema,
  plainWords,
  REPLAY_CHANNELS,
  replaysUntil,
  sportsPicks,
  sportsTable,
  type ChannelMatch,
  type SportsChannel,
  type Replay,
  type SportsGame,
  stationMeta,
  SPORTS_LEAGUES,
  sportsChannels,
  stillReading,
  sportsGame,
  sportsGames,
  sportsLeague,
  sportsTeams,
  stripInternal,
  takeRelayed,
  withDevice,
  type RelayedAnswer,
} from '@aiostreams/core';
import { jf, qlist, qs, type JellyfinRequestContext } from './context.js';
import { decodeForRequest, stationItems } from './items.js';

/*
 * The app's Sports page: fixtures and scores from the sports feed, and which
 * of the user's own channels have each game on.
 */
const router: Router = Router({ mergeParams: true });

const DAY_MS = 86_400_000;
/** A month, and the week that can come before the first whole one. */
const MAX_WINDOW_MS = 40 * DAY_MS;
/** Reading guides for longer than a day at once would be slow. */
const MAX_CHANNEL_WINDOW_MS = 26 * 3_600_000;
const MAX_LEAGUES = 160;
/** Channels listed for a game, each station once. */
const MOST_CHANNELS = 60;
const MOST_NAMES = 40;
const MOST_CLIP_LEAGUES = 8;
/** A programme can begin well before its game, and run past the window. */
const GUIDE_LEAD_MS = 3 * 3_600_000;
const GUIDE_TAIL_MS = 3_600_000;

const MOST_RELAYED = 200;
const RELAY_BYTES = 12 * 1024 * 1024;

/**
 * As `jf`, for what is read from the feed. Where that refuses the server, a
 * device that says it can ask is told what to ask for in place of an answer.
 */
const fed = (
  handler: (
    req: Request,
    res: Response,
    ctx: JellyfinRequestContext
  ) => Promise<void>
) =>
  jf(async (req, res, ctx) => {
    if (qs(req, 'Relay') !== '1') return handler(req, res, ctx);
    let answer = () => {};
    // Held until it is known whether anything was missing from it.
    const held = {
      code: 200,
      status(code: number) {
        held.code = code;
        return held;
      },
      json(body: unknown) {
        answer = () => void res.status(held.code).json(body);
        return held;
      },
    };
    const { needs } = await withDevice(ctx.scope(), () =>
      handler(req, held as unknown as Response, ctx).catch((error: Error) => {
        answer = () => {
          throw error;
        };
      })
    );
    if (needs.length) res.json({ ask: needs });
    else answer();
  });

const leaguesOf = (req: Request) =>
  [...new Set(qlist(req, 'Leagues'))]
    .filter((id) => !!sportsLeague(id))
    .slice(0, MAX_LEAGUES);

function windowOf(req: Request, longest: number): [number, number] {
  const from = Date.parse(qs(req, 'From') ?? '');
  const start = Number.isFinite(from) ? from : Date.now() - DAY_MS / 4;
  const to = Date.parse(qs(req, 'To') ?? '');
  const end = Number.isFinite(to) ? to : start + DAY_MS;
  return [start, Math.min(Math.max(end, start), start + longest)];
}

router.use('/AIOStreams/Sports', (_req, res, next) => {
  if (appConfig.jellyfin.sportsFeedUrl) next();
  else res.status(404).json({ Message: 'Sports is turned off' });
});

router.get(
  '/AIOStreams/Sports/Leagues',
  jf((_req, res) => {
    res.json({ leagues: SPORTS_LEAGUES });
  })
);

router.get(
  '/AIOStreams/Sports/Teams',
  fed(async (req, res) => {
    const league = leaguesOf(req)[0];
    if (!league) {
      res.status(400).json({ Message: 'Name a league' });
      return;
    }
    res.json({ teams: await sportsTeams(league) });
  })
);

/** Best first by the picture, the viewer's own country's before others alike. */
const betterFor = (req: Request) =>
  betterCopy(/^[A-Z]{2,3}$/.exec(qs(req, 'Region') ?? '')?.[0]);

/** The game a request names by its league, id and start. */
async function gameOf(req: Request): Promise<SportsGame | undefined> {
  const [league] = leaguesOf(req);
  const start = Date.parse(qs(req, 'Start') ?? '');
  return league && Number.isFinite(start)
    ? sportsGame(league, qs(req, 'Game') ?? '', start)
    : undefined;
}

const namesOf = (req: Request) =>
  [...new Set(qlist(req, 'Names'))]
    .map((name) => name.trim().slice(0, 60))
    .filter(Boolean)
    .slice(0, MOST_NAMES);

/** The user's channels with their guides, the hidden left out as in Live TV. */
async function shownChannels(
  ctx: JellyfinRequestContext,
  from: number,
  to: number
) {
  const { layout } = await ctx.live();
  return sportsChannels(
    await ctx.engine(),
    ctx.scope(),
    from - GUIDE_LEAD_MS,
    to + GUIDE_TAIL_MS,
    undefined,
    { rev: layout.rev, test: (meta) => channelShown(layout, meta) }
  );
}

/** Events from the user's own guide, a day of it at most. */
async function guideEvents(
  req: Request,
  ctx: JellyfinRequestContext,
  from: number,
  to: number
) {
  const leagues = leaguesOf(req).filter((id) => sportsLeague(id)?.guide);
  const names = namesOf(req);
  if (!leagues.length && !names.length) return [];
  // Of a longer window, what is on now and next is what matters.
  const recent = Date.now() - DAY_MS / 4;
  if (from < recent && to > recent) from = recent;
  const until = Math.min(to, from + MAX_CHANNEL_WINDOW_MS);
  return guideGames(
    await shownChannels(ctx, from, until),
    leagues,
    names,
    from,
    until
  );
}

router.get(
  '/AIOStreams/Sports/Games',
  fed(async (req, res, ctx) => {
    const [from, to] = windowOf(req, MAX_WINDOW_MS);
    const [{ games, failed, logos }, guide] = await Promise.all([
      sportsGames(leaguesOf(req), from, to),
      guideEvents(req, ctx, from, to).catch(() => []),
    ]);
    res.json({
      games: [...games, ...guide.map((g) => g.game)].sort(
        (a, b) => a.start - b.start
      ),
      failed,
      logos,
    });
  })
);

/** Apart from the games, which show without waiting for guides. */
router.get(
  '/AIOStreams/Sports/Channels',
  fed(async (req, res, ctx) => {
    const [from, to] = windowOf(req, MAX_CHANNEL_WINDOW_MS);
    const [{ games }, guide, picks] = await Promise.all([
      sportsGames(leaguesOf(req), from, to),
      guideEvents(req, ctx, from, to),
      sportsPicks(ctx.watch),
    ]);
    const better = betterFor(req);
    const { layout, stations } = await ctx.live();
    const channels = games.length ? await shownChannels(ctx, from, to) : [];
    type Found = Pick<
      ChannelMatch<SportsChannel>,
      'kind' | 'score' | 'programme'
    > & { key: string; picked?: boolean };
    const stationKey = (key: string) => stations.get(key)?.key ?? key;
    const channelFor = (game: SportsGame, found: Found[]) => {
      const not = new Set((picks.not[game.id]?.channels ?? []).map(stationKey));
      const picked = pickedFor(picks, game).map(stationKey);
      // A station once, by whichever of its copies names the game best, and those
      // that name it with the best picture first.
      const seen = new Set<string>();
      const once = found
        .map((f) => ({
          ...f,
          key: stationKey(f.key),
          ...(picked.includes(stationKey(f.key)) && {
            picked: true,
            kind: 'showing' as const,
          }),
        }))
        .filter(
          ({ key }) => !not.has(key) && !seen.has(key) && !!seen.add(key)
        );
      for (const key of picked)
        if (!seen.has(key) && !not.has(key) && stations.has(key)) {
          seen.add(key);
          once.push({ key, kind: 'showing', score: 100, picked: true });
        }
      const place = (f: Found) => (f.picked ? picked.indexOf(f.key) : 99);
      return once
        .sort((a, b) => {
          if (a.picked || b.picked) return place(a) - place(b);
          if (a.kind !== b.kind) return a.kind === 'showing' ? -1 : 1;
          const [first, second] = [a, b].map(
            (f) => stations.get(f.key)?.copies[0]
          );
          return (
            (a.kind === 'maybe' ? b.score - a.score : 0) ||
            (first && second ? better(first, second) : 0) ||
            b.score - a.score
          );
        })
        .slice(0, MOST_CHANNELS)
        .flatMap(({ key, kind, programme, picked }) => {
          const station = stations.get(key);
          if (!station) return [];
          const meta = stationMeta(layout, station);
          const item = buildChannelItem(ctx.build, meta, {
            number: station.listed.number,
          });
          item.aiostreams = marksOf(station);
          return [
            {
              kind,
              ...(picked && { picked }),
              channel: stripInternal(item),
              ...(programme && {
                programme: stripInternal(
                  buildProgramItem(ctx.build, meta, programme, item)
                ),
              }),
            },
          ];
        });
    };
    const keyOf = (c: SportsChannel) => liveChannelKey(c.listed.meta);
    const all: [SportsGame, Found[]][] = [
      ...games.map((game): [SportsGame, Found[]] => [
        game,
        matchGame(game, channels, Infinity).map((m) => ({
          ...m,
          key: keyOf(m.channel),
        })),
      ]),
      ...guide.map(({ game, hits }): [SportsGame, Found[]] => [
        game,
        hits.map(({ channel, programme }) => ({
          key: keyOf(channel),
          kind: 'showing',
          score: 95,
          programme,
        })),
      ]),
    ];
    const matches = Object.fromEntries(
      all.flatMap(([game, found]) => {
        const list = channelFor(game, found);
        return list.length ? [[game.id, list]] : [];
      })
    );
    res.json({
      matches,
      searched: channels.length,
      reading: stillReading(channels),
    });
  })
);

/** One game's page: events, numbers, line-ups, form and videos. */
router.get(
  '/AIOStreams/Sports/Details',
  fed(async (req, res) => {
    const game = await gameOf(req);
    const details = game && (await gameDetails(game).catch(() => undefined));
    if (!details) {
      res.status(404).json({ Message: 'Nothing more on this game' });
      return;
    }
    res.json(details);
  })
);

router.get(
  '/AIOStreams/Sports/Table',
  fed(async (req, res) => {
    const league = leaguesOf(req)[0];
    const table = league && (await sportsTable(league).catch(() => undefined));
    if (!table) {
      res.status(404).json({ Message: 'No table for this league' });
      return;
    }
    res.json(table);
  })
);

router.get(
  '/AIOStreams/Sports/Clips',
  fed(async (req, res) => {
    const lists = await Promise.all(
      leaguesOf(req)
        .filter((id) => !sportsLeague(id)?.guide)
        .slice(0, MOST_CLIP_LEAGUES)
        .map(async (league) =>
          (await leagueClips(league).catch(() => []))
            .slice(0, 24)
            .map((clip) => ({ ...clip, league }))
        )
    );
    // Leagues of one organiser share its channel, so each of its videos comes once.
    const clips = new Map(lists.flat().map((clip) => [clip.id, clip]));
    res.json({
      clips: [...clips.values()].sort((a, b) => (b.at ?? 0) - (a.at ?? 0)),
    });
  })
);

/** What a device was told by the feed, which it asked for the server. */
router.post(
  '/AIOStreams/Sports/Relay',
  express.raw({ type: ['text/plain', 'application/gzip'], limit: RELAY_BYTES }),
  jf((req, res, ctx) => {
    let answers: unknown;
    try {
      const sent = req.body as Buffer;
      const text = req.is('application/gzip')
        ? gunzipSync(sent, { maxOutputLength: 2 * RELAY_BYTES })
        : sent;
      answers = JSON.parse(text.toString('utf8'));
    } catch {
      answers = undefined;
    }
    if (!Array.isArray(answers)) {
      res.status(400).json({ Message: 'Not what a device was told' });
      return;
    }
    const base = new URL(appConfig.jellyfin.sportsFeedUrl).origin;
    takeRelayed(
      ctx.scope(),
      (answers as RelayedAnswer[])
        .slice(0, MOST_RELAYED)
        .filter(
          (a) => typeof a?.url === 'string' && a.url.startsWith(`${base}/`)
        )
        .map(({ url, body, error }) => ({
          url,
          body,
          error: typeof error === 'string' ? error : undefined,
        }))
    );
    res.status(204).end();
  })
);

/** A finished game on the user's own channels: its highlights shows and the whole of it, from the archive. */
router.get(
  '/AIOStreams/Sports/Replays',
  fed(async (req, res, ctx) => {
    const game = await gameOf(req);
    // An archive goes back a fortnight at most.
    if (game?.state !== 'post' || game.start < Date.now() - 15 * DAY_MS) {
      res.json({ shows: [], matches: [] });
      return;
    }
    const { layout, stations } = await ctx.live();
    const channels = await sportsChannels(
      await ctx.engine(),
      ctx.scope(),
      game.start - GUIDE_LEAD_MS,
      Math.min(replaysUntil(game), Date.now() + DAY_MS),
      REPLAY_CHANNELS
    );
    const found = findReplays(
      game,
      channels.filter((c) => channelShown(layout, c.listed.meta))
    );
    const better = betterFor(req);
    const stationOf = (r: Replay) =>
      stations.get(liveChannelKey(r.channel.listed.meta));
    const itemOf = (r: Replay) => {
      const station = stationOf(r);
      const item = buildChannelItem(ctx.build, r.channel.listed.meta, {
        number: r.channel.listed.number,
      });
      if (station) item.aiostreams = marksOf(station);
      return {
        channel: stripInternal(item),
        programme: stripInternal(
          buildProgramItem(ctx.build, r.channel.listed.meta, r.programme, item)
        ),
      };
    };
    /** One airing of each, on the best of the channels it was on. */
    const best = (list: Replay[], most: number) => {
      const copyOf = (r: Replay) =>
        stationOf(r)?.copies.find(
          (c) => c.key === liveChannelKey(r.channel.listed.meta)
        );
      const seen = new Set<string>();
      return [...list]
        .sort((a, b) => {
          const [first, second] = [copyOf(a), copyOf(b)];
          return (
            a.programme.start - b.programme.start ||
            (first && second ? better(first, second) : 0)
          );
        })
        .filter((r) => {
          const key = `${plainWords(r.programme.title)}|${r.programme.start}`;
          return !seen.has(key) && !!seen.add(key);
        })
        .slice(0, most)
        .map(itemOf);
    };
    // The same match on several channels: the best picture first, whenever each began.
    const matches = [...found.matches].sort((a, b) => {
      const [first, second] = [a, b].map((r) => stationOf(r)?.copies[0]);
      return first && second ? better(first, second) : 0;
    });
    const on = new Set<string>();
    res.json({
      shows: best(found.shows, 3),
      matches: matches
        .filter((r) => {
          const key =
            stationOf(r)?.key ?? liveChannelKey(r.channel.listed.meta);
          return !on.has(key) && !!on.add(key);
        })
        .slice(0, 4)
        .map(itemOf),
      ...(found.next && { next: itemOf(found.next) }),
    });
  })
);

/** Leagues' own channels, as NFL Network, among the user's. */
router.get(
  '/AIOStreams/Sports/Networks',
  jf(async (req, res, ctx) => {
    const better = betterFor(req);
    const listed = await listStations(await ctx.live());
    const found = NUVIO_SPORTS.networks.flatMap((network) => {
      const says = (words: string[], name: string) =>
        words.some((word) => name.includes(plainWords(word)));
      const station = listed
        .filter((s) => {
          const name = plainWords(s.name.replaceAll('+', ' plus '));
          return (
            says(network.words, name) &&
            !says([...network.not, 'replay', '24 7', 'classic'], name)
          );
        })
        .sort((a, b) => better(a.copies[0], b.copies[0]))[0];
      return station ? [{ name: network.name, station }] : [];
    });
    const items = await stationItems(
      ctx,
      found.map((f) => f.station)
    );
    res.json({
      networks: found.map(({ name }, i) => ({
        name,
        channel: stripInternal(items[i]),
      })),
    });
  })
);

/** Puts right which channel shows a game, a team or a league. */
router.post(
  '/AIOStreams/Sports/Fix',
  jf(async (req, res, ctx) => {
    const body = { ...(req.body as Record<string, unknown>) };
    if (body.channel != null) {
      const d = await decodeForRequest(ctx, String(body.channel));
      body.channel =
        d?.kind === 'descriptor' && d.descriptor.k === 'movie'
          ? liveChannelKey({ type: d.descriptor.t, id: d.descriptor.i })
          : undefined;
    }
    const edit = PickEditSchema.safeParse(body);
    if (!edit.success) {
      res.status(400).json({ Message: 'Not a change this server knows' });
      return;
    }
    await editSportsPicks(ctx.watch, edit.data);
    res.status(204).end();
  })
);

export default router;
