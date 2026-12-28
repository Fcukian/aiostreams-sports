import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { Drawer } from '@aiostreams/ui/drawer';
import { cn } from '@aiostreams/ui/core/styling';
import { airTime, clock } from '@/lib/format';
import {
  airedShare,
  airingAt,
  caughtUp,
  endOf,
  lastGroup,
  rememberChannel,
  rememberGroup,
  setLineup,
  useChannelGroups,
  useChannelPages,
  startOf,
  useChannelByNumber,
  useLineup,
  useNow,
  useSchedules,
  recentChannels,
} from '@/features/live-tv/live-tv';
import { focusOn } from '@/lib/input';
import { party } from '@/lib/party/party';
import { posterUrl } from '@/lib/artwork/urls';
import { useSession } from '@/lib/jellyfin/session';
import { lastVersions } from '@/lib/playback/sources';
import { zapTo } from '@/lib/playback/session';
import type { PlayerController } from '@/lib/playback/controller';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { LuChevronDown, LuHistory, LuSearch } from 'react-icons/lu';
import { ChannelLogo } from '@/features/live-tv/channel-logo';
import { ChannelMarks } from '@/features/live-tv/channel-marks';
import { NamedButton } from './buttons';
import { findable, useFindAndStream } from '@/features/live-tv/find-and-stream';
import { GroupPanel } from '@/features/live-tv/group-panel';
import { tvLayout } from '@/lib/device';
import {
  BATCH,
  ChannelList,
  useRowSchedules,
} from '@/features/live-tv/channel-list';

/** The channel zapped away from, which the sheet offers to go back to. */
let previousChannel: string | null = null;

function zap(from: string, to: string) {
  previousChannel = from;
  rememberChannel(to);
  zapTo({ itemId: to, sourceId: lastVersions.get(to)?.id ?? '', startMs: 0 });
}

export interface Zap {
  /** Missing where the channel isn't in the list the live page showed. */
  step?: (sign: number) => void;
  /** False when no channel has that number. */
  toNumber(number: string): Promise<boolean>;
  lineup: BaseItemDto[];
  play(channel: BaseItemDto): void;
  previous?: () => void;
}

/** The channels around the playing one, from the live page's list. */
export function useZap(itemId: string, enabled: boolean): Zap | undefined {
  const lineup = useLineup();
  const byNumber = useChannelByNumber();
  const { user } = useSession();
  if (!enabled) return undefined;
  // A party plays one title for everyone.
  const solo = party.state()?.status !== 'live';
  const at = lineup.findIndex((c) => c.Id === itemId);
  // The guide's picks count as well as the player's own.
  const before = [previousChannel, ...recentChannels(user.Id!)].find(
    (id) => id && id !== itemId
  );
  const play = (channel: BaseItemDto) => {
    if (solo && channel.Id !== itemId) zap(itemId, channel.Id!);
  };
  return {
    step:
      solo && at >= 0 && lineup.length > 1
        ? (sign) => play(lineup[(at + sign + lineup.length) % lineup.length])
        : undefined,
    // The list is the live page's group; numbers run through the whole lineup.
    toNumber: async (number) => {
      const found =
        lineup.find((c) => c.ChannelNumber === number) ??
        (await byNumber(number));
      if (found) play(found);
      return !!found;
    },
    lineup,
    play,
    previous: solo && before ? () => zap(itemId, before) : undefined,
  };
}

export interface LiveChannel extends Zap {
  programme?: BaseItemDto;
  next?: BaseItemDto;
  /** Plays a programme from its start, where its channel keeps it. */
  fromStart(programme: BaseItemDto): void;
}

/** What is on the playing channel, and the channels to zap to. */
export function useLiveChannel(
  item: BaseItemDto,
  enabled: boolean
): LiveChannel | undefined {
  // Only a channel's programme moves on.
  const now = useNow(30_000, enabled);
  const schedules = useSchedules([[item.Id!]], { enabled });
  const zapping = useZap(item.Id!, enabled);
  if (!zapping) return undefined;
  const programmes = schedules.get(item.Id!) ?? [];
  return {
    ...zapping,
    fromStart: (programme) =>
      zapTo({ itemId: programme.Id!, sourceId: '', startMs: 0 }),
    programme:
      airingAt(programmes, now) ??
      (item.CurrentProgram && airingAt([item.CurrentProgram], now)),
    next: programmes.find((p) => startOf(p) > now),
  };
}

