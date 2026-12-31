import { Router, type Request } from 'express';
import {
  buildChannelItem,
  buildProgramItem,
  BoundedMap,
  Cache,
  namedTitle,
  WatchStateRepository,
  descriptorForWatchRow,
  getWatchStateProvider,
  editLiveLayout,
  guideDaysBack,
  channelHidden,
  LayoutEditSchema,
  layoutGroups,
  addonGroup,
  liveChannelKey,
  liveLayout,
  liveCatalogs,
  encodeItemId,
  getCatalogPage,
  everyChannel,
  listStations,
  holdQualityCheck,
  liveView,
  marksOf,
  noteQuality,
  possibleTwins,
  qualityCheck,
  qualityLabel,
  readChannelName,
  refreshTwins,
  resolveByItem,
  startQualityCheck,
  stationGuides,
  stationName,
  stopQualityCheck,
  streamOfChannel,
  stripInternal,
  type AIOStreams,
  type Candidate,
  type JellyfinItem,
  type Wanted,
  type LiveLayout,
  type MetaPreview,
  type Station,
} from '@aiostreams/core';
import { jf, param, qb, qi, qlist, qs } from './context.js';
import type { JellyfinRequestContext } from './context.js';
import {
  stationItems,
  decodeForRequest,
  itemFromDescriptor,
  itemsFromPreviews,
} from './items.js';
import { send } from './library.js';

/*
 * Live TV over the user's live catalogs. Recordings, timers, tuners and
 * listing providers have no counterpart in an addon and stay empty (stubs.ts).
 */
const router: Router = Router({ mergeParams: true });

const DAY_MS = 86_400_000;
const GUIDE_DAYS = 7;
const MAX_LIMIT = 500;
/** Channels read for a request that names none, such as what is on now. */
const UNNAMED_CHANNELS = 100;
const MAX_FAVOURITES = 200;

const keyOf = liveChannelKey;

/** A query field, or the same field of a POST body as Jellyfin's clients send it. */
function field(req: Request, name: string): string | undefined {
  const body = req.body as Record<string, unknown> | undefined;
  const raw = body?.[name] ?? body?.[name[0].toLowerCase() + name.slice(1)];
  if (Array.isArray(raw)) return raw.join(',');
  if (raw != null && raw !== '') return String(raw);
  return qs(req, name);
}

function list(req: Request, name: string): string[] {
  const value = field(req, name);
  return value ? value.split(/[,|]/).filter(Boolean) : qlist(req, name);
}

function flag(req: Request, name: string): boolean | undefined {
  const value = field(req, name)?.toLowerCase();
  return value === 'true' ? true : value === 'false' ? false : qb(req, name);
}

function time(req: Request, name: string): number | undefined {
  const at = Date.parse(field(req, name) ?? '');
  return Number.isFinite(at) ? at : undefined;
}

/** A group: a genre named outright, or by a genre item's id. */
async function groupOf(
  req: Request,
  ctx: JellyfinRequestContext
): Promise<string | undefined> {
  const named = list(req, 'Genres')[0];
  if (named) return named;
  const id = list(req, 'GenreIds')[0];
  const d = id ? await decodeForRequest(ctx, id) : null;
  return d?.kind === 'descriptor' && d.descriptor.k === 'genre'
    ? d.descriptor.g
    : undefined;
}

/** The user's or an addon's group, by its own id or as Jellyfin's clients name one. */
async function layoutGroupOf(req: Request, ctx: JellyfinRequestContext) {
  const id = qs(req, 'Group');
  if (id) return id;
  const genre = await groupOf(req, ctx);
  return genre && addonGroup(genre);
}

/** A built channel that the user hid. */
function hiddenItem(layout: LiveLayout, item: JellyfinItem): boolean {
  const d = (item._aio as { descriptor?: { t?: string; i?: string } })
    ?.descriptor;
  return (
    !!d?.t &&
    !!d.i &&
    channelHidden(layout, { type: d.t, id: d.i } as MetaPreview)
  );
}

