import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import {
  BiPlay,
  BiTv,
  BiSolidBell,
  BiSolidPin,
  BiSolidStar,
} from 'react-icons/bi';
import { cn } from '@aiostreams/ui/core/styling';
import { CachedImage } from '@/components/cached-image';
import { clockTime } from '@/lib/format';
import { paintsOf, type Paint } from '@/features/sports/colours';
import { LeagueLogo } from '@/features/sports/league-logo';
import { playedShare } from '@/features/sports/played';
import { GameStatus } from '@/features/sports/game-status';
import {
  gameTitle,
  type GameChannel,
  type GameSide,
  type SportsGame,
  type SportsLeague,
} from '@/features/sports/sports';

export function Crest({
  side,
  className,
}: {
  side: Pick<GameSide, 'logo' | 'name' | 'abbreviation'>;
  className?: string;
}) {
  const [failed, setFailed] = React.useState<string>();
  const logo = side.logo !== failed ? side.logo : undefined;
  return (
    <span
      aria-hidden
      data-ui="crest"
      className={cn(
        'flex size-9 flex-none items-center justify-center overflow-hidden rounded-full text-xs font-bold',
        // Badges are drawn for a light page, and many are lost on a dark one.
        logo ? 'bg-white' : 'bg-white/10',
        className
      )}
    >
      {logo ? (
        <CachedImage
          src={logo}
          alt=""
          loading="lazy"
          onError={() => setFailed(logo)}
          className="size-[74%] object-contain"
        />
      ) : (
        (side.abbreviation ?? side.name.slice(0, 3).toUpperCase())
      )}
    </span>
  );
}

/** Straight from one side's colour to the other's, on a slant. */
const slant = (left: Paint, right: Paint) => ({
  backgroundImage: `linear-gradient(113deg, ${left.back} 50%, ${right.back} 50%)`,
});

/** A side's half: its badge, and its name in what reads on its colour. */
function Half({
  side,
  color,
  followed,
}: {
  side: GameSide;
  color: string;
  followed: boolean;
}) {
  return (
    <span
      className="flex w-[40%] flex-none flex-col items-center gap-2 px-2"
      style={{ color }}
    >
      <Crest
        side={side}
        className="size-14 bg-white text-sm text-gray-950 ring-1 ring-black/15"
      />
      <span className="flex w-full items-center justify-center gap-1 font-semibold leading-tight">
        <span className="truncate">{side.shortName}</span>
        {followed && (
          <BiSolidStar className="size-4 flex-none" aria-label={t`Following`} />
        )}
      </span>
    </span>
  );
}

/** Cricket's are too long to go side by side. */
const LONG_SCORE = 4;

/** The score between the two, or when it starts. */
function Middle({
  game,
  hideScores,
  className,
}: {
  game: SportsGame;
  hideScores: boolean;
  className?: string;
}) {
  const scores = [game.home?.score, game.away?.score].filter(
    (score) => score !== undefined
  );
  const long = scores.some((score) => score.length > LONG_SCORE);
  return (
    <span
      data-ui="game-middle"
      className={cn(
        'absolute left-1/2 flex max-w-[45%] -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-lg bg-gray-950 px-2.5 py-1 ring-1 ring-white/20 font-bold tabular-nums text-white',
        long && !hideScores ? 'flex-col gap-0 text-xs' : 'text-xl',
        className
      )}
    >
      {game.state === 'pre' && !game.off ? (
        clockTime(game.start)
      ) : hideScores || scores.length < 2 || game.off ? (
        <Trans>v</Trans>
      ) : (
        <>
          <span>{scores[0]}</span>
          {!long && <span aria-hidden>–</span>}
          <span>{scores[1]}</span>
        </>
      )}
    </span>
  );
}

/** How tall the strip under a game is, which Highlights lies over. */
const FOOT = 52;

