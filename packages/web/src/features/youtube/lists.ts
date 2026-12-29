import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/lib/jellyfin/session';
import { accountKey, askTube, SignedOutError } from './account';
import { parsePage, type TubePage } from './parse';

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
/* eslint-enable lingui/no-unlocalized-strings */

export type TubeList =
  | { search: string }
  /** A channel, playlist or one of YouTube's own lists. */
  | { id: string; params?: string };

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
    queryFn: async ({ pageParam }): Promise<TubePage> => {
      const ask = (body: object) =>
        askTubePage('search' in list! ? 'search' : 'browse', body);
      if (pageParam) return ask({ continuation: pageParam });
      if ('search' in list!) return ask({ query: list.search });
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
