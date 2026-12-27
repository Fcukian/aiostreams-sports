import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { clockTime } from '@/lib/format';
import type { SportsGame } from './sports';

export function GameStatus({
  game,
  hideScores,
}: {
  game: SportsGame;
  hideScores: boolean;
}) {
  if (game.state === 'in')
    return (
      <span className="flex items-center gap-1.5 font-semibold text-red-300">
        <span className="size-2 rounded-full bg-red-500" aria-hidden />
        <Trans>Live</Trans>
        {/* The feed's detail can give the result away, as "Final/OT" does. */}
        {!hideScores && game.detail && (
          <span className="font-medium tabular-nums">{game.detail}</span>
        )}
      </span>
    );
  if (game.off) return <span>{game.detail || t`Called off`}</span>;
  if (game.state === 'post')
    return <span>{hideScores ? t`Finished` : game.detail || t`Finished`}</span>;
  return (
    <span className="font-medium tabular-nums text-gray-100">
      {clockTime(game.start)}
    </span>
  );
}
