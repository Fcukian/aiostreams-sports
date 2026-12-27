import { t } from '@lingui/core/macro';
import React from 'react';
import { BiFootball } from 'react-icons/bi';
import { Drawer } from '@aiostreams/ui/drawer';
import { ControlButton } from '@/features/player/buttons';
import { gameTitle, useFollows, useGames, useLeagues } from './sports';
import { GamePanels } from './game-panels';
import { GameStatus } from './game-status';
import { useWatchedGame } from './watching';

const HOUR_MS = 3_600_000;

/** The game on screen's page, over the video. */
export function GameButton() {
  const watched = useWatchedGame();
  return watched ? <WatchedGame key={watched.id} {...watched} /> : null;
}

function WatchedGame({
  id,
  league,
  start,
}: {
  id: string;
  league: string;
  start: number;
}) {
  const [open, setOpen] = React.useState(false);
  const { follows } = useFollows();
  const leagues = useLeagues().data;
  const { data } = useGames([league], start - HOUR_MS, start + 12 * HOUR_MS);
  const game = data?.games.find((g) => g.id === id);
  if (!game) return null;
  const hideScores = !!follows.hideScores;
  return (
    <>
      <ControlButton name="game" label={t`Game`} onClick={() => setOpen(true)}>
        <BiFootball />
      </ControlButton>
      <Drawer
        data-ui="dialog"
        data-name="game-panel"
        open={open}
        onOpenChange={setOpen}
        title={gameTitle(game)}
      >
        <div className="space-y-4">
          <div className="flex items-center gap-4 text-sm">
            {game.home?.score !== undefined && !hideScores && (
              <p className="text-3xl font-bold tabular-nums">
                {game.home.score}–{game.away?.score}
              </p>
            )}
            <GameStatus game={game} hideScores={hideScores} />
          </div>
          <GamePanels
            game={game}
            hideScores={hideScores}
            hasTable={!leagues?.find((l) => l.id === league)?.event}
          />
        </div>
      </Drawer>
    </>
  );
}
