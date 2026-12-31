import React from 'react';
import { useSession } from '@/lib/jellyfin/session';
import { keptHere, union, useKept } from '@/lib/kept';
import { useTubeList, viewList } from '@/features/youtube/lists';
import { useArtists, useMusicLibrary } from './library';
import type { MusicItem } from './parse';
import { artistOf } from './songs';

const orders = keptHere<string>('aiostreams-web-music-order');

/** How the library is laid out, on this device. */
export function useLibraryOrder(): [string, (order: string) => void] {
  const userId = useSession().user.Id!;
  const order = useKept(orders, userId, (id) => orders.get(id) ?? 'recent');
  return [order, (next) => orders.set(userId, next)];
}

export function sorted(items: MusicItem[], order: string): MusicItem[] {
  if (order === 'recent') return items;
  const by = [...items].sort((a, b) =>
    a.title.localeCompare(b.title, undefined, {
      numeric: true,
      sensitivity: 'base',
    })
  );
  return order === 'last' ? by.reverse() : by;
}

/**
 * Channels the account subscribes to, each looked up once: an artist, or null
 * for one that makes something else.
 */
const looked = keptHere<Record<string, MusicItem | null>>(
  'aiostreams-web-music-looked'
);
/** Looked up on one visit, as an account can have hundreds. */
const MOST_LOOKS = 40;

/** Artists followed here, then those the account already subscribed to elsewhere. */
export function useFollowedArtists(): MusicItem[] {
  const userId = useSession().user.Id!;
  const { signedIn } = useMusicLibrary();
  const here = useArtists(userId);
  const known = useKept(looked, userId, (id) => looked.get(id) ?? {});
  const subscribed = useTubeList(
    signedIn ? viewList('subscriptions') : undefined
  );
  const channels = React.useMemo(
    () =>
      (subscribed.data?.pages[0]?.tabs ?? []).filter(({ id }) =>
        id.startsWith('UC')
      ),
    [subscribed.data]
  );
  React.useEffect(() => {
    let over = false;
    const look = async () => {
      const left = channels
        .filter(({ id }) => !(id in (looked.get(userId) ?? {})))
        .slice(0, MOST_LOOKS);
      for (const { id, title } of left) {
        if (over) return;
        const artist = await artistOf(id, title);
        looked.set(userId, { ...looked.get(userId), [id]: artist });
      }
    };
    look().catch((error) => console.warn('youtube music artists', error));
    return () => {
      over = true;
    };
  }, [channels, userId]);
  return union(
    here,
    channels.flatMap(({ id }) => known[id] ?? []),
    (artist) => artist.id
  );
}
