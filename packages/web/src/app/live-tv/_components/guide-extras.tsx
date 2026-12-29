import { Trans } from '@lingui/react/macro';
import React from 'react';
import { Crest } from '@/app/sports/_components/game-card';
import { CachedImage } from '@/components/cached-image';
import { ChannelLogo } from '@/features/live-tv/channel-logo';
import { paintsOf } from '@/features/sports/colours';
import { dayName, dayOffset } from '@/features/sports/days';
import { useFollowedGames } from '@/features/sports/followed';
import { isShowing } from '@/features/sports/on-programme';
import {
  gameTitle,
  useFollows,
  useSportsShown,
  type GameSide,
  type SportsGame,
} from '@/features/sports/sports';
import { POSTER_WIDTH, posterUrl } from '@/lib/artwork/urls';
import { clockTime } from '@/lib/format';
import { useSession } from '@/lib/jellyfin/session';
import type { BaseItemDto } from '@/lib/jellyfin/types';

/** The title's poster, else the guide's own picture, else the channel's logo. */
export function ProgrammeArt({
  channel,
  programme,
  title,
}: {
  channel: BaseItemDto;
  programme: BaseItemDto | undefined;
  /** The film or show the programme is, where that is sure. */
  title: BaseItemDto | undefined;
}) {
  const { client } = useSession();
  const [failed, setFailed] = React.useState<string[]>([]);
  const size = { maxWidth: POSTER_WIDTH };
  const art = [
    title && posterUrl(client, title, size),
    programme && posterUrl(client, programme, size),
  ].find((url) => !!url && !failed.includes(url));
  return (
    <span
      data-ui="programme-art"
      data-poster={(!!art && !!title) || undefined}
      className="flex h-full w-24 flex-none items-center justify-center overflow-hidden bg-white/5"
    >
      {art ? (
        <CachedImage
          key={art}
          src={art}
          alt=""
          onError={() => setFailed((was) => [...was, art])}
          className="h-full w-full object-cover"
        />
      ) : (
        <span className="flex h-16 w-20 items-center justify-center">
          <ChannelLogo
            src={posterUrl(client, channel, size)}
            fallback={
              <span className="line-clamp-3 text-center text-xs font-semibold text-gray-300">
                {channel.Name}
              </span>
            }
          />
        </span>
      )}
    </span>
  );
}

const SHOWN = 2;
/** Any longer, and the second side's name wouldn't show. */
const NAMES = 23;

export function useFollowsSport(): boolean {
  const { follows } = useFollows();
  const shown = useSportsShown();
  return (
    shown &&
    follows.teams.length +
      follows.leagues.length +
      (follows.names?.length ?? 0) >
      0
  );
}

function namesOf(game: SportsGame): string {
  const { home, away } = game;
  if (!home || !away) return gameTitle(game);
  const full = `${home.shortName} v ${away.shortName}`;
  if (full.length <= NAMES) return full;
  const short = (side: GameSide) => side.abbreviation ?? side.shortName;
  return home.shortName.length > away.shortName.length
    ? `${short(home)} v ${away.shortName}`
    : `${home.shortName} v ${short(away)}`;
}

function NextGame({
  game,
  hideScores,
}: {
  game: SportsGame;
  hideScores: boolean;
}) {
  const [left, right] = paintsOf(game);
  const day = dayName(dayOffset(game.start));
  return (
    <div data-ui="next-game" className="flex min-w-0 items-center gap-3">
      <span
        aria-hidden
        className="h-9 w-1.5 flex-none rounded-full"
        style={{
          backgroundImage: `linear-gradient(${left.back} 50%, ${right.back} 50%)`,
        }}
      />
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold">{namesOf(game)}</p>
        <p className="truncate text-xs tabular-nums text-gray-300">
          {game.state === 'in' ? (
            <>
              <Trans>Live</Trans>
              {!hideScores && game.detail && ` · ${game.detail}`}
            </>
          ) : (
            `${day} · ${clockTime(game.start)}`
          )}
        </p>
      </div>
    </div>
  );
}

function Side({ side }: { side: GameSide }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
      <Crest side={side} className="size-10" />
      <span className="max-w-full truncate text-xs font-semibold">
        {side.shortName}
      </span>
    </span>
  );
}

/** The score of the game the guide is on, else the next ones to look out for. */
export function GuideGames({
  channel,
  programme,
  now,
}: {
  channel: BaseItemDto;
  programme: BaseItemDto | undefined;
  now: number;
}) {
  const { games, channelsOf, leagues, hideScores } = useFollowedGames(
    true,
    now,
    SHOWN
  );
  const on = games.find(
    (game) =>
      game.state === 'in' &&
      isShowing(game, channel.Id!, programme, channelsOf(game), now)
  );
  if (!games.length) return null;
  const { home, away } = on ?? {};
  return (
    <section
      data-ui="guide-games"
      data-score={!!on || undefined}
      className="flex w-[14.5rem] flex-none flex-col justify-center gap-2.5 overflow-hidden rounded-2xl bg-gray-900 px-4"
    >
      {on && home && away ? (
        <>
          <p className="flex items-center justify-between gap-2 text-xs font-semibold text-gray-300">
            <span className="truncate">
              {leagues?.find((l) => l.id === on.league)?.name}
            </span>
            <span className="flex-none rounded-md bg-[#c4212a] px-2 py-0.5 font-bold tabular-nums text-white">
              {(!hideScores && on.detail) || <Trans>Live</Trans>}
            </span>
          </p>
          <div className="flex items-center gap-1">
            <Side side={home} />
            <span className="flex-none whitespace-nowrap text-3xl font-bold tabular-nums">
              {hideScores || home.score === undefined
                ? 'v'
                : `${home.score}–${away.score ?? ''}`}
            </span>
            <Side side={away} />
          </div>
        </>
      ) : (
        <>
          <h3 className="text-xs font-semibold text-gray-300">
            <Trans>Your next games</Trans>
          </h3>
          {games.slice(0, SHOWN).map((game) => (
            <NextGame key={game.id} game={game} hideScores={hideScores} />
          ))}
        </>
      )}
    </section>
  );
}
