import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useSession } from '@/lib/jellyfin/session';
import { accountKey, askSite, askTube, SignedOutError } from './account';
import {
  parseChannel,
  parseOrders,
  parsePage,
  type TubeItem,
  type TubePage,
  type TubePart,
} from './parse';

export const TUBE_VIEWS = [
  'home',
  'subscriptions',
  'later',
  'playlists',
  'history',
] as const;
export type TubeView = (typeof TUBE_VIEWS)[number];

/* eslint-disable lingui/no-unlocalized-strings -- YouTube's names for them */
const VIEW_IDS: Record<TubeView, string> = {
  home: 'default',
  subscriptions: 'FEsubscriptions',
  later: 'VLWL',
  playlists: 'FEplaylist_aggregation',
  history: 'FEhistory',
};
const VIDEOS_PART = 'EgZ2aWRlb3PyBgQKAjoA';
/** What is searched for on a channel's own page. */
export const SEARCH_PART = 'EgZzZWFyY2jyBgQKAloA';
/** A playlist's screens, past which it is long enough. */
const MOST_SCREENS = 20;
/* eslint-enable lingui/no-unlocalized-strings */

export type TubeList =
  | { search: string; params?: string }
  /** One of a channel's lists, in the order it comes in unless another is asked for. */
  | { channel: string; ask: string; order?: string; find?: string }
  /** A channel, playlist or one of YouTube's own lists. */
  | { id: string; params?: string };

/* eslint-disable lingui/no-unlocalized-strings -- YouTube's names for them */
/** YouTube's own pages, of those that hold videos which play here. */
export const TOPICS = {
  live: 'FEtopics_live',
  gaming: 'FEtopics_gaming',
  music: 'FEtopics_music',
  news: 'FEtopics_news',
  sports: 'FEtopics_sports',
} as const;
/* eslint-enable lingui/no-unlocalized-strings */
export type Topic = keyof typeof TOPICS;

export const viewList = (view: TubeView): TubeList => ({ id: VIEW_IDS[view] });

/** Asks YouTube, and shows the sign-in again once it has signed the profile out. */
export function useAskTube() {
  const { client, user } = useSession();
  const queries = useQueryClient();
  const userId = user.Id!;
  return async (name: string, body: object) => {
    try {
      return parsePage(await askTube(client, userId, name, body));
    } catch (error) {
      if (error instanceof SignedOutError)
        queries.setQueryData(accountKey(userId), null);
      throw error;
    }
  };
}

export const tubeLink = (id: string) => `https://www.youtube.com/watch?v=${id}`;

/** A list a screen at a time. `undefined` asks for nothing. */
export function useTubeList(list: TubeList | undefined) {
  const userId = useSession().user.Id!;
  const askTubePage = useAskTube();
  return useInfiniteQuery({
    queryKey: ['youtube', userId, 'list', list],
    enabled: !!list,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({
      pageParam,
    }): Promise<TubePage & { orders?: TubePart[] }> => {
      if ('channel' in list!) {
        const { channel, ask, order, find } = list;
        const token = pageParam ?? order;
        const answer = await askSite(
          'browse',
          token
            ? { continuation: token }
            : { browseId: channel, params: ask, query: find }
        );
        // Its other lists are the page's to offer.
        return { ...parsePage(answer), tabs: [], orders: parseOrders(answer) };
      }
      const ask = (body: object) =>
        askTubePage('search' in list! ? 'search' : 'browse', body);
      if (pageParam) return ask({ continuation: pageParam });
      if ('search' in list!)
        return ask({ query: list.search, params: list.params });
      const page = await ask({ browseId: list!.id, params: list!.params });
      // Some lists only name the ones within them, the first of which is all of it.
      const [first] = page.tabs;
      if (page.rows.length || !first) return page;
      return {
        ...(await ask({ browseId: first.id, params: first.params })),
        tabs: page.tabs,
      };
    },
    getNextPageParam: (last) => last.more,
    staleTime: 5 * 60_000,
    // Asked for again by hand, as a refusal isn't mended by asking at once.
    retry: (count, error) => count < 1 && !(error instanceof SignedOutError),
  });
}

/** Every video of a playlist, for playing all of it in any order. */
export function useWholeList() {
  const askTubePage = useAskTube();
  return async (id: string): Promise<TubeItem[]> => {
    const all = new Map<string, TubeItem>();
    let body: object | undefined = { browseId: id };
    for (let n = 0; body && n < MOST_SCREENS; n++) {
      const page: TubePage = await askTubePage('browse', body);
      const before = all.size;
      for (const item of page.rows.flatMap((row) => row.items))
        if (item.kind === 'video' && !all.has(item.id)) all.set(item.id, item);
      const more = page.more ?? page.rows.findLast((row) => row.more)?.more;
      body = more && all.size > before ? { continuation: more } : undefined;
    }
    return [...all.values()];
  };
}

/** What follows a row's first cards, once they are nearly through. */
export function useRowMore(more: string | undefined, on: boolean) {
  const userId = useSession().user.Id!;
  const askTubePage = useAskTube();
  return useInfiniteQuery({
    queryKey: ['youtube', userId, 'list', 'row', more],
    enabled: on && !!more,
    initialPageParam: more,
    queryFn: async ({ pageParam }) => {
      const page = await askTubePage('browse', { continuation: pageParam });
      return {
        items: page.rows.flatMap((row) => row.items),
        more: page.rows.find((row) => row.more)?.more ?? page.more,
      };
    },
    getNextPageParam: (last) => last.more,
    staleTime: 5 * 60_000,
    retry: 1,
  });
}

/** The head of a channel's page, the same whoever looks. */
export const useTubeChannel = (id: string) =>
  useQuery({
    queryKey: ['youtube', 'channel', id],
    queryFn: async () =>
      parseChannel(id, await askSite('browse', { browseId: id })),
    staleTime: 30 * 60_000,
    retry: 1,
  });

/** A channel's newest videos, once they are wanted. */
export const useChannelVideos = (id: string | undefined, on: boolean) =>
  useQuery({
    queryKey: ['youtube', 'channel-videos', id],
    enabled: on && !!id,
    queryFn: async () =>
      parsePage(
        await askSite('browse', { browseId: id, params: VIDEOS_PART })
      ).rows.flatMap((row) => row.items),
    staleTime: 30 * 60_000,
    retry: 1,
  });
