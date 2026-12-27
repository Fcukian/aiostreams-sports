import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import {
  BiAlbum,
  BiBroadcast,
  BiHeart,
  BiListMinus,
  BiListPlus,
  BiPlus,
  BiRightIndent,
  BiSolidHeart,
  BiSolidPlaylist,
  BiUser,
} from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { Modal } from '@aiostreams/ui/modal';
import { TextInput } from '@aiostreams/ui/text-input';
import { navigate, to } from '@/lib/paths';
import { createLive, useLive } from '@/lib/live-value';
import {
  useLiked,
  useLikedIds,
  useMusicLibrary,
  useOwnPlaylists,
} from './library';
import type { MusicItem } from './parse';
import { dropSong, lineUp, playSongs, useIsPlaying } from './queue';

interface Asked {
  song: MusicItem;
  /** The playlist it was listed in. */
  playlist?: string;
  /** Listed among what comes next. */
  queued?: boolean;
  /** Picking a playlist for it. */
  adding?: boolean;
}

const asked = createLive<Asked | null>(null);
export const openSongMenu = (what: Asked) => asked.set(what);
export const useSongMenuOpen = () => !!useLive(asked);

function Option({
  icon,
  onPress,
  children,
}: {
  icon: React.ReactNode;
  onPress(): void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      data-ui="song-option"
      onClick={onPress}
      className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-start transition-colors hover:bg-white/10 focus-visible:bg-white/10 [&_svg]:size-5 [&_svg]:flex-none"
    >
      {icon}
      <span className="min-w-0 truncate">{children}</span>
    </button>
  );
}

export function SongMenu() {
  const now = useLive(asked);
  // Kept while the menu closes, so it doesn't empty as it goes.
  const last = React.useRef(now);
  if (now) last.current = now;
  const shown = last.current;
  return (
    <Modal
      data-ui="dialog"
      data-name="song"
      open={!!now}
      onOpenChange={(open) => !open && asked.set(null)}
      title={shown?.adding ? t`Add to playlist` : (shown?.song.title ?? '')}
      description={
        shown?.adding ? shown.song.title : shown?.song.lines.join(' · ')
      }
      contentClass="max-w-md"
    >
      {shown &&
        (shown.adding ? (
          <Playlists song={shown.song} />
        ) : (
          <Options {...shown} />
        ))}
    </Modal>
  );
}

function Options({ song, playlist, queued }: Asked) {
  const library = useMusicLibrary();
  const liked = useLiked()(song);
  const likedIds = useLikedIds();
  const playing = useIsPlaying()(song);
  const { by, album } = song;
  const act = (run: () => void) => () => {
    asked.set(null);
    run();
  };
  return (
    <div className="-mx-2">
      {!playing && (
        <Option
          icon={<BiRightIndent />}
          onPress={act(() => lineUp(song, 'next'))}
        >
          <Trans>Play next</Trans>
        </Option>
      )}
      {!playing && !queued && (
        <Option icon={<BiListPlus />} onPress={act(() => lineUp(song, 'last'))}>
          <Trans>Add to queue</Trans>
        </Option>
      )}
      {library.signedIn && (
        <>
          <Option
            icon={liked ? <BiSolidHeart /> : <BiHeart />}
            onPress={act(() => void library.like(song, !liked, likedIds))}
          >
            {liked ? t`Remove from liked songs` : t`Like`}
          </Option>
          <Option
            icon={<BiSolidPlaylist />}
            onPress={() => asked.set({ song, adding: true })}
          >
            <Trans>Add to playlist</Trans>
          </Option>
        </>
      )}
      <Option icon={<BiBroadcast />} onPress={act(() => playSongs([song]))}>
        <Trans>Start radio</Trans>
      </Option>
      {by && (
        <Option
          icon={<BiUser />}
          onPress={act(() => navigate(to.music(undefined, { list: by.id })))}
        >
          <Trans>Go to artist</Trans>
        </Option>
      )}
      {album && (
        <Option
          icon={<BiAlbum />}
          onPress={act(() => navigate(to.music(undefined, { list: album.id })))}
        >
          <Trans>Go to album</Trans>
        </Option>
      )}
      {queued && !playing && (
        <Option icon={<BiListMinus />} onPress={act(() => dropSong(song.id))}>
          <Trans>Remove from queue</Trans>
        </Option>
      )}
      {playlist && library.signedIn && (
        <Option
          icon={<BiListMinus />}
          onPress={act(() => void library.remove(playlist, song))}
        >
          <Trans>Remove from this playlist</Trans>
        </Option>
      )}
    </div>
  );
}

function Playlists({ song }: { song: MusicItem }) {
  const library = useMusicLibrary();
  const { playlists } = useOwnPlaylists();
  const [name, setName] = React.useState('');
  const create = () => {
    const title = name.trim();
    if (!title) return;
    asked.set(null);
    void library.create(title, song);
  };
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <TextInput
          value={name}
          onValueChange={setName}
          placeholder={t`New playlist`}
          onKeyDown={(e) => e.key === 'Enter' && create()}
        />
        <Button
          intent="gray-subtle"
          className="flex-none rounded-full"
          leftIcon={<BiPlus />}
          disabled={!name.trim()}
          onClick={create}
        >
          <Trans>Make</Trans>
        </Button>
      </div>
      <div className="-mx-2">
        {playlists.map((playlist) => (
          <Option
            key={playlist.id}
            icon={<BiSolidPlaylist />}
            onPress={() => {
              asked.set(null);
              void library.add(playlist, song);
            }}
          >
            {playlist.title}
          </Option>
        ))}
      </div>
    </div>
  );
}
