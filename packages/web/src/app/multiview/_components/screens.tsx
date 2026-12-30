import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import {
  BiFootball,
  BiFullscreen,
  BiMinus,
  BiPlus,
  BiTv,
  BiVolumeFull,
  BiX,
} from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { LoadingSpinner } from '@aiostreams/ui/loading-spinner';
import { Modal } from '@aiostreams/ui/modal';
import { cn } from '@aiostreams/ui/core/styling';
import { usePlayerPage } from '@/app/player/page';
import { firstIn, focusOn, useAction } from '@/lib/input';
import { useSession } from '@/lib/jellyfin/session';
import { keptHere, useKept } from '@/lib/kept';
import { navigate, to } from '@/lib/paths';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { toast } from '@/lib/toast';
import { ChannelMarks } from '@/features/live-tv/channel-marks';
import { rememberChannel } from '@/features/live-tv/live-tv';
import {
  arrange,
  SIZES,
  USUAL_SIZE,
  type Rect,
} from '@/features/multiview/arrange';
import { useAppScreens, type Shown } from '@/features/multiview/app-screens';
import { shortTitle } from '@/features/multiview/names';
import { dayAt } from '@/features/sports/days';
import {
  useFollows,
  useGames,
  type SportsGame,
} from '@/features/sports/sports';
import { noteWatching } from '@/features/sports/watching';
import type { Pick } from '../page';

/** The highlight goes this long after the remote was last touched. */
const IDLE_MS = 4_000;
/** For a dialog to close, and put focus where it was. */
const SETTLED_MS = 300;

/** For each TV by itself, as how small is too small turns on the TV. */
const sizes = keptHere<number>('aiostreams-web-multiview-size');
const sizeOf = (userId: string) =>
  Math.min(sizes.get(userId) ?? USUAL_SIZE, SIZES.length - 1);

function useWindowSize() {
  const read = () => ({ width: window.innerWidth, height: window.innerHeight });
  const [size, setSize] = React.useState(read);
  React.useEffect(() => {
    const follow = () => setSize(read());
    window.addEventListener('resize', follow);
    return () => window.removeEventListener('resize', follow);
  }, []);
  return size;
}

/** The games as they stand now, their scores as late as the viewer has them. */
function useNewest(picks: Pick[]): SportsGame[] {
  const [from, until] = [dayAt(-1), dayAt(1)];
  const leagues = [...new Set(picks.map((p) => p.game.league))];
  const games = useGames(leagues, from, until).data?.games;
  return picks.map(({ game }) => games?.find((g) => g.id === game.id) ?? game);
}

const at = ({ x, y, width, height }: Rect): React.CSSProperties => ({
  left: x,
  top: y,
  width,
  height,
});

