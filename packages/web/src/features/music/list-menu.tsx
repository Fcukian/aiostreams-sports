import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import {
  BiBookmark,
  BiListPlus,
  BiPlay,
  BiRightIndent,
  BiShuffle,
  BiSolidBookmark,
  BiUser,
} from 'react-icons/bi';
import { Modal } from '@aiostreams/ui/modal';
import { MenuOption } from '@/components/menu-option';
import { askMusic } from '@/features/youtube/account';
import { useAskTube } from '@/features/youtube/lists';
import { createLive, useLive } from '@/lib/live-value';
import { navigate, to } from '@/lib/paths';
import { toast } from '@/lib/toast';
import { useMusicLibrary, useSaved } from './library';
import { MIX, RADIO } from './lists';
import { musicFrom, parseMusic, type MusicItem, type MusicList } from './parse';
import { lineUpAll, playSongs } from './queue';
import { albumOf, isToFind, playlistOf, radioOf } from './songs';

const asked = createLive<MusicItem | null>(null);
/** What can be done with an album or playlist without opening it. */
export const openListMenu = (item: MusicItem) => asked.set(item);

export function ListMenu() {
  const now = useLive(asked);
  // Kept while it closes, so it doesn't empty as it goes.
  const last = React.useRef(now);
  if (now) last.current = now;
  const shown = last.current;
  return (
    <Modal
      data-ui="dialog"
      data-name="music-list"
      open={!!now}
      onOpenChange={(open) => !open && asked.set(null)}
      title={shown?.title ?? ''}
      description={shown?.lines.join(' · ')}
      contentClass="max-w-md"
    >
      {shown && <Options item={shown} />}
    </Modal>
  );
}

/** Everything on it, as its own page would have it. */
function useOpened() {
  const askTube = useAskTube();
  return async (item: MusicItem): Promise<MusicList & { id: string }> => {
    const id = isToFind(item) ? await albumOf(item) : item.id;
    if (!id) throw new Error('Not on YouTube Music');
    if (id.startsWith(MIX))
      return {
        id,
        rows: [
          {
            items: await radioOf({
              ...item,
              kind: 'song',
              id: id.slice(MIX.length),
            }),
          },
        ],
      };
    if (id.startsWith(RADIO))
      return {
        id,
        rows: [{ items: await playlistOf(id.slice(RADIO.length)) }],
      };
    const found = await askMusic('browse', { browseId: id })
      .then(parseMusic)
      .catch(() => undefined);
    // One of the profile's own, which only it can read.
    return {
      id,
      ...(found?.rows.length
        ? found
        : musicFrom(await askTube('browse', { browseId: id }))),
    };
  };
}

function Options({ item }: { item: MusicItem }) {
  const opened = useOpened();
  const { signedIn, save } = useMusicLibrary();
  const on = useSaved(item.id);
  const made = item.id.startsWith(MIX) || item.id.startsWith(RADIO);
  const withIt =
    (run: (list: MusicList & { id: string }, songs: MusicItem[]) => void) =>
    () => {
      asked.set(null);
      opened(item)
        .then((list) => {
          const songs = list.rows
            .flatMap((row) => row.items)
            .filter((song) => song.kind === 'song');
          if (songs.length) run(list, songs);
          else toast.error(t`There is nothing on it to play.`);
        })
        .catch((error) => {
          console.warn('youtube music list', error);
          toast.error(t`YouTube Music didn't answer.`);
        });
    };
  const { by } = item;
  return (
    <div className="-mx-2">
      <MenuOption
        icon={<BiPlay />}
        onPress={withIt((_, songs) => void playSongs(songs))}
      >
        <Trans>Play</Trans>
      </MenuOption>
      <MenuOption
        icon={<BiShuffle />}
        onPress={withIt((_, songs) => void playSongs(songs, 'shuffle'))}
      >
        <Trans>Shuffle</Trans>
      </MenuOption>
      <MenuOption
        icon={<BiRightIndent />}
        onPress={withIt((_, songs) => {
          lineUpAll(songs, 'next');
          toast.success(t`Plays next`);
        })}
      >
        <Trans>Play next</Trans>
      </MenuOption>
      <MenuOption
        icon={<BiListPlus />}
        onPress={withIt((_, songs) => {
          lineUpAll(songs, 'last');
          toast.success(t`Added to the queue`);
        })}
      >
        <Trans>Add to queue</Trans>
      </MenuOption>
      {signedIn && !made && (
        <MenuOption
          icon={on ? <BiSolidBookmark /> : <BiBookmark />}
          onPress={withIt((list) => {
            const its = list.id.startsWith('VL') ? list.id : list.songsList;
            if (its) void save(list.id, its, !on);
            else toast.error(t`YouTube Music didn't save that.`);
          })}
        >
          {on ? t`Remove from library` : t`Save to library`}
        </MenuOption>
      )}
      {by && (
        <MenuOption
          icon={<BiUser />}
          onPress={() => {
            asked.set(null);
            navigate(to.music(undefined, { list: by.id }));
          }}
        >
          <Trans>Go to artist</Trans>
        </MenuOption>
      )}
    </div>
  );
}
