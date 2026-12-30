import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { Button } from '@aiostreams/ui/button';
import { LoadingSpinner } from '@aiostreams/ui/loading-spinner';
import { cn } from '@aiostreams/ui/core/styling';
import { clockTime } from '@/lib/format';
import { useAction } from '@/lib/input';
import { toast } from '@/lib/toast';
import { ChannelMarks } from '@/features/live-tv/channel-marks';
import { useNow } from '@/features/live-tv/live-tv';
import {
  arrange,
  MOST_SCREENS,
  SIZES,
  USUAL_SIZE,
} from '@/features/multiview/arrange';
import { lightChannels } from '@/features/multiview/app-screens';
import { apart } from '@/features/multiview/tries';
import { shortTitle } from '@/features/multiview/names';
import { dayAt } from '@/features/sports/days';
import { GameStatus } from '@/features/sports/game-status';
import {
  useFollowedLeagues,
  useFollows,
  useGameChannels,
  useGames,
  useLeagues,
  viewerRegion,
  type SportsGame,
} from '@/features/sports/sports';
import type { Pick } from '../page';

/** Games are offered this long before they start. */
const AHEAD_MS = 2 * 3_600_000;
const PREVIEW = { width: 420, height: 236 };

/** The day's games that are on, or soon, and have a channel. */
function useOffered(first: string | undefined, picks: Pick[]) {
  const { follows, followsGame } = useFollows();
  const leagues = useLeagues().data;
  const own = useFollowedLeagues(leagues);
  const [region] = React.useState(viewerRegion);
  const asked = React.useMemo(
    () => [
      ...new Set([
        ...own,
        ...(leagues ?? [])
          .filter((l) => l.regions.includes(region))
          .map((l) => l.id),
      ]),
    ],
    [own, leagues, region]
  );
  const [from, to] = [dayAt(0), dayAt(1)];
  const games = useGames(asked, from, to);
  const found = useGameChannels(asked, from, to);
  const now = useNow();
  const matches = found.data?.matches ?? {};
  const rank = (game: SportsGame) =>
    (game.id === first ? 0 : 4) +
    (game.state === 'in' ? 0 : 2) +
    (followsGame(game) || follows.leagues.includes(game.league) ? 0 : 1);
  const offered = (games.data?.games ?? [])
    .filter(
      (game) =>
        !game.off &&
        game.state !== 'post' &&
        game.start - AHEAD_MS <= now &&
        matches[game.id]?.length
    )
    .sort((a, b) => rank(a) - rank(b) || a.start - b.start)
    .map((game): Pick => ({
      game,
      channels: matches[game.id].map((c) => c.channel),
      turn: 0,
    }));
  // One on screen stays, though its game has ended since.
  const gone = picks.filter(
    (p) => !offered.some((o) => o.game.id === p.game.id)
  );
  return {
    offered: [...gone, ...offered],
    looking: !leagues || games.isLoading || found.isLoading,
    hideScores: !!follows.hideScores,
  };
}