async function favouriteChannels(
  ctx: JellyfinRequestContext
): Promise<JellyfinItem[]> {
  const layout = await liveLayout(ctx.watch);
  const rows = await getWatchStateProvider().listFavorites(ctx.watch, [
    'movie',
  ]);
  const built = await Promise.all(
    rows.slice(0, MAX_FAVOURITES).map((row) =>
      itemFromDescriptor(ctx, descriptorForWatchRow(row), {
        playstate: row,
      }).catch(() => null)
    )
  );
  return built.filter(
    (item): item is JellyfinItem =>
      item?.Type === 'TvChannel' &&
      !hiddenItem(layout, item) &&
      !(item.aiostreams as { noMeta?: boolean } | undefined)?.noMeta
  );
}

const favouritesFirst = (items: JellyfinItem[]) =>
  [...items].sort(
    (a, b) =>
      Number(!!(b.UserData as { IsFavorite?: boolean })?.IsFavorite) -
      Number(!!(a.UserData as { IsFavorite?: boolean })?.IsFavorite)
  );

router.get(
  '/LiveTv/Info',
  jf(async (_req, res, ctx) => {
    const live = liveCatalogs(await ctx.engine()).length > 0;
    res.json({
      Services: live
        ? [
            {
              Name: 'AIOStreams',
              Status: 'Ok',
              IsVisible: true,
              HasUpdateAvailable: false,
              Tuners: [],
            },
          ]
        : [],
      IsEnabled: live,
      EnabledUsers: live ? [ctx.userId] : [],
    });
  })
);

router.get(
  '/LiveTv/GuideInfo',
  jf(async (_req, res, ctx) => {
    const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
    const back = guideDaysBack(await ctx.engine());
    res.json({
      StartDate: new Date(today - back * DAY_MS).toISOString(),
      EndDate: new Date(today + GUIDE_DAYS * DAY_MS).toISOString(),
    });
  })
);

router.get(
  '/LiveTv/Channels',
  jf(async (req, res, ctx) => {
    const startIndex = Math.max(0, qi(req, 'StartIndex', 0));
    const limit = Math.min(Math.max(1, qi(req, 'Limit', 100)), MAX_LIMIT);
    if (qb(req, 'IsFavorite') === true) {
      const items = await favouriteChannels(ctx);
      send(
        req,
        res,
        items.slice(startIndex, startIndex + limit),
        items.length,
        startIndex
      );
      return;
    }
    const view = await ctx.live();
    const { layout } = view;
    const group = await layoutGroupOf(req, ctx);
    const withHidden = qb(req, 'WithHidden') === true;
    const all = await listStations(view, group, withHidden);
    const listed = all.slice(startIndex, startIndex + limit);
    const items = await stationItems(
      ctx,
      listed,
      qb(req, 'AddCurrentProgram') !== false
    );
    if (withHidden)
      items.forEach((item, i) => {
        if (channelHidden(layout, listed[i].listed.meta))
          item.aiostreams = { ...(item.aiostreams as object), hidden: true };
      });
    send(
      req,
      res,
      qb(req, 'EnableFavoriteSorting') ? favouritesFirst(items) : items,
      all.length,
      startIndex
    );
  })
);

router.get(
  '/LiveTv/Channels/:channelId',
  jf(async (req, res, ctx) => {
    const d = await decodeForRequest(ctx, param(req, 'channelId'));
    const item =
      d?.kind === 'descriptor'
        ? await itemFromDescriptor(ctx, d.descriptor).catch(() => null)
        : null;
    if (item?.Type !== 'TvChannel') {
      res.status(404).json({ Message: 'Channel not found' });
      return;
    }
    res.json(stripInternal(item));
  })
);

const FLAGS = ['IsMovie', 'IsSeries', 'IsNews', 'IsKids', 'IsSports'];

