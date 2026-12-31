import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import {
  BiAlbum,
  BiBroadcast,
  BiChevronDown,
  BiChevronUp,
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
import { MenuOption } from '@/components/menu-option';
import { navigate, to } from '@/lib/paths';
import { createLive, useLive } from '@/lib/live-value';
import {
  useLiked,
  useLikedIds,
  useMusicLibrary,
  useIsOwn,
  useOwnPlaylists,
} from './library';
import type { MusicItem } from './parse';
import {
  dropSong,
  lineUp,
  playSongs,
  shiftSong,
  useIsPlaying,
  useQueue,
} from './queue';

interface Asked {
  song: MusicItem;
  /** The playlist it was listed in. */
  playlist?: string;
  /** The rest of that playlist, in order. */
  among?: MusicItem[];
  /** Listed among what comes next. */
  queued?: boolean;
  /** Picking a playlist for it. */
  adding?: boolean;
}

const asked = createLive<Asked | null>(null);
export const openSongMenu = (what: Asked) => asked.set(what);
export const useSongMenuOpen = () => !!useLive(asked);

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

function Options({ song, playlist, among = [], queued }: Asked) {
  const library = useMusicLibrary();
  const liked = useLiked()(song);
  const likedIds = useLikedIds();
  const playing = useIsPlaying()(song);
  const { by, album } = song;
  const queue = useQueue();
  const ahead = queued && queue ? queue.songs.slice(queue.at + 1) : [];
  const turn = ahead.findIndex((other) => other.id === song.id);
  // Only one's own playlists say where in them a song is, to move it by.
  const place = among.findIndex((other) => other.id === song.id);
  const own = useIsOwn(playlist ?? '', song.id);
  const above = among[place - 1];
  const below = place < 0 ? undefined : among[place + 1];
  const act = (run: () => void) => () => {
    asked.set(null);
    run();
  };
  return (
    <div className="-mx-2">
      {!playing && (
        <MenuOption
          icon={<BiRightIndent />}
          onPress={act(() => lineUp(song, 'next'))}
        >
          <Trans>Play next</Trans>
        </MenuOption>
      )}
      {!playing && !queued && (
        <MenuOption
          icon={<BiListPlus />}
          onPress={act(() => lineUp(song, 'last'))}
        >
          <Trans>Add to queue</Trans>
        </MenuOption>
      )}
      {library.signedIn && (
        <>
          <MenuOption
            icon={liked ? <BiSolidHeart /> : <BiHeart />}
            onPress={act(() => void library.like(song, !liked, likedIds))}
          >
            {liked ? t`Remove from liked songs` : t`Like`}
          </MenuOption>
          <MenuOption
            icon={<BiSolidPlaylist />}
            onPress={() => asked.set({ song, adding: true })}
          >
            <Trans>Add to playlist</Trans>
          </MenuOption>
        </>
      )}
      <MenuOption icon={<BiBroadcast />} onPress={act(() => playSongs([song]))}>
        <Trans>Start radio</Trans>
      </MenuOption>
      {by && (
        <MenuOption
          icon={<BiUser />}
          onPress={act(() => navigate(to.music(undefined, { list: by.id })))}
        >
          <Trans>Go to artist</Trans>
        </MenuOption>
      )}
      {album && (
        <MenuOption
          icon={<BiAlbum />}
          onPress={act(() => navigate(to.music(undefined, { list: album.id })))}
        >
          <Trans>Go to album</Trans>
        </MenuOption>
      )}
      {turn > 0 && (
        // Stays open, to be pressed again.
        <MenuOption
          icon={<BiChevronUp />}
          onPress={() => shiftSong(song.id, -1)}
        >
          <Trans>Move up</Trans>
        </MenuOption>
      )}
      {turn >= 0 && turn < ahead.length - 1 && (
        <MenuOption
          icon={<BiChevronDown />}
          onPress={() => shiftSong(song.id, 1)}
        >
          <Trans>Move down</Trans>
        </MenuOption>
      )}
      {playlist && own && song.set && above?.set && (
        <MenuOption
          icon={<BiChevronUp />}
          onPress={act(() => void library.move(playlist, song, above))}
        >
          <Trans>Move up</Trans>
        </MenuOption>
      )}
      {playlist && own && song.set && below?.set && (
        <MenuOption
          icon={<BiChevronDown />}
          onPress={act(() => void library.move(playlist, below, song))}
        >
          <Trans>Move down</Trans>
        </MenuOption>
      )}
      {queued && !playing && (
        <MenuOption
          icon={<BiListMinus />}
          onPress={act(() => dropSong(song.id))}
        >
          <Trans>Remove from queue</Trans>
        </MenuOption>
      )}
      {playlist && library.signedIn && (
        <MenuOption
          icon={<BiListMinus />}
          onPress={act(() => void library.remove(playlist, song))}
        >
          <Trans>Remove from this playlist</Trans>
        </MenuOption>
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
          <MenuOption
            key={playlist.id}
            icon={<BiSolidPlaylist />}
            onPress={() => {
              asked.set(null);
              void library.add(playlist, song);
            }}
          >
            {playlist.title}
          </MenuOption>
        ))}
      </div>
    </div>
  );
}
