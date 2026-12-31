import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import {
  BiBlock,
  BiCheck,
  BiChevronDown,
  BiChevronUp,
  BiHide,
  BiListMinus,
  BiListPlus,
  BiPlus,
  BiReset,
  BiRightIndent,
  BiSolidLike,
  BiSolidPlaylist,
  BiTime,
  BiTrash,
  BiUser,
} from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { LoadingSpinner } from '@aiostreams/ui/loading-spinner';
import { Modal } from '@aiostreams/ui/modal';
import { TextInput } from '@aiostreams/ui/text-input';
import { MenuOption } from '@/components/menu-option';
import { useSession } from '@/lib/jellyfin/session';
import { createLive, useLive } from '@/lib/live-value';
import { toast } from '@/lib/toast';
import { askTube } from './account';
import { hideChannel, hideVideo } from './hidden';
import { forgetLeft, resumeAt, useWatched } from './history';
import {
  useOwnTubePlaylists,
  useRating,
  useTubeLibrary,
  WATCH_LATER,
} from './library';
import { parseWatch, type TubeItem, type TubeWatch } from './parse';
import { lineUp, unqueue, useQueued } from './run';
import { openAfresh, openChannel } from './up-next';

interface Asked {
  item: TubeItem;
  /** The playlist it was listed in, which it can be taken off. */
  playlist?: string;
  /** All of that playlist, in order. */
  among?: TubeItem[];
  /** Listed in the account's history, which it can be taken off. */
  history?: boolean;
  /** It plays now, so it can't be queued. */
  playing?: boolean;
  part?: 'playlists' | 'about';
  watch?: TubeWatch;
  about?: string;
}

const asked = createLive<Asked | null>(null);
export const openTubeMenu = (what: Asked) => asked.set(what);

/** What can be done with a video; one for the whole app, over whatever page is open. */
export function TubeMenu() {
  const now = useLive(asked);
  // Kept while it closes, so it doesn't empty as it goes.
  const last = React.useRef(now);
  if (now) last.current = now;
  const shown = last.current;
  const { item, part, about } = shown ?? {};
  return (
    <Modal
      data-ui="dialog"
      data-name="tube"
      open={!!now}
      onOpenChange={(open) => !open && asked.set(null)}
      title={part === 'playlists' ? t`Save to playlist` : (item?.title ?? '')}
      description={
        part === 'playlists' ? item?.title : (about ?? item?.lines.join(' · '))
      }
      contentClass={part === 'about' ? 'max-w-3xl' : 'max-w-md'}
    >
      {shown &&
        (part === 'playlists' ? (
          <Playlists item={shown.item} />
        ) : part === 'about' ? (
          <About {...shown} />
        ) : (
          <Options {...shown} />
        ))}
    </Modal>
  );
}

