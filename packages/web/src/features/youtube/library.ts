import { t } from '@lingui/core/macro';
import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/lib/jellyfin/session';
import { createLive, useLive } from '@/lib/live-value';
import { toast } from '@/lib/toast';
import { askTube, useTubeAccount } from './account';
import {
  parseOwnPlaylists,
  subscribedIn,
  type Rating,
  type TubeItem,
} from './parse';

/* What a profile changes on its own YouTube account. */

/** Pressed here, ahead of any answer that says so. By profile, then id. */
const ratings = createLive<ReadonlyMap<string, Rating>>(new Map());
const follows = createLive<ReadonlyMap<string, boolean>>(new Map());

/* eslint-disable lingui/no-unlocalized-strings -- YouTube's API */
export const WATCH_LATER = 'WL';
const plainId = (playlist: string) => playlist.replace(/^VL/, '');
const RATE = {
  like: 'like/like',
  dislike: 'like/dislike',
  none: 'like/removelike',
};

export function useTubeLibrary() {
  const { client, user } = useSession();
  const queries = useQueryClient();
  const userId = user.Id!;
  const signedIn = !!useTubeAccount().data;
  return React.useMemo(() => {
    const send = async (name: string, body: object) => {
      const answer = (await askTube(client, userId, name, body)) as {
        status?: string;
      };
      if (answer.status && answer.status !== 'STATUS_SUCCEEDED')
        throw new Error(answer.status);
    };
    const orSay = async (work: () => Promise<unknown>, done?: string) => {
      try {
        await work();
        if (done) toast.success(done);
        return true;
      } catch (error) {
        console.warn('youtube library', error);
        toast.error(t`YouTube didn't save that.`);
        return false;
      }
    };
    const refresh = (id?: string) =>
      void queries.invalidateQueries({
        predicate: ({ queryKey: [a, b, c, d] }) =>
          a === 'youtube' &&
          b === userId &&
          (c === 'own' ||
            (c === 'list' && !!id && (d as { id?: string })?.id === id)),
      });
    const edit = (playlist: string, action: object) =>
      send('browse/edit_playlist', {
        playlistId: plainId(playlist),
        actions: [action],
      });
    const key = (id: string) => `${userId}|${id}`;
    return {
      signedIn,
      async rate(videoId: string, was: Rating, next: Rating) {
        const mark = (rating: Rating) =>
          ratings.set(new Map([...ratings.get(), [key(videoId), rating]]));
        mark(next);
        const ok = await orSay(() => send(RATE[next], { target: { videoId } }));
        if (!ok) mark(was);
      },
      async subscribe(channel: string, on: boolean) {
        const mark = (value: boolean) =>
          follows.set(new Map([...follows.get(), [key(channel), value]]));
        mark(on);
        const ok = await orSay(() =>
          send(on ? 'subscription/subscribe' : 'subscription/unsubscribe', {
            channelIds: [channel],
          })
        );
        if (ok) refresh('FEsubscriptions');
        else mark(!on);
        return ok;
      },
      save: (playlist: string, name: string, videoId: string) =>
        orSay(
          async () => {
            await edit(playlist, {
              action: 'ACTION_ADD_VIDEO',
              addedVideoId: videoId,
            });
            refresh(`VL${plainId(playlist)}`);
          },
          t`Added to ${name}`
        ),
      remove: (playlist: string, videoId: string) =>
        orSay(
          async () => {
            await edit(playlist, {
              action: 'ACTION_REMOVE_VIDEO_BY_VIDEO_ID',
              removedVideoId: videoId,
            });
            refresh(`VL${plainId(playlist)}`);
          },
          t`Removed`
        ),
      rename: (playlist: string, title: string) =>
        orSay(
          async () => {
            await edit(playlist, {
              action: 'ACTION_SET_PLAYLIST_NAME',
              playlistName: title,
            });
            refresh('FEplaylist_aggregation');
          },
          t`Renamed`
        ),
      erase: (playlist: string) =>
        orSay(
          async () => {
            await send('playlist/delete', { playlistId: plainId(playlist) });
            refresh('FEplaylist_aggregation');
          },
          t`Playlist deleted`
        ),
      /** Puts one video of a playlist before another of it. */
      move: (playlist: string, item: TubeItem, before: TubeItem) =>
        orSay(async () => {
          await edit(playlist, {
            action: 'ACTION_MOVE_VIDEO_BEFORE',
            setVideoId: item.set,
            movedSetVideoIdSuccessor: before.set,
          });
          refresh(`VL${plainId(playlist)}`);
        }),
      /** What a card's own menu says of it. */
      say: (tokens: string[]) =>
        send('feedback', {
          feedbackTokens: tokens,
          isFeedbackTokenUnencrypted: false,
          shouldMerge: false,
        }),
      /** Takes one off the account's history. */
      unwatch: (tokens: string[]) =>
        orSay(
          async () => {
            await send('feedback', {
              feedbackTokens: tokens,
              isFeedbackTokenUnencrypted: false,
              shouldMerge: false,
            });
            refresh('FEhistory');
          },
          t`Removed from your history`
        ),
      create: (title: string, videoId: string) =>
        orSay(
          async () => {
            await send('playlist/create', {
              title,
              privacyStatus: 'PRIVATE',
              videoIds: [videoId],
            });
            refresh('FEplaylist_aggregation');
          },
          t`Playlist made`
        ),
    };
  }, [client, userId, queries, signedIn]);
}
/* eslint-enable lingui/no-unlocalized-strings */

export function useRating(videoId: string, said: Rating = 'none'): Rating {
  const userId = useSession().user.Id!;
  return useLive(ratings).get(`${userId}|${videoId}`) ?? said;
}

/**
 * Whether the account subscribes to a channel: as pressed here, as `said`
 * already, else as YouTube answers.
 */
export function useSubscribed(
  channel: string | undefined,
  said?: boolean
): boolean | undefined {
  const { client, user } = useSession();
  const userId = user.Id!;
  const signedIn = !!useTubeAccount().data;
  const asked = useQuery({
    queryKey: ['youtube', userId, 'subscribed', channel],
    enabled: !!channel && signedIn && said === undefined,
    queryFn: async () =>
      subscribedIn(
        await askTube(client, userId, 'browse', { browseId: channel }),
        channel!
      ) ?? null,
    staleTime: 5 * 60_000,
    retry: 1,
  });
  return (
    useLive(follows).get(`${userId}|${channel}`) ??
    said ??
    asked.data ??
    undefined
  );
}

/** The account's own playlists, each saying whether it has the video. */
export function useOwnTubePlaylists(videoId: string | undefined) {
  const { client, user } = useSession();
  const userId = user.Id!;
  const signedIn = !!useTubeAccount().data;
  return useQuery({
    queryKey: ['youtube', userId, 'own', videoId],
    enabled: signedIn && !!videoId,
    queryFn: async () =>
      parseOwnPlaylists(
        await askTube(client, userId, 'playlist/get_add_to_playlist', {
          videoIds: [videoId],
          excludeWatchLater: false,
        })
      ).filter(({ id }) => id !== WATCH_LATER),
    staleTime: 60_000,
    retry: 1,
  });
}
