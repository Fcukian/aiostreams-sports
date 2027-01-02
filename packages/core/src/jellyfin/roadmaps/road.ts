import { z } from 'zod';

/*
 * A road map is a franchise's films and shows in an order to watch them in.
 * The lists say which titles and in what order; how far along someone is comes
 * from their watch history alone.
 */

const StopSchema = z.object({
  key: z.string().min(1).max(120),
  type: z.enum(['movie', 'tv']),
  title: z.string().min(1).max(200),
  year: z.number().int().optional(),
  imdb: z
    .string()
    .regex(/^tt\d+$/)
    .optional(),
  tmdb: z.number().int().positive().optional(),
  tvdb: z.number().int().positive().optional(),
  /** Where it isn't out yet, or wasn't when it was listed. */
  releaseDate: z.string().optional(),
  /** Which of the show's seasons this stop is; all of them where unset. */
  seasons: z.array(z.number().int().min(0)).optional(),
  episodeRange: z
    .object({ from: z.number().int(), to: z.number().int().optional() })
    .optional(),
  /** The chapter of the story it belongs to. */
  group: z.string().max(120).optional(),
});

const RouteSchema = z.object({
  name: z.string().min(1).max(80),
  keys: z.array(z.string()).min(1).max(600),
});

export const RoadMapSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,60}$/),
  name: z.string().min(1).max(120),
  category: z.string().max(40).default('other'),
  popularity: z.number().default(0),
  theme: z.object({
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    emblem: z.string().max(60).optional(),
  }),
  /** The key of the title whose logo does for all of it, where none has its name. */
  logo: z.string().optional(),
  /** What the franchise is heading for, which may not be out yet. */
  finale: z
    .object({
      title: z.string().min(1).max(200),
      type: z.enum(['movie', 'tv']).default('movie'),
      tmdb: z.number().int().positive().optional(),
      imdb: z
        .string()
        .regex(/^tt\d+$/)
        .optional(),
      releaseDate: z.string().optional(),
    })
    .optional(),
  nodes: z.array(StopSchema).min(1).max(600),
  routes: z.record(z.string(), RouteSchema),
});

export type RoadMap = z.infer<typeof RoadMapSchema>;
export interface RoadStop extends z.infer<typeof StopSchema> {
  /** When it comes out, for one that isn't out yet. */
  due?: number;
}

/** The lists that read as one, leaving out any that don't. */
export function readRoadMaps(raw: unknown): RoadMap[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    const read = RoadMapSchema.safeParse(entry);
    return read.success && read.data.routes.release ? [read.data] : [];
  });
}

const MoreSchema = z.object({
  id: z.string(),
  logo: z.string().optional(),
  category: z.string().optional(),
  /** When stops come out that are listed by their year alone. */
  dates: z.record(z.string(), z.string()).default({}),
  nodes: z
    .array(
      StopSchema.extend({
        /** By order, the key of the stop it follows; empty for the start. */
        after: z.record(z.string(), z.string()),
      })
    )
    .default([]),
});
export type More = z.infer<typeof MoreSchema>;

export const readMore = (raw: unknown): More[] =>
  z.array(MoreSchema).parse(raw);

const sameTitle = (a: RoadStop, b: RoadStop) =>
  a.type === b.type &&
  ((!!a.imdb && a.imdb === b.imdb) || (!!a.tmdb && a.tmdb === b.tmdb)) &&
  (!a.seasons || !b.seasons || a.seasons.some((s) => b.seasons!.includes(s)));

