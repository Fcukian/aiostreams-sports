import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/lib/jellyfin/session';
import { navigate, to } from '@/lib/paths';
import { playLinkOn } from '@/lib/playback/session';
import { askTube } from './account';
import { tubeLink } from './lists';
import { parseNext, type TubeItem } from './parse';
import { after, before, begin, moveTo } from './run';

/** Marks a video opened from the YouTube page, which plays on to another. */
const TUBE = 'tube';

export const playsOn = (request: string | undefined) => request === TUBE;

/** Plays a video, then those after it in `list`, where it is from a playlist. */
export function openVideo(item: TubeItem, list?: TubeItem[]): void {
  begin(item, list);
  navigate(to.link(tubeLink(item.id), { name: item.title, request: TUBE }));
}

export interface TubeNext {
  next?: TubeItem;
  previous?: TubeItem;
  /** Others like it. */
  suggested: TubeItem[];
  /** Still being asked for. */
  loading: boolean;
  play(item: TubeItem): void;
}

/** What plays after a video, and what played before it. */
export function useTubeNext(id: string, on: boolean): TubeNext {
  const { client, user } = useSession();
  const userId = user.Id!;
  const suggested = useQuery({
    queryKey: ['youtube', userId, 'next', id],
    enabled: on,
    queryFn: async () =>
      parseNext(await askTube(client, userId, 'next', { videoId: id })),
    staleTime: Infinity,
    retry: 1,
  });
  if (!on) return { suggested: [], loading: false, play: () => {} };
  const next = after(id, suggested.data ?? []);
  return {
    next,
    previous: before(id),
    suggested: (suggested.data ?? []).filter((item) => item.id !== id),
    loading: !next && suggested.isLoading,
    play: (item) => {
      moveTo(item, id);
      playLinkOn(tubeLink(item.id), item.title, TUBE);
    },
  };
}
