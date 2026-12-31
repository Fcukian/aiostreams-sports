import { t } from '@lingui/core/macro';
import {
  BiBell,
  BiBookmark,
  BiSolidBellRing,
  BiSolidBookmark,
} from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { useSession } from '@/lib/jellyfin/session';
import { goBackInApp, to } from '@/lib/paths';
import { EditPlaylist } from '@/features/youtube/edit-playlist';
import { useSubscribed, useTubeLibrary } from '@/features/youtube/library';
import { useArtists, useIsOwn, useMusicLibrary, useSaved } from './library';
import type { MusicItem, MusicList } from './parse';

/** What an artist's, album's or playlist's page does with it in the library. */
export function ListActions({
  id,
  title,
  page,
  song,
}: {
  id: string;
  title: string;
  page: MusicList;
  /** One of its songs. */
  song?: MusicItem;
}) {
  const { signedIn, rename, erase } = useMusicLibrary();
  const own = useIsOwn(id, song?.id);
  if (!signedIn) return null;
  if (id.startsWith('UC')) return <Follow id={id} name={title} page={page} />;
  if (own)
    return (
      <EditPlaylist
        title={title}
        onRename={(name) => rename(id, name)}
        onErase={async () => {
          if (await erase(id)) goBackInApp(to.music('library'));
        }}
      />
    );
  // An album is kept by its songs, which some don't say.
  if (id.startsWith('MPREb') ? page.songsList : id.startsWith('VL'))
    return <Save id={id} songsList={page.songsList} />;
  return null;
}

function Follow({
  id,
  name,
  page,
}: {
  id: string;
  name: string;
  page: MusicList;
}) {
  const userId = useSession().user.Id!;
  const { subscribe } = useTubeLibrary();
  const { keepArtist } = useMusicLibrary();
  const channel = page.channel ?? id;
  const kept = useArtists(userId).some((artist) => artist.id === id);
  const on = useSubscribed(channel) ?? kept;
  const artist: MusicItem = {
    kind: 'artist',
    id,
    title: name,
    lines: [],
    picture: page.picture,
  };
  return (
    <Button
      data-ui="music-follow"
      intent="gray-subtle"
      className="rounded-full"
      leftIcon={
        on ? (
          <BiSolidBellRing className="text-xl" />
        ) : (
          <BiBell className="text-xl" />
        )
      }
      aria-pressed={on}
      onClick={() =>
        void subscribe(channel, !on).then((ok) => ok && keepArtist(artist, !on))
      }
    >
      {on ? t`Following` : t`Follow`}
    </Button>
  );
}

function Save({ id, songsList }: { id: string; songsList?: string }) {
  const { save } = useMusicLibrary();
  const on = useSaved(id, songsList);
  return (
    <Button
      data-ui="music-save"
      intent="gray-subtle"
      className="rounded-full"
      leftIcon={
        on ? (
          <BiSolidBookmark className="text-xl" />
        ) : (
          <BiBookmark className="text-xl" />
        )
      }
      aria-pressed={on}
      onClick={() =>
        void save(id, id.startsWith('VL') ? id : (songsList ?? id), !on)
      }
    >
      {on ? t`Saved` : t`Save`}
    </Button>
  );
}
