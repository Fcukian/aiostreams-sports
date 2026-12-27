import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import {
  BiBell,
  BiFootball,
  BiPin,
  BiPlay,
  BiSolidBell,
  BiSolidPin,
  BiStar,
  BiTransferAlt,
  BiWindows,
  BiWrench,
} from 'react-icons/bi';
import { Badge } from '@aiostreams/ui/badge';
import { Button } from '@aiostreams/ui/button';
import { Modal } from '@aiostreams/ui/modal';
import { ChannelLogo } from '@/features/live-tv/channel-logo';
import { ChannelMarks } from '@/features/live-tv/channel-marks';
import type { Reminder } from '@/features/live-tv/live-tv';
import { posterUrl } from '@/lib/artwork/urls';
import { clockTime, dayLabel } from '@/lib/format';
import { useSession } from '@/lib/jellyfin/session';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import {
  gameTitle,
  watchable,
  type GameChannel,
  type SportsGame,
  type SportsTeam,
} from '@/features/sports/sports';
import { GamePanels } from '@/features/sports/game-panels';
import { WatchBack } from '@/features/sports/watch-back';
import { GameStatus } from '@/features/sports/game-status';
import { Crest } from './game-card';

function Action({
  on,
  icon,
  onClick,
  children,
}: {
  /** Whether it is, for one that is turned on and off. */
  on?: boolean;
  icon: React.ReactElement;
  onClick(): void;
  children: React.ReactNode;
}) {
  return (
    <Button
      size="sm"
      intent={on ? 'white' : 'gray-subtle'}
      className="rounded-full"
      aria-pressed={on}
      leftIcon={icon}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

function ChannelRow({
  found,
  playable,
  reminded,
  onWatch,
  onRemind,
  onNot,
  first,
}: {
  found: GameChannel;
  playable: boolean;
  reminded: boolean;
  onWatch(): void;
  onRemind(): void;
  /** It isn't showing it. */
  onNot(): void;
  first: boolean;
}) {
  const { client } = useSession();
  const logo = posterUrl(client, found.channel, { maxWidth: 120 });
  return (
    <button
      type="button"
      data-ui="game-channel"
      autoFocus={first}
      onClick={playable ? onWatch : onRemind}
      onContextMenu={(e) => {
        e.preventDefault();
        onNot();
      }}
      className="flex w-full items-center gap-3 rounded-xl p-2 text-start transition-colors hover:bg-white/10 focus-visible:bg-white/10"
    >
      <span className="flex h-10 w-16 flex-none items-center justify-center rounded-lg bg-gray-900 p-1">
        <ChannelLogo src={logo} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate font-medium">{found.channel.Name}</span>
          <ChannelMarks channel={found.channel} className="ms-0" />
          <Badge
            size="sm"
            intent={found.kind === 'showing' ? 'success' : 'warning'}
            className="flex-none"
          >
            {found.picked
              ? t`Your pick`
              : found.kind === 'showing'
                ? t`Showing it`
                : t`Maybe`}
          </Badge>
        </span>
        {found.programme?.Name && (
          <span className="block truncate text-sm text-[--muted]">
            {found.programme.Name}
          </span>
        )}
      </span>
      <span className="flex flex-none items-center gap-1.5 pe-2 text-sm font-medium">
        {playable ? (
          <>
            <BiPlay className="size-5" aria-hidden />
            <Trans>Watch</Trans>
          </>
        ) : reminded ? (
          <>
            <BiSolidBell className="size-5" aria-hidden />
            <Trans>Reminder set</Trans>
          </>
        ) : (
          <>
            <BiBell className="size-5" aria-hidden />
            <Trans>Remind me</Trans>
          </>
        )}
      </span>
    </button>
  );
}

export function GameSheet({
  game,
  league,
  channels,
  looking,
  now,
  hideScores,
  followsTeam,
  onToggleTeam,
  reminder,
  onRemind,
  onSwitches,
  pinned,
  onPin,
  alerting,
  onAlerts,
  hasTable,
  onFix,
  onNot,
  onWatchHere,
  onWatch,
  onVideo,
  onProgramme,
  onClose,
}: {
  game: SportsGame | undefined;
  league: string;
  channels: GameChannel[] | undefined;
  looking: boolean;
  now: number;
  hideScores: boolean;
  followsTeam(id: string | undefined): boolean;
  onToggleTeam(team: SportsTeam): void;
  reminder: Reminder | undefined;
  /** On that channel, or on the best there is by then. */
  onRemind(channel?: BaseItemDto): void;
  onSwitches(on: boolean): void;
  pinned: boolean;
  onPin(): void;
  /** Its scores are told of, by itself or for its teams. */
  alerting: boolean;
  onAlerts(): void;
  hasTable: boolean;
  onFix(): void;
  onNot(channel: BaseItemDto): void;
  /** Plays it in the page's own window, where that can show one. */
  onWatchHere?: (channel: BaseItemDto) => void;
  onWatch(channel: BaseItemDto): void;
  onVideo: React.ComponentProps<typeof WatchBack>['onVideo'];
  onProgramme(programme: BaseItemDto): void;
  onClose(): void;
}) {
  const sides = game?.home && game.away ? [game.home, game.away] : [];
  const over = game?.state === 'post';
  const start = game ? new Date(game.start).toISOString() : '';
  return (
    <Modal
      data-ui="dialog"
      data-name="game"
      open={!!game}
      onOpenChange={(open) => !open && onClose()}
      title={game && gameTitle(game)}
      description={
        game
          ? [league, dayLabel(start), clockTime(game.start), game.venue]
              .filter(Boolean)
              .join(' · ')
          : undefined
      }
      contentClass="max-w-3xl"
    >
      {game && (
        <div className="space-y-5">
          {sides.length === 2 && (
            <div className="flex items-center justify-between gap-4">
              {sides.map((side, i) => (
                <div
                  key={side.id}
                  className="flex min-w-0 flex-1 flex-col items-center gap-2"
                  style={{ order: i * 2 }}
                >
                  <Crest side={side} className="size-16" />
                  <Button
                    size="sm"
                    intent={followsTeam(side.id) ? 'white' : 'gray-subtle'}
                    className="max-w-full rounded-full"
                    leftIcon={<BiStar />}
                    aria-pressed={followsTeam(side.id)}
                    onClick={() => {
                      const { score: _s, winner: _w, ...team } = side;
                      onToggleTeam({ ...team, league: game.league });
                    }}
                  >
                    <span className="truncate">
                      {followsTeam(side.id) ? t`Following` : t`Follow`}
                    </span>
                  </Button>
                </div>
              ))}
              <div className="order-1 flex-none text-center text-sm text-[--muted]">
                {sides[0].score !== undefined && !hideScores && (
                  <p className="text-4xl font-bold tabular-nums text-white">
                    {sides[0].score}–{sides[1].score}
                  </p>
                )}
                <GameStatus game={game} hideScores={hideScores} />
              </div>
            </div>
          )}
          {!over && !game.off && (
            <div data-ui="game-actions" className="flex flex-wrap gap-2">
              {game.state === 'pre' && (
                <>
                  <Action
                    on={!!reminder}
                    icon={reminder ? <BiSolidBell /> : <BiBell />}
                    onClick={() => onRemind()}
                  >
                    {reminder ? t`Reminder set` : t`Remind me`}
                  </Action>
                  <Action
                    on={!!reminder?.switches}
                    icon={<BiTransferAlt />}
                    onClick={() => onSwitches(!reminder?.switches)}
                  >
                    {reminder?.switches
                      ? t`Auto switch on`
                      : t`Auto switch off`}
                  </Action>
                </>
              )}
              {onWatchHere && !!channels?.length && watchable(game, now) && (
                <Action
                  icon={<BiWindows />}
                  onClick={() => onWatchHere(channels[0].channel)}
                >
                  <Trans>Watch here</Trans>
                </Action>
              )}
              {sides.length === 2 && !hideScores && (
                <>
                  <Action
                    on={alerting}
                    icon={<BiFootball />}
                    onClick={onAlerts}
                  >
                    {alerting ? t`Score alerts on` : t`Score alerts off`}
                  </Action>
                  <Action
                    on={pinned}
                    icon={pinned ? <BiSolidPin /> : <BiPin />}
                    onClick={onPin}
                  >
                    {pinned ? t`Score pinned` : t`Pin score`}
                  </Action>
                </>
              )}
              <Action icon={<BiWrench />} onClick={onFix}>
                <Trans>Fix channel</Trans>
              </Action>
            </div>
          )}
          {over && (
            <WatchBack
              game={game}
              hideScores={hideScores}
              onVideo={onVideo}
              onProgramme={onProgramme}
            />
          )}
          <GamePanels
            key={game.id}
            game={game}
            hideScores={hideScores}
            hasTable={hasTable}
            channels={
              <>
                {channels?.length ? (
                  <div className="space-y-1">
                    {channels.map((found, i) => (
                      <ChannelRow
                        key={found.channel.Id}
                        found={found}
                        first={i === 0}
                        playable={watchable(game, now)}
                        reminded={reminder?.channelId === found.channel.Id}
                        onWatch={() => onWatch(found.channel)}
                        onRemind={() => onRemind(found.channel)}
                        onNot={() => onNot(found.channel)}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="text-[--muted]">
                    {looking ? (
                      <Trans>Looking through your channels</Trans>
                    ) : (
                      <Trans>
                        No channel's guide or name mentions this game yet. Fix
                        channel lets you pick one.
                      </Trans>
                    )}
                  </p>
                )}
              </>
            }
          />
        </div>
      )}
    </Modal>
  );
}