async function programmeItems(
  req: Request,
  ctx: JellyfinRequestContext,
  recommended: boolean
): Promise<{ items: JellyfinItem[]; total: number; startIndex: number }> {
  const now = Date.now();
  const airing = recommended
    ? (flag(req, 'IsAiring') ?? true)
    : flag(req, 'IsAiring');
  const aired = flag(req, 'HasAired');
  const minStart = time(req, 'MinStartDate');
  const maxStart = time(req, 'MaxStartDate');
  const minEnd = time(req, 'MinEndDate');
  const maxEnd = time(req, 'MaxEndDate');
  const from = airing ? now : (minEnd ?? minStart ?? now);
  const to = airing ? now + 1 : (maxStart ?? maxEnd ?? from + DAY_MS);

  const view = await ctx.live();
  const { engine, layout, stations } = view;
  const named = list(req, 'ChannelIds');
  const channels: { meta: MetaPreview; number?: string }[] = [];
  if (named.length) {
    for (const id of named) {
      const d = await decodeForRequest(ctx, id);
      if (d?.kind === 'descriptor' && d.descriptor.k === 'movie')
        channels.push({
          meta: { id: d.descriptor.i, type: d.descriptor.t } as MetaPreview,
        });
    }
  } else {
    const listed = await listStations(view, await layoutGroupOf(req, ctx));
    channels.push(...listed.slice(0, UNNAMED_CHANNELS).map((s) => s.listed));
  }
  const guide = await stationGuides(
    engine,
    ctx.scope(),
    stations,
    channels.map((c) => c.meta),
    from,
    to
  );
  const flags = FLAGS.filter((f) => flag(req, f) !== undefined);
  const genres = new Set(list(req, 'Genres').map((g) => g.toLowerCase()));
  let items: JellyfinItem[] = [];
  for (const { meta, number } of channels) {
    const found = guide.get(keyOf(meta));
    const station = stations.get(keyOf(meta));
    const channelMeta = {
      ...meta,
      ...found?.meta,
      ...(station && { name: stationName(layout, station) }),
    };
    const channel = buildChannelItem(ctx.build, channelMeta, { number });
    for (const p of found?.programmes ?? []) {
      if (minStart !== undefined && p.start < minStart) continue;
      if (maxStart !== undefined && p.start > maxStart) continue;
      if (minEnd !== undefined && p.end < minEnd) continue;
      if (maxEnd !== undefined && p.end > maxEnd) continue;
      if (airing !== undefined && (p.start <= now && now < p.end) !== airing)
        continue;
      if (aired !== undefined && p.end <= now !== aired) continue;
      if (genres.size && !p.genres.some((g) => genres.has(g.toLowerCase())))
        continue;
      const item = buildProgramItem(ctx.build, channelMeta, p, channel);
      if (flags.some((f) => item[f] !== flag(req, f))) continue;
      items.push(item);
    }
  }
  const sortBy = list(req, 'SortBy').map((s) => s.toLowerCase());
  if (!sortBy.includes('sortname') && !sortBy.includes('name'))
    items.sort(
      (a, b) =>
        Date.parse(String(a.StartDate)) - Date.parse(String(b.StartDate))
    );
  else items.sort((a, b) => String(a.Name).localeCompare(String(b.Name)));
  if (list(req, 'SortOrder')[0]?.toLowerCase() === 'descending')
    items = items.reverse();
  const startIndex = Math.max(0, Number(field(req, 'StartIndex')) || 0);
  const limit = Math.min(
    Math.max(1, Number(field(req, 'Limit')) || items.length || 1),
    MAX_LIMIT * 4
  );
  return {
    items: items.slice(startIndex, startIndex + limit),
    total: items.length,
    startIndex,
  };
}

router.all(
  '/LiveTv/Programs',
  jf(async (req, res, ctx) => {
    if (req.method !== 'GET' && req.method !== 'POST') {
      res.status(405).end();
      return;
    }
    const { items, total, startIndex } = await programmeItems(req, ctx, false);
    send(req, res, items, total, startIndex);
  })
);

router.get(
  '/LiveTv/Programs/Recommended',
  jf(async (req, res, ctx) => {
    const { items, total, startIndex } = await programmeItems(req, ctx, true);
    send(req, res, items, total, startIndex);
  })
);

