import { t } from '@lingui/core/macro';
import React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/lib/jellyfin/session';
import { createLive, useLive } from '@/lib/live-value';
import { toast } from '@/lib/toast';
import { askTube, useTubeAccount } from '@/features/youtube/account';
import { LIKED, PLAYLISTS, useMusicList } from './lists';
import type { MusicItem } from './parse';
import { isToFind, released } from './songs';

/* What a profile changes in its own library, on its own account. */

/** Hearts pressed here, ahead of the list that has them. */
const hearts = createLive<ReadonlyMap<string, boolean>>(new Map());

/* eslint-disable lingui/no-unlocalized-strings -- YouTube's API */
const plainId = (playlist: string) => playlist.replace(/^VL/, '');

/** A chart only names its songs, which can't be kept until they are found. */
async function itself(song: MusicItem): Promise<MusicItem> {
  if (!isToFind(song)) return song;
  const found = await released(song);
  if (!found) throw new Error('Not on YouTube Music');
  return found;
}

export function useMusicLibrary() {
  const { client, user } = useSession();
  const queries = useQueryClient();
  const userId = user.Id!;
  const signedIn = !!useTubeAccount().data;
  return React.useMemo(() => {
    const send = async (name: string, body: object) => {
      const answer = (await askTube(client, userId, name, body)) as {
        status?: string;
        playlistId?: string;
      };
      if (answer.status && answer.status !== 'STATUS_SUCCEEDED')
        throw new Error(answer.status);
      return answer;
    };
    const refresh = (id?: string) =>
      void queries.invalidateQueries({
        predicate: ({ queryKey: [a, b, , c, wanted] }) =>
          a === 'youtube' &&
          b === userId &&
          c === 'music' &&
          (wanted as { id?: string }).id ===
            (id ?? ('id' in PLAYLISTS && PLAYLISTS.id)),
      });
    const edit = (playlist: string, action: object) =>
      send('browse/edit_playlist', {
        playlistId: plainId(playlist),
        actions: [action],
      });
    const orSay = async (work: () => Promise<unknown>, done?: string) => {
      try {
        await work();
        if (done) toast.success(done);
        return true;
      } catch (error) {
        console.warn('youtube music library', error);
        toast.error(t`YouTube Music didn't save that.`);
        return false;
      }
    };
    return {
      signedIn,
      async like(song: MusicItem, on: boolean, liked: (id: string) => boolean) {
        const was = new Map(hearts.get());
        const mark = (ids: string[], value: boolean) =>
          hearts.set(
            new Map([...hearts.get(), ...ids.map((id) => [id, value] as const)])
          );
        const ids = [song.id, ...(song.from ? [song.from] : [])];
        mark(ids, on);
        const ok = await orSay(async () => {
          const target = await itself(song);
          mark([target.id], on);
          // Liked as the clip it was listed as, that is what loses its heart.
          const each = on ? [target.id] : ids.filter(liked);
          for (const videoId of each.length ? each : [target.id])
            await send(on ? 'like/like' : 'like/removelike', {
              target: { videoId },
            });
        });
        if (ok) refresh('VLLM');
        else hearts.set(was);
      },
      add: ({ id, title: name }: MusicItem, song: MusicItem) =>
        orSay(
          async () => {
            await edit(id, {
              action: 'ACTION_ADD_VIDEO',
              addedVideoId: (await itself(song)).id,
            });
            refresh(id);
          },
          t`Added to ${name}`
        ),
      create: (title: string, song?: MusicItem) =>
        orSay(
          async () => {
            await send('playlist/create', {
              title,
              privacyStatus: 'PRIVATE',
              videoIds: song ? [(await itself(song)).id] : [],
            });
            refresh();
          },
          t`Playlist made`
        ),
      remove: (playlist: string, song: MusicItem) =>
        orSay(async () => {
          await edit(playlist, {
            action: 'ACTION_REMOVE_VIDEO_BY_VIDEO_ID',
            removedVideoId: song.id,
          });
          refresh(playlist);
        }),
    };
  }, [client, userId, queries, signedIn]);
}
/* eslint-enable lingui/no-unlocalized-strings */

export function useOwnPlaylists() {
  const { signedIn } = useMusicLibrary();
  const list = useMusicList(PLAYLISTS, signedIn);
  const playlists = React.useMemo(
    () =>
      (list.data?.pages ?? [])
        .flatMap((page) => page.rows.flatMap((row) => row.items))
        .filter(
          (item) => item.kind === 'playlist' && !/^(VL)?LM$/.test(item.id)
        ),
    [list.data]
  );
  return { ...list, playlists };
}

/** Whether a song has a heart, as far as the liked songs are loaded. */
export function useLiked(): (song: MusicItem) => boolean {
  const liked = useLikedIds();
  return (song) => liked(song.id) || (!!song.from && liked(song.from));
}

export function useLikedIds(): (id: string) => boolean {
  const { signedIn } = useMusicLibrary();
  const { data } = useMusicList(LIKED, signedIn);
  const pressed = useLive(hearts);
  return React.useMemo(() => {
    const ids = new Set(
      data?.pages.flatMap((p) =>
        p.rows.flatMap((r) => r.items.map((i) => i.id))
      )
    );
    return (id: string) => pressed.get(id) ?? ids.has(id);
  }, [data, pressed]);
}
