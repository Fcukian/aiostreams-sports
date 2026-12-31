import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { MetaPreview } from '../db/schemas.js';
import type { AIOStreams } from '../main/index.js';
import { Cache } from '../utils/cache.js';
import { createLogger } from '../utils/index.js';
import { ownerScope, type WatchScope } from '../watch-state/types.js';
import {
  qualityLabel,
  readChannelName,
  type ChannelName,
} from './channel-names.js';
import {
  ALL_CHANNELS,
  arrange,
  channelHidden,
  channelShown,
  everyChannel,
  groupChannels,
  liveLayout,
  liveChannelKey,
  pairOf,
  type LiveLayout,
} from './live-layout.js';
import {
  catchupDaysOf,
  caughtUp,
  channelOf,
  programmesFor,
  type ChannelGuide,
  type ListedChannel,
} from './livetv.js';
import type { ContentDescriptor, ProgramDescriptor } from './types.js';
import {
  guidesOf,
  hintsAmong,
  liveTwins,
  namesAlike,
  NO_TWINS,
  refreshTwins,
  sameGuide,
  type Twins,
} from './twins.js';
import { NoPicture, probeLive } from './live-probe.js';
import { likeliest } from './sports/likeliest.js';
import { userDoc, userKey } from './user-doc.js';

/*
 * A provider lists a station several times, once for each quality. Here those
 * copies are one station: listed once, playing its best copy, with the others
 * behind it for when that one is down.
 */

const logger = createLogger('livetv');

const QualitySchema = z.object({
  rev: z.string(),
  /** When a copy's place last changed, for lists of versions made before it. */
  at: z.number(),
  channels: z.record(
    z.string(),
    z.object({
      /** The picture's real lines and frames a second, as it was last seen. */
      height: z.number().optional(),
      fps: z.number().optional(),
      /** Whether its sound was 5.1 or better. */
      surround: z.boolean().optional(),
      seen: z.number().optional(),
      /** When it last failed to play. */
      down: z.number().optional(),
      /** What its address came to then, where its addon says. */
      of: z.string().optional(),
    })
  ),
});
export type LiveQuality = z.infer<typeof QualitySchema>;
const NO_QUALITY: LiveQuality = { rev: '', at: 0, channels: {} };

/** A copy that was down is tried last for this long, and then in its place again. */
const DOWN_MS = 30 * 60_000;
const MOST_SEEN = 20_000;

const qualities = userDoc<LiveQuality>(
  'aiostreams:live-quality',
  (stored) => QualitySchema.safeParse(stored).data ?? NO_QUALITY
);
/** What a channel's picture is doesn't turn on who watches, so all profiles share it. */
const everyone = ({ uuid }: WatchScope) => ownerScope(uuid);

type Known = LiveQuality['channels'];
const lastSeen = (known?: Known[string]) =>
  Math.max(known?.seen ?? 0, known?.down ?? 0);

/** Of a copy both have, whichever saw it last, with what only the other knew. */
export function mergeKnown(a: Known, b: Known): Known {
  const all = { ...a };
  for (const [key, theirs] of Object.entries(b)) {
    const ours = a[key];
    const [last, first] =
      lastSeen(theirs) > lastSeen(ours) ? [theirs, ours] : [ours, theirs];
    const { height, fps, surround } = first ?? {};
    all[key] = {
      ...last,
      height: last?.height ?? height,
      fps: last?.fps ?? fps,
      surround: last?.surround ?? surround,
    };
  }
  return Object.fromEntries(Object.entries(all).slice(-MOST_SEEN));
}

export async function liveQuality(scope: WatchScope): Promise<LiveQuality> {
  const shared = everyone(scope);
  if (scope.profile !== shared.profile) {
    // Each profile once had its own, which joins the rest.
    const { channels } = await qualities.get(scope);
    if (Object.keys(channels).length) {
      await qualities.edit(shared, (quality) => ({
        rev: randomUUID(),
        at: Date.now(),
        channels: mergeKnown(quality.channels, channels),
      }));
      await qualities.edit(scope, () => NO_QUALITY);
    }
  }
  return qualities.get(shared);
}