export function GameCard({
  game,
  league,
  leagueLogo,
  day,
  channels,
  looking,
  followsTeam,
  hideScores,
  reminded,
  pinned,
  onOpen,
  onHold,
  onHighlights,
}: {
  game: SportsGame;
  league: SportsLeague | undefined;
  /** The logo its scoreboard gives. */
  leagueLogo?: string;
  /** Named where its games are of many days. */
  day?: string;
  channels: GameChannel[] | undefined;
  /** The guides are still being read. */
  looking: boolean;
  followsTeam(id: string | undefined): boolean;
  hideScores: boolean;
  reminded: boolean;
  pinned: boolean;
  onOpen(): void;
  /** A held press, or a right click. */
  onHold(): void;
  /** Plays a finished game's. */
  onHighlights?: () => void;
}) {
  const sure = channels?.filter((c) => c.kind === 'showing') ?? [];
  const best = sure[0] ?? channels?.[0];
  const more = sure.length - 1;
  const { home, away } = game;
  const [left, right] = paintsOf(game);
  const waiting = game.state === 'pre' && !game.off;
  return (
    <div className="relative">
      <button
        type="button"
        data-ui="game-card"
        data-state={game.state}
        onClick={onOpen}
        onContextMenu={(e) => {
          e.preventDefault();
          onHold();
        }}
        aria-label={gameTitle(game)}
        // On every card, so a row's stay in line with each other.
        data-nav-foot={FOOT}
        // Its colours would cover a mark drawn inside its edges.
        data-focus="own"
        className="flex w-full rounded-xl text-start transition-[filter] hover:brightness-110"
      >
        <span
          data-focus-frame
          className="flex min-h-[11.5rem] w-full min-w-0 flex-col overflow-hidden rounded-xl bg-gray-900"
        >
          {home && away ? (
            <span
              className="relative flex w-full flex-1 items-center justify-between py-3"
              style={{
                // Straight from one to the other, on a slant.
                backgroundImage: `linear-gradient(113deg, ${left.back} 50%, ${right.back} 50%)`,
              }}
            >
              <Half
                side={home}
                color={left.text}
                followed={followsTeam(home.id)}
              />
              <Half
                side={away}
                color={right.text}
                followed={followsTeam(away.id)}
              />
              <Middle
                game={game}
                hideScores={hideScores}
                className="top-[38%]"
              />
            </span>
          ) : (
            <span className="flex w-full flex-1 items-center gap-4 bg-gray-800 p-4">
              <LeagueLogo
                league={league}
                fallback={leagueLogo}
                className="size-14 rounded-xl text-sm"
              />
              <span className="line-clamp-3 min-w-0 flex-1 text-lg font-semibold leading-snug">
                {game.title}
              </span>
            </span>
          )}
          <span
            style={{ height: FOOT }}
            className="flex w-full flex-none items-center gap-2 px-4 text-sm text-gray-300"
          >
            {home && away && (
              <LeagueLogo
                league={league}
                fallback={leagueLogo}
                className="size-6"
              />
            )}
            <span className="flex flex-none items-center gap-1.5 font-medium text-gray-100">
              {/* Its time is between the two already. */}
              {waiting && home && away ? (
                (day ?? league?.short)
              ) : (
                <>
                  <GameStatus game={game} hideScores={hideScores} />
                  {day && game.state !== 'in' && <span>· {day}</span>}
                </>
              )}
              {reminded && <BiSolidBell aria-label={t`Reminder set`} />}
              {pinned && <BiSolidPin aria-label={t`Score pinned`} />}
            </span>
            <span className="flex min-w-0 flex-1 justify-end gap-1">
              {game.state === 'post' ||
              (!channels && !looking && day) ? null : best ? (
                <>
                  <span className="truncate">
                    {!sure.length && (
                      <span className="text-yellow-200">
                        <Trans>Maybe on</Trans>{' '}
                      </span>
                    )}
                    {best.channel.Name}
                  </span>
                  {more > 0 && (
                    <span
                      className="flex-none"
                      aria-label={plural(more, {
                        one: 'and # more',
                        other: 'and # more',
                      })}
                    >
                      +{more}
                    </span>
                  )}
                </>
              ) : (
                <span className="truncate">
                  {looking ? t`Finding the channel` : t`Not on your channels`}
                </span>
              )}
            </span>
          </span>
        </span>
      </button>
      {game.state === 'post' && !game.off && onHighlights && (
        <button
          type="button"
          data-ui="game-highlights"
          onClick={onHighlights}
          className="absolute bottom-2 end-3 flex h-9 items-center gap-1.5 rounded-full bg-white/10 ps-3 pe-4 text-sm font-semibold hover:bg-white/20"
        >
          <BiPlay className="size-5" aria-hidden />
          <Trans>Highlights</Trans>
        </button>
      )}
    </div>
  );
}

