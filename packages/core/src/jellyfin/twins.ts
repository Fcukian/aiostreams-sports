import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { MetaPreview } from '../db/schemas.js';
import type { AIOStreams } from '../main/index.js';
import { createLogger } from '../utils/index.js';
import { ownerScope, type WatchScope } from '../watch-state/types.js';
import { readChannelName, type ChannelName } from './channel-names.js';
import {
  channelHidden,
  channelShown,
  liveChannelKey,
  type LiveLayout,
} from './live-layout.js';
import { programmesFor, type ListedChannel, type Programme } from './livetv.js';
import { userDoc, userKey } from './user-doc.js';

/*
 * Copies whose names only hint at it: `FHD2`, no country, or a country's own
 * feed of the same station. A name alone can't tell these from channels of
 * their own, so the guide has to agree before one joins its station.
 */

const logger = createLogger('livetv');

const TwinsSchema = z.object({
  rev: z.string(),
  channels: z.record(
    z.string(),
    z.object({
      /** The station its name hints at. */
      as: z.string(),
      /** What the guides said; null while they can't tell. */
      same: z.boolean().nullable(),
      at: z.number(),
    })
  ),
});
export type Twins = z.infer<typeof TwinsSchema>;
export const NO_TWINS: Twins = { rev: '', channels: {} };

const docs = userDoc<Twins>(
  'aiostreams:live-twins',
  (stored) => TwinsSchema.safeParse(stored).data ?? NO_TWINS
);
/** Which channels are alike doesn't turn on who watches. */
const everyone = ({ uuid }: WatchScope) => ownerScope(uuid);
export const liveTwins = (scope: WatchScope) => docs.get(everyone(scope));

const HOUR = 3_600_000;
const BEFORE = 12 * HOUR;
const AFTER = 36 * HOUR;
/** Guides are compared over at least this much, or say nothing. */
const LEAST_SPAN = 6 * HOUR;
const LEAST_PROGRAMMES = 4;
const LEAST_TITLES = 3;
const NEAR_MS = 5 * 60_000;
const ALIKE = 0.9;
/** Under this they part; between the two what was known stands. */
const UNLIKE = 0.6;

const plain = (title: string) =>
  title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Whether two channels show the same, or null where their guides can't tell. */
export function sameGuide(a: Programme[], b: Programme[]): boolean | null {
  if (!a.length || !b.length) return null;
  const from = Math.max(a[0].start, b[0].start);
  const to = Math.min(a.at(-1)!.end, b.at(-1)!.end);
  if (to - from < LEAST_SPAN) return null;
  const within = (list: Programme[]) =>
    list.filter((p) => p.start >= from && p.start < to);
  const [ours, theirs] = [within(a), within(b)];
  for (const list of [ours, theirs])
    if (
      list.length < LEAST_PROGRAMMES ||
      // One title all day is a guide that knows nothing.
      new Set(list.map((p) => plain(p.title))).size < LEAST_TITLES
    )
      return null;
  const matched = (list: Programme[], other: Programme[]) =>
    list.filter((p) =>
      other.some(
        (o) =>
          Math.abs(o.start - p.start) <= NEAR_MS &&
          plain(o.title) === plain(p.title)
      )
    ).length / list.length;
  // Against the whole of the other's, as one may begin just out of sight.
  const alike = Math.min(matched(ours, b), matched(theirs, a));
  return alike >= ALIKE ? true : alike < UNLIKE ? false : null;
}

export interface Hint {
  meta: MetaPreview;
  key: string;
  /** The stations it may be a copy of; only one can be joined unasked. */
  stations: string[];
}

const codeOf = (read: ChannelName) => read.station.split('|')[0];

/** Channels whose names hint at another's, by the names of all of them. */
export function hintsAmong(channels: ListedChannel[]): {
  hints: Hint[];
  /** The copies each station has by name. */
  byStation: Map<string, MetaPreview[]>;
} {
  const reads = channels
    .map(({ meta }) => ({ meta, read: readChannelName(meta.name ?? '') }))
    .filter(({ read }) => read.station);
  const byStation = new Map<string, MetaPreview[]>();
  for (const { meta, read } of reads) {
    const name = `${meta.type}|${read.station}`;
    byStation.set(name, [...(byStation.get(name) ?? []), meta]);
  }
  /** The countries a bare name comes with. */
  const countries = new Map<string, Set<string>>();
  for (const { meta, read } of reads) {
    if (read.station !== `${codeOf(read)}|${read.like}` || !codeOf(read))
      continue;
    const name = `${meta.type}|${read.like}`;
    const codes = countries.get(name) ?? new Set();
    countries.set(name, codes.add(codeOf(read)));
  }
  const hints = reads.flatMap(({ meta, read }): Hint[] => {
    if (!read.like) return [];
    const code = codeOf(read);
    const known = countries.get(`${meta.type}|${read.like}`);
    const codes = code
      ? [known?.has(code) ? code : '']
      : known
        ? [...known]
        : [''];
    const stations = codes
      .map((c) => `${meta.type}|${c}|${read.like}`)
      .filter(
        (name) => name !== `${meta.type}|${read.station}` && byStation.has(name)
      );
    return stations.length
      ? [{ meta, key: liveChannelKey(meta), stations }]
      : [];
  });
  return { hints, byStation };
}

const EACH = 60;

/** Channels' programmes about now, a few channels at a time. */
export async function guidesOf(
  engine: AIOStreams,
  scope: string,
  metas: { type: string; id: string }[],
  now = Date.now()
): Promise<Map<string, Programme[]>> {
  const all = new Map<string, Programme[]>();
  const wanted = [
    ...new Map(metas.map((m) => [liveChannelKey(m), m])).values(),
  ];
  for (let i = 0; i < wanted.length; i += EACH) {
    const found = await programmesFor(
      engine,
      scope,
      wanted.slice(i, i + EACH),
      now - BEFORE,
      now + AFTER
    );
    for (const [key, { programmes }] of found) all.set(key, programmes);
  }
  return all;
}