export interface Seen {
  height?: number;
  fps?: number;
  surround?: boolean;
  down?: boolean;
  of?: string;
}

/** What playing or checking a copy showed of it. */
export async function noteQuality(
  scope: WatchScope,
  channel: string,
  seen: Seen
): Promise<void> {
  await qualities.edit(everyone(scope), (quality) => {
    const now = Date.now();
    const { [channel]: was, ...rest } = quality.channels;
    const of = seen.of ?? was?.of;
    const next = seen.down
      ? { ...was, down: now, of }
      : {
          of,
          height: seen.height ?? was?.height,
          fps: seen.fps ?? was?.fps,
          surround: seen.surround ?? was?.surround,
          seen: now,
        };
    // The same again a moment later changes nothing worth writing.
    if (
      was &&
      !seen.down &&
      !was.down &&
      was.height === next.height &&
      was.fps === next.fps &&
      was.of === of &&
      was.surround === next.surround
    )
      return quality;
    const channels = Object.fromEntries(
      [...Object.entries(rest), [channel, next] as const].slice(-MOST_SEEN)
    );
    return { rev: randomUUID(), at: now, channels };
  });
}

export interface Copy {
  listed: ListedChannel;
  key: string;
  read: ChannelName;
  /** Lines of picture: as seen, else as its name says. */
  height: number;
  fps: number;
  fpsMeasured: boolean;
  surround: boolean;
  surroundMeasured: boolean;
  /** Seen rather than promised. */
  measured: boolean;
  down: boolean;
}

export interface Station {
  /** The copy it is listed as, whose id it keeps whichever copy is best. */
  key: string;
  listed: ListedChannel;
  name: string;
  /** Best first. */
  copies: Copy[];
}

const tierOf = (c: Copy) =>
  ['8K', '4K', 'FHD', 'HD', 'SD'].indexOf(qualityLabel(c.height) ?? 'SD');

/**
 * Best first: the larger picture by size as sets are sold by it, then across
 * stations those of the viewer's own country where `region` names it, then 5.1
 * sound, smoothness and how it is sent.
 */
export const betterCopy =
  (region?: string) =>
  (a: Copy, b: Copy): number => {
    const own = (c: Copy) =>
      Number(!!region && c.read.station.split('|')[0].toUpperCase() === region);
    return (
      Number(a.down) - Number(b.down) ||
      tierOf(a) - tierOf(b) ||
      own(b) - own(a) ||
      Number(a.read.irish) - Number(b.read.irish) ||
      Number(b.surround) - Number(a.surround) ||
      Number(b.fps >= 45) - Number(a.fps >= 45) ||
      Number(b.read.raw) - Number(a.read.raw) ||
      Number(a.read.backup) - Number(b.read.backup) ||
      // Of two alike, one known to be what it says.
      Number(b.measured) - Number(a.measured)
    );
  };

/** Puts copies with the station the guide, or the user, says they are of. */
function join(
  byName: Map<string, Copy[]>,
  layout: LiveLayout,
  { channels: known }: Twins
): void {
  const at = new Map<string, string>();
  for (const [name, copies] of byName)
    for (const { key } of copies) at.set(key, name);
  const put = (copies: Copy[], from: string, to: string) => {
    const left = byName.get(from)!.filter((c) => !copies.includes(c));
    if (left.length) byName.set(from, left);
    else byName.delete(from);
    // Behind those named as it is, the first of which it is listed as.
    byName.get(to)!.push(...copies);
    for (const { key } of copies) at.set(key, to);
  };
  const all = [...byName.values()].flat();
  for (const copy of all) {
    const twin = known[copy.key];
    const from = at.get(copy.key)!;
    if (!twin?.same || twin.as === from || layout.channels[copy.key]?.apart)
      continue;
    if (byName.has(twin.as)) put([copy], from, twin.as);
  }
  for (const copy of all) {
    const own = layout.channels[copy.key];
    if (!own?.with || own.apart) continue;
    const [from, to] = [at.get(copy.key)!, at.get(own.with)];
    if (to && to !== from) put([...byName.get(from)!], from, to);
  }
}