router.get(
  '/LiveTv/Programs/:programId',
  jf(async (req, res, ctx) => {
    const d = await decodeForRequest(ctx, param(req, 'programId'));
    const item =
      d?.kind === 'descriptor' && d.descriptor.k === 'program'
        ? await itemFromDescriptor(ctx, d.descriptor).catch(() => null)
        : null;
    if (!item) {
      res.status(404).json({ Message: 'Program not found' });
      return;
    }
    res.json(stripInternal(item));
  })
);

/** Every group, the hidden among them, in the user's order. */
router.get(
  '/AIOStreams/LiveTv/Groups',
  jf(async (_req, res, ctx) => {
    const layout = await liveLayout(ctx.watch);
    res.json({
      groups: layoutGroups(await ctx.engine(), layout),
      apart: !!layout.apart,
    });
  })
);

/** One change to how the user's Live TV is arranged; it names channels by item id. */
router.post(
  '/AIOStreams/LiveTv/Layout',
  jf(async (req, res, ctx) => {
    const body = { ...(req.body as Record<string, unknown>) };
    const keyOfItem = async (id: unknown) => {
      const d = await decodeForRequest(ctx, String(id));
      return d?.kind === 'descriptor' && d.descriptor.k === 'movie'
        ? liveChannelKey({ type: d.descriptor.t, id: d.descriptor.i })
        : undefined;
    };
    if (body.channel != null) body.channel = await keyOfItem(body.channel);
    if (body.to != null && body.op === 'alike')
      body.to = await keyOfItem(body.to);
    if (Array.isArray(body.channels))
      body.channels = await Promise.all(body.channels.map(keyOfItem));
    if (body.op === 'playFirst') {
      const of = await keyOfItem(body.of ?? req.body?.channel);
      const { stations } = await ctx.live();
      body.copies = stations.get(of ?? '')?.copies.map((c) => c.key);
      body.channel ??= null;
    }
    const edit = LayoutEditSchema.safeParse(body);
    if (!edit.success) {
      res.status(400).json({ Message: 'Not a change this server knows' });
      return;
    }
    const engine = await ctx.engine();
    const view = await ctx.live();
    const layout = await editLiveLayout(
      engine,
      ctx.watch,
      edit.data,
      async (layout, group) =>
        (await listStations({ ...view, layout }, group, true)).map((s) => s.key)
    );
    res.json({ groups: layoutGroups(engine, layout), apart: !!layout.apart });
  })
);

/** A station's copies, best first, and those the user keeps apart from it. */
router.get(
  '/AIOStreams/LiveTv/Copies',
  jf(async (req, res, ctx) => {
    const d = await decodeForRequest(ctx, qs(req, 'ItemId') ?? '');
    const { layout, stations } = await ctx.live();
    const station =
      d?.kind === 'descriptor' && d.descriptor.k === 'movie'
        ? stations.get(keyOf({ type: d.descriptor.t, id: d.descriptor.i }))
        : undefined;
    if (!station) {
      res.status(404).json({ Message: 'Channel not found' });
      return;
    }
    const { station: name, like } = readChannelName(
      station.listed.meta.name ?? ''
    );
    const own = new Set(station.copies.map((c) => c.key));
    const others = [...new Set(stations.values())]
      .flatMap((s) => s.copies)
      .filter((c) => {
        if (own.has(c.key) || !name) return false;
        if (c.read.station === name) return true;
        // One that was joined to it, and then set apart.
        const { apart, with: joined } = layout.channels[c.key] ?? {};
        return !!apart && (own.has(joined ?? '') || c.read.like === like);
      });
    res.json({
      copies: [...station.copies, ...others].map((c) => ({
        id: encodeItemId({
          k: 'movie',
          t: c.listed.meta.type,
          i: c.listed.meta.id,
        }),
        name: c.listed.meta.name ?? '',
        quality: qualityLabel(c.height),
        fps: c.fps || undefined,
        measured: c.measured,
        surround: c.surround || undefined,
        down: c.down,
        first: !!layout.channels[c.key]?.first,
        apart: !own.has(c.key),
        /** The one it is listed as, which can't leave it. */
        listed: c.key === station.key,
      })),
    });
  })
);

