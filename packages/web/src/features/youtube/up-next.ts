import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/lib/jellyfin/session';
import { navigate, to } from '@/lib/paths';
import { playLinkOn } from '@/lib/playback/session';
import { askRelated, askTube } from './account';
import { tubeLink } from './lists';
import { useWanted } from './hidden';
import { forgetLeft } from './history';
import {
  parseAbout,
  parseNext,
  parseWatch,
  type TubeItem,
  type TubeWatch,
} from './parse';
import { after, before, begin, known, moveTo, useQueued } from './run';

/** Marks a video opened from the YouTube page, which plays on to another. */
const TUBE = 'tube';

export const playsOn = (request: string | undefined) => request === TUBE;

/** Plays a video, then those after it in `list`, where it is from a playlist. */
export function openVideo(item: TubeItem, list?: TubeItem[]): void {
  begin(item, list);
  navigate(to.link(tubeLink(item.id), { name: item.title, request: TUBE }));
}

/** A channel's page; from the player it takes its place, which stops the video. */
export const openChannel = (id: string, name?: string): void =>
  navigate(to.youTube(undefined, { list: id, name }), {
    replace: /^#\/play\//.test(window.location.hash),
  });

/** Plays one from its first second, wherever it was left. */
export function openAfresh(userId: string, item: TubeItem): void {
  forgetLeft(userId, item.id);
  openVideo({ ...item, watched: undefined });
}

export interface TubeNext {
  next?: TubeItem;
  previous?: TubeItem;
  /** Whose the video is, and when it was posted. */
  about: string;
  picture?: string;
  /** Others like it, whoever is watching. */
  suggested: TubeItem[];
  /** What YouTube would have the account watch after it. */
  forYou: TubeItem[];
  watch?: TubeWatch;
  /** Still being asked for. */
  loading: boolean;
  play(item: TubeItem): void;
}

/** What plays after a video, and what played before it. */
export function useTubeNext(id: string, on: boolean): TubeNext {
  const { client, user } = useSession();
  const userId = user.Id!;
  const answer = useQuery({
    queryKey: ['youtube', userId, 'next', id],
    enabled: on,
    queryFn: async () => {
      const answer = await askTube(client, userId, 'next', { videoId: id });
      return {
        items: parseNext(answer),
        about: parseAbout(answer),
        watch: parseWatch(answer),
      };
    },
    staleTime: Infinity,
    retry: 1,
  });
  // The account's own answer is mostly what its home page has.
  const related = useQuery({
    queryKey: ['youtube', 'related', id],
    enabled: on,
    queryFn: () => askRelated(id),
    staleTime: Infinity,
    retry: 1,
  });
  const wanted = useWanted();
  // Read again as it changes, as what is next goes by it.
  useQueued();
  if (!on)
    return {
      about: '',
      suggested: [],
      forYou: [],
      loading: false,
      play: () => {},
    };
  const items = (answer.data?.items ?? []).filter(wanted);
  const next = after(id, items);
  const card = known(id);
  const about = answer.data?.about.length
    ? answer.data.about
    : (card?.lines ?? []);
  return {
    next,
    previous: before(id),
    about: about.join(' · '),
    picture: card?.picture,
    suggested: (related.data?.length
      ? related.data.filter(wanted)
      : related.isLoading
        ? []
        : items
    ).filter((item) => item.id !== id),
    forYou: items.filter((item) => item.id !== id),
    watch: answer.data?.watch,
    loading: !next && answer.isLoading,
    play: (item) => {
      moveTo(item, id);
      playLinkOn(tubeLink(item.id), item.title, TUBE);
    },
  };
}