export function buildStations(
  channels: ListedChannel[],
  layout: LiveLayout,
  quality: LiveQuality,
  now = Date.now(),
  twins: Twins = NO_TWINS
): Map<string, Station> {
  const better = betterCopy();
  const byName = new Map<string, Copy[]>();
  for (const listed of channels) {
    const key = liveChannelKey(listed.meta);
    const read = readChannelName(listed.meta.name ?? '');
    const seen = quality.channels[key];
    const own = layout.channels[key];
    const copy: Copy = {
      listed,
      key,
      read,
      height: seen?.height ?? read.height,
      fps: seen?.fps ?? read.fps,
      fpsMeasured: !!seen?.fps,
      surround: seen?.surround ?? read.surround,
      surroundMeasured: seen?.surround !== undefined,
      measured: !!seen?.height,
      down: !!seen?.down && now - seen.down < DOWN_MS,
    };
    const name =
      layout.apart || own?.apart || !read.station
        ? `=${key}`
        : `${listed.meta.type}|${read.station}`;
    const copies = byName.get(name);
    if (copies) copies.push(copy);
    else byName.set(name, [copy]);
  }
  if (!layout.apart) join(byName, layout, twins);
  const stations = new Map<string, Station>();
  for (const copies of byName.values()) {
    const [first] = copies;
    const chosen = copies.find((c) => layout.channels[c.key]?.first);
    // Its own hidden copies leave it, except the one it is listed as, which hides it all.
    const kept = copies
      .filter((c) => c === first || !channelHidden(layout, c.listed.meta))
      .sort(
        (a, b) =>
          Number(a.down) - Number(b.down) ||
          Number(b === chosen) - Number(a === chosen) ||
          better(a, b)
      );
    const station: Station = {
      key: first.key,
      listed: first.listed,
      name: first.read.shown,
      copies: kept,
    };
    for (const copy of copies) stations.set(copy.key, station);
  }
  return stations;
}

const built = Cache.getInstance<string, Map<string, Station>>(
  'jellyfin-live-stations',
  200,
  'memory',
  { clone: false }
);
/** Short, so a copy that was down gets its place back about when it should. */
const BUILT_TTL = 5 * 60;

/** Every channel's station, by the key of any of its copies. */
export async function stationsOf(
  engine: AIOStreams,
  scope: string,
  layout: LiveLayout,
  quality: LiveQuality,
  twins: Twins = NO_TWINS
): Promise<Map<string, Station>> {
  const key = `${scope}|${layout.rev}|${quality.rev}|${twins.rev}`;
  const cached = await built.get(key);
  if (cached) return cached;
  const stations = buildStations(
    await everyChannel(engine, scope),
    layout,
    quality,
    undefined,
    twins
  );
  await built.set(key, stations, BUILT_TTL);
  return stations;
}

/** The stations of a list of channels, each once, where its first copy was. */
export function asStations(
  channels: ListedChannel[],
  stations: Map<string, Station>
): Station[] {
  const listed = new Set<string>();
  const out: Station[] = [];
  for (const channel of channels) {
    const station = stations.get(liveChannelKey(channel.meta));
    if (!station || listed.has(station.key)) continue;
    listed.add(station.key);
    out.push(station);
  }
  return out;
}

/** With the user's own name for it. */
export const stationName = (layout: LiveLayout, station: Station) =>
  layout.channels[station.key]?.name ?? station.name;

/** Its listed copy's entry, under the station's name. */
export const stationMeta = (
  layout: LiveLayout,
  station: Station
): MetaPreview => ({
  ...station.listed.meta,
  name: stationName(layout, station),
});

/** Everything a request needs to list Live TV as its user arranged it. */
export interface LiveView {
  engine: AIOStreams;
  scope: string;
  layout: LiveLayout;
  quality: LiveQuality;
  twins: Twins;
  stations: Map<string, Station>;
}

