import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useKept } from '@/lib/kept';
import { useSession } from '@/lib/jellyfin/session';
import { askMusic } from '@/features/youtube/account';
import { useMusicLibrary } from './library';
import { LIKED, useMusicList } from './lists';
import { mixed, plain, seedsOf } from './match';
import { parseMusic, type MusicItem, type MusicRow } from './parse';
import { playsOf, playsStore, songOfPlay, type Play } from './plays';
import { radioOf, SEARCH_KINDS } from './songs';

/*
 * What a profile seems to like, by what it plays here and what it gave a heart.
 * YouTube Music's own picks are only for its apps' sign-in, so these are made
 * of its radios and artists' pages instead.
 */

export interface Favourite {
  name: string;
  id?: string;
  /** One of theirs, to begin a mix with. */
  song: MusicItem;
  weight: number;
}

const HOUR_MS = 3_600_000;
const MOST_FAVOURITES = 10;
/** One song has so many turns at most, or a child's favourite is all there is. */
const MOST_TURNS = 5;

export function favouritesOf(plays: Play[], liked: MusicItem[]): Favourite[] {
  const all = new Map<string, Favourite>();
  const add = (song: MusicItem, weight: number) => {
    const name = song.by?.name ?? song.lines[0];
    // Several at once are nobody's page.
    if (!name || !plain(name)) return;
    const key = plain(name);
    const known = all.get(key);
    if (known) {
      known.weight += weight;
      known.id ??= song.by?.id;
    } else all.set(key, { name, id: song.by?.id, song, weight });
  };
  for (const play of plays)
    add(songOfPlay(play), Math.min(play.count, MOST_TURNS));
  for (const song of liked) add(song, 1);
  return [...all.values()]
    .sort((a, b) => b.weight - a.weight)
    .slice(0, MOST_FAVOURITES);
}

export function useTaste() {
  const userId = useSession().user.Id!;
  const { signedIn } = useMusicLibrary();
  const plays = useKept(playsStore, userId, playsOf);
  const likedList = useMusicList(LIKED, signedIn);
  const likedPage = likedList.data?.pages[0];
  return React.useMemo(() => {
    const liked = (likedPage?.rows ?? [])
      .flatMap((row) => row.items)
      .filter((item) => item.kind === 'song');
    return {
      played: plays.map(songOfPlay),
      liked,
      favourites: favouritesOf(plays, liked),
      ready: !likedList.isLoading,
    };
  }, [plays, likedPage, likedList.isLoading]);
}
type Taste = ReturnType<typeof useTaste>;

/** Made once an hour, so they stay put while someone looks through them. */
function useMade<T>(
  name: string,
  taste: Taste,
  make: (taste: Taste) => Promise<T>
) {
  const userId = useSession().user.Id!;
  return useQuery({
    queryKey: ['youtube', userId, 'taste', name],
    queryFn: () => make(taste),
    enabled: taste.ready && !!(taste.played.length || taste.liked.length),
    staleTime: HOUR_MS,
    retry: 1,
  });
}

const settled = async <T>(asked: Promise<T>[]): Promise<T[]> => {
  const done = await Promise.allSettled(asked);
  const got = done.flatMap((d) => (d.status === 'fulfilled' ? [d.value] : []));
  const [first] = done;
  if (!got.length && first?.status === 'rejected') throw first.reason;
  return got;
};

export const useQuickPicks = (taste: Taste) =>
  useMade('picks', taste, async ({ played, liked }) => {
    const seeds = seedsOf([...played, ...liked]);
    return mixed(await settled(seeds.map(radioOf)), [...played, ...liked]);
  });

async function pageOf({ name, id }: Favourite): Promise<MusicRow[]> {
  let found = id;
  if (!found) {
    const page = parseMusic(
      await askMusic('search', { query: name, params: SEARCH_KINDS.artists })
    );
    found = page.rows
      .flatMap((row) => row.items)
      .find((i) => i.kind === 'artist' && plain(i.title) === plain(name))?.id;
  }
  if (!found) return [];
  return parseMusic(await askMusic('browse', { browseId: found })).rows;
}

const FAVOURITES = 4;
const EACH = 4;

/** What a profile's favourites made, and who is like them. */
export const useFromFavourites = (taste: Taste) =>
  useMade('favourites', taste, async ({ favourites }) => {
    const pages = await settled(favourites.slice(0, FAVOURITES).map(pageOf));
    const rowsOf = (rows: MusicRow[], kind: MusicItem['kind']) =>
      rows
        .filter((row) => row.items.every((item) => item.kind === kind))
        .map((row) => row.items);
    const names = favourites.map(({ name }) => ({
      kind: 'artist' as const,
      id: name,
      title: name,
      lines: [],
    }));
    return {
      albums: mixed(
        // Albums come first and singles next, each the latest first.
        pages.flatMap((rows) =>
          rowsOf(rows, 'album')
            .slice(0, 2)
            .map((items) => items.slice(0, EACH))
        ),
        [],
        24
      ),
      artists: mixed(
        pages.flatMap((rows) => rowsOf(rows, 'artist').slice(0, 1)),
        names,
        24
      ),
    };
  });