/** A list with what it leaves out, until it has those titles itself. */
export function withMore(map: RoadMap, more: More | undefined): RoadMap {
  if (!more) return map;
  const nodes: RoadStop[] = map.nodes.map((node) => ({
    ...node,
    releaseDate: node.releaseDate ?? more.dates[node.key],
  }));
  const routes = Object.fromEntries(
    Object.entries(map.routes).map(([id, { name, keys }]) => [
      id,
      { name, keys: [...keys] },
    ])
  );
  for (const { after, ...stop } of more.nodes) {
    if (nodes.some((n) => n.key === stop.key || sameTitle(n, stop))) continue;
    nodes.push(stop);
    for (const [id, previous] of Object.entries(after)) {
      if (!Object.hasOwn(routes, id)) continue;
      const { keys } = routes[id];
      const at = keys.indexOf(previous);
      keys.splice(previous && at < 0 ? keys.length : at + 1, 0, stop.key);
    }
  }
  return {
    ...map,
    category: more.category ?? map.category,
    logo: map.logo ?? more.logo,
    nodes,
    routes,
  };
}

const FINALE = 'finale';

/** Named in Britain as the book is. */
const BRITISH: Record<string, string> = {
  "Harry Potter and the Sorcerer's Stone":
    "Harry Potter and the Philosopher's Stone",
};

/** Without the season some lists write in a title, which the stop says itself. */
const plainTitle = (stop: RoadStop) =>
  stop.seasons
    ? stop.title
        .replace(/,?\s*\bseasons? \d+(?:\s*[-–]\s*\d+)?(?=\)$)/i, '')
        .replace(/\s*\(\)$/, '')
    : (BRITISH[stop.title] ?? stop.title);

function dueOf(node: RoadStop, now: number): number | undefined {
  const due =
    Date.parse(node.releaseDate ?? '') ||
    (node.year && node.year > new Date(now).getUTCFullYear()
      ? Date.UTC(node.year, 0)
      : 0);
  return due > now ? due : undefined;
}

/** The order asked for where a map has it, else the story's own, else as released. */
export function orderOf(map: RoadMap, asked?: string): string {
  if (asked && Object.hasOwn(map.routes, asked)) return asked;
  return Object.hasOwn(map.routes, 'chronological')
    ? 'chronological'
    : 'release';
}