/** How far a pause left a live source behind its edge, by the clock. */
export function useBehindLive(player: PlayerController) {
  const { paused, reconnecting } = player.state;
  const [behindMs, setBehindMs] = React.useState(0);
  const [pausedAt, setPausedAt] = React.useState<number | null>(null);
  /** Pauses before the source last joined its edge don't count. */
  const joinedAt = React.useRef(0);
  React.useEffect(() => {
    if (!paused) return;
    const at = Date.now();
    setPausedAt(at);
    return () => {
      setPausedAt(null);
      const from = Math.max(at, joinedAt.current);
      setBehindMs((ms) => ms + Math.max(0, Date.now() - from));
    };
  }, [paused]);
  const join = React.useCallback(() => {
    joinedAt.current = Date.now();
    setBehindMs(0);
  }, []);
  React.useEffect(() => {
    if (reconnecting) join();
  }, [reconnecting, join]);
  const now = useNow(1000, pausedAt !== null);
  const goLive = () => {
    join();
    player.goLive?.();
  };
  return {
    behindMs: behindMs + (pausedAt === null ? 0 : Math.max(0, now - pausedAt)),
    goLive,
  };
}

/** How far one press goes back or on. */
export const REWIND_MS = 30_000;
/** Presses this close together go back in one go. */
const TOGETHER_MS = 650;
/** Any nearer to now, and going on is going live. */
const LIVE_EDGE_MS = 45_000;

/** The programme opened by going back, whose controls stay up to go on with. */
let rewound: string | null = null;

/** Whether going back opened it; true only once. */
export function takeRewound(itemId: string): boolean {
  const was = rewound === itemId;
  if (was) rewound = null;
  return was;
}

export interface Rewind {
  back?: () => void;
  /** Missing where it is live already. */
  forward?: () => void;
  goLive?: () => void;
}

/**
 * Going back on a channel that keeps its programmes: the one on now opens from
 * its archive, that much before now, and going on far enough is live again.
 */
export function useRewind({
  item,
  channel,
  behindMs,
  positionMs,
  seekBy,
  moved,
}: {
  item: BaseItemDto;
  /** On live channels only. */
  channel: LiveChannel | undefined;
  behindMs: number;
  positionMs(): number;
  seekBy(deltaMs: number): void;
  /** Tells of a press that hasn't gone back yet. */
  moved(deltaMs: number): void;
}): Rewind | undefined {
  const pending = React.useRef({ presses: 0, timer: 0 });
  React.useEffect(() => () => clearTimeout(pending.current.timer), [item.Id]);
  if (channel) {
    const { programme } = channel;
    if (!programme || !caughtUp(programme)) return undefined;
    return {
      back: () => {
        const p = pending.current;
        clearTimeout(p.timer);
        p.presses++;
        moved(-REWIND_MS);
        p.timer = window.setTimeout(() => {
          const back = p.presses * REWIND_MS + behindMs;
          p.presses = 0;
          rewound = programme.Id!;
          zapTo({
            itemId: programme.Id!,
            sourceId: '',
            startMs: Math.max(0, Date.now() - startOf(programme) - back),
          });
        }, TOGETHER_MS);
      },
    };
  }
  if (item.Type !== 'Program') return undefined;
  const id = item.ChannelId;
  const goLive =
    id && Date.now() < endOf(item)
      ? () =>
          zapTo({
            itemId: id,
            sourceId: lastVersions.get(id)?.id ?? '',
            startMs: 0,
          })
      : undefined;
  return {
    back: () => seekBy(-REWIND_MS),
    forward: () =>
      goLive &&
      startOf(item) + positionMs() + REWIND_MS > Date.now() - LIVE_EDGE_MS
        ? goLive()
        : seekBy(REWIND_MS),
    goLive,
  };
}