const TILE_MARK =
  'absolute flex h-6 items-center gap-1.5 rounded-md bg-gray-950 px-2 text-xs font-semibold tabular-nums text-white';

/** A game among a home row's cards, in their size and shape. */
export function GameTile({
  game,
  league,
  leagueLogo,
  day,
  channels,
  hideScores,
  reminded,
  onOpen,
  onHold,
}: {
  game: SportsGame;
  league: SportsLeague | undefined;
  leagueLogo?: string;
  day: string;
  channels: GameChannel[] | undefined;
  hideScores: boolean;
  reminded: boolean;
  onOpen(): void;
  onHold(): void;
}) {
  const { home, away } = game;
  const [left, right] = paintsOf(game);
  const hosts = home?.shortName;
  const guests = away?.shortName;
  const played = playedShare(game);
  const time = clockTime(game.start);
  // The feed's detail can give the result away.
  const detail = hideScores ? undefined : game.detail;
  const foot =
    game.state === 'in'
      ? detail
      : game.off
        ? game.detail || t`Called off`
        : game.state === 'post'
          ? `${detail || t`Finished`} · ${day}`
          : home && away
            ? day
            : `${time} · ${day}`;
  const sure = channels?.some((c) => c.kind === 'showing');
  return (
    <button
      type="button"
      data-ui="game-card"
      data-state={game.state}
      data-focus="own"
      onClick={onOpen}
      onContextMenu={(e) => {
        e.preventDefault();
        onHold();
      }}
      className="block w-full space-y-2 text-start"
    >
      <span
        data-focus-frame
        className="relative flex aspect-video w-full items-center justify-around overflow-hidden rounded-xl bg-gray-800 ring-1 ring-white/5"
        style={home && away && slant(left, right)}
      >
        {home && away ? (
          <>
            <Crest
              side={home}
              className="size-16 bg-white text-base text-gray-950 ring-1 ring-black/15"
            />
            <Crest
              side={away}
              className="size-16 bg-white text-base text-gray-950 ring-1 ring-black/15"
            />
            <Middle game={game} hideScores={hideScores} className="top-1/2" />
          </>
        ) : (
          <LeagueLogo
            league={league}
            fallback={leagueLogo}
            className="size-20 rounded-2xl text-lg"
          />
        )}
        {home && away && (
          <LeagueLogo
            league={league}
            fallback={leagueLogo}
            className="absolute start-2 top-2 size-7"
          />
        )}
        {game.state === 'in' && (
          <span className={cn(TILE_MARK, 'end-2 top-2 bg-[#c4212a] font-bold')}>
            <span className="size-1.5 rounded-full bg-white" aria-hidden />
            <Trans>LIVE</Trans>
          </span>
        )}
        {foot && (
          <span className={cn(TILE_MARK, 'bottom-2.5 start-2')}>
            {foot}
            {reminded && <BiSolidBell aria-label={t`Reminder set`} />}
          </span>
        )}
        {!!channels?.length && game.state !== 'post' && (
          <span className={cn(TILE_MARK, 'bottom-2.5 end-2')}>
            <BiTv aria-hidden />
            {sure ? <Trans>On your guide</Trans> : <Trans>Maybe on</Trans>}
          </span>
        )}
        {played !== undefined && !hideScores && (
          <span className="absolute inset-x-0 bottom-0 h-1 bg-black/60">
            <span
              className="block h-full bg-white"
              style={{ width: `${played * 100}%` }}
            />
          </span>
        )}
      </span>
      <span className="block truncate px-0.5 font-semibold">
        {hosts && guests ? t`${hosts} v ${guests}` : gameTitle(game)}
      </span>
    </button>
  );
}
