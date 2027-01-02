/* What a road map's page works out from the server's answer. */

export interface StopCard {
  Key: string;
  Title: string;
  Year?: number;
  Kind: 'film' | 'show';
  Seasons?: number[];
  /** The first and last episode of the season it is, where only some. */
  Episodes?: [number, number | null];
  Group?: string;
  /** When it comes out, for one that isn't out yet. */
  Due?: string;
}

export interface Stop extends StopCard {
  State: 'seen' | 'part' | 'none' | 'soon';
  Share: number;
  LeftMs?: number;
  Episode?: { Season: number; Episode: number };
}

export interface RoadCard {
  Id: string;
  Name: string;
  Category: string;
  Popularity: number;
  Accent: string;
  Emblem?: string;
  /** What names the server's copy of its logo, where it has one. */
  LogoTag?: string;
  Seen: number;
  Of: number;
  State: 'start' | 'continue' | 'next' | 'done';
  /** When any of it was last watched, 0 for never. */
  At: number;
  Next?: StopCard;
}

export interface Road extends Omit<RoadCard, 'At' | 'Next'> {
  Order: string;
  Orders: { Id: string; Name: string }[];
  /** Where on the road to go on from; -1 with nothing left. */
  Next: number;
  Stops: Stop[];
}

export interface RoadPrefs {
  /** The order picked for a franchise, where not the one it opens in. */
  orders?: Record<string, string>;
  /** Franchises put on Home, or taken off it. */
  home?: Record<string, boolean>;
}

/** Those for Home: under way first, latest first, then any put there by hand, then the best known. */
export function forHome(roads: RoadCard[], prefs: RoadPrefs): RoadCard[] {
  const { home = {} } = prefs;
  const rank = (road: RoadCard) =>
    road.At && road.State !== 'done' ? 0 : home[road.Id] ? 1 : road.At ? 3 : 2;
  return roads
    .filter((road) => home[road.Id] !== false)
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (rank(a) ? 0 : b.At - a.At) ||
        b.Popularity - a.Popularity ||
        a.Name.localeCompare(b.Name)
    );
}

export interface Chapter {
  /** Unset for a run of titles without a name of their own. */
  name?: string;
  from: number;
  /** The one after its last. */
  to: number;
  seen: number;
  /** How many are out. */
  of: number;
  years: string;
}

const RUN = 10;

function yearsOf(stops: Stop[]): string {
  const years = stops.flatMap((stop) => stop.Year ?? []);
  if (!years.length) return '';
  const first = Math.min(...years);
  const last = Math.max(...years);
  return first === last ? `${first}` : `${first}–${last}`;
}

/**
 * The chapters a road goes through: the story's own where the order keeps each
 * together, else tens, as an order that jumps about would name dozens.
 */
export function chaptersOf(stops: Stop[]): Chapter[] {
  const runs: { name?: string; from: number; to: number }[] = [];
  stops.forEach((stop, i) => {
    const last = runs.at(-1);
    if (last && last.name === stop.Group) last.to = i + 1;
    else runs.push({ name: stop.Group, from: i, to: i + 1 });
  });
  const names = new Set(runs.map((run) => run.name));
  const own = runs.length <= names.size + 1 && names.size > 1;
  const kept = own
    ? runs
    : Array.from(
        { length: Math.max(1, Math.ceil(stops.length / RUN)) },
        (_, i): { name?: string; from: number; to: number } => ({
          from: i * RUN,
          to: Math.min(stops.length, (i + 1) * RUN),
        })
      );
  return kept.map((run) => {
    const inside = stops.slice(run.from, run.to);
    return {
      ...run,
      seen: inside.filter((stop) => stop.State === 'seen').length,
      of: inside.filter((stop) => stop.State !== 'soon').length,
      years: yearsOf(inside),
    };
  });
}

export const chapterAt = (chapters: Chapter[], at: number) =>
  chapters.findIndex((chapter) => at >= chapter.from && at < chapter.to);

/** How far a road is coloured: to where the user is, or its end once done. */
export function reachedOf(road: Pick<Road, 'State' | 'Next' | 'Stops'>) {
  if (road.State === 'start') return -1;
  if (road.State !== 'done') return road.Next;
  return road.Stops.findLastIndex((stop) => stop.State === 'seen');
}

/** A smooth line through the points, as an SVG path. */
export function pathThrough(points: [x: number, y: number][]): string {
  return points
    .map(([x, y], i) => {
      if (!i) return `M${x} ${y}`;
      const [fromX, fromY] = points[i - 1];
      const middle = Math.round((fromX + x) / 2);
      return `C${middle} ${fromY} ${middle} ${y} ${x} ${y}`;
    })
    .join('');
}

/** The episode a show's stop goes on with, or begins with. */
export function episodeOf<
  T extends { ParentIndexNumber?: number | null; IndexNumber?: number | null },
>(stop: Stop, episodes: T[]): T | undefined {
  const at = stop.Episode;
  if (at)
    return episodes.find(
      (e) => e.ParentIndexNumber === at.Season && e.IndexNumber === at.Episode
    );
  const season = stop.Seasons?.[0];
  const from = stop.Episodes?.[0] ?? 0;
  return episodes.find(
    (e) =>
      (season === undefined
        ? (e.ParentIndexNumber ?? 0) > 0
        : e.ParentIndexNumber === season) && (e.IndexNumber ?? 0) >= from
  );
}

/** The accent brought near enough to white to show on its own dark shades. */
export function light(accent: string): string {
  const of = (at: number) =>
    Math.round(parseInt(accent.slice(at, at + 2), 16) * 0.6 + 255 * 0.4);
  return `rgb(${of(1)} ${of(3)} ${of(5)})`;
}

/** A mix of the accent and near black, as older TV browsers have no `color-mix`. */
export function shade(accent: string, share: number): string {
  const of = (at: number) =>
    Math.round(
      parseInt(accent.slice(at, at + 2), 16) * share + 10 * (1 - share)
    );
  return `rgb(${of(1)} ${of(3)} ${of(5)})`;
}