/** How long a kind nothing decides between waits for the other's answer. */
const OTHER_KIND_MS = 800;
const TITLE_WAIT_MS = 15_000;
const FOUND_TTL = 14 * 24 * 3600;
/** A source may only have been slow, or gain it later. */
const UNFOUND_TTL = 3600;
const WATCHED_READ = 1000;
const WATCHED_MS = 60_000;

type Titled = Pick<
  JellyfinItem,
  | 'Id'
  | 'Name'
  | 'Type'
  | 'ProductionYear'
  | 'Genres'
  | 'CommunityRating'
  | 'ImageTags'
>;
interface Known extends Candidate {
  type: string;
}
type SearchCatalog = NonNullable<
  ReturnType<AIOStreams['aioMetadata']>
>['searches'][number];

const titles = Cache.getInstance<string, { item: Titled | null }>(
  'jellyfin-guide-posters',
  20_000
);
const finding = new Map<string, Promise<Titled | null>>();
const watched = new BoundedMap<string, { at: number; rows: Promise<Known[]> }>(
  50
);

/** What the user has watched or begun, the latest first, by name. */
function watchedTitles(ctx: JellyfinRequestContext): Promise<Known[]> {
  const kept = watched.get(ctx.userId);
  if (kept && Date.now() - kept.at < WATCHED_MS) return kept.rows;
  const rows = WatchStateRepository.listHistory(ctx.uuid, [ctx.watch.profile], {
    limit: WATCHED_READ,
  })
    .then((all) =>
      all.flatMap((row): Known[] => {
        const movie = row.kind === 'movie';
        const name =
          movie || row.kind === 'series'
            ? row.snapshot?.name
            : row.snapshot?.seriesName;
        return name
          ? [{ id: row.baseId, type: row.mediaType, name, movie }]
          : [];
      })
    )
    .catch(() => []);
  watched.set(ctx.userId, { at: Date.now(), rows });
  return rows;
}

const titledOf = (item: JellyfinItem): Titled => ({
  Id: item.Id,
  Name: item.Name,
  Type: item.Type,
  ProductionYear: item.ProductionYear,
  Genres: item.Genres,
  CommunityRating: item.CommunityRating,
  ImageTags: item.ImageTags,
});

const pictured = (item: JellyfinItem | null | undefined) =>
  (item?.ImageTags as { Primary?: string } | undefined)?.Primary
    ? titledOf(item!)
    : undefined;

/** What AIOMetadata finds by a name, as soon as one of its searches has it. */
async function searchedTitle(
  engine: AIOStreams,
  searches: SearchCatalog[],
  wanted: Wanted,
  name: string
): Promise<Known | undefined> {
  const found: Known[] = [];
  const best = () => namedTitle(wanted, found, name);
  await new Promise<void>((resolve) => {
    let grace: NodeJS.Timeout | undefined;
    const limit = setTimeout(() => finish(), TITLE_WAIT_MS);
    const finish = () => {
      clearTimeout(grace);
      clearTimeout(limit);
      resolve();
    };
    const asked = searches
      .filter(
        (c) =>
          wanted.movie === undefined ||
          c.type.endsWith('movie') === wanted.movie
      )
      .map(async (catalog) => {
        const { items } = await getCatalogPage(engine, catalog, {
          startIndex: 0,
          limit: 20,
          search: name,
          singlePage: true,
        });
        for (const item of items)
          if (item.name)
            found.push({
              id: item.id,
              type: item.type,
              name: item.name,
              movie: item.type.endsWith('movie'),
              year:
                Number(/\d{4}/.exec(String(item.releaseInfo ?? ''))?.[0]) ||
                undefined,
            });
        const pick = best();
        if (!pick) return;
        // Of the kind it most likely is, or the only one it can be.
        if (pick.movie === (wanted.movie ?? !!wanted.long)) finish();
        else grace ??= setTimeout(finish, OTHER_KIND_MS);
      });
    void Promise.allSettled(asked).then(finish);
  });
  return best();
}