export function Screens({
  picks,
  covered,
  onChange,
  onPick,
  onLeave,
}: {
  picks: Pick[];
  /** The picker is over them, and they play on beneath it. */
  covered: boolean;
  onChange(picks: Pick[]): void;
  /** Opens the picker over them. */
  onPick(): void;
  onLeave(): void;
}) {
  usePlayerPage();
  const { user } = useSession();
  const userId = user.Id!;
  const size = useKept(sizes, userId, sizeOf);
  const { width, height } = useWindowSize();
  const { screens, scores, line } = arrange(
    picks.length,
    SIZES[size],
    width,
    height
  );
  const wanted = picks.map(({ game, channels, turn }) => ({
    id: game.id,
    channels,
    turn,
  }));
  const shown = useAppScreens(wanted, screens, {
    onClosed: onLeave,
    onStruggling: () =>
      toast(
        t`This TV is struggling to keep up. Closing a game or picking a lower quality channel may help.`
      ),
  });
  const games = useNewest(picks);
  const { follows } = useFollows();
  const [menu, setMenu] = React.useState(false);
  const [asking, setAsking] = React.useState<'channel' | 'close'>();
  const [idle, setIdle] = React.useState(false);
  const root = React.useRef<HTMLDivElement>(null);
  const quiet = !menu && !asking && !covered;

  // The highlight shows as the remote is used, and leaves the picture alone after.
  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), IDLE_MS);
    };
    wake();
    window.addEventListener('keydown', wake, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', wake, true);
    };
  }, []);

  const focusMain = () =>
    requestAnimationFrame(() => {
      const main = root.current?.querySelector<HTMLElement>(
        '[data-ui=multiview-screen]'
      );
      if (main) focusOn(main);
    });
  // A dialog closed over the menu leaves the remote on it.
  const menuRow = React.useRef<HTMLDivElement>(null);
  const stopAsking = () => {
    setAsking(undefined);
    setTimeout(() => {
      const first = menuRow.current && firstIn(menuRow.current);
      if (first) focusOn(first);
    }, SETTLED_MS);
  };
  const closeMenu = () => {
    setMenu(false);
    focusMain();
  };
  useAction('back', () => (menu ? closeMenu() : onLeave()), !covered);
  React.useEffect(() => {
    if (!covered) focusMain();
  }, [covered]);

  /** Trades places with the main one; both play on. */
  const promote = (i: number) => {
    const next = [...picks];
    [next[0], next[i]] = [next[i], next[0]];
    onChange(next);
  };
  // Its button stays, as one that went would take the highlight with it.
  const setSize = (next: number) =>
    sizes.set(userId, Math.max(0, Math.min(next, SIZES.length - 1)));
  const fullScreen = () => {
    const { channel, sourceId } = shown[0];
    if (!channel || !sourceId) return;
    noteWatching(picks[0].game, channel.Id!);
    rememberChannel(channel.Id);
    navigate(to.play(channel.Id!, sourceId), { replace: true });
  };
  const close = (id: string) => {
    setAsking(undefined);
    onChange(picks.filter((p) => p.game.id !== id));
    closeMenu();
  };
  const several = picks.length > 1;

  return (
    <div
      ref={root}
      data-ui="multiview"
      data-line={line || undefined}
      className="fixed inset-0 z-20 overflow-hidden text-white"
    >
      <div inert={!quiet}>
        {picks.map((pick, i) => (
          <button
            // By place, so the highlight stays put as games trade theirs.
            key={i}
            type="button"
            data-ui="multiview-screen"
            data-focus="own"
            autoFocus={i === 0}
            aria-label={shortTitle(pick.game)}
            onClick={() => (i ? promote(i) : setMenu(true))}
            style={at(screens[i])}
            className={cn(
              'group/screen absolute overflow-hidden outline-none',
              several &&
                !idle &&
                quiet &&
                'focus-visible:shadow-[inset_0_0_0_4px_rgb(var(--color-brand-300))]'
            )}
          >
            <ScreenState shown={shown[i]} game={pick.game} small={i > 0} />
            {i > 0 && !idle && quiet && (
              <span className="absolute end-2 top-2 hidden rounded-md bg-brand-300 px-2 py-0.5 text-xs font-semibold text-black group-focus-visible/screen:block">
                <Trans>OK: make this the big one</Trans>
              </span>
            )}
          </button>
        ))}
      </div>
      {scores && (
        <Scores
          games={games}
          hideScores={!!follows.hideScores}
          line={line}
          style={at(scores)}
        />
      )}
      {menu && (
        <div
          ref={menuRow}
          data-ui="multiview-menu"
          inert={!!asking}
          className="absolute inset-x-0 bottom-0 flex flex-wrap gap-2.5 bg-gray-950 px-10 py-6"
        >
          <MenuButton
            autoFocus
            icon={<BiFootball />}
            onClick={() => {
              setMenu(false);
              onPick();
            }}
          >
            {picks.length < 3 ? t`Add or change games` : t`Change games`}
          </MenuButton>
          <MenuButton icon={<BiTv />} onClick={() => setAsking('channel')}>
            <Trans>Other channels</Trans>
          </MenuButton>
          {several && (
            <>
              <MenuButton
                icon={<BiMinus />}
                aria-disabled={size === 0}
                onClick={() => setSize(size - 1)}
              >
                <Trans>Small screens smaller</Trans>
              </MenuButton>
              <MenuButton
                icon={<BiPlus />}
                aria-disabled={size === SIZES.length - 1}
                onClick={() => setSize(size + 1)}
              >
                <Trans>Bigger</Trans>
              </MenuButton>
              <MenuButton icon={<BiX />} onClick={() => setAsking('close')}>
                <Trans>Close a game</Trans>
              </MenuButton>
            </>
          )}
          <MenuButton icon={<BiFullscreen />} onClick={fullScreen}>
            <Trans>Full screen</Trans>
          </MenuButton>
        </div>
      )}
      <Modal
        data-ui="dialog"
        data-name="multiview-close"
        open={asking === 'close'}
        onOpenChange={(open) => !open && stopAsking()}
        title={t`Close a game`}
      >
        <div className="space-y-2">
          {picks.map(({ game }, i) => (
            <Row key={game.id} first={!i} onClick={() => close(game.id)}>
              {shortTitle(game)}
            </Row>
          ))}
        </div>
      </Modal>
      <ChannelsDialog
        open={asking === 'channel'}
        picks={picks}
        shown={shown}
        onClose={stopAsking}
        onPicked={(id, channel) => {
          setAsking(undefined);
          onChange(
            picks.map((p) =>
              p.game.id === id
                ? {
                    ...p,
                    turn: p.turn + 1,
                    channels: [
                      channel,
                      ...p.channels.filter((c) => c.Id !== channel.Id),
                    ],
                  }
                : p
            )
          );
          closeMenu();
        }}
      />
    </div>
  );
}

