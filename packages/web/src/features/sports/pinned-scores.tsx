import { t } from '@lingui/core/macro';
import { cn } from '@aiostreams/ui/core/styling';
import type { SportsGame } from './sports';
import { usePinnedGames } from './pins';

function PinnedScore({ game }: { game: SportsGame }) {
  const { home, away } = game;
  if (!home || !away) return null;
  return (
    <li
      data-ui="pinned-score"
      className="w-44 overflow-hidden rounded-md border border-white/15 bg-black/75 text-white shadow-lg"
    >
      <div className="flex">
        {[home, away].map((side) => (
          <span
            key={side.id}
            className="flex min-w-0 flex-1 items-center justify-between gap-1 px-2 py-0.5 text-sm font-bold"
            style={{
              // Darkened, as a team's colour can be white.
              backgroundColor: `color-mix(in srgb, ${side.color ?? 'transparent'} 55%, black)`,
            }}
          >
            <span className="truncate">
              {side.abbreviation ?? side.shortName.slice(0, 3).toUpperCase()}
            </span>
            <span className="tabular-nums">{side.score ?? ''}</span>
          </span>
        ))}
      </div>
      <p className="truncate px-2 py-0.5 text-xs font-medium tabular-nums">
        {game.detail || (game.state === 'post' ? t`Finished` : t`Live`)}
      </p>
    </li>
  );
}

/** Up to three games' scores in the corner of what plays, out of the controls' way. */
export function PinnedScores({ hidden }: { hidden: boolean }) {
  const games = usePinnedGames();
  if (!games.length) return null;
  return (
    <ul
      data-ui="pinned-scores"
      aria-label={t`Pinned scores`}
      className={cn(
        'pointer-events-none absolute start-[max(1.5rem,env(safe-area-inset-left))] top-[max(1.5rem,env(safe-area-inset-top))] space-y-1 transition-opacity duration-300',
        hidden && 'opacity-0'
      )}
    >
      {games.map((game) => (
        <PinnedScore key={game.id} game={game} />
      ))}
    </ul>
  );
}