/** Live TV as a user has it. Guides are compared behind it, for the next time. */
export async function liveView(
  engine: AIOStreams,
  scope: string,
  user: WatchScope
): Promise<LiveView> {
  const [layout, quality, twins] = await Promise.all([
    liveLayout(user),
    liveQuality(user),
    liveTwins(user),
  ]);
  const stations = await stationsOf(engine, scope, layout, quality, twins);
  if (!layout.apart)
    void refreshTwins(engine, scope, user, layout, () =>
      everyChannel(engine, scope)
    );
  const view = { engine, scope, layout, quality, twins, stations };
  void checkWhatIsNew(view, user).catch((error) =>
    logger.warn({ error }, 'could not check new channels')
  );
  return view;
}

export interface Alike {
  /** The one that stays, and the one that would join it. */
  station: Station;
  other: Station;
  /** Their guides agree, rather than there being none to compare. */
  guide: boolean;
}

const MOST_COMPARED = 400;
const MOST_ALIKE = 100;

/** Stations listed apart that may be one, for the user to say. */
export async function possibleTwins(view: LiveView): Promise<Alike[]> {
  const { engine, scope, layout, stations } = view;
  if (layout.apart) return [];
  const shown = await listStations(view);
  const listed = new Set(shown);
  const pairs = new Map<string, Alike>();
  const add = (station: Station, other: Station, hinted: boolean) => {
    const pair = pairOf(station.key, other.key);
    if (
      station === other ||
      pairs.has(pair) ||
      !listed.has(station) ||
      !listed.has(other) ||
      layout.distinct?.includes(pair) ||
      [station, other].some((s) => layout.channels[s.key]?.apart)
    )
      return;
    pairs.set(pair, { station, other, guide: hinted });
  };
  const channels = await everyChannel(engine, scope);
  const { hints, byStation } = hintsAmong(channels);
  for (const hint of hints)
    for (const name of hint.stations) {
      const [station, other] = [byStation.get(name)![0], hint.meta].map((m) =>
        stations.get(liveChannelKey(m))
      );
      if (station && other) add(station, other, true);
    }
  const near = new Map<string, Station[]>();
  for (const station of shown) {
    const { like } = station.copies[0]?.read ?? {};
    // Names a letter or two apart begin alike.
    const start = like?.slice(0, 2);
    if (start) near.set(start, [...(near.get(start) ?? []), station]);
  }
  for (const group of near.values())
    group.forEach((a, i) => {
      for (const b of group.slice(i + 1)) {
        const [x, y] = [a, b].map(({ listed: l }) =>
          readChannelName(l.meta.name ?? '')
        );
        // The one that says its country is the one to keep.
        if (namesAlike(x, y))
          if (y.station.startsWith('|') || !x.station.startsWith('|'))
            add(a, b, false);
          else add(b, a, false);
      }
    });
  const asked = [...pairs.values()].slice(0, MOST_COMPARED);
  const guided = (s: Station) => guideOrder(s).slice(0, 2);
  const guides = await guidesOf(
    engine,
    scope,
    asked.flatMap(({ station, other }) =>
      [station, other].flatMap((s) => guided(s).map((c) => c.listed.meta))
    )
  );
  const guideFor = (s: Station) =>
    guided(s)
      .map((c) => guides.get(c.key) ?? [])
      .find((programmes) => programmes.length) ?? [];
  return asked
    .flatMap(({ station, other, guide: hinted }) => {
      const same = sameGuide(guideFor(station), guideFor(other));
      // A name that is only close needs the guide's word.
      return same || (same === null && hinted)
        ? [{ station, other, guide: !!same }]
        : [];
    })
    .sort((a, b) => Number(b.guide) - Number(a.guide))
    .slice(0, MOST_ALIKE);
}

/** Shown while any copy's group is, unless the station itself is hidden. */
const stationShown = (layout: LiveLayout, station: Station, group: string) =>
  !channelHidden(layout, station.listed.meta) &&
  (group !== ALL_CHANNELS ||
    station.copies.some((c) => channelShown(layout, c.listed.meta)));

