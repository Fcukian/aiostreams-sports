import { useSession } from '@/lib/jellyfin/session';
import { kept, union, useKept } from '@/lib/kept';
import type { TubeItem } from './parse';

/*
 * What a profile asked not to be shown, which is kept here as well as told to
 * YouTube, as that takes its time to listen and isn't always asked.
 */

interface Hidden {
  videos: string[];
  channels: { id: string; name: string }[];
}

const NONE: Hidden = { videos: [], channels: [] };
const MOST_VIDEOS = 500;

const store = kept<Hidden>(
  'tube-hidden',
  'aiostreams-web-tube-hidden',
  (here, there = NONE) => ({
    videos: union(there.videos, here.videos).slice(-MOST_VIDEOS),
    channels: union(there.channels, here.channels, (channel) => channel.id),
  })
);

export const useHidden = (userId: string): Hidden =>
  useKept(store, userId, (id) => store.get(id) ?? NONE);

export const hideVideo = (userId: string, id: string): void =>
  store.change(userId, (now = NONE) => ({
    ...now,
    videos: union(now.videos, [id]).slice(-MOST_VIDEOS),
  }));

export const hideChannel = (userId: string, id: string, name: string): void =>
  store.change(userId, (now = NONE) => ({
    ...now,
    channels: union(now.channels, [{ id, name }], (channel) => channel.id),
  }));

export const showChannel = (userId: string, id: string): void =>
  store.change(userId, (now = NONE) => ({
    ...now,
    channels: now.channels.filter((channel) => channel.id !== id),
  }));

export const showVideos = (userId: string): void =>
  store.change(userId, (now = NONE) => ({ ...now, videos: [] }));

/** Whether something may be recommended to the profile. */
export function useWanted(): (item: TubeItem) => boolean {
  const { videos, channels } = useHidden(useSession().user.Id!);
  const hidden = new Set([...videos, ...channels.map(({ id }) => id)]);
  return ({ id, by }) => !hidden.has(id) && !(by && hidden.has(by));
}
