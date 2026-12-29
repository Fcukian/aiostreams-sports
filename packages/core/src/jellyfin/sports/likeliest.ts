import type { ListedChannel } from '../livetv.js';

/** The groups and channels games are looked for on first; the rest follow once these are in. */
export const SPORTY =
  /sport|football|soccer|futbol|premier|epl|efl|nfl|nba|nhl|mlb|mls|ufc|boxing|ppv|racing|f1|formula|\btnt\b|espn|dazn|bein|eurosport|setanta|viaplay|laliga|champions|event/i;
/** UK and US channels that show sport among the rest. */
const GENERAL =
  /\b(bbc (one|two)|itv ?[14]?|channel 4|channel 5|5|s4c|stv|quest|amazon|prime video|paramount|peacock|abc|cbs|nbc|fox|fs1|fs2|tbs|usa network|golf|rte ?[12]?|virgin media)\b/i;
/** Two sides in a name, as event channels have. */
const VERSUS = /\b(vs?\.?|@)\s/i;
/** Groups where a sports channel often sits by its picture alone. */
export const PICTURE = /\b(4k|uhd|8k)\b/i;

const SHORTEST_GAME_MS = 60 * 60_000;

/** Long enough for a game, or naming two sides. */
export const couldBeGame = (p: { start: number; end: number; title: string }) =>
  p.end - p.start >= SHORTEST_GAME_MS || VERSUS.test(p.title);

/** Its country and first word, as `MY: Astro` has of `MY: Astro Football`. */
export const brandOf = (name: string): string | undefined =>
  /^\s*(\p{L}{2,3}\s*[:|]\s*[\p{L}\p{N}]{3,})/u
    .exec(name)?.[1]
    .replace(/\s+/g, '')
    .toLowerCase();

/** The channels to read first, those likeliest to show sport ahead. */
export function likeliest(
  all: ListedChannel[],
  grouped: ListedChannel[],
  most: number
): ListedChannel[] {
  const found = new Map<string, ListedChannel>();
  const add = (channels: ListedChannel[]) => {
    for (const c of channels) {
      const key = `${c.meta.type}|${c.meta.id}`;
      if (!found.has(key)) found.set(key, c);
    }
  };
  const named = (test: (name: string) => boolean) =>
    all.filter((c) => test(c.meta.name ?? ''));
  const sporty = named((name) => SPORTY.test(name));
  const brands = new Set(sporty.map((c) => brandOf(c.meta.name ?? '')));
  brands.delete(undefined);
  add(sporty);
  add(named((name) => brands.has(brandOf(name))));
  add(grouped);
  add(named((name) => VERSUS.test(name) || GENERAL.test(name)));
  add(all);
  return [...found.values()].slice(0, most);
}