/** What the programme on now can be watched as instead, among the controls. */
export function LiveActions({ channel }: { channel: LiveChannel }) {
  const { programme } = channel;
  const find = useFindAndStream();
  return (
    <>
      {caughtUp(programme) && (
        <NamedButton
          name="from-start"
          label={t`From the start`}
          onClick={() => channel.fromStart(programme!)}
        >
          <LuHistory />
        </NamedButton>
      )}
      {findable(programme) && (
        <NamedButton
          name="find-and-stream"
          label={t`Find and stream`}
          onClick={() => void find(programme!)}
        >
          <LuSearch />
        </NamedButton>
      )}
    </>
  );
}

/** A TV's title for a channel, over its bar and beside its logo. */
export function LiveTitle({
  item,
  channel,
  end,
}: {
  item: BaseItemDto;
  channel: LiveChannel;
  end?: React.ReactNode;
}) {
  const { client } = useSession();
  const logo = posterUrl(client, item, { maxWidth: 240 });
  return (
    <div data-ui="player-live-title" className="flex items-end gap-5 pb-4">
      {logo && (
        <span className="flex h-[4.75rem] w-28 flex-none items-center justify-center overflow-hidden rounded-xl bg-white/10 p-1.5">
          <ChannelLogo src={logo} />
        </span>
      )}
      <div className="min-w-0 flex-1 self-center">
        <p
          data-name="channel"
          className="flex min-w-0 items-center gap-2.5 text-base font-semibold text-gray-300"
        >
          <span className="truncate">{item.Name}</span>
          <ChannelMarks channel={item} className="ms-0 flex-none" />
        </p>
        <p
          data-name="programme"
          className="truncate text-3xl font-bold leading-tight"
        >
          {channel.programme?.Name ?? item.Name}
        </p>
      </div>
      {end}
    </div>
  );
}

/** In place of the seek bar: the programme on now, and how far it has aired. */
export function LiveBar({
  channel,
  behindMs,
  onGoLive,
}: {
  channel: LiveChannel;
  behindMs: number;
  onGoLive(): void;
}) {
  const now = useNow();
  const { programme } = channel;
  const behind = behindMs >= 1000;
  const from = programme?.StartDate ? airTime(programme.StartDate) : null;
  const to = programme?.EndDate ? airTime(programme.EndDate) : null;
  return (
    <div
      data-ui="player-live"
      className="flex items-center gap-3 px-0.5 pb-3 text-xs tabular-nums sm:text-[length:var(--time)]"
    >
      <button
        type="button"
        data-ui="live-pill"
        data-behind={behind || undefined}
        disabled={!behind}
        aria-label={behind ? t`Go live` : undefined}
        title={behind ? t`Go live` : undefined}
        onClick={onGoLive}
        className={cn(
          'flex flex-none items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-bold uppercase tracking-wide disabled:opacity-100',
          behind ? 'bg-white/20 hover:bg-white/30' : 'bg-[#c4212a]'
        )}
      >
        <span
          className={cn(
            'size-1.5 rounded-full',
            behind ? 'bg-white/60' : 'bg-white'
          )}
        />
        {behind ? <Trans>Go live</Trans> : <Trans>Live</Trans>}
      </button>
      {behind && (
        <span data-name="behind" className="text-gray-300">
          -{clock(behindMs)}
        </span>
      )}
      <span className="flex-none">{from}</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/25">
        <div
          className="h-full bg-white"
          style={{
            width: `${programme ? airedShare(programme, now) * 100 : 100}%`,
          }}
        />
      </div>
      <span className="flex-none">{to}</span>
    </div>
  );
}

