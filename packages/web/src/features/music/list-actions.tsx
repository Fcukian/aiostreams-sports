import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import {
  BiBell,
  BiBookmark,
  BiPencil,
  BiSolidBellRing,
  BiSolidBookmark,
  BiTrash,
} from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { Modal } from '@aiostreams/ui/modal';
import { TextInput } from '@aiostreams/ui/text-input';
import { useSession } from '@/lib/jellyfin/session';
import { goBackInApp, to } from '@/lib/paths';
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
  const { signedIn } = useMusicLibrary();
  const own = useIsOwn(id, song?.id);
  if (!signedIn) return null;
  if (id.startsWith('UC')) return <Follow id={id} name={title} page={page} />;
  if (own) return <Edit id={id} title={title} />;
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

function Edit({ id, title }: { id: string; title: string }) {
  const { rename, erase } = useMusicLibrary();
  const [asking, setAsking] = React.useState<'name' | 'delete' | null>(null);
  const [name, setName] = React.useState(title);
  const done = () => {
    const next = name.trim();
    if (!next) return;
    setAsking(null);
    if (next !== title) void rename(id, next);
  };
  return (
    <>
      <Button
        data-ui="music-rename"
        intent="gray-subtle"
        className="rounded-full"
        leftIcon={<BiPencil className="text-xl" />}
        onClick={() => {
          setName(title);
          setAsking('name');
        }}
      >
        <Trans>Rename</Trans>
      </Button>
      <Button
        data-ui="music-delete"
        intent="gray-subtle"
        className="rounded-full"
        leftIcon={<BiTrash className="text-xl" />}
        onClick={() => setAsking('delete')}
      >
        <Trans>Delete</Trans>
      </Button>
      <Modal
        data-ui="dialog"
        data-name="rename-playlist"
        open={asking === 'name'}
        onOpenChange={(open) => !open && setAsking(null)}
        title={t`Rename playlist`}
        contentClass="max-w-md"
      >
        <div className="flex gap-2">
          <TextInput
            autoFocus
            value={name}
            onValueChange={setName}
            placeholder={t`Name`}
            onKeyDown={(e) => e.key === 'Enter' && done()}
          />
          <Button
            intent="white"
            className="flex-none rounded-full"
            disabled={!name.trim()}
            onClick={done}
          >
            <Trans>Save</Trans>
          </Button>
        </div>
      </Modal>
      <Modal
        data-ui="dialog"
        data-name="delete-playlist"
        open={asking === 'delete'}
        onOpenChange={(open) => !open && setAsking(null)}
        title={t`Delete “${title}”?`}
        description={t`It goes from this YouTube account for good. Its songs stay on YouTube Music.`}
        contentClass="max-w-md"
      >
        <div className="flex gap-2">
          <Button
            autoFocus
            intent="gray-subtle"
            className="rounded-full"
            onClick={() => setAsking(null)}
          >
            <Trans>Keep it</Trans>
          </Button>
          <Button
            intent="alert-subtle"
            className="rounded-full"
            onClick={() => {
              setAsking(null);
              void erase(id).then(
                (ok) => ok && goBackInApp(to.music('library'))
              );
            }}
          >
            <Trans>Delete</Trans>
          </Button>
        </div>
      </Modal>
    </>
  );
}