const lists = Cache.getInstance<string, Station[]>(
  'jellyfin-live-lists',
  300,
  'memory',
  { clone: false }
);

/** A group's stations in the user's order, the hidden only `withHidden`. */
export async function listStations(
  view: LiveView,
  group = ALL_CHANNELS,
  withHidden = false
): Promise<Station[]> {
  const { engine, scope, layout, quality, twins, stations } = view;
  const key = `${scope}|${layout.rev}|${quality.rev}|${twins.rev}|${group}`;
  let all = await lists.get(key);
  if (!all) {
    all = arrange(
      asStations(await groupChannels(engine, scope, layout, group), stations),
      (s) => s.key,
      layout.moved[group]
    );
    await lists.set(key, all, BUILT_TTL);
  }
  return withHidden
    ? all
    : all.filter((station) => stationShown(layout, station, group));
}

/** Stations named with every word of the term, led by the one numbered it. */
export async function searchStations(
  view: LiveView,
  term: string,
  limit: number
): Promise<Station[]> {
  const words = term.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const all = await listStations(view);
  const numbered = all.find((s) => s.listed.number === term.trim());
  const named = all.filter((s) => {
    // By the provider's name too, as someone may look for "BBC One FHD".
    const text =
      `${stationName(view.layout, s)} ${s.copies.map((c) => c.listed.meta.name).join(' ')}`.toLowerCase();
    return s !== numbered && words.every((w) => text.includes(w));
  });
  return [...(numbered ? [numbered] : []), ...named].slice(0, limit);
}

export interface StationMarks {
  /** What its best copy is, like `FHD`. */
  quality?: string;
  /** Seen playing or checked, not only what its name says. */
  measured?: boolean;
  /** Frames a second, where known. */
  fps?: number;
  fpsMeasured?: boolean;
  /** Sound of 5.1 or better. */
  surround?: boolean;
  surroundMeasured?: boolean;
  copies?: number;
  catchup?: boolean;
}

export function marksOf(station: Station): StationMarks {
  const [best] = station.copies;
  const quality = qualityLabel(best.height);
  return {
    ...(quality && { quality }),
    ...(quality && best.measured && { measured: true }),
    ...(best.fps && { fps: Math.round(best.fps) }),
    ...(best.fpsMeasured && { fpsMeasured: true }),
    ...(best.surround && {
      surround: true,
      ...(best.surroundMeasured && { surroundMeasured: true }),
    }),
    ...(station.copies.length > 1 && { copies: station.copies.length }),
    ...(station.copies.some((c) => catchupDaysOf(c.listed.meta) > 0) && {
      catchup: true,
    }),
  };
}

/** Copies in the order to look for a station's guide: one with catch-up first, as its programmes can be played back. */
const guideOrder = (station: Station): Copy[] => [
  ...station.copies.filter((c) => catchupDaysOf(c.listed.meta) > 0),
  ...station.copies.filter((c) => !catchupDaysOf(c.listed.meta)),
];

/** `programmesFor`, where a station's guide is whichever copy has one. */
export async function stationGuides(
  engine: AIOStreams,
  scope: string,
  stations: Map<string, Station>,
  channels: { type: string; id: string }[],
  from: number,
  to: number
): Promise<Map<string, ChannelGuide>> {
  const found = new Map<string, ChannelGuide>();
  let left = channels.map((channel) => {
    const station = stations.get(liveChannelKey(channel));
    return {
      channel,
      from: station
        ? guideOrder(station).map((c) => c.listed.meta)
        : ([channel] as { type: string; id: string }[]),
    };
  });
  while (left.length) {
    const guides = await programmesFor(
      engine,
      scope,
      left.map((l) => l.from[0]),
      from,
      to
    );
    left = left.flatMap(({ channel, from: [asked, ...others] }) => {
      const guide = guides.get(liveChannelKey(asked));
      const key = liveChannelKey(channel);
      if (guide?.programmes.length || !others.length) {
        if (guide || !found.has(key))
          found.set(key, {
            programmes: guide?.programmes ?? [],
            meta: guide?.meta && {
              ...guide.meta,
              id: channel.id,
              type: channel.type,
            },
          });
        return [];
      }
      return [{ channel, from: others }];
    });
  }
  return found;
}