const never = new Promise<never>(() => undefined);

/**
 * The title with the poster of its page in AIOMetadata, which has the style
 * the user set there; its search results leave that out by default.
 */
async function titleOf(
  ctx: JellyfinRequestContext,
  wanted: Wanted,
  own: Known | undefined
): Promise<Titled | null> {
  const engine = await ctx.engine();
  const source = engine.aioMetadata();
  if (!source) return null;
  const pageOf = async (title: Known) => {
    const { data } = await engine.getMeta(
      title.type,
      title.id,
      source.instanceId
    );
    if (!data) return undefined;
    const [item] = await itemsFromPreviews(ctx, [
      { ...data, type: title.type } as MetaPreview,
    ]);
    return pictured(item);
  };
  if (own) {
    const item = await pageOf(own).catch(() => undefined);
    const apart =
      own.movie && wanted.year && item?.ProductionYear
        ? Math.abs(wanted.year - Number(item.ProductionYear))
        : 0;
    if (item && apart <= 1) return item;
  }
  const search = (name: string) =>
    searchedTitle(engine, source.searches, wanted, name);
  const whole = search(wanted.name);
  const parts = Promise.all(wanted.others.map(search)).then((all) =>
    all.find((title) => !!title)
  );
  // Its whole name says more than a part of it, but isn't waited on for long.
  const found = await Promise.race([
    whole.then((title) => title ?? never),
    parts.then(async (title) => {
      if (!title) return never;
      await new Promise((wake) => setTimeout(wake, OTHER_KIND_MS));
      return title;
    }),
    Promise.all([whole, parts]).then(([first, part]) => first ?? part),
  ]);
  if (!found) return null;
  const item = await pageOf(found);
  if (!item) throw new Error('no title page');
  return item;
}

/** The film or show a guide's programme is, kept for every device to ask for. */
router.get(
  '/AIOStreams/LiveTv/Title',
  jf(async (req, res, ctx) => {
    const name = qs(req, 'Name')?.trim();
    if (!name) {
      res.status(400).json({ Message: 'Name is required' });
      return;
    }
    const movie = qb(req, 'Movie');
    const year = qi(req, 'Year', 0);
    const wanted: Wanted = {
      name,
      others: [qs(req, 'Cut'), qs(req, 'After')].filter(
        (x): x is string => !!x
      ),
      ...(year && { year }),
      movie,
      long: qb(req, 'Long') ?? false,
    };
    // What the user has watched decides between titles of one name.
    const mine = await watchedTitles(ctx);
    const own = [wanted.name, ...wanted.others]
      .map((part) => namedTitle(wanted, mine, part))
      .find((title) => !!title);
    const key = `${ctx.userId}|${ctx.scope()}|${JSON.stringify(wanted)}|${own?.id ?? ''}`;
    const kept = await titles.get(key).catch(() => undefined);
    if (kept) {
      res.json(kept);
      return;
    }
    let asked = finding.get(key);
    if (!asked) {
      asked = titleOf(ctx, wanted, own)
        .then(async (item) => {
          await titles
            .set(key, { item }, item ? FOUND_TTL : UNFOUND_TTL)
            .catch(() => undefined);
          return item;
        })
        .finally(() => finding.delete(key));
      finding.set(key, asked);
    }
    // One that failed is asked for again, not kept as having none.
    res.json({ item: await asked.catch(() => null) });
  })
);

