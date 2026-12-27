import { useInfiniteQuery } from '@tanstack/react-query';
import { useSession } from '@/lib/jellyfin/session';
import { askMusic, SignedOutError } from '@/features/youtube/account';
import { useAskTube } from '@/features/youtube/lists';
import { viewerRegion } from '@/features/sports/region';
import type { JellyfinClient } from '@/lib/jellyfin/client';
import { musicFrom, parseMusic, type MusicItem, type MusicList } from './parse';
import { playsOf, songOfPlay } from './plays';
import {
  playlistOf,
  radioOf,
  SEARCH_KINDS,
  TO_FIND,
  type SearchKind,
} from './songs';

export const MUSIC_VIEWS = ['home', 'explore', 'library'] as const;
export type MusicView = (typeof MUSIC_VIEWS)[number];

/** `kind` narrows a search to one kind of thing. */
export type Wanted =
  | { search: string; kind?: SearchKind }
  | { id: string; params?: string; own?: boolean };

/* eslint-disable lingui/no-unlocalized-strings -- YouTube's names for them */
export const HOME: Wanted = { id: 'FEmusic_home' };
export const LIKED: Wanted = { id: 'VLLM', own: true };
export const PLAYLISTS: Wanted = { id: 'FEmusic_liked_playlists', own: true };
export const ALBUMS: Wanted = { id: 'FEmusic_liked_albums', own: true };

/** Lists of this app's own making, beside those YouTube Music has a page for. */
export const RECENT_ID = 'played:';
export const RECENT: Wanted = { id: RECENT_ID };
export const MOODS: Wanted = { id: 'FEmusic_moods_and_genres' };
/** The songs that go with one, whose id follows. */
export const MIX = 'mix:';
/** What an artist's radio plays, by its playlist. */
export const RADIO = 'radio:';
export const CHARTS = {
  'chart:songs': 'songs',
  'chart:albums': 'albums',
  'new:songs': 'songs',
  'new:albums': 'albums',
} as const;
export type Chart = keyof typeof CHARTS;
export const isChart = (id: string): id is Chart => id in CHARTS;
const LAST_PLAYED = 'FEmusic_last_played';
/* eslint-enable lingui/no-unlocalized-strings */

const REGIONS: Record<string, string> = { UK: 'gb', OTHER: 'us' };
const NEW_DAYS = 90;

interface ChartEntry {
  id: string;
  title: string;
  artist: string;
  released?: string;
  picture?: string;
}

/** What the viewer's country plays most, or what of that is new. */
async function chartOf(
  client: JellyfinClient,
  chart: Chart
): Promise<MusicList> {
  const region = viewerRegion();
  const kind = CHARTS[chart];
  const { entries } = await client.get<{ entries: ChartEntry[] }>(
    `/AIOStreams/Music/Charts/${kind}`,
    { country: REGIONS[region] ?? region.toLowerCase() }
  );
  const since = new Date(Date.now() - NEW_DAYS * 86_400_000).toISOString();
  const shown = chart.startsWith('new:')
    ? entries
        .filter(({ released }) => released && released >= since.slice(0, 10))
        .sort((a, b) => b.released!.localeCompare(a.released!))
    : entries;
  const items = shown.map(({ id, title, artist, picture }): MusicItem => ({
    kind: kind === 'songs' ? 'song' : 'album',
    id: `${TO_FIND}${id}`,
    title,
    lines: [artist],
    picture,
  }));
  return { rows: items.length ? [{ items }] : [] };
}

/**
 * A list a screen at a time: the account's own as the TV app gets them, and
 * the rest from the catalogue, which knows nobody.
 */
export function useMusicList(wanted: Wanted, signedIn: boolean) {
  const { client, user } = useSession();
  const userId = user.Id!;
  const askTube = useAskTube();
  const own = 'id' in wanted && !!wanted.own;
  return useInfiniteQuery({
    queryKey: ['youtube', userId, 'list', 'music', wanted, signedIn],
    enabled: !own || signedIn,
    initialPageParam: undefined as { token: string; own: boolean } | undefined,
    queryFn: async ({ pageParam }): Promise<MusicList & { own: boolean }> => {
      const ours = async (body: object) => ({
        ...musicFrom(await askTube('browse', body)),
        own: true,
      });
      const catalogue = async (name: string, body: object) => ({
        ...parseMusic(await askMusic(name, body)),
        own: false,
      });
      if (pageParam) {
        const body = { continuation: pageParam.token };
        if (pageParam.own) return ours(body);
        return catalogue('search' in wanted ? 'search' : 'browse', body);
      }
      if ('search' in wanted)
        return catalogue('search', {
          query: wanted.search,
          params: wanted.kind && SEARCH_KINDS[wanted.kind],
        });
      const { id } = wanted;
      const made = (list: MusicList) => ({ ...list, own: false });
      const songs = (items: MusicItem[]) =>
        made({ rows: items.length ? [{ items }] : [] });
      if (isChart(id)) return made(await chartOf(client, id));
      if (id.startsWith(MIX)) {
        const seed = { id: id.slice(MIX.length), title: '', lines: [] };
        return songs(await radioOf({ ...seed, kind: 'song' }));
      }
      if (id.startsWith(RADIO))
        return songs(await playlistOf(id.slice(RADIO.length)));
      if (id === RECENT_ID) {
        const here = playsOf(userId).map(songOfPlay);
        const theirs = signedIn
          ? await ours({ browseId: LAST_PLAYED }).catch(() => undefined)
          : undefined;
        const known = new Set(here.flatMap((song) => [song.id, song.from]));
        return songs([
          ...here,
          ...(theirs?.rows ?? [])
            .flatMap((row) => row.items)
            .filter((item) => item.kind === 'song' && !known.has(item.id)),
        ]);
      }
      const body = { browseId: id, params: wanted.params };
      if (own) return ours(body);
      const found = await catalogue('browse', body).catch((error) => {
        if (signedIn && id.startsWith('VL')) return undefined;
        throw error;
      });
      // A playlist of the user's own that nobody else may see.
      if (signedIn && id.startsWith('VL') && !found?.rows.length)
        return ours(body);
      return found!;
    },
    getNextPageParam: (last) =>
      last.more ? { token: last.more, own: last.own } : undefined,
    staleTime: 'id' in wanted && wanted.id === RECENT_ID ? 0 : 5 * 60_000,
    retry: (count, error) => count < 1 && !(error instanceof SignedOutError),
  });
}
