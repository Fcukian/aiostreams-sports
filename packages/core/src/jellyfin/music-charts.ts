import { config as appConfig } from '../config/index.js';
import { Cache } from '../utils/cache.js';
import { makeRequest } from '../utils/http/index.js';

/*
 * What a country listens to most, from Apple Music's public charts, as YouTube
 * Music's own only count its music videos. Names and covers, nothing to play.
 */

export interface ChartEntry {
  id: string;
  title: string;
  artist: string;
  released?: string;
  picture?: string;
}

export const CHART_KINDS = ['songs', 'albums'] as const;
export type ChartKind = (typeof CHART_KINDS)[number];

const FEED = 'https://rss.marketingtools.apple.com/api/v2';
const MOST = 100;
const TIMEOUT_MS = 10_000;
const TTL = 6 * 60 * 60;

const charts = Cache.getInstance<string, ChartEntry[]>(
  'jellyfin-music-charts',
  100,
  'memory'
);
const pending = new Map<string, Promise<ChartEntry[]>>();

const text = (value: unknown) =>
  typeof value === 'string' && value ? value : undefined;

export function parseChart(answer: unknown): ChartEntry[] {
  const results = (answer as { feed?: { results?: unknown } } | null)?.feed
    ?.results;
  if (!Array.isArray(results)) return [];
  return results.flatMap((entry: Record<string, unknown> | null) => {
    const id = text(entry?.id);
    const title = text(entry?.name);
    const artist = text(entry?.artistName);
    if (!id || !title || !artist) return [];
    return [
      {
        id,
        title,
        artist,
        released: text(entry?.releaseDate),
        picture: text(entry?.artworkUrl100)?.replace(
          /\/\d+x\d+(\w*\.\w+)$/,
          '/400x400$1'
        ),
      },
    ];
  });
}

export async function musicChart(
  kind: ChartKind,
  country: string
): Promise<ChartEntry[]> {
  const key = `${kind}|${country}`;
  const held = await charts.get(key);
  if (held) return held;
  let asking = pending.get(key);
  if (!asking) {
    asking = (async () => {
      const res = await makeRequest(
        `${FEED}/${country}/music/most-played/${MOST}/${kind}.json`,
        {
          timeout: TIMEOUT_MS,
          headers: {
            accept: 'application/json',
            'user-agent': appConfig.http.defaultUserAgent,
          },
          ignoreRecursion: true,
        }
      );
      if (!res.ok) throw new Error(`The music chart answered ${res.status}`);
      const chart = parseChart(await res.json());
      if (chart.length) await charts.set(key, chart, TTL);
      return chart;
    })().finally(() => pending.delete(key));
    pending.set(key, asking);
  }
  return asking;
}