/** What a programme's id plays: from the archive of a copy that keeps it, else its station live. */
export async function stationProgramme(
  engine: AIOStreams,
  scope: string,
  stations: Map<string, Station>,
  d: ProgramDescriptor
): Promise<ContentDescriptor> {
  const station = stations.get(liveChannelKey({ type: d.t, id: d.i }));
  const copies = station
    ? guideOrder(station).map((c) => c.listed.meta)
    : [{ type: d.t, id: d.i } as MetaPreview];
  if (d.at <= Date.now())
    for (const meta of copies) {
      if (station && !catchupDaysOf(meta)) break;
      const guide = (
        await programmesFor(engine, scope, [meta], d.at, d.at + 1)
      ).get(liveChannelKey(meta));
      const programme = guide?.programmes.find((p) => p.start === d.at);
      if (programme && caughtUp(guide?.meta, programme.start))
        return {
          k: 'episode',
          t: meta.type,
          i: meta.id,
          s: 0,
          e: 0,
          v: programme.id,
        };
    }
  return channelOf(d);
}

/* Checking what copies really are. */

const BETWEEN_MS = 1_500;
/** Someone watching keeps the provider's connection to themselves this long after the player last spoke. */
const WATCHING_MS = 45_000;
const PAUSE_MS = 10_000;
const AGAIN_MS = 4_000;
/** After this many in a row that don't answer, one known to is tried, to tell a provider refusing from channels that are down. */
const REFUSED = 5;
/** Refused, it tries again this often, this many times. */
const REFUSED_MS = 60_000;
const REFUSED_TRIES = 10;
const AT_ONCE = 2;
/** One nobody asked for leaves the provider alone this long after anyone watched. */
const QUIET_MS = 5 * 60_000;
const AUTO_MS = 6 * 3_600_000;

export interface QualityCheck {
  done: number;
  total: number;
  running: boolean;
  /** Waiting for someone to finish watching. */
  waiting: boolean;
  down: number;
  /** Stopped as nothing answered, and what the last of them did. */
  refused?: string;
}

interface Job extends QualityCheck {
  /** Carries on while someone watches, on a connection to spare. */
  anyway: boolean;
  /** Started by itself, for what is new. */
  auto: boolean;
  stopped: boolean;
}

const jobs = new Map<string, Job>();
/** When each of a user's devices last said it plays a channel. */
const watching = new Map<string, Map<string, number>>();
const lastWatched = new Map<string, number>();

/** A device plays a channel, or has gone on to something else. */
export function noteWatching(uuid: string, device: string, on = true): void {
  const devices = watching.get(uuid) ?? new Map<string, number>();
  if (on) {
    devices.set(device, Date.now());
    lastWatched.set(uuid, Date.now());
  } else devices.delete(device);
  if (devices.size) watching.set(uuid, devices);
  else watching.delete(uuid);
}

export const someoneWatches = (uuid: string, now = Date.now()): boolean =>
  [...(watching.get(uuid)?.values() ?? [])].some(
    (at) => now - at < WATCHING_MS
  );

/** Every connection is taken for this long, unless said again. */
const HOLD_MS = 90_000;
const holds = new Map<string, number>();

/** Keeps checks waiting even where they carry on, as several channels play at once. */
export function holdQualityCheck(user: WatchScope, on: boolean): void {
  const key = userKey(everyone(user));
  if (on) holds.set(key, Date.now() + HOLD_MS);
  else holds.delete(key);
}

export const qualityCheck = (user: WatchScope): QualityCheck | undefined => {
  const job = jobs.get(userKey(everyone(user)));
  if (!job) return undefined;
  const { stopped: _, anyway: __, auto: ___, ...shown } = job;
  return shown;
};