function Options({ item, playlist, among = [], history, playing }: Asked) {
  const { client, user } = useSession();
  const userId = user.Id!;
  const library = useTubeLibrary();
  const queued = useQueued().some((other) => other.id === item.id);
  const left = resumeAt(useWatched(userId)[item.id], item);
  const act = (run: () => void) => () => {
    asked.set(null);
    run();
  };
  const goToChannel = async () => {
    if (item.by) return openChannel(item.by, item.lines[0]);
    const { channel } = parseWatch(
      await askTube(client, userId, 'next', { videoId: item.id })
    );
    if (channel) openChannel(channel.id, channel.name);
    else toast.error(t`YouTube didn't say whose it is.`);
  };
  const video = item.kind === 'video';
  const place = among.findIndex((other) => other.id === item.id);
  const above = among[place - 1];
  const below = place < 0 ? undefined : among[place + 1];
  // YouTube is told where its menu lets it be; here they go either way.
  const tell = (about: RegExp) => {
    const tokens = (item.says ?? [])
      .filter(({ text }) => about.test(text))
      .map(({ token }) => token);
    if (tokens.length)
      void library
        .say(tokens)
        .catch((error) => console.warn('youtube feedback', error));
  };
  const later = playlist === `VL${WATCH_LATER}`;
  return (
    <div className="-mx-2">
      {video && !playing && left > 0 && (
        <MenuOption
          icon={<BiReset />}
          onPress={act(() => openAfresh(userId, item))}
        >
          <Trans>Play from the beginning</Trans>
        </MenuOption>
      )}
      {video && !playing && !queued && (
        <>
          <MenuOption
            icon={<BiRightIndent />}
            onPress={act(() => {
              lineUp(item, 'next');
              toast.success(t`Plays next`);
            })}
          >
            <Trans>Play next</Trans>
          </MenuOption>
          <MenuOption
            icon={<BiListPlus />}
            onPress={act(() => {
              lineUp(item, 'last');
              toast.success(t`Added to the queue`);
            })}
          >
            <Trans>Add to queue</Trans>
          </MenuOption>
        </>
      )}
      {queued && (
        <MenuOption
          icon={<BiListMinus />}
          onPress={act(() => unqueue(item.id))}
        >
          <Trans>Remove from queue</Trans>
        </MenuOption>
      )}
      {video && library.signedIn && (
        <>
          {!later && (
            <MenuOption
              icon={<BiTime />}
              onPress={act(
                () => void library.save(WATCH_LATER, t`Watch later`, item.id)
              )}
            >
              <Trans>Save to Watch later</Trans>
            </MenuOption>
          )}
          <MenuOption
            icon={<BiSolidPlaylist />}
            onPress={() => asked.set({ item, part: 'playlists' })}
          >
            <Trans>Save to playlist</Trans>
          </MenuOption>
          <LikeOption item={item} />
        </>
      )}
      {video && (
        <MenuOption
          icon={<BiUser />}
          onPress={act(
            () =>
              void goToChannel().catch((error) => {
                console.warn('youtube channel', error);
                toast.error(t`YouTube didn't answer.`);
              })
          )}
        >
          <Trans>Go to channel</Trans>
        </MenuOption>
      )}
      {video && playlist && library.signedIn && item.set && above?.set && (
        <MenuOption
          icon={<BiChevronUp />}
          onPress={act(() => void library.move(playlist, item, above))}
        >
          <Trans>Move up</Trans>
        </MenuOption>
      )}
      {video && playlist && library.signedIn && item.set && below?.set && (
        <MenuOption
          icon={<BiChevronDown />}
          onPress={act(() => void library.move(playlist, below, item))}
        >
          <Trans>Move down</Trans>
        </MenuOption>
      )}
      {video && history && !!item.says?.length && (
        <MenuOption
          icon={<BiTrash />}
          onPress={act(() => {
            forgetLeft(userId, item.id);
            void library.unwatch(item.says!.map(({ token }) => token));
          })}
        >
          <Trans>Remove from history</Trans>
        </MenuOption>
      )}
      {video && !history && !playlist && !playing && (
        <>
          <MenuOption
            icon={<BiHide />}
            onPress={act(() => {
              hideVideo(userId, item.id);
              tell(/interested/i);
              toast.success(t`You won't see that one again.`);
            })}
          >
            <Trans>Not interested</Trans>
          </MenuOption>
          {item.by && (
            <MenuOption
              icon={<BiBlock />}
              onPress={act(() => {
                hideChannel(userId, item.by!, item.lines[0] ?? '');
                tell(/recommend/i);
                toast.success(t`That channel won't be recommended here.`);
              })}
            >
              <Trans>Don't recommend this channel</Trans>
            </MenuOption>
          )}
        </>
      )}
      {video && playlist && library.signedIn && (
        <MenuOption
          icon={<BiListMinus />}
          onPress={act(() => void library.remove(playlist, item.id))}
        >
          {later ? t`Remove from Watch later` : t`Remove from this playlist`}
        </MenuOption>
      )}
    </div>
  );
}

function LikeOption({ item }: { item: TubeItem }) {
  const { rate } = useTubeLibrary();
  const rating = useRating(item.id);
  const liked = rating === 'like';
  return (
    <MenuOption
      icon={<BiSolidLike />}
      onPress={() => {
        asked.set(null);
        void rate(item.id, rating, liked ? 'none' : 'like');
      }}
    >
      {liked ? t`Remove like` : t`Like`}
    </MenuOption>
  );
}

function Playlists({ item }: { item: TubeItem }) {
  const library = useTubeLibrary();
  const own = useOwnTubePlaylists(item.id);
  const [name, setName] = React.useState('');
  const create = () => {
    const title = name.trim();
    if (!title) return;
    asked.set(null);
    void library.create(title, item.id);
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
      {own.isLoading ? (
        <LoadingSpinner />
      ) : own.isError ? (
        <p className="text-sm text-[--muted]">
          <Trans>YouTube didn't answer.</Trans>
        </p>
      ) : (
        <div className="-mx-2">
          {own.data?.map(({ id, title, has }) => (
            <MenuOption
              key={id}
              icon={has ? <BiCheck /> : <BiSolidPlaylist />}
              onPress={() => {
                asked.set(null);
                if (has) void library.remove(id, item.id);
                else void library.save(id, title, item.id);
              }}
            >
              {title}
            </MenuOption>
          ))}
        </div>
      )}
    </div>
  );
}

/** Its description, and whose it is. */
function About({ watch }: Asked) {
  const { channel, description } = watch ?? {};
  return (
    <div className="space-y-4">
      {channel && (
        <Button
          intent="gray-subtle"
          className="rounded-full"
          leftIcon={<BiUser />}
          onClick={() => {
            asked.set(null);
            openChannel(channel.id, channel.name);
          }}
        >
          <Trans>Go to channel</Trans>
        </Button>
      )}
      <div
        // One stop for a remote, which scrolls it with up and down.
        tabIndex={0}
        data-ui="tube-description"
        data-nav-self-scroll
        className="max-h-[55vh] overflow-y-auto whitespace-pre-line break-words rounded-lg text-sm text-gray-200 [scrollbar-width:thin]"
        onKeyDown={(e) => {
          const el = e.currentTarget;
          const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
          const room = el.scrollHeight - el.clientHeight - el.scrollTop;
          if (!by || (by < 0 ? el.scrollTop < 1 : room < 1)) return;
          el.scrollBy({ top: by * 120, behavior: 'smooth' });
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {description ?? t`This video has no description.`}
      </div>
    </div>
  );
}