/** The live page's channels, to zap to from the player. */
export function ChannelsSheet({
  item,
  channel,
  open,
  onClose,
}: {
  item: BaseItemDto;
  channel: LiveChannel;
  open: boolean;
  onClose(): void;
}) {
  const { groups } = useChannelGroups();
  // The lineup the player zaps through, until another group is picked here.
  const [group, setGroup] = React.useState<string | null>(null);
  const [choosing, setChoosing] = React.useState(false);
  const shownGroup = group ?? lastGroup();
  const groupName =
    groups.find((g) => g.id === shownGroup)?.name ?? t`All channels`;
  // On opening, so what it shows stays as it slides away.
  React.useEffect(() => {
    if (open) setChoosing(false);
  }, [open]);
  // Alone over the video, and read from across the room.
  const big = tvLayout();
  const pages = useChannelPages(group ?? '', { enabled: open && !!group });
  const picked = React.useMemo(
    () => pages.data?.pages.flatMap((p) => p.Items ?? []) ?? [],
    [pages.data]
  );
  const lineup = group ? picked : channel.lineup;
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = pages;
  const now = useNow();
  const { schedules, onRange, range } = useRowSchedules(lineup);
  React.useEffect(() => {
    if (
      group &&
      hasNextPage &&
      !isFetchingNextPage &&
      range.last >= picked.length - BATCH
    )
      void fetchNextPage();
  }, [
    group,
    range.last,
    picked.length,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  ]);
  const playingAt = Math.max(
    0,
    lineup.findIndex((c) => c.Id === item.Id)
  );
  const placed = React.useMemo(() => ({ row: playingAt }), [playingAt]);
  return (
    <Drawer
      data-ui="dialog"
      data-name="channels"
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t`Channels`}
      headerClass="sr-only"
      side={tvLayout() ? 'left' : 'right'}
      size="md"
      contentClass={cn(
        'flex flex-col gap-0 overflow-hidden p-0',
        big && 'sm:max-w-lg'
      )}
      closeClass="end-2 top-[calc(0.75rem+env(safe-area-inset-top))]"
      onOpenAutoFocus={(e) => {
        // The keys start on the playing channel rather than the buttons above.
        const list = (
          e.currentTarget as HTMLElement
        ).querySelector<HTMLElement>('[data-ui=channel-list]');
        if (!list) return;
        e.preventDefault();
        focusOn(list);
      }}
    >
      <div className="flex items-center gap-3 px-4 pb-3 pe-12 pt-[calc(0.75rem+env(safe-area-inset-top))]">
        {groups.length > 1 ? (
          <button
            type="button"
            data-ui="sheet-group"
            aria-expanded={choosing}
            className={cn(
              'flex min-w-0 items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 font-semibold hover:bg-white/20',
              big ? 'px-4 py-1.5 text-base' : 'text-sm'
            )}
            onClick={() => setChoosing(!choosing)}
          >
            <span className="truncate">{groupName}</span>
            <LuChevronDown className="size-4 flex-none" aria-hidden />
          </button>
        ) : (
          <p className="text-xs font-semibold uppercase tracking-wider text-[--muted]">
            <Trans>Channels</Trans>
          </p>
        )}
        {channel.previous && (
          <button
            type="button"
            data-ui="previous-channel"
            className={cn(
              'ms-auto rounded-full bg-white/10 px-3 py-1 font-semibold hover:bg-white/20',
              big ? 'px-4 py-1.5 text-sm' : 'text-xs'
            )}
            onClick={() => {
              onClose();
              channel.previous?.();
            }}
          >
            <Trans>Previous channel</Trans>
          </button>
        )}
      </div>
      {choosing && (
        <GroupPanel
          className="mx-2 mb-2 min-h-0 flex-1"
          groups={groups}
          value={shownGroup}
          big={big}
          onPick={(id) => {
            setGroup(id);
            setChoosing(false);
          }}
          onClose={() => setChoosing(false)}
        />
      )}
      {!choosing && (
        <ChannelList
          key={shownGroup}
          autoFocus={!!group}
          className="min-h-0 flex-1 px-2 pb-[env(safe-area-inset-bottom)]"
          channels={lineup}
          total={lineup.length}
          schedules={schedules}
          now={now}
          placed={placed}
          playingId={item.Id}
          big={big}
          onPlay={(next) => {
            onClose();
            // Up and Down go through the group it was picked from.
            if (group) {
              setLineup(lineup);
              rememberGroup(group);
            }
            channel.play(next);
          }}
          onRange={onRange}
          onLeft={groups.length > 1 ? () => setChoosing(true) : undefined}
        />
      )}
    </Drawer>
  );
}