function MenuButton({
  icon,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { icon: React.ReactElement }) {
  return (
    <Button
      intent="gray-subtle"
      className="rounded-full aria-disabled:opacity-40"
      data-ui="multiview-action"
      leftIcon={icon}
      {...props}
    >
      {children}
    </Button>
  );
}

function Row({
  first,
  onClick,
  children,
}: {
  first?: boolean;
  onClick(): void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      data-ui="multiview-row"
      autoFocus={first}
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-start font-medium hover:bg-white/10 focus-visible:bg-white/10"
    >
      {children}
    </button>
  );
}

/** The channels each game is on, the one playing marked. */
function ChannelsDialog({
  open,
  picks,
  shown,
  onPicked,
  onClose,
}: {
  open: boolean;
  picks: Pick[];
  shown: Shown[];
  onPicked(game: string, channel: BaseItemDto): void;
  onClose(): void;
}) {
  return (
    <Modal
      data-ui="dialog"
      data-name="multiview-channels"
      open={open}
      onOpenChange={(open) => !open && onClose()}
      title={t`Other channels`}
      contentClass="max-w-2xl"
    >
      <div className="space-y-5">
        {picks.map(({ game, channels }, i) => (
          <section key={game.id} className="space-y-1">
            <h3 className="px-4 text-sm font-semibold text-[--muted]">
              {shortTitle(game)}
            </h3>
            {channels.map((channel, n) => (
              <Row
                key={channel.Id}
                first={!i && !n}
                onClick={() => onPicked(game.id, channel)}
              >
                <span className="truncate">{channel.Name}</span>
                <ChannelMarks channel={channel} className="ms-0" />
                {shown[i]?.channel?.Id === channel.Id && (
                  <span className="ms-auto flex-none text-sm text-[--muted]">
                    <Trans>On screen</Trans>
                  </span>
                )}
              </Row>
            ))}
          </section>
        ))}
      </div>
    </Modal>
  );
}

/** Over a screen until its picture is there, or where none came. */
function ScreenState({
  shown,
  game,
  small,
}: {
  shown: Shown;
  game: SportsGame;
  small: boolean;
}) {
  if (shown.state === 'playing') return null;
  const words =
    shown.state === 'none'
      ? t`None of its channels would play`
      : shown.state === 'device'
        ? t`This TV can't play another game at once`
        : undefined;
  if (shown.state === 'waiting')
    return (
      <span className="absolute inset-0 flex items-center justify-center">
        <LoadingSpinner containerClass="w-auto py-0" />
      </span>
    );
  return (
    <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gray-950 p-4 text-center">
      <span className={cn('font-semibold', small ? 'text-sm' : 'text-xl')}>
        {shortTitle(game)}
      </span>
      {words ? (
        <span className={cn('text-[--muted]', small ? 'text-xs' : 'text-base')}>
          {words}
        </span>
      ) : (
        <LoadingSpinner containerClass="w-auto py-0" />
      )}
    </span>
  );
}

/** Under the small screens, or in a thin line along the bottom. The first game is the one heard. */
function Scores({
  games,
  hideScores,
  line,
  style,
}: {
  games: SportsGame[];
  hideScores: boolean;
  line: boolean;
  style: React.CSSProperties;
}) {
  return (
    <ul
      data-ui="multiview-scores"
      style={style}
      className={cn(
        'absolute flex bg-gray-950',
        line ? 'items-center gap-6 px-6' : 'flex-col justify-center px-4'
      )}
    >
      {games.map((game, i) => {
        const { home, away } = game;
        const scored = home?.score !== undefined && !hideScores;
        return (
          <li
            key={game.id}
            className={cn(
              'flex min-w-0 items-center gap-2 text-sm',
              line
                ? 'flex-1 justify-center'
                : cn('h-9', i > 0 && 'border-t border-white/10')
            )}
          >
            {!i && (
              <BiVolumeFull
                className="size-4 flex-none"
                aria-label={t`With sound`}
              />
            )}
            <span
              className={cn(
                'truncate',
                !line && 'flex-1',
                i ? 'text-gray-300' : 'font-semibold'
              )}
            >
              {shortTitle(game)}
            </span>
            {scored && (
              <span className="flex-none text-base font-bold tabular-nums">
                {home.score}–{away?.score}
              </span>
            )}
            <span className="flex-none text-xs tabular-nums text-red-300">
              {game.detail}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
