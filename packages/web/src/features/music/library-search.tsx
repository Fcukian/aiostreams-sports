import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { useSession } from '@/lib/jellyfin/session';
import { Rows } from './cards';
import { useArtists, useOwnPlaylists } from './library';
import { ALBUMS, LIKED, RECENT, useMusicList } from './lists';
import { plain } from './match';
import type { MusicItem } from './parse';

/** Pages of liked songs looked through, a hundred or so in each. */
const MOST_PAGES = 20;

const itemsOf = (list: ReturnType<typeof useMusicList>) =>
  (list.data?.pages ?? []).flatMap((page) =>
    page.rows.flatMap((row) => row.items)
  );

/** What a search finds among the profile's own music. */
export function LibrarySearch({ term }: { term: string }) {
  const userId = useSession().user.Id!;
  const liked = useMusicList(LIKED, true);
  const recent = useMusicList(RECENT, true);
  const albums = useMusicList(ALBUMS, true);
  const { playlists } = useOwnPlaylists();
  const artists = useArtists(userId);
  const { hasNextPage, isFetching, isError, fetchNextPage } = liked;
  const pages = liked.data?.pages.length ?? 0;
  const more = hasNextPage && !isError && pages < MOST_PAGES;
  React.useEffect(() => {
    if (more && !isFetching) void fetchNextPage();
  }, [more, isFetching, fetchNextPage]);
  const words = plain(term).split(' ').filter(Boolean);
  const among = (items: MusicItem[]) => {
    const known = new Set<string>();
    return items.filter((item) => {
      if (known.has(item.id)) return false;
      known.add(item.id);
      const text = plain(`${item.title} ${item.lines.join(' ')}`);
      return words.every((word) => text.includes(word));
    });
  };
  const rows = [
    {
      title: t`Songs`,
      items: among(
        [...itemsOf(liked), ...itemsOf(recent)].filter(
          (item) => item.kind === 'song'
        )
      ),
    },
    { title: t`Playlists`, items: among(playlists) },
    { title: t`Albums`, items: among(itemsOf(albums)) },
    { title: t`Artists`, items: among(artists) },
  ].filter((row) => row.items.length);
  if (!rows.length)
    return (
      <p className="text-[--muted]">
        {more || liked.isLoading ? (
          <Trans>Looking through your library…</Trans>
        ) : (
          <Trans>Nothing in your library matches “{term}”.</Trans>
        )}
      </p>
    );
  return <Rows rows={rows} name="library" listed />;
}
