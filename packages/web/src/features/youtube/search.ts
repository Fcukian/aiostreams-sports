/*
 * What a search is narrowed to, in the few bytes YouTube's own pages ask with:
 * a field's number and kind, then its value.
 */

export interface TubeFilters {
  kind?: 'video' | 'channel' | 'playlist' | 'short';
  length?: 'short' | 'medium' | 'long';
  posted?: 'day' | 'week' | 'month' | 'year';
  feature?: 'live' | '4k' | 'hd' | 'subtitles' | 'hdr';
  order?: 'popular';
}

const KINDS = { video: 1, channel: 2, playlist: 3, short: 9 };
/** Under 3 minutes, up to 20 and over. */
const LENGTHS = { short: 4, medium: 5, long: 2 };
const POSTED = { day: 2, week: 3, month: 4, year: 5 };
const FEATURES = {
  hd: [0x20],
  subtitles: [0x28],
  live: [0x40],
  '4k': [0x70],
  hdr: [0xc8, 0x01],
};

export function filterParams(filters: TubeFilters): string | undefined {
  const { kind, length, posted, feature, order } = filters;
  const within = [
    ...(posted ? [0x08, POSTED[posted]] : []),
    ...(kind ? [0x10, KINDS[kind]] : []),
    ...(length ? [0x18, LENGTHS[length]] : []),
    ...(feature ? [...FEATURES[feature], 1] : []),
  ];
  const all = [
    ...(order ? [0x08, 3] : []),
    ...(within.length ? [0x12, within.length, ...within] : []),
  ];
  return all.length
    ? encodeURIComponent(btoa(String.fromCharCode(...all)))
    : undefined;
}

/** For the address, so Back returns to the same results. */
export const filtersText = (filters: TubeFilters): string | undefined =>
  Object.entries(filters)
    .filter(([, value]) => value)
    .map(([name, value]) => `${name}-${value}`)
    .join('.') || undefined;

const KNOWN: Record<string, readonly string[]> = {
  kind: Object.keys(KINDS),
  length: Object.keys(LENGTHS),
  posted: Object.keys(POSTED),
  feature: Object.keys(FEATURES),
  order: ['popular'],
};

export const filtersFrom = (text: string | undefined): TubeFilters =>
  Object.fromEntries(
    (text ?? '')
      .split('.')
      .map((part) => part.split('-'))
      .filter(([name, value]) => KNOWN[name]?.includes(value))
  );