export function stopQualityCheck(user: WatchScope): void {
  const job = jobs.get(userKey(everyone(user)));
  if (job) job.stopped = true;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What tells a channel's stream from another put in its place, where its addon says. */
const addressOf = (meta: MetaPreview): string | undefined => {
  const { stream } = (meta.behaviorHints ?? {}) as { stream?: unknown };
  return typeof stream === 'string' ? stream : undefined;
};

type Checked = Pick<Copy, 'key' | 'listed'>;

/** Whether a copy came, or its stream was changed for another, since it was last looked at. */
export const isNew =
  (quality: LiveQuality) =>
  ({ key, listed }: Checked): boolean => {
    const known = quality.channels[key];
    if (!known?.seen && !known?.down) return true;
    const of = addressOf(listed.meta);
    return !!of && !!known.of && of !== known.of;
  };

/**
 * Whether a check has anything to learn of a copy. One that was only played
 * told its size, but not its sound, and not always how smooth it is.
 */
export const toCheck =
  (quality: LiveQuality) =>
  (copy: Checked): boolean => {
    const known = quality.channels[copy.key];
    return (
      !known?.seen ||
      isNew(quality)(copy) ||
      known.fps === undefined ||
      known.surround === undefined
    );
  };

/**
 * Looks at each copy's picture, one at a time and, unless told `anyway`, never
 * while someone watches, as a provider allows only so many connections.
 */
export function startQualityCheck(
  user: WatchScope,
  stations: Station[],
  streamOf: (
    channel: MetaPreview
  ) => Promise<{ url: string; headers?: Record<string, string> } | undefined>,
  quality: LiveQuality,
  { anyway = false, auto = false } = {}
): QualityCheck {
  const key = userKey(everyone(user));
  const running = [...jobs.values()].filter((j) => j.running).length;
  const now = jobs.get(key);
  // One that began by itself, for a few, gives way to one asked for.
  if (now?.running && now.auto && !auto) now.stopped = true;
  else if (now?.running) {
    now.anyway ||= anyway;
    return now;
  }
  if (running >= AT_ONCE)
    throw new Error('Other checks are running, so try again later');
  const order = new Map(
    likeliest(
      stations.map((s) => s.listed),
      [],
      Infinity
    ).map((listed, i) => [liveChannelKey(listed.meta), i])
  );
  // Sport first, as a long list takes hours.
  const copies = [...stations]
    .sort((a, b) => (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0))
    .flatMap((s) => s.copies)
    .filter(auto ? isNew(quality) : toCheck(quality));
  const job: Job = {
    done: 0,
    total: copies.length,
    running: true,
    waiting: false,
    down: 0,
    anyway,
    auto,
    stopped: false,
  };
  jobs.set(key, job);
  void (async () => {
    /** Held back until one answers, so a provider's refusal marks none down. */
    let silent: Copy[] = [];
    /** One that answered, for telling whether the provider still does. */
    let good = stations
      .flatMap((s) => s.copies)
      .find((c) => c.measured && !c.down)?.listed.meta;
    const again = new Set<Copy>();
    const markDown = async () => {
      for (const { key, listed } of silent) {
        const of = addressOf(listed.meta);
        await noteQuality(user, key, { down: true, of });
        job.down++;
      }
    };
    const began = Date.now();
    const busy = () => {
      if ((holds.get(key) ?? 0) > Date.now()) return true;
      if (job.anyway) return false;
      if (someoneWatches(user.uuid)) return true;
      const last = Math.max(began, lastWatched.get(user.uuid) ?? 0);
      return job.auto && Date.now() - last < QUIET_MS;
    };
    const probe = async (meta: MetaPreview) => {
      const stream = await streamOf(meta);
      if (!stream) throw new NoPicture('it has no stream');
      return probeLive(stream.url, stream.headers);
    };
    for (const copy of copies) {
      while (!job.stopped && busy()) {
        job.waiting = true;
        await sleep(PAUSE_MS);
      }
      job.waiting = false;
      if (job.stopped) break;
      let why = '';
      const look = async (meta = copy.listed.meta) => {
        try {
          return await probe(meta);
        } catch (err) {
          why = err instanceof NoPicture ? err.message : 'something went wrong';
          return !(err instanceof NoPicture) || err.refused ? null : undefined;
        }
      };
      let seen = await look();
      if (seen === null && !job.stopped) {
        // The connection just let go of can count for a while yet.
        await sleep(AGAIN_MS);
        seen = await look();
      }
      if (!seen) {
        logger.info({ channel: copy.listed.meta.name, why }, 'live TV check');
        silent.push(copy);
        if (silent.length >= REFUSED) {
          const reason = why;
          let tries = 0;
          if (good) await sleep(PAUSE_MS);
          let answers = !!good && !!(await look(good));
          while (good && !answers && !job.stopped && tries < REFUSED_TRIES) {
            job.waiting = true;
            tries++;
            await sleep(REFUSED_MS);
            answers = !!(await look(good));
          }
          job.waiting = false;
          if (!answers) {
            if (!job.stopped) job.refused = reason;
            break;
          }
          // Turned away rather than down, they get another turn at the end.
          if (tries)
            for (const missed of silent) {
              if (again.has(missed)) continue;
              again.add(missed);
              copies.push(missed);
              job.total++;
            }
          else await markDown();
          silent = [];
        }
      } else {
        await markDown();
        silent = [];
        good = copy.listed.meta;
        await noteQuality(user, copy.key, {
          ...seen,
          of: addressOf(copy.listed.meta),
        });
      }
      job.done++;
      await sleep(BETWEEN_MS);
    }
    // The last few, once another shows that the provider still answers.
    if (silent.length && good && !job.stopped && !job.refused && !busy())
      if (await probe(good).catch(() => undefined)) await markDown();
  })()
    .catch((err) =>
      logger.warn(
        { err: err instanceof Error ? err.message : err },
        'live TV quality check failed'
      )
    )
    .finally(() => {
      job.running = false;
      job.waiting = false;
    });
  return job;
}

/** Where a channel plays from, asked of its addon. */
export const streamOfChannel =
  (engine: AIOStreams) =>
  async ({
    id,
    type,
  }: MetaPreview): Promise<
    { url: string; headers?: Record<string, string> } | undefined
  > => {
    const answer = await engine.getStreams(id, type);
    const stream = answer.data?.streams.find((s) => !!s.url);
    return stream?.url
      ? { url: stream.url, headers: stream.requestHeaders }
      : undefined;
  };

const looked = new Map<string, number>();

/**
 * Checks what came or changed since the last check, once in a while and when
 * nobody watches. Only for a user who has had their channels checked, as a
 * whole list is theirs to begin.
 */
export async function checkWhatIsNew(
  view: LiveView,
  user: WatchScope
): Promise<void> {
  const key = userKey(everyone(user));
  const { quality, engine } = view;
  const known = quality.channels;
  if (Date.now() - (looked.get(key) ?? 0) < AUTO_MS || jobs.get(key)?.running)
    return;
  if (!Object.values(known).some((c) => c.surround !== undefined)) return;
  looked.set(key, Date.now());
  const stations = await listStations(view);
  const copies = stations.flatMap((s) => s.copies);
  // More than are kept would seem new again and again.
  if (copies.length > MOST_SEEN) return;
  const unnoted = copies.flatMap(({ key, listed }) => {
    const of = addressOf(listed.meta);
    return of && known[key] && !known[key].of ? [[key, of] as const] : [];
  });
  if (unnoted.length)
    await qualities.edit(everyone(user), (doc) => {
      const channels = { ...doc.channels };
      for (const [key, of] of unnoted)
        if (channels[key]) channels[key] = { ...channels[key], of };
      return { ...doc, channels };
    });
  if (copies.some(isNew(quality)))
    startQualityCheck(user, stations, streamOfChannel(engine), quality, {
      auto: true,
    });
}