/** Channels that may be one station, once the guides have been compared. */
router.get(
  '/AIOStreams/LiveTv/Alike',
  jf(async (_req, res, ctx) => {
    const { engine, scope, layout } = await ctx.live();
    // Those the guides are sure of join by themselves first.
    await refreshTwins(
      engine,
      scope,
      ctx.watch,
      layout,
      () => everyChannel(engine, scope),
      { all: true }
    );
    const view = await liveView(engine, scope, ctx.watch);
    const shownAs = (station: Station) => ({
      id: encodeItemId({
        k: 'movie',
        t: station.listed.meta.type,
        i: station.listed.meta.id,
      }),
      name: stationName(view.layout, station),
      number: station.listed.number,
      quality: marksOf(station).quality,
    });
    res.json({
      pairs: (await possibleTwins(view)).map(({ station, other, guide }) => ({
        channel: shownAs(station),
        other: shownAs(other),
        guide,
      })),
    });
  })
);

/** What the app saw of a channel's copy as it played, or that it didn't. */
router.post(
  '/AIOStreams/LiveTv/Played',
  jf(async (req, res, ctx) => {
    const itemId = String(field(req, 'ItemId') ?? '')
      .replace(/-/g, '')
      .toLowerCase();
    const memo = await resolveByItem(ctx.uuid, ctx.scope(), itemId);
    const source = memo?.sources.find(
      (s) => s.msid === field(req, 'MediaSourceId')
    );
    const copy = source?.extension.copy;
    const within = (value: unknown, most: number) => {
      const n = Math.round(Number(value));
      return n > 0 && n <= most ? n : undefined;
    };
    const height = within(field(req, 'Height'), 5_000);
    const down = flag(req, 'Failed') === true;
    if (copy && (height || down))
      await noteQuality(
        ctx.watch,
        copy,
        down ? { down } : { height, fps: within(field(req, 'FrameRate'), 120) }
      );
    res.status(204).end();
  })
);

router.get(
  '/AIOStreams/LiveTv/Check',
  jf((_req, res, ctx) => {
    res.json({ check: qualityCheck(ctx.watch) ?? null });
  })
);

/** Keeps a check waiting while several channels play; its own address, as an older server would start one. */
router.post(
  '/AIOStreams/LiveTv/HoldCheck',
  jf((req, res, ctx) => {
    holdQualityCheck(ctx.watch, flag(req, 'Hold') !== false);
    res.status(204).end();
  })
);

/** Looks at the real picture of a group's copies, or `Stop`s doing so. */
router.post(
  '/AIOStreams/LiveTv/Check',
  jf(async (req, res, ctx) => {
    if (flag(req, 'Stop')) {
      stopQualityCheck(ctx.watch);
      res.json({ check: qualityCheck(ctx.watch) ?? null });
      return;
    }
    const view = await ctx.live();
    const { engine, quality } = view;
    const listed = await listStations(view, field(req, 'Group'));
    try {
      const check = startQualityCheck(
        ctx.watch,
        listed,
        streamOfChannel(engine),
        quality,
        { anyway: flag(req, 'Anyway') }
      );
      res.json({
        check: {
          ...check,
          stopped: undefined,
          anyway: undefined,
          auto: undefined,
        },
      });
    } catch (err) {
      res
        .status(409)
        .json({ Message: err instanceof Error ? err.message : 'Not now' });
    }
  })
);

/**
 * Whether what a player reports is a channel, live or from its archive. A film
 * or a show leaves the provider's connections alone.
 */
export async function playsChannel(
  ctx: JellyfinRequestContext,
  body: unknown
): Promise<boolean> {
  const { ItemId, itemId } = (body ?? {}) as Record<string, unknown>;
  const id = ItemId ?? itemId;
  // Taken for one where it can't be told, as nothing is lost by waiting.
  if (!id) return true;
  try {
    const d = await decodeForRequest(ctx, String(id));
    if (d?.kind !== 'descriptor') return true;
    const { k } = d.descriptor;
    const type = 't' in d.descriptor ? String(d.descriptor.t) : '';
    if (k === 'program' || /^(tv|channel)$/.test(type)) return true;
    if (!type || /^(movie|series|anime)/.test(type)) return false;
    return liveCatalogs(await ctx.engine()).some((c) => c.type === type);
  } catch {
    return true;
  }
}

export default router;