const bare = (text: string) =>
  text
    .toLowerCase()
    .replace(/\s*\(.*$/, '')
    .replace(/^the /, '')
    .replace(/[^a-z0-9]/g, '');

/** The title with the franchise's own name, whose logo does for all of it. */
export const namesake = (map: RoadMap): string | undefined =>
  map.nodes.find((node) => node.key === map.logo)?.key ??
  map.nodes.find((node) => bare(node.title) === bare(map.name))?.key;

/** The stops along one of a map's orders, as `orderOf` picks it. */
export function stopsAlong(
  map: RoadMap,
  route: string | undefined,
  now: number
): RoadStop[] {
  const order = map.routes[orderOf(map, route)];
  const byKey = new Map(map.nodes.map((node) => [node.key, node]));
  const stops = order.keys.flatMap((key): RoadStop[] => {
    const node = byKey.get(key);
    if (!node) return [];
    return [
      {
        ...node,
        title: plainTitle(node),
        due: dueOf(node, now),
      },
    ];
  });
  const { finale } = map;
  const due = Date.parse(finale?.releaseDate ?? '');
  if (
    finale &&
    due &&
    !stops.some(
      (stop) =>
        (!!stop.tmdb && stop.tmdb === finale.tmdb) ||
        (!!stop.imdb && stop.imdb === finale.imdb)
    )
  )
    stops.push({
      key: FINALE,
      type: finale.type,
      title: finale.title,
      year: new Date(due).getUTCFullYear(),
      imdb: finale.imdb,
      tmdb: finale.tmdb,
      group: stops.at(-1)?.group,
      due: due > now ? due : undefined,
    });
  return stops;
}

/** One film or episode of someone's history. */
export interface SeenRow {
  /** Every id its film or show goes by in the history. */
  ids: string[];
  kind: 'movie' | 'episode';
  season: number | null;
  episode: number | null;
  played: boolean;
  positionMs: number;
  durationMs: number;
  /** When it was last watched, or marked unwatched with neither `played` nor a position. */
  at: number;
}

interface SeenShow {
  /** The id the history has it under. */
  id: string;
  episodes: Map<string, SeenRow>;
}

export interface Seen {
  films: Map<string, SeenRow>;
  shows: Map<string, SeenShow>;
  /** When each film id was last marked unwatched. */
  unwatched: Map<string, number>;
}

const place = (season: number, episode: number) => `${season}:${episode}`;

export function seenFrom(rows: Iterable<SeenRow>): Seen {
  const seen: Seen = {
    films: new Map(),
    shows: new Map(),
    unwatched: new Map(),
  };
  const all = [...rows];
  // The history can hold a title under several ids, and a mark is made on one.
  const unwatched = new Map<string, number>();
  const nameOf = (id: string, row: SeenRow) =>
    row.kind === 'movie'
      ? id
      : `${id}|${place(row.season ?? 1, row.episode ?? 0)}`;
  for (const row of all) {
    if (row.played || row.positionMs) continue;
    for (const id of row.ids) {
      const name = nameOf(id, row);
      unwatched.set(name, Math.max(row.at, unwatched.get(name) ?? 0));
      if (row.kind === 'movie') seen.unwatched.set(id, unwatched.get(name)!);
    }
  }
  const newer = (had: SeenRow | undefined, row: SeenRow) =>
    !had || (row.played && !had.played) || row.at > had.at;
  for (const row of all) {
    if (!row.played && !row.positionMs) continue;
    if (row.ids.some((id) => (unwatched.get(nameOf(id, row)) ?? 0) > row.at))
      continue;
    if (row.kind === 'movie') {
      for (const id of row.ids)
        if (newer(seen.films.get(id), row)) seen.films.set(id, row);
      continue;
    }
    if (row.episode == null) continue;
    const at = place(row.season ?? 1, row.episode);
    for (const id of row.ids) {
      let show = seen.shows.get(id);
      if (!show)
        seen.shows.set(id, (show = { id: row.ids[0], episodes: new Map() }));
      if (newer(show.episodes.get(at), row)) show.episodes.set(at, row);
    }
  }
  return seen;
}

export const idsOf = (stop: Pick<RoadStop, 'imdb' | 'tmdb' | 'tvdb'>) =>
  [
    stop.imdb,
    stop.tmdb && `tmdb:${stop.tmdb}`,
    stop.tvdb && `tvdb:${stop.tvdb}`,
  ].filter((id): id is string => !!id);

/** The show as the history knows it, or undefined for one never started. */
export function startedShow(stop: RoadStop, seen: Seen): SeenShow | undefined {
  if (stop.type !== 'tv') return undefined;
  for (const id of idsOf(stop)) {
    const show = seen.shows.get(id);
    if (show) return show;
  }
  return undefined;
}

export type AiredEpisode = [season: number, episode: number];

export interface StopState {
  state: 'seen' | 'part' | 'none' | 'soon';
  /** How much of it is watched, 0 to 1. */
  share: number;
  /** Left of what is part watched. */
  leftMs?: number;
  /** The episode to play next. */
  episode?: { season: number; episode: number };
  /** When any of it was last watched. */
  at: number;
}

const inStop = (stop: RoadStop, season: number, episode: number) => {
  if (stop.seasons?.length ? !stop.seasons.includes(season) : season === 0)
    return false;
  const range = stop.episodeRange;
  return !range || (episode >= range.from && episode <= (range.to ?? Infinity));
};

/** The episodes a stop names outright, as a special, which no count of a show has. */
function named(stop: RoadStop): AiredEpisode[] {
  const { from, to = 0 } = stop.episodeRange ?? { from: 1 };
  if (stop.seasons?.length !== 1 || to < from || to - from > 100) return [];
  const [season] = stop.seasons;
  return Array.from({ length: to - from + 1 }, (_, i) => [season, from + i]);
}

/** `aired` is every episode of the show that is out, undefined where not known. */
export function stateOf(
  stop: RoadStop,
  seen: Seen,
  aired: AiredEpisode[] | undefined
): StopState {
  if (stop.due) return { state: 'soon', share: 0, at: 0 };
  if (stop.type === 'movie') {
    const ids = idsOf(stop);
    const since = Math.max(0, ...ids.map((id) => seen.unwatched.get(id) ?? 0));
    const rows = ids
      .flatMap((id) => seen.films.get(id) ?? [])
      .filter((r) => r.at >= since);
    const row = rows.find((r) => r.played) ?? rows[0];
    if (!row) return { state: 'none', share: 0, at: 0 };
    if (row.played) return { state: 'seen', share: 1, at: row.at };
    const left = Math.max(0, row.durationMs - row.positionMs);
    return {
      state: 'part',
      share: row.durationMs ? Math.min(1, row.positionMs / row.durationMs) : 0,
      leftMs: left || undefined,
      at: row.at,
    };
  }
  const show = startedShow(stop, seen);
  if (!show) return { state: 'none', share: 0, at: 0 };
  // Listed by its year alone, a season can be weeks from starting.
  if (
    aired?.length &&
    stop.seasons?.length &&
    Math.min(...stop.seasons) > Math.max(...aired.map(([s]) => s))
  )
    return { state: 'soon', share: 0, at: 0 };
  let at = 0;
  let latest: SeenRow | undefined;
  for (const row of show.episodes.values())
    if (inStop(stop, row.season ?? 1, row.episode!) && row.at >= at) {
      at = row.at;
      latest = row;
    }
  if (!latest) return { state: 'none', share: 0, at: 0 };
  let wanted = aired?.filter(([s, e]) => inStop(stop, s, e)) ?? [];
  if (!wanted.length) wanted = named(stop);
  if (!wanted.length) return { state: 'part', share: 0, at };
  const rowAt = ([s, e]: AiredEpisode) => show.episodes.get(place(s, e));
  const played = wanted.filter((e) => rowAt(e)?.played).length;
  if (played === wanted.length) return { state: 'seen', share: 1, at };
  const last = wanted.findIndex(
    ([s, e]) => s === (latest.season ?? 1) && e === latest.episode
  );
  const next =
    wanted.slice(Math.max(0, last)).find((e) => !rowAt(e)?.played) ??
    wanted.find((e) => !rowAt(e)?.played)!;
  const row = rowAt(next);
  return {
    state: 'part',
    share: played / wanted.length,
    leftMs:
      row?.positionMs && row.durationMs > row.positionMs
        ? row.durationMs - row.positionMs
        : undefined,
    episode: { season: next[0], episode: next[1] },
    at,
  };
}

export interface Along {
  seen: number;
  /** How many are out. */
  of: number;
  /** Where on the road to go on from; -1 with nothing left to watch. */
  next: number;
  state: 'start' | 'continue' | 'next' | 'done';
  at: number;
}

/**
 * Goes on with what was last part watched, else with the first unwatched after
 * the last one watched, so a title someone chose to skip doesn't hold them up.
 */
export function along(states: StopState[]): Along {
  let latest = -1;
  states.forEach((s, i) => {
    if (s.at && (latest < 0 || s.at >= states[latest].at)) latest = i;
  });
  const open = (s: StopState) => s.state === 'none' || s.state === 'part';
  const of = states.filter((s) => s.state !== 'soon').length;
  const seen = states.filter((s) => s.state === 'seen').length;
  const at = latest < 0 ? 0 : states[latest].at;
  if (latest < 0)
    return { seen, of, next: states.findIndex(open), state: 'start', at };
  if (states[latest].state === 'part')
    return { seen, of, next: latest, state: 'continue', at };
  let next = states.findIndex((s, i) => i > latest && open(s));
  if (next < 0) next = states.findIndex(open);
  if (next < 0) return { seen, of, next, state: 'done', at };
  return {
    seen,
    of,
    next,
    state: states[next].state === 'part' ? 'continue' : 'next',
    at,
  };
}