const KNOWN_MS = 24 * HOUR;
const UNKNOWN_MS = HOUR;
const MOST_HINTS = 400;
const MOST_KEPT = 5_000;
/** Of a station's copies, how many are looked at for one with a guide. */
const LOOKED_AT = 3;
const BETWEEN_MS = 10 * 60_000;

const refreshing = new Map<string, Promise<void>>();
const refreshed = new Map<string, number>();

async function refresh(
  engine: AIOStreams,
  scope: string,
  user: WatchScope,
  layout: LiveLayout,
  channels: ListedChannel[],
  all: boolean
): Promise<void> {
  const now = Date.now();
  const { channels: known } = await liveTwins(user);
  const { hints, byStation } = hintsAmong(channels);
  const due = hints
    .filter(({ meta, key, stations }) => {
      if (stations.length !== 1 || channelHidden(layout, meta)) return false;
      const shown = [meta, ...byStation.get(stations[0])!].some((m) =>
        channelShown(layout, m)
      );
      if (!shown) return false;
      const was = known[key];
      if (!was || was.as !== stations[0]) return true;
      return was.same === null
        ? all || was.at < now - UNKNOWN_MS
        : was.at < now - KNOWN_MS;
    })
    .slice(0, MOST_HINTS);
  if (!due.length) return;
  const basesOf = (hint: Hint) =>
    byStation.get(hint.stations[0])!.slice(0, LOOKED_AT);
  const guides = await guidesOf(
    engine,
    scope,
    due.flatMap((hint) => [hint.meta, ...basesOf(hint)])
  );
  const said = due.map((hint) => {
    const ours = guides.get(hint.key) ?? [];
    const answers = basesOf(hint).map((base) =>
      sameGuide(ours, guides.get(liveChannelKey(base)) ?? [])
    );
    const same = answers.includes(true)
      ? true
      : answers.includes(false)
        ? false
        : null;
    return { key: hint.key, as: hint.stations[0], same };
  });
  await docs.edit(everyone(user), (doc) => {
    const next = { ...doc.channels };
    let changed = false;
    for (const { key, as, same } of said) {
      const was = next[key]?.as === as ? next[key] : undefined;
      const now_ = same ?? was?.same ?? null;
      changed ||= !!now_ !== !!next[key]?.same;
      delete next[key];
      next[key] = { as, same: now_, at: now };
    }
    return {
      // Lists only change with what is joined.
      rev: changed ? randomUUID() : doc.rev,
      channels: Object.fromEntries(Object.entries(next).slice(-MOST_KEPT)),
    };
  });
}

/**
 * Has the guides compared where a name hints at another's, once in a while and
 * behind whatever asked. `all` asks again of those that couldn't tell.
 */
export function refreshTwins(
  engine: AIOStreams,
  scope: string,
  user: WatchScope,
  layout: LiveLayout,
  channelsOf: () => Promise<ListedChannel[]>,
  { all = false } = {}
): Promise<void> {
  const key = userKey(user);
  const running = refreshing.get(key);
  if (running && !all) return running;
  if (!all && Date.now() - (refreshed.get(key) ?? 0) < BETWEEN_MS)
    return Promise.resolve();
  refreshed.set(key, Date.now());
  const run = (running ?? Promise.resolve())
    .then(channelsOf)
    .then((channels) => refresh(engine, scope, user, layout, channels, all))
    .catch((error) => logger.warn({ error }, 'could not compare guides'))
    .finally(() => {
      if (refreshing.get(key) === run) refreshing.delete(key);
    });
  refreshing.set(key, run);
  return run;
}

/** Its own news and adverts, or an hour of its own, make a station another. */
const REGIONS = new Set(
  (
    'scotland wales cymru ni northern ireland england london east west north south midlands ' +
    'yorkshire yorks lincolnshire lincs oxford cambridge cambridgeshire islands ci tyne tees border ' +
    'meridian anglia granada central stv utv kent sussex cumbria northwest northeast southwest ' +
    'southeast regional plus'
  ).split(' ')
);

const digitsOf = (words: string[]) =>
  words.join(' ').match(/\d+/g)?.join(' ') ?? '';

/** Letters to change to make one of the other, as far as `most`. */
function apartBy(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + Number(a[i - 1] !== b[j - 1])
      );
    row = next;
  }
  return row[b.length];
}

const MOST_LETTERS = 2;
const LEAST_LETTERS = 8;
const MOST_WORDS = 2;

/** Whether two names may be one station's, written another way. */
export function namesAlike(a: ChannelName, b: ChannelName): boolean {
  const [x, y] = [codeOf(a), codeOf(b)];
  if (x && y && x !== y) return false;
  if (digitsOf(a.words) !== digitsOf(b.words)) return false;
  const regions = ({ words }: ChannelName) =>
    words
      .filter((w) => REGIONS.has(w))
      .sort()
      .join(' ');
  if (regions(a) !== regions(b)) return false;
  if (a.like === b.like) return true;
  if (
    Math.min(a.like.length, b.like.length) >= LEAST_LETTERS &&
    apartBy(a.like, b.like, MOST_LETTERS) <= MOST_LETTERS
  )
    return true;
  const [less, more] =
    a.words.length < b.words.length ? [a.words, b.words] : [b.words, a.words];
  return (
    less.length >= 2 &&
    more.length - less.length <= MOST_WORDS &&
    less.every((w) => more.includes(w))
  );
}
