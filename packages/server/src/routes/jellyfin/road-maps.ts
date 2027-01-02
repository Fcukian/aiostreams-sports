import { Router } from 'express';
import {
  decodeImageTag,
  airedEpisodeRefs,
  along,
  idsOf,
  matchedEpisodeOf,
  namesake,
  orderOf,
  rememberedShowEpisodes,
  RoadMapLists,
  RoadMapLogos,
  seenFrom,
  showEpisodesOf,
  startedShow,
  stateOf,
  stopsAlong,
  stripInternal,
  titlePage,
  WatchStateRepository,
  type AiredEpisode,
  type RoadMap,
  type RoadStop,
  type RoadSeen as Seen,
  type SeenRow,
} from '@aiostreams/core';
import { jf, param, qs, type JellyfinRequestContext } from './context.js';
import { refreshWatchState } from './handoff.js';
import { sized } from './images.js';
import { itemsFromPreviews } from './items.js';
import { getMeta } from './resolve.js';

const router: Router = Router();

const AT_ONCE = 6;
/** How long an answer waits on shows' episodes before it goes without some. */
const PATIENCE_MS = 2_500;
const MOST_ITEMS = 30;
const LOGO_WIDTH = 500;

/** Runs `job` on each, a few at a time. */
async function each<T, R>(list: T[], job: (one: T) => Promise<R>) {
  const out: R[] = [];
  let next = 0;
  const work = async () => {
    while (next < list.length) {
      const at = next++;
      out[at] = await job(list[at]);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return out;
}

async function seenBy(ctx: JellyfinRequestContext): Promise<Seen> {
  const rows = await WatchStateRepository.listSeen(ctx.watch);
  return seenFrom(
    rows.map((row): SeenRow => {
      const base = {
        season: row.season ?? null,
        episode: row.episode ?? null,
        played: row.played,
        positionMs: row.positionMs,
        durationMs: row.durationMs,
        at: row.sortAt,
      };
      if (row.kind === 'movie') {
        const other = row.matchKey?.startsWith('m|') && row.matchKey.slice(2);
        return {
          ...base,
          kind: 'movie',
          ids:
            other && other !== row.baseId ? [row.baseId, other] : [row.baseId],
        };
      }
      const matched = row.matchKey
        ? matchedEpisodeOf(row.matchKey, row.mediaType)
        : null;
      return {
        ...base,
        kind: 'episode',
        season: matched?.season ?? row.season ?? null,
        episode: matched?.episode ?? row.episode ?? null,
        ids:
          matched && matched.baseId !== row.baseId
            ? [row.baseId, matched.baseId]
            : [row.baseId],
      };
    })
  );
}

const pending = new Map<string, Promise<unknown>>();

/** Reads the aired episodes of the shows started, and says whether any are still being read. */
async function airedFor(
  ctx: JellyfinRequestContext,
  stops: RoadStop[],
  seen: Seen
): Promise<{ aired: Map<string, AiredEpisode[]>; reading: boolean }> {
  const now = Date.now();
  const aired = new Map<string, AiredEpisode[]>();
  const wanted = new Set<string>();
  for (const stop of stops) {
    const show = startedShow(stop, seen);
    if (show) wanted.add(show.id);
  }
  const read = async (id: string) => {
    const show = await rememberedShowEpisodes(ctx.scope(), 'series', id);
    if (show) {
      keep(id, airedEpisodeRefs(show, now));
      return;
    }
    const key = `${ctx.scope()}|${id}`;
    let fetching = pending.get(key);
    if (!fetching) {
      fetching = getMeta(ctx, 'series', id).finally(() => pending.delete(key));
      pending.set(key, fetching);
    }
    const meta = await fetching;
    if (!meta) return;
    keep(
      id,
      airedEpisodeRefs(
        showEpisodesOf(meta as Parameters<typeof showEpisodesOf>[0]),
        now
      )
    );
  };
  const keep = (id: string, refs: ReturnType<typeof airedEpisodeRefs>) =>
    aired.set(
      id,
      refs.map((ref) => [ref.season ?? 1, ref.episode ?? 0])
    );
  const done = each([...wanted], (id) => read(id).catch(() => undefined)).then(
    () => false
  );
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(true), PATIENCE_MS);
  });
  const reading = await Promise.race([done, late]);
  clearTimeout(timer);
  return { aired, reading };
}

function statesOf(
  stops: RoadStop[],
  seen: Seen,
  aired: Map<string, AiredEpisode[]>
) {
  return stops.map((stop) => {
    const show = startedShow(stop, seen);
    return stateOf(stop, seen, show && aired.get(show.id));
  });
}

const cardOf = (map: RoadMap) => ({
  Id: map.id,
  Name: map.name,
  Category: map.category,
  Popularity: map.popularity,
  Accent: map.theme.accent,
  Emblem: map.theme.emblem,
  Logo: namesake(map),
});

const stopCard = (stop: RoadStop) => ({
  Key: stop.key,
  Title: stop.title,
  Year: stop.year,
  Kind: stop.type === 'tv' ? 'show' : 'film',
  Seasons: stop.seasons,
  Episodes: stop.episodeRange && [
    stop.episodeRange.from,
    stop.episodeRange.to ?? null,
  ],
  Group: stop.group,
  Due: stop.due && new Date(stop.due).toISOString(),
});