export function GamePicker({
  first,
  picks,
  onPicked,
  onBack,
}: {
  /** The game it was opened from. */
  first?: string;
  picks: Pick[];
  onPicked(picks: Pick[]): void;
  onBack(): void;
}) {
  useAction('back', onBack);
  const { offered, looking, hideScores } = useOffered(first, picks);
  const [ids, setIds] = React.useState(() =>
    picks.length ? picks.map((p) => p.game.id) : first ? [first] : []
  );
  const picked = ids.flatMap(
    (id) => offered.find((o) => o.game.id === id) ?? []
  );
  // Those on screen keep the channel they are on.
  const spread = apart(
    picked.map(
      ({ game, channels }) =>
        picks.find((p) => p.game.id === game.id)?.channels ??
        lightChannels(channels)
    ),
    (channel) => channel.Id
  );
  const chosen = picked.map((pick, i) => ({ ...pick, channels: spread[i] }));
  const toggle = (id: string) => {
    if (ids.includes(id)) return setIds(ids.filter((other) => other !== id));
    if (chosen.length >= MOST_SCREENS)
      return void toast(t`That's the most at once. Take one off first.`);
    setIds([...chosen.map((c) => c.game.id), id]);
  };
  const count = chosen.length;
  const { screens } = arrange(
    count,
    SIZES[USUAL_SIZE],
    PREVIEW.width,
    PREVIEW.height
  );
  return (
    <div
      data-ui="multiview-picker"
      className="fixed inset-0 z-30 flex flex-col gap-6 bg-[--background] px-14 pb-6 pt-10"
    >
      <div>
        <h1 className="text-3xl font-bold">
          <Trans>Multiview</Trans>
        </h1>
        <p className="mt-1 text-[--muted]">
          <Trans>
            Pick up to 3 games. The first one is the main screen and has the
            sound.
          </Trans>
        </p>
      </div>
      {offered.length ? (
        <div className="flex min-h-0 flex-1 gap-12">
          <ul className="-m-2 min-w-0 flex-1 space-y-2.5 overflow-y-auto p-2">
            {offered.map(({ game, channels }, i) => {
              const place = chosen.findIndex((c) => c.game.id === game.id) + 1;
              const [channel] =
                chosen[place - 1]?.channels ?? lightChannels(channels);
              return (
                <li key={game.id}>
                  <button
                    type="button"
                    data-ui="multiview-game"
                    autoFocus={i === 0}
                    aria-pressed={!!place}
                    onClick={() => toggle(game.id)}
                    className="flex w-full items-center gap-4 rounded-xl bg-gray-900 px-5 py-3 text-start focus-visible:bg-gray-800"
                  >
                    <span
                      className={cn(
                        'flex size-8 flex-none items-center justify-center rounded-full border-2 text-base font-bold',
                        place
                          ? 'border-brand-300 bg-brand-300 text-black'
                          : 'border-gray-600'
                      )}
                    >
                      {place || ''}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-lg font-semibold">
                        {shortTitle(game)}
                      </span>
                      <span className="flex items-center gap-2 text-sm text-[--muted]">
                        <span className="truncate">{channel.Name}</span>
                        <ChannelMarks channel={channel} className="ms-0" />
                      </span>
                    </span>
                    <span className="flex-none text-sm">
                      {game.state === 'in' ? (
                        <GameStatus game={game} hideScores={hideScores} />
                      ) : (
                        clockTime(game.start)
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div
            // The button lies below most rows, so the whole side stands for it.
            data-nav-box=""
            className="flex-none space-y-5"
            style={{ width: PREVIEW.width }}
          >
            <div
              className="relative rounded-lg bg-black"
              style={{ height: PREVIEW.height }}
            >
              {chosen.map((pick, i) => {
                const { x, y, width, height } = screens[i];
                return (
                  <div
                    key={pick.game.id}
                    className="absolute flex flex-col justify-end overflow-hidden rounded-md bg-gray-800 p-2"
                    style={{ left: x, top: y, width, height }}
                  >
                    <span
                      className={cn(
                        'font-semibold leading-tight',
                        i ? 'line-clamp-2 text-xs' : 'text-base'
                      )}
                    >
                      {shortTitle(pick.game)}
                    </span>
                    {!i && (
                      <span className="text-xs text-[--muted]">
                        <Trans>Main screen, with sound</Trans>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            <Button
              intent="white"
              className="h-12 w-full rounded-full text-base"
              data-name="watch"
              data-nav-card=""
              disabled={!count}
              onClick={() => onPicked(chosen)}
            >
              {count > 1 ? t`Watch ${count} games` : t`Watch`}
            </Button>
            {count === MOST_SCREENS && (
              <p className="text-sm text-[--muted]">
                <Trans>
                  Each game takes one of your provider's connections, so nobody
                  else can watch live TV meanwhile.
                </Trans>
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <p className="flex items-center gap-3 text-[--muted]">
            {looking ? (
              <>
                <LoadingSpinner containerClass="w-auto py-0" />
                <Trans>Looking through your channels</Trans>
              </>
            ) : (
              <Trans>
                None of your channels has a game on now, or in the next two
                hours.
              </Trans>
            )}
          </p>
          <Button
            intent="white"
            className="rounded-full"
            autoFocus
            onClick={onBack}
          >
            <Trans>Back</Trans>
          </Button>
        </div>
      )}
    </div>
  );
}