/** Every franchise, with how far along the user is; `Orders` is `id:order,...` where one was picked. */
router.get(
  '/AIOStreams/RoadMaps',
  jf(async (req, res, ctx) => {
    refreshWatchState(ctx);
    const now = Date.now();
    const orders = new Map(
      (qs(req, 'Orders') ?? '')
        .split(',')
        .map((pair) => pair.split(':') as [string, string])
    );
    const maps = RoadMapLists.getInstance().all();
    const roads = maps.map((map) => ({
      map,
      stops: stopsAlong(map, orders.get(map.id), now),
    }));
    const seen = await seenBy(ctx);
    const { aired, reading } = await airedFor(
      ctx,
      roads.flatMap((road) => road.stops),
      seen
    );
    const logos = RoadMapLogos.getInstance();
    const filling = await logos.fill(maps, (map, stop) =>
      logoOf(ctx, map, stop)
    );
    const tags = await logos.tags(maps);
    res.json({
      Reading: reading,
      Filling: filling,
      Items: roads.map(({ map, stops }) => {
        const road = along(statesOf(stops, seen, aired));
        const next = stops[road.next];
        return {
          ...cardOf(map),
          LogoTag: tags.get(map.id),
          Seen: road.seen,
          Of: road.of,
          State: road.state,
          At: road.at,
          Next: next && stopCard(next),
        };
      }),
    });
  })
);

/** Where the logo is of the title a franchise goes by, as the user's metadata has it. */
async function logoOf(
  ctx: JellyfinRequestContext,
  map: RoadMap,
  key: string
): Promise<string | null> {
  const stop = map.nodes.find((node) => node.key === key)!;
  const page = await titlePage(
    await ctx.engine(),
    stop.type === 'tv' ? 'series' : 'movie',
    idsOf(stop)
  );
  if (!page) throw new Error('no title');
  const [item] = await itemsFromPreviews(ctx, [page]);
  const tags = item?.ImageTags as { Logo?: string } | undefined;
  const url = tags?.Logo ? decodeImageTag(tags.Logo) : null;
  return url && sized(url, LOGO_WIDTH);
}

const mapOf = (id: string) =>
  RoadMapLists.getInstance()
    .all()
    .find((map) => map.id === id);

/** One franchise's road, in the `Order` asked for or its usual one. */
router.get(
  '/AIOStreams/RoadMaps/:id',
  jf(async (req, res, ctx) => {
    const map = mapOf(param(req, 'id'));
    if (!map) {
      res.status(404).json({ Message: 'No such road map' });
      return;
    }
    refreshWatchState(ctx);
    const usual = orderOf(map);
    const order = orderOf(map, qs(req, 'Order'));
    const stops = stopsAlong(map, order, Date.now());
    const seen = await seenBy(ctx);
    const { aired, reading } = await airedFor(ctx, stops, seen);
    const states = statesOf(stops, seen, aired);
    const road = along(states);
    res.json({
      ...cardOf(map),
      Reading: reading,
      Order: order,
      // The usual one first.
      Orders: Object.entries(map.routes)
        .sort(([a], [b]) => +(b === usual) - +(a === usual))
        .map(([id, route]) => ({ Id: id, Name: route.name })),
      Seen: road.seen,
      Of: road.of,
      State: road.state,
      Next: road.next,
      Stops: stops.map((stop, i) => ({
        ...stopCard(stop),
        State: states[i].state,
        Share: states[i].share,
        LeftMs: states[i].leftMs,
        Episode: states[i].episode && {
          Season: states[i].episode.season,
          Episode: states[i].episode.episode,
        },
      })),
    });
  })
);

/** A franchise's logo as it is held here; a page asks for pictures without saying who it is. */
router.get('/AIOStreams/RoadMaps/:id/Logo', (req, res, next) => {
  const map = mapOf(param(req, 'id'));
  (map ? RoadMapLogos.getInstance().read(map.id) : Promise.resolve(null))
    .then((logo) => {
      if (!logo) {
        res.status(404).end();
        return;
      }
      res.set({
        'Content-Type': logo.type,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        // An SVG opened by itself is a page, which could hold a script.
        'Content-Security-Policy':
          "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      });
      res.send(logo.body);
    })
    .catch(next);
});

/** The titles behind some of a road's stops, by their keys. */
router.get(
  '/AIOStreams/RoadMaps/:id/Items',
  jf(async (req, res, ctx) => {
    const map = mapOf(param(req, 'id'));
    if (!map) {
      res.status(404).json({ Message: 'No such road map' });
      return;
    }
    const keys = new Set((qs(req, 'Keys') ?? '').split(','));
    const stops = stopsAlong(map, undefined, Date.now());
    // The other orders can have stops the release order leaves out.
    const known = new Map(
      [...map.nodes, ...stops].map((stop) => [stop.key, stop])
    );
    const wanted = [...keys]
      .flatMap((key) => known.get(key) ?? [])
      .slice(0, MOST_ITEMS);
    const [engine, seen] = await Promise.all([ctx.engine(), seenBy(ctx)]);
    const pages = await each(wanted, (stop) => {
      const started = startedShow(stop, seen)?.id;
      const ids = idsOf(stop).filter((id) => id !== started);
      return titlePage(
        engine,
        stop.type === 'tv' ? 'series' : 'movie',
        started ? [started, ...ids] : ids
      ).catch(() => null);
    });
    const found = pages.flatMap((page, i) =>
      page ? [{ key: wanted[i].key, page }] : []
    );
    const items = await itemsFromPreviews(
      ctx,
      found.map(({ page }) => page)
    );
    res.json({
      Items: Object.fromEntries(
        items.map((item, i) => [found[i].key, stripInternal(item)])
      ),
    });
  })
);

export default router;
